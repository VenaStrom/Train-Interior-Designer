import type { Rng } from "../rng";
import { shuffle } from "../rng";
import type { Facing } from "../train";
import { FACINGS, STEP } from "../train";
import type { Layout } from "./layout";
import { FLOOR_COST, cellX, cellY } from "./layout";
import { UNREACHABLE, distanceField } from "./paths";

/** The simulation moves in steps of a tenth of a second. */
export const TICKS_PER_SECOND = 10;
/** Ticks an ordinary passenger takes to walk one cell. */
export const BASE_STEP_TICKS = 4;

/** How many times longer two people take to squeeze past each other than to walk a cell. */
const SWAP_STEP = 3;
/** The same in a doorway, where there is no room to step aside. What makes a crowd that pushes in while others come out cost time. */
const DOORWAY_SWAP_STEP = 5;
/** Share of the platform that is full when the train pulls in. The rest of the crowd walks on behind them. */
const PLATFORM_FILL = 0.6;
/** People let onto the platform per tick while there is still a crowd outside. */
const SPAWNS_PER_TICK = 2;
/** Rows either side of a door that someone waiting to board keeps clear for people getting off. */
const DOOR_COURTESY_ROWS = 3;
/**
 * Ticks someone waits by a door for people getting off before pushing in regardless. Decides how much waiting marks
 * are worth: with less the crowd gives up while the car is still emptying, with more nearly everyone waits to the end.
 */
const COURTESY_PATIENCE = 40;
/** Ticks two people stay stuck behind each other before one shoves past. Only ever breaks a knot. */
const SHOVE_PATIENCE = 50;
/**
 * Chance per tick that one of them then does. Shoving at a fixed moment lets two pairs swap to and fro in step for ever,
 * each busy whenever the other could have got past.
 */
const SHOVE_CHANCE = 0.1;
/** How much nearer, in what the path there costs, a spot has to be to beat one that is a full point more comfortable: a hundred cells of open floor. */
const COMFORT_PULL = 100 * FLOOR_COST;

/**
 * - boarding: has a place and is walking to it. Someone who stood up to let another past is boarding again.
 * - settled: in their place.
 * - alighting: on the way out of the station.
 * - leaving: turned up, found no room, and is walking back out.
 * - gone: no longer in the station.
 */
export type PassengerState = "boarding" | "settled" | "alighting" | "leaving" | "gone";

export type Passenger = {
    id: number;
    state: PassengerState;
    cell: number;
    /** Where the step under way started. Drawing slides between the two. */
    fromCell: number;
    moveStart: number;
    moveEnd: number;
    /** The way they are turned, relative to the train: along the step under way or last taken, or as their seat faces once in it. */
    heading: Facing;
    /** Index of their place in the layout's spots, or -1. */
    spot: number;
    /**
     * The berth they are lying in, when their place is in a piece that holds several, and -1 otherwise. Someone in
     * a berth takes up no cell: others stand in the piece's cell and step through it, and to get up they have to wait for it.
     */
    berth: number;
    /** Stations still to pass before theirs. At 0 they want off here. More than the line has left when they are staying aboard overnight. */
    stopsLeft: number;
    /** Stops they came to the station to travel. May be more than the line has. */
    wanted: number;
    /** Stops from where they board to the end of the line. */
    furthest: number;
    /** Stops they ride and pay for today: the ones they wanted, and more if their place makes them stay on, but none past the end of the line. */
    stops: number;
    /** Most they would pay per stop. */
    willingness: number;
    /** What they pay per stop: the ticket price on the day they boarded. */
    price: number;
    /** All they have paid so far. */
    fare: number;
    /** Ticks they take per cell. */
    stepTicks: number;
    /** Comfort of the place they travelled in, car included. */
    comfort: number;
    /** How many times slower they get up, from the kind of place they had. */
    drowsy: number;
    /** Inside the train rather than on the platform. */
    aboard: boolean;
    /** Wanted off but no open door could be reached. */
    stuck: boolean;
    /** Has been taken past their stop at least once. */
    wronged: boolean;
    blockedTicks: number;
};

export const makePassenger = (id: number, stops: number, willingness: number, stepTicks: number, furthest = stops, price = 0): Passenger => ({
    id, state: "boarding", cell: -1, fromCell: -1, moveStart: 0, moveEnd: 0, heading: "forward", spot: -1, berth: -1,
    stopsLeft: stops, wanted: stops, furthest, stops: Math.min(stops, furthest), willingness, price, fare: 0, stepTicks, comfort: 0, drowsy: 1,
    aboard: false, stuck: false, wronged: false, blockedTicks: 0,
});

/** The way someone turns to step from one cell to the one beside it, or null when that is not a single step. */
export const headingOf = (from: number, to: number): Facing | null =>
    FACINGS.find(facing => STEP[facing][0] === cellX(to) - cellX(from) && STEP[facing][1] === cellY(to) - cellY(from)) ?? null;

export type Departure = {
    /** Everyone on the train as it leaves, each in their place. */
    aboard: Passenger[];
    /** Wanted to board and did not: no room, or the doors closed first. */
    leftBehind: Passenger[];
    /** Were still getting off when the doors closed. */
    carriedPast: Passenger[];
    /** Could not reach an open door at all. Still aboard, still wanting off. */
    stuck: Passenger[];
};

/**
 * One stop: the doors are open and everyone walks cell by cell to where they are going.
 * A cell holds one person on their feet, so narrow aisles, few doors and people standing in the way all cost time.
 */
export class StationSim {
    readonly layout: Layout;
    /** Everyone who has been in the station this stop, gone or not. */
    readonly passengers: Passenger[] = [];
    /** Stepped onto the train this stop. */
    readonly boarded: Passenger[] = [];
    /** Stepped off the train this stop. */
    readonly alighted: Passenger[] = [];
    tick = 0;

    private readonly rng: Rng;
    private readonly occupant: (Passenger | null)[];
    private readonly spotOwner: (Passenger | null)[];
    private readonly exitField: Uint16Array;
    private readonly isExit: Uint8Array;
    private readonly spotFields = new Map<number, Uint16Array>();
    /** The part of the crowd still outside the station. */
    private readonly outside: Passenger[] = [];
    private readonly leftBehind: Passenger[] = [];
    /**
     * Someone has found no place left to take. Places are only given up as the train pulls in, so from then on
     * there is none for anyone else either, and the rest of the crowd outside does not come in to find that out.
     */
    private full = false;
    /** Multiplies every step time. Above 1 on a day the floors are wet. */
    private readonly slowdown: number;
    /** For each open door and the platform cell in front of it: the door. Other cells hold -1. */
    private readonly doorway: Int32Array;
    /**
     * For each cell that people boarding leave clear while others come out: the door they come out of. That is the door
     * and the whole way from it across the platform, because a crowd standing around the way out blocks it as well as
     * one standing in it. Other cells hold -1, and without waiting marks they all do: then nobody holds back.
     */
    private readonly keptClear: Int32Array;

    constructor(layout: Layout, aboard: readonly Passenger[], arrivals: readonly Passenger[], rng: Rng, slowdown = 1, marked = true) {
        this.layout = layout;
        this.rng = rng;
        this.slowdown = slowdown;
        this.occupant = new Array<Passenger | null>(layout.tiles.length).fill(null);
        this.spotOwner = new Array<Passenger | null>(layout.spots.length).fill(null);
        this.exitField = distanceField(layout, layout.exits);
        this.isExit = new Uint8Array(layout.tiles.length);
        for (const cell of layout.exits) this.isExit[cell] = 1;
        this.doorway = new Int32Array(layout.tiles.length).fill(-1);
        for (const door of layout.openDoors) {
            this.doorway[door] = door;
            for (const other of layout.adjacent[door] ?? []) {
                if (layout.tiles[other] === "platform") this.doorway[other] = door;
            }
        }
        this.keptClear = new Int32Array(layout.tiles.length).fill(-1);
        if (marked) {
            const doorIn = new Map(layout.openDoors.map(door => [cellY(door), door]));
            for (const cell of [...layout.openDoors, ...layout.platformCells]) this.keptClear[cell] = doorIn.get(cellY(cell)) ?? -1;
        }

        for (const passenger of aboard) {
            const spot = layout.spots[passenger.spot];
            if (!spot) throw new Error("A passenger aboard has no place in this train");
            passenger.cell = spot.cell;
            passenger.fromCell = spot.cell;
            passenger.moveStart = 0;
            passenger.moveEnd = 0;
            this.occupant[spot.cell] = passenger;
            this.settle(passenger);
            passenger.aboard = true;
            passenger.stuck = false;
            passenger.blockedTicks = 0;
            this.spotOwner[passenger.spot] = passenger;
            this.passengers.push(passenger);
        }

        // Places are given up before anyone boards, so the crowd can claim them while their owners walk out
        for (const passenger of aboard) {
            if (passenger.stopsLeft > 0) continue;
            if (this.exitField[passenger.cell] === UNREACHABLE) {
                passenger.stuck = true;
                continue;
            }
            this.spotOwner[passenger.spot] = null;
            passenger.spot = -1;
            passenger.state = "alighting";
        }

        const crowd = shuffle(rng, [...arrivals]);
        // Where there are waiting marks nobody waits on the way out of a door. Where there are none, people stand in front of the doors first
        const clear = shuffle(rng, layout.platformCells.filter(cell => this.doorway[cell] === -1 && this.keptClear[cell] === -1));
        const free = marked ? clear : [...shuffle(rng, layout.platformCells.filter(cell => this.doorway[cell] !== -1)), ...clear];
        const onPlatform = Math.min(crowd.length, Math.floor(free.length * PLATFORM_FILL));
        crowd.forEach((passenger, i) => {
            const cell = free[i];
            if (i < onPlatform && cell !== undefined) this.enter(passenger, cell);
            else this.outside.push(passenger);
        });
    }

    /** Nothing more will happen that is worth holding the train for. */
    get settledDown(): boolean {
        if (this.outside.length > 0) return false;
        return !this.passengers.some(p => p.state === "boarding" || (p.state === "alighting" && p.aboard));
    }

    /** People still to get on, people still to get off, and people aboard, for the display. */
    get counts(): { toBoard: number; toAlight: number; aboard: number; stuck: number; noRoom: number } {
        let toBoard = this.outside.length;
        let toAlight = 0;
        let aboard = 0;
        let stuck = 0;
        for (const p of this.passengers) {
            if (p.state === "gone") continue;
            if (p.aboard) aboard++;
            if (p.stuck) stuck++;
            else if (p.state === "boarding" && !p.aboard) toBoard++;
            else if (p.state === "alighting" && p.aboard) toAlight++;
        }
        return { toBoard, toAlight, aboard, stuck, noRoom: this.leftBehind.length };
    }

    step(): void {
        this.tick++;
        this.letCrowdIn();

        // Start somewhere new each tick so nobody always gets first pick of a free cell
        const count = this.passengers.length;
        const first = count === 0 ? 0 : this.tick % count;
        for (let i = 0; i < count; i++) {
            const passenger = this.passengers[(first + i) % count];
            if (!passenger || this.tick < passenger.moveEnd) continue;
            if (passenger.state === "settled" || passenger.state === "gone") continue;
            this.act(passenger);
        }
    }

    /**
     * Closes the doors. `terminus` is the end of the line: the train is going nowhere,
     * so nobody still walking out is carried anywhere.
     */
    depart(terminus = false): Departure {
        const departure: Departure = { aboard: [], leftBehind: [...this.leftBehind, ...this.outside], carriedPast: [], stuck: [] };
        for (const passenger of this.passengers) {
            if (passenger.state === "gone") continue;
            if (passenger.state === "leaving") continue;
            if (passenger.state === "alighting") {
                if (passenger.aboard && !terminus) departure.carriedPast.push(passenger);
                else if (passenger.aboard) this.alighted.push(passenger);
                continue;
            }
            if (!passenger.aboard) {
                departure.leftBehind.push(passenger);
                continue;
            }
            // Anyone inside and still on their feet gets to their place once the train is moving
            passenger.state = "settled";
            if (passenger.stuck) departure.stuck.push(passenger);
            departure.aboard.push(passenger);
        }
        return departure;
    }

    private fieldTo(spot: number): Uint16Array {
        let field = this.spotFields.get(spot);
        if (!field) {
            const target = this.layout.spots[spot];
            field = distanceField(this.layout, target ? [target.cell] : []);
            this.spotFields.set(spot, field);
        }
        return field;
    }

    /**
     * Someone is in their place, turned the way it faces. Standing room faces no way, so there they stay as they came.
     * In a piece that holds several they lie down in their berth and give the cell up.
     */
    private settle(passenger: Passenger): void {
        passenger.state = "settled";
        if (this.layout.furniture[passenger.cell]) passenger.heading = this.layout.facing[passenger.cell] ?? passenger.heading;
        const spot = this.layout.spots[passenger.spot];
        if (!spot?.shared) return;
        passenger.berth = spot.berth;
        if (this.occupant[passenger.cell] === passenger) this.occupant[passenger.cell] = null;
    }

    /** Someone lying in a berth gets to their feet in its cell, once nobody else is standing in it. Takes as long as stepping into it. */
    private rise(passenger: Passenger): void {
        if (this.occupant[passenger.cell]) {
            passenger.blockedTicks++;
            return;
        }
        this.occupant[passenger.cell] = passenger;
        passenger.berth = -1;
        passenger.fromCell = passenger.cell;
        passenger.moveStart = this.tick;
        passenger.moveEnd = this.tick + this.stepTime(passenger, passenger.cell, 1);
        passenger.blockedTicks = 0;
    }

    /** Puts someone on the platform, turned to the train, and has them pick a place on it. */
    private enter(passenger: Passenger, cell: number): void {
        passenger.cell = cell;
        passenger.fromCell = cell;
        passenger.moveStart = this.tick;
        passenger.moveEnd = this.tick;
        passenger.heading = this.layout.platform?.side === "right" ? "left" : "right";
        this.occupant[cell] = passenger;
        this.passengers.push(passenger);
        if (!this.claim(passenger)) {
            passenger.state = "leaving";
            this.leftBehind.push(passenger);
            this.full = true;
        }
    }

    /** Takes the free place that is best for this passenger: near, but a better seat is worth a walk. */
    private claim(passenger: Passenger): boolean {
        let best = -1;
        let bestScore = Infinity;
        this.layout.spots.forEach((spot, index) => {
            if (this.spotOwner[index]) return;
            const distance = this.fieldTo(index)[passenger.cell] ?? UNREACHABLE;
            if (distance === UNREACHABLE) return;
            const score = distance - spot.comfort * COMFORT_PULL;
            if (score >= bestScore) return;
            best = index;
            bestScore = score;
        });
        const spot = this.layout.spots[best];
        if (!spot) return false;

        this.spotOwner[best] = passenger;
        passenger.spot = best;
        passenger.state = "boarding";
        passenger.comfort = spot.comfort + (this.layout.carComfort[spot.carIndex] ?? 0);
        passenger.drowsy = spot.drowsy;
        const trip = passenger.wanted + spot.extraStops;
        passenger.stops = Math.min(passenger.furthest, trip);
        // Nobody stands through the night, so without something to sit in the trip ends where the line does
        passenger.stopsLeft = spot.kind === "seat" ? trip : passenger.stops;
        return true;
    }

    private letCrowdIn(): void {
        if (this.full) {
            // Turned away at the entrance: left behind all the same, without first filing across the platform and back
            this.leftBehind.push(...this.outside);
            this.outside.length = 0;
            return;
        }
        for (let i = 0; i < SPAWNS_PER_TICK && this.outside.length > 0; i++) {
            const free = this.layout.exits.filter(cell => !this.occupant[cell] && this.keptClear[cell] === -1);
            if (free.length === 0) return;
            const cell = free[Math.floor(this.rng() * free.length)];
            const passenger = this.outside.pop();
            if (cell === undefined || !passenger) return;
            this.enter(passenger, cell);
        }
    }

    private act(passenger: Passenger): void {
        if (passenger.berth !== -1) {
            this.rise(passenger);
            return;
        }
        let field: Uint16Array;
        if (passenger.state === "boarding") {
            const spot = this.layout.spots[passenger.spot];
            if (spot?.cell === passenger.cell) {
                this.settle(passenger);
                return;
            }
            field = this.fieldTo(passenger.spot);
        }
        else {
            if (this.isExit[passenger.cell]) {
                this.occupant[passenger.cell] = null;
                passenger.state = "gone";
                return;
            }
            field = this.exitField;
        }

        const here = field[passenger.cell] ?? UNREACHABLE;
        let free = -1;
        let freeCost = Infinity;
        let taken = -1;
        let takenCost = Infinity;
        for (const other of this.layout.adjacent[passenger.cell] ?? []) {
            const distance = field[other] ?? UNREACHABLE;
            if (distance >= here) continue;
            // The field says how far it is from the next cell on, so what the step into that cell costs is added to it
            const cost = distance + (this.layout.enterCost[other] ?? FLOOR_COST);
            if (this.occupant[other]) {
                if (cost < takenCost) {
                    taken = other;
                    takenCost = cost;
                }
            }
            else if (cost < freeCost && this.mayEnter(passenger, other)) {
                free = other;
                freeCost = cost;
            }
        }

        if (free !== -1) this.move(passenger, free, 1);
        else if (taken !== -1 && this.trySwap(passenger, taken)) return;
        else passenger.blockedTicks++;
    }

    /** Where there are waiting marks, people boarding hold back from a door, and from the way out of it across the platform, while people are about to come out. */
    private mayEnter(passenger: Passenger, cell: number): boolean {
        if (passenger.state !== "boarding" || passenger.aboard) return true;
        const door = this.keptClear[cell] ?? -1;
        if (door === -1) return true;
        if (passenger.blockedTicks > COURTESY_PATIENCE) return true;
        const car = this.layout.carOf[door];
        const row = cellY(door);
        return !this.passengers.some(other =>
            other.state === "alighting" && other.aboard
            && this.layout.carOf[other.cell] === car
            && Math.abs(cellY(other.cell) - row) <= DOOR_COURTESY_ROWS);
    }

    private stepTime(passenger: Passenger, cell: number, scale: number): number {
        const slow = this.layout.stepScale[cell] ?? 1;
        const lighting = this.layout.carSpeed[this.layout.carOf[cell] ?? -1] ?? 1;
        const sleepy = passenger.state === "alighting" ? passenger.drowsy : 1;
        return Math.max(1, Math.round(passenger.stepTicks * slow * scale * sleepy * this.slowdown / lighting));
    }

    private move(passenger: Passenger, cell: number, scale: number): void {
        const wasOnPlatform = this.layout.tiles[passenger.cell] === "platform";
        const isOnPlatform = this.layout.tiles[cell] === "platform";
        if (this.occupant[passenger.cell] === passenger) this.occupant[passenger.cell] = null;
        this.occupant[cell] = passenger;
        passenger.heading = headingOf(passenger.cell, cell) ?? passenger.heading;
        passenger.fromCell = passenger.cell;
        passenger.cell = cell;
        passenger.moveStart = this.tick;
        passenger.moveEnd = this.tick + this.stepTime(passenger, cell, scale);
        passenger.blockedTicks = 0;

        if (wasOnPlatform && !isOnPlatform) {
            passenger.aboard = true;
            this.boarded.push(passenger);
        }
        else if (!wasOnPlatform && isOnPlatform) {
            passenger.aboard = false;
            this.alighted.push(passenger);
        }
    }

    /**
     * Two people change places, which takes a while. It happens when the one in the way is sitting or
     * standing in their place, when they would rather be where the other is, or as a last resort to undo a knot.
     */
    private trySwap(passenger: Passenger, cell: number): boolean {
        const other = this.occupant[cell];
        if (!other || this.tick < other.moveEnd) return false;

        const resting = other.state === "settled";
        let headOn = false;
        if (other.state === "boarding" || other.state === "alighting" || other.state === "leaving") {
            const field = other.state === "boarding" ? this.fieldTo(other.spot) : this.exitField;
            headOn = (field[passenger.cell] ?? UNREACHABLE) < (field[other.cell] ?? UNREACHABLE);
        }
        const knot = passenger.blockedTicks > SHOVE_PATIENCE && other.blockedTicks > SHOVE_PATIENCE;
        if (!resting && !headOn && !(knot && this.rng() < SHOVE_CHANCE)) return false;
        // Nobody is shoved off the train or onto it
        if (!headOn && (this.layout.tiles[cell] === "platform") !== (this.layout.tiles[passenger.cell] === "platform")) return false;

        const from = passenger.cell;
        this.occupant[from] = null;
        this.occupant[cell] = null;
        const inDoorway = this.doorway[from] !== -1 || this.doorway[cell] !== -1;
        const scale = inDoorway ? DOORWAY_SWAP_STEP : SWAP_STEP;
        this.move(passenger, cell, scale);
        this.move(other, from, scale);
        // Whoever was in their place walks back to it once the way is clear
        if (resting) other.state = "boarding";
        return true;
    }
}
