import { describe, expect, it } from "vitest";
import type { CarKind, FurnitureKind } from "../catalogue";
import { CARS, FURNITURE } from "../catalogue";
import { makeRng, pick, randInt, shuffle } from "../rng";
import type { Car, Facing, Train } from "../train";
import { CENTRE, FACINGS, STEP, TRAIN_WIDTH, canBuild, makeCar, starterTrain } from "../train";
import type { Layout, Platform } from "./layout";
import { FLOOR_COST, TRAIN_X, WALKWAY_COST, buildLayout, cellOf, cellX, cellY } from "./layout";
import type { Passenger } from "./station-sim";
import { BASE_STEP_TICKS, StationSim, TICKS_PER_SECOND, headingOf, makePassenger } from "./station-sim";

/** Five minutes at the platform. Anything still moving then is never going to finish. */
const TICK_CAP = 300 * TICKS_PER_SECOND;
const LONG: Platform = { side: "left", length: 60 };

/** A car with its aisle clear and every other cell it can have filled with the same thing. */
const fullCar = (id: number, kind: CarKind, item: FurnitureKind = "seat"): Car => {
    const car = makeCar(id, kind);
    for (let y = 0; y < CARS[kind].length; y++) {
        if (CARS[kind].doorRows.includes(y)) continue;
        for (let x = 0; x < TRAIN_WIDTH; x++) {
            if (x !== CENTRE && canBuild(kind, x, y)) car.cells[y * TRAIN_WIDTH + x] = item;
        }
    }
    return car;
};

/** A car with poles down both sides of the aisle, so people stand where others have to walk. */
const poleCar = (id: number): Car => {
    const car = fullCar(id, "basic");
    for (const y of [1, 4, 7, 10]) {
        car.cells[y * TRAIN_WIDTH + 1] = "pole";
        car.cells[y * TRAIN_WIDTH + 3] = "pole";
    }
    return car;
};

/** A car with every cell of its aisle that can have one laid with walkway. */
const withWalkway = (car: Car): Car => {
    for (let y = 0; y < CARS[car.kind].length; y++) {
        if (canBuild(car.kind, CENTRE, y)) car.cells[y * TRAIN_WIDTH + CENTRE] = "walkway";
    }
    return car;
};

/** Benches along the walls and three cells of aisle between them. */
const benchCar = (id: number): Car => {
    const car = fullCar(id, "basic");
    car.cells.forEach((_, cell) => {
        if (cell % TRAIN_WIDTH !== 0 && cell % TRAIN_WIDTH !== TRAIN_WIDTH - 1) car.cells[cell] = null;
    });
    return car;
};

const crowdOf = (size: number, seed = 1, firstId = 1000): Passenger[] => {
    const rng = makeRng(seed);
    return Array.from({ length: size }, (_, i) => makePassenger(firstId + i, 2, 10, randInt(rng, BASE_STEP_TICKS - 1, BASE_STEP_TICKS + 1)));
};

/** Passengers already in the first places of the train that pass the filter, wanting off after `stopsLeft` stops. */
const riders = (layout: Layout, count: number, stopsLeft: number, inPlace: (carIndex: number) => boolean = () => true): Passenger[] => {
    const people: Passenger[] = [];
    layout.spots.forEach((spot, index) => {
        if (people.length === count || !inPlace(spot.carIndex)) return;
        const passenger = makePassenger(index + 1, 1, 10, BASE_STEP_TICKS);
        passenger.spot = index;
        passenger.stopsLeft = stopsLeft;
        people.push(passenger);
    });
    return people;
};

/** Everything wrong with where people are. A plain list, because an `expect` per person per tick takes half a minute. */
const faultsIn = (sim: StationSim): string[] => {
    const faults: string[] = [];
    const taken = new Set<number>();
    const owned = new Set<number>();
    for (const passenger of sim.passengers) {
        if (passenger.state === "gone") continue;
        const fault = (what: string): number => faults.push(`tick ${sim.tick}: passenger ${passenger.id} ${what}`);
        // Someone lying in a berth takes up no cell. Everyone on their feet has one to themselves
        if (passenger.berth === -1) {
            if (taken.has(passenger.cell)) fault("shares a cell");
            taken.add(passenger.cell);
        }
        else if (sim.layout.spots[passenger.spot]?.cell !== passenger.cell && passenger.spot !== -1) fault("lies in a berth that is not theirs");

        const tile = sim.layout.tiles[passenger.cell];
        const item = sim.layout.furniture[passenger.cell];
        if (tile === undefined || tile === "void" || tile === "loco") fault("is outside");
        if (item && FURNITURE[item].blocks) fault("is inside furniture");
        if (passenger.aboard !== (tile !== "platform")) fault("is on the wrong side of the door");

        if (passenger.spot === -1) continue;
        if (owned.has(passenger.spot)) fault("shares a place");
        owned.add(passenger.spot);
    }
    return faults;
};

const runToRest = (sim: StationSim, check = false, cap = TICK_CAP): void => {
    const faults: string[] = check ? faultsIn(sim) : [];
    while (!sim.settledDown && sim.tick < cap && faults.length === 0) {
        sim.step();
        if (check) faults.push(...faultsIn(sim));
    }
    expect(faults).toEqual([]);
    expect(sim.settledDown, "settled down within the cap").toBe(true);
};

describe("boarding", () => {
    it("seats a whole crowd, each in their own place, in a sensible time", () => {
        const sim = new StationSim(buildLayout(starterTrain(), LONG), [], crowdOf(14), makeRng(1));
        expect(sim.settledDown).toBe(false);
        runToRest(sim);
        expect(sim.tick).toBeLessThan(60 * TICKS_PER_SECOND);
        expect(sim.boarded).toHaveLength(14);
        expect(sim.passengers.every(p => p.state === "settled" && p.aboard)).toBe(true);
        expect(new Set(sim.passengers.map(p => p.spot)).size).toBe(14);
        for (const passenger of sim.passengers) expect(sim.layout.spots[passenger.spot]?.cell).toBe(passenger.cell);

        const departure = sim.depart();
        expect(departure.aboard).toHaveLength(14);
        expect(departure.leftBehind).toEqual([]);
        expect(departure.carriedPast).toEqual([]);
        expect(departure.stuck).toEqual([]);
    });

    it("leaves behind whoever there is no place for", () => {
        const sim = new StationSim(buildLayout(starterTrain(), LONG), [], crowdOf(30), makeRng(2));
        runToRest(sim);
        const departure = sim.depart();
        expect(departure.aboard).toHaveLength(16);
        expect(departure.leftBehind).toHaveLength(14);
        const everyone = [...departure.aboard, ...departure.leftBehind].map(p => p.id);
        expect(new Set(everyone).size).toBe(30);
    });

    it("turns the rest of a huge crowd away at the entrance once the train is full, so the stop still settles", () => {
        const layout = buildLayout(starterTrain(), LONG);
        const sim = new StationSim(layout, [], crowdOf(2000), makeRng(1));
        runToRest(sim, true);
        // No longer than it takes the ones with a place to walk to it
        expect(sim.tick).toBeLessThan(600);
        const { aboard, leftBehind } = sim.depart();
        expect(aboard).toHaveLength(layout.spots.length);
        expect(leftBehind).toHaveLength(2000 - layout.spots.length);
        expect(sim.counts.noRoom).toBe(2000 - layout.spots.length);
    });

    it("leaves the whole crowd behind when the doors close at once", () => {
        const sim = new StationSim(buildLayout(starterTrain(), { side: "left", length: 21 }), [], crowdOf(60), makeRng(2));
        const departure = sim.depart();
        expect(departure.aboard).toEqual([]);
        expect(new Set(departure.leftBehind.map(p => p.id)).size).toBe(60);
    });

    it("leaves everyone behind when no door reaches the platform", () => {
        const sim = new StationSim(buildLayout(starterTrain(), { side: "left", length: 9 }), [], crowdOf(8), makeRng(3));
        runToRest(sim);
        expect(sim.boarded).toEqual([]);
        expect(sim.depart().leftBehind).toHaveLength(8);
    });

    it("prefers a comfortable place to one a little nearer", () => {
        const car = makeCar(1, "basic");
        car.cells[2 * TRAIN_WIDTH + 2] = "seat";
        car.cells[5 * TRAIN_WIDTH + 2] = "comfy";
        const sim = new StationSim(buildLayout({ locos: ["basic"], cars: [car] }, { side: "left", length: 12 }), [], crowdOf(1), makeRng(1));
        runToRest(sim);
        expect(sim.layout.spots[sim.passengers[0]?.spot ?? -1]?.furniture).toBe("comfy");
    });

    it("walks nine cells further for a comfy seat, which is worth ten, but not thirteen", () => {
        /** What someone picks with a seat right inside the only open door, and a comfy one that many cells further in. */
        const pickedWith = (further: number): FurnitureKind | null | undefined => {
            const cars = [makeCar(1, "basic"), makeCar(2, "basic")];
            // The seat is one step from the door in row 2. The second car starts thirteen rows after the first
            const row = further + 1;
            const [near, far] = [cars[0], cars[row < CARS.basic.length ? 0 : 1]];
            if (!near || !far) throw new Error("The train has no cars");
            near.cells[2 * TRAIN_WIDTH + 1] = "seat";
            far.cells[row % (CARS.basic.length + 1) * TRAIN_WIDTH + CENTRE] = "comfy";
            const sim = new StationSim(buildLayout({ locos: ["basic"], cars }, { side: "left", length: 12 }), [], crowdOf(1), makeRng(1));
            return sim.layout.spots[sim.passengers[0]?.spot ?? -1]?.furniture;
        };
        expect(pickedWith(9)).toBe("comfy");
        expect(pickedWith(13)).toBe("seat");
    });

    it("lets a passenger past someone sitting in the way, who then sits down again", () => {
        const layout = buildLayout(starterTrain(), LONG);
        // Every seat is taken but one by the window, with neighbours all round it
        const sitting = riders(layout, 16, 1).filter(p => p.spot !== 4);
        const sim = new StationSim(layout, sitting, crowdOf(1), makeRng(4));
        const spots = new Map(sitting.map(p => [p.id, p.spot]));
        runToRest(sim, true);
        expect(sim.depart().aboard).toHaveLength(16);
        for (const passenger of sitting) {
            expect(passenger.spot).toBe(spots.get(passenger.id));
            expect(passenger.cell).toBe(layout.spots[passenger.spot]?.cell);
        }
    });
});

describe("a bunk for two", () => {
    /** A car with one bunk against the wall and nothing else. */
    const oneBunk = (): Layout => {
        const car = makeCar(1, "basic");
        car.cells[5 * TRAIN_WIDTH] = "bunk";
        return buildLayout({ locos: ["basic"], cars: [car] }, LONG);
    };

    it("takes two people in the one cell and has no room for a third", () => {
        const layout = oneBunk();
        const sim = new StationSim(layout, [], crowdOf(3), makeRng(1));
        runToRest(sim, true);
        const { aboard, leftBehind } = sim.depart();
        expect(aboard).toHaveLength(2);
        expect(leftBehind).toHaveLength(1);
        expect(new Set(aboard.map(p => p.cell)).size).toBe(1);
        expect(aboard.map(p => p.berth).sort()).toEqual([0, 1]);
    });

    it("lets both out again, one at a time through its cell", () => {
        const layout = oneBunk();
        const sleepers = riders(layout, 2, 0);
        const sim = new StationSim(layout, sleepers, [], makeRng(1));
        expect(sleepers.map(p => p.berth).sort()).toEqual([0, 1]);
        runToRest(sim, true);
        expect(sim.alighted).toHaveLength(2);
        expect(sleepers.every(p => p.berth === -1)).toBe(true);
    });

    it("takes a slow step to get up out of, as it does to climb into", () => {
        /** Ticks until whoever rode in the one place of a car is off the train. */
        const ticksOut = (item: FurnitureKind): number => {
            const car = makeCar(1, "basic");
            car.cells[5 * TRAIN_WIDTH] = item;
            const layout = buildLayout({ locos: ["basic"], cars: [car] }, LONG);
            const [rider] = riders(layout, 1, 0);
            if (!rider) throw new Error("There is no place to ride in");
            rider.drowsy = 1;
            const sim = new StationSim(layout, [rider], [], makeRng(1));
            while (rider.aboard && sim.tick < TICK_CAP) sim.step();
            return sim.tick;
        };
        expect(ticksOut("bunk") - ticksOut("seat")).toBe(FURNITURE.bunk.slow * BASE_STEP_TICKS);
    });

    it("leaves its cell free to walk through while two people lie in it", () => {
        // A seat in the corner that can only be reached across the bunk beside it
        const car = makeCar(1, "basic");
        const put = (x: number, y: number, kind: FurnitureKind, facing: Facing = "forward"): void => {
            car.cells[y * TRAIN_WIDTH + x] = kind;
            car.facing[y * TRAIN_WIDTH + x] = facing;
        };
        put(0, 5, "seat", "right");
        put(0, 4, "plant");
        put(0, 6, "plant");
        put(1, 5, "bunk", "right");
        const layout = buildLayout({ locos: ["basic"], cars: [car] }, LONG);
        expect(layout.spots).toHaveLength(3);
        const sleepers = riders(layout, 3, 1).filter(p => layout.spots[p.spot]?.furniture === "bunk");
        expect(sleepers).toHaveLength(2);
        const sim = new StationSim(layout, sleepers, crowdOf(1), makeRng(1));
        runToRest(sim, true);
        const { aboard } = sim.depart();
        expect(aboard).toHaveLength(3);
        expect(aboard.filter(p => layout.spots[p.spot]?.furniture === "seat")).toHaveLength(1);
    });
});

describe("a trip in a bunk", () => {
    const EXTRA = FURNITURE.bunk.extraStops;

    /** One passenger who came for two stops, once they have a place in a car full of `item`. */
    const boardOne = (item: FurnitureKind, furthest: number): Passenger => {
        const passenger = makePassenger(1, 2, 10, BASE_STEP_TICKS, furthest);
        const sim = new StationSim(buildLayout({ locos: ["basic"], cars: [fullCar(1, "basic", item)] }, LONG), [], [passenger], makeRng(1));
        runToRest(sim);
        expect(passenger.aboard).toBe(true);
        return passenger;
    };

    it("is longer than the passenger came for, and a trip in a seat is not", () => {
        expect(EXTRA).toBe(2);
        expect(boardOne("bunk", 9)).toMatchObject({ wanted: 2, stops: 2 + EXTRA, stopsLeft: 2 + EXTRA });
        for (const item of ["seat", "comfy"] as const) expect(boardOne(item, 9)).toMatchObject({ wanted: 2, stops: 2, stopsLeft: 2 });
    });

    it("is paid for as far as the line goes, and leaves the rest for the next day", () => {
        expect(boardOne("bunk", 3)).toMatchObject({ stops: 3, stopsLeft: 2 + EXTRA });
        expect(boardOne("bunk", 2)).toMatchObject({ stops: 2, stopsLeft: 2 + EXTRA });
    });

    it("is not disturbed when the car fills up: nobody lying in a berth has to get up to let someone past", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [fullCar(1, "basic", "bunk")] }, LONG);
        const crowd = (size: number, firstId: number): Passenger[] =>
            Array.from({ length: size }, (_, i) => makePassenger(firstId + i, 2, 10, BASE_STEP_TICKS, 9));
        /** Runs a stop to its end and counts how often someone already in their place got up again. */
        const gotUp = (sim: StationSim): number => {
            let times = 0;
            while (!sim.settledDown && sim.tick < TICK_CAP) {
                const inPlace = sim.passengers.filter(p => p.state === "settled");
                sim.step();
                times += inPlace.filter(p => p.state === "boarding").length;
            }
            return times;
        };
        const first = new StationSim(layout, [], crowd(20, 1), makeRng(1));
        runToRest(first);
        const { aboard } = first.depart();
        expect(aboard).toHaveLength(20);
        for (const passenger of aboard) expect(passenger).toMatchObject({ stops: 2 + EXTRA, stopsLeft: 2 + EXTRA });

        // At the next stop the car fills up, and the others step through the bunks of those already lying down
        for (const passenger of aboard) passenger.stopsLeft--;
        const second = new StationSim(layout, aboard, crowd(layout.spots.length - 20, 100), makeRng(2));
        expect(gotUp(second)).toBe(0);
        expect(second.depart().aboard).toHaveLength(layout.spots.length);
        for (const passenger of aboard) expect(passenger).toMatchObject({ stops: 2 + EXTRA, stopsLeft: 1 + EXTRA });
    });
});

describe("alighting", () => {
    it("walks everyone at their stop out of the station and keeps the rest", () => {
        const layout = buildLayout(starterTrain(), LONG);
        const people = riders(layout, 16, 0);
        for (const passenger of people.slice(0, 6)) passenger.stopsLeft = 1;
        const sim = new StationSim(layout, people, [], makeRng(1));
        runToRest(sim, true);
        // Settling down only waits for them to be off the train
        for (let i = 0; i < 200; i++) sim.step();
        expect(people.slice(6).every(p => p.state === "gone")).toBe(true);
        expect(sim.alighted).toHaveLength(10);
        expect(sim.depart().aboard.map(p => p.id).sort((a, b) => a - b)).toEqual(people.slice(0, 6).map(p => p.id));
    });

    it("carries past those still getting off when the doors close, except at the end of the line", () => {
        const departAfter = (ticks: number, terminus: boolean): { sim: StationSim; carried: number } => {
            const layout = buildLayout(starterTrain(), LONG);
            const sim = new StationSim(layout, riders(layout, 16, 0), [], makeRng(1));
            for (let i = 0; i < ticks; i++) sim.step();
            const departure = sim.depart(terminus);
            expect(departure.aboard).toEqual([]);
            return { sim, carried: departure.carriedPast.length };
        };
        const midway = departAfter(40, false);
        expect(midway.carried).toBeGreaterThan(0);
        expect(midway.sim.alighted.length).toBeGreaterThan(0);
        expect(midway.carried + midway.sim.alighted.length).toBe(16);

        const terminus = departAfter(40, true);
        expect(terminus.carried).toBe(0);
        expect(new Set(terminus.sim.alighted.map(p => p.id)).size).toBe(16);
    });

    it("reports a passenger as stuck when the only door is past the platform", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [fullCar(1, "cargo")] }, { side: "left", length: 15 });
        const [passenger] = riders(layout, 1, 0);
        if (!passenger) throw new Error("The cargo car has no places");
        const sim = new StationSim(layout, [passenger], [], makeRng(1));
        expect(sim.settledDown).toBe(true);
        for (let i = 0; i < 50; i++) sim.step();
        expect(passenger.stuck).toBe(true);
        expect(sim.counts.stuck).toBe(1);
        const departure = sim.depart();
        expect(departure.stuck).toEqual([passenger]);
        expect(departure.aboard).toEqual([passenger]);
        expect(departure.carriedPast).toEqual([]);
    });

    it("lets people in a car past the platform out through the car in front", () => {
        const train: Train = { locos: ["basic"], cars: [fullCar(1, "basic"), fullCar(2, "basic")] };
        const layout = buildLayout(train, { side: "right", length: 21 });
        const people = riders(layout, 12, 0, carIndex => carIndex === 1);
        expect(people).toHaveLength(12);
        const sim = new StationSim(layout, people, [], makeRng(1));
        runToRest(sim, true);
        expect(sim.alighted).toHaveLength(12);
        expect(sim.depart().stuck).toEqual([]);
    });

    it("goes round a seat on the way out when that is cheaper than climbing over it, and over it when there is no way round", () => {
        /** Whether someone by the wall, with a seat between them and the door, climbs over that seat on the way out. */
        const climbs = (aisle: FurnitureKind | null): boolean => {
            const car = makeCar(1, "basic");
            const put = (x: number, y: number, kind: FurnitureKind | null, facing: Facing = "forward"): void => {
                car.cells[y * TRAIN_WIDTH + x] = kind;
                car.facing[y * TRAIN_WIDTH + x] = facing;
            };
            put(0, 6, "seat");
            put(1, 6, "plant");
            // In the straight line to the front door, with its back to the wall so it can be climbed over from behind
            put(0, 4, "seat", "right");
            put(1, 5, aisle);
            // Reaches only the front door, in row 2
            const layout = buildLayout({ locos: ["basic"], cars: [car] }, { side: "left", length: 12 });
            const rider = riders(layout, 2, 0).find(p => layout.spots[p.spot]?.cell === cellOf(TRAIN_X, 9 + 6));
            if (!rider) throw new Error("There is nobody in the seat by the wall");
            const sim = new StationSim(layout, [rider], [], makeRng(1));
            let climbed = false;
            while (rider.aboard && sim.tick < TICK_CAP) {
                sim.step();
                if (rider.cell === cellOf(TRAIN_X, 9 + 4)) climbed = true;
            }
            expect(rider.aboard).toBe(false);
            return climbed;
        };
        expect(climbs(null)).toBe(false);
        expect(climbs("plant")).toBe(true);
    });

    it("takes as many times longer to climb across a table as the catalogue says", () => {
        /** Ticks until someone boxed in by flower pots is off the train, when the one way out is over `inTheWay`. */
        const ticksOut = (inTheWay: FurnitureKind | null): number => {
            const car = makeCar(1, "basic");
            const put = (x: number, y: number, kind: FurnitureKind | null): void => {
                car.cells[y * TRAIN_WIDTH + x] = kind;
            };
            put(0, 5, "seat");
            car.facing[5 * TRAIN_WIDTH] = "right";
            put(0, 4, "plant");
            put(0, 6, "plant");
            put(1, 5, inTheWay);
            const layout = buildLayout({ locos: ["basic"], cars: [car] }, LONG);
            const [rider] = riders(layout, 1, 0);
            if (!rider) throw new Error("There is no seat to ride in");
            const sim = new StationSim(layout, [rider], [], makeRng(1));
            while (rider.aboard && sim.tick < TICK_CAP) sim.step();
            return sim.tick;
        };
        expect(ticksOut("table") - ticksOut(null)).toBe((FURNITURE.table.slow - 1) * BASE_STEP_TICKS);
        // A walkway is preferred, not faster
        expect(ticksOut("walkway")).toBe(ticksOut(null));
    });

    it("takes a longer way over a walkway for as long as the costs say it is worth it, and no longer", () => {
        /** Whether someone `rows` of open floor behind the door's row, by the wall, walks out over the lane beside it. */
        const takesLane = (rows: number, lane: FurnitureKind | null): boolean => {
            const car = makeCar(1, "basic");
            const seatRow = 3 + rows;
            car.cells[seatRow * TRAIN_WIDTH] = "seat";
            for (let y = 2; y <= seatRow; y++) car.cells[y * TRAIN_WIDTH + 1] = lane;
            // Reaches only the front door, in row 2
            const layout = buildLayout({ locos: ["basic"], cars: [car] }, { side: "left", length: 12 });
            const [rider] = riders(layout, 1, 0);
            if (!rider) throw new Error("There is no seat to ride in");
            const sim = new StationSim(layout, [rider], [], makeRng(1));
            let inLane = false;
            while (rider.aboard && sim.tick < TICK_CAP) {
                sim.step();
                if (cellX(rider.cell) === TRAIN_X + 1) inLane = true;
            }
            expect(rider.aboard).toBe(false);
            return inLane;
        };
        const answers = [1, 2, 3, 4, 5].flatMap(rows => {
            // The lane is two steps longer: one across into it, and one along the door's own row before turning out
            const [straight, round] = [rows * FLOOR_COST, (rows + 2) * WALKWAY_COST];
            expect(takesLane(rows, null)).toBe(false);
            // At the same price either way will do
            if (straight === round) return [];
            expect(takesLane(rows, "walkway"), rows + " rows").toBe(round < straight);
            return [round < straight];
        });
        // Both answers have to have come up for this to say anything
        expect(new Set(answers).size).toBe(2);
    });

    it("gets sleepers out of their bunks more slowly than people out of seats", () => {
        const ticksFor = (item: FurnitureKind): number => {
            const layout = buildLayout({ locos: ["basic"], cars: [fullCar(1, "basic", item)] }, LONG);
            const people = riders(layout, 12, 0);
            for (const passenger of people) passenger.drowsy = FURNITURE[item].drowsy;
            const sim = new StationSim(layout, people, [], makeRng(1));
            runToRest(sim);
            return sim.tick;
        };
        expect(ticksFor("bunk")).toBeGreaterThan(ticksFor("seat"));
    });
});

describe("which way people are turned", () => {
    /** The starter train with its seats turned all four ways, a row to each. */
    const turnedSeats = (): Train => {
        const train = starterTrain();
        FACINGS.forEach((facing, row) => train.cars[0]?.facing.fill(facing, (3 + row) * TRAIN_WIDTH, (4 + row) * TRAIN_WIDTH));
        return train;
    };

    it("names each step by the way it goes, relative to the train", () => {
        const from = cellOf(5, 5);
        expect(headingOf(from, cellOf(6, 5))).toBe("right");
        expect(headingOf(from, cellOf(4, 5))).toBe("left");
        expect(headingOf(from, cellOf(5, 4))).toBe("forward");
        expect(headingOf(from, cellOf(5, 6))).toBe("backward");
        expect(headingOf(from, from)).toBeNull();
    });

    it("turns everyone along each step they take, changing places included", () => {
        const layout = buildLayout(turnedSeats(), LONG);
        const sim = new StationSim(layout, riders(layout, 16, 0), crowdOf(30), makeRng(1));
        const wrong: string[] = [];
        const seen = new Set<string>();
        while (!sim.settledDown && sim.tick < TICK_CAP) {
            const before = new Map(sim.passengers.map(p => [p, p.cell]));
            sim.step();
            for (const passenger of sim.passengers) {
                const was = before.get(passenger);
                if (was === undefined || was === passenger.cell) continue;
                const [x, y] = STEP[passenger.heading];
                seen.add(passenger.heading);
                if (cellX(was) + x !== cellX(passenger.cell) || cellY(was) + y !== cellY(passenger.cell)) wrong.push(`tick ${sim.tick}: passenger ${passenger.id}`);
            }
        }
        expect(wrong).toEqual([]);
        expect(seen.size).toBe(FACINGS.length);
    });

    it("turns people the way their seat faces once they are in it", () => {
        const sim = new StationSim(buildLayout(turnedSeats(), LONG), [], crowdOf(16), makeRng(1));
        runToRest(sim);
        // Some of these seats have their backs to the only way in, so not everyone finds a place
        const seated = sim.passengers.filter(p => p.state === "settled");
        expect(seated.length).toBeGreaterThan(8);
        expect(seated.map(p => p.heading)).toEqual(seated.map(p => sim.layout.facing[p.cell]));
        expect(new Set(seated.map(p => p.heading)).size).toBe(FACINGS.length);
    });

    it("keeps people seated as their seat faces at the next stop, and those standing as they stood", () => {
        const car = makeCar(1, "basic");
        car.cells[5 * TRAIN_WIDTH] = "seat";
        car.facing[5 * TRAIN_WIDTH] = "right";
        car.cells[7 * TRAIN_WIDTH + 4] = "pole";
        const layout = buildLayout({ locos: ["basic"], cars: [car] }, LONG);
        const people = riders(layout, layout.spots.length, 1);
        for (const passenger of people) passenger.heading = "backward";
        const sim = new StationSim(layout, people, [], makeRng(1));
        for (const passenger of sim.passengers) {
            expect(passenger.heading).toBe(layout.spots[passenger.spot]?.kind === "seat" ? "right" : "backward");
        }
        expect(new Set(people.map(p => p.heading)).size).toBe(2);
    });

    it("has people waiting on the platform look at the train", () => {
        for (const side of ["left", "right"] as const) {
            const sim = new StationSim(buildLayout(starterTrain(), { side, length: 30 }), [], crowdOf(10), makeRng(1));
            expect(sim.passengers.length).toBeGreaterThan(0);
            expect(new Set(sim.passengers.map(p => p.heading))).toEqual(new Set([side === "left" ? "right" : "left"]));
        }
    });
});

describe("a busy station", () => {
    const TRAINS: [name: string, train: Train][] = [
        ["the starter train", starterTrain()],
        ["two full cars", { locos: ["basic"], cars: [fullCar(1, "basic"), fullCar(2, "subway")] }],
        ["cars full of poles", { locos: ["basic"], cars: [poleCar(1), poleCar(2)] }],
        ["cars with a walkway down the aisle", { locos: ["basic"], cars: [withWalkway(fullCar(1, "basic")), withWalkway(benchCar(2))] }],
        ["a mixed train", { locos: ["basic", "cargo"], cars: [fullCar(1, "subway", "bunk"), fullCar(2, "cargo")] }],
        ["a long train", { locos: ["basic"], cars: [fullCar(1, "basic"), fullCar(2, "subway"), poleCar(3), fullCar(4, "basic")] }],
    ];
    const FUZZ = TRAINS.flatMap(([name, train]) => [true, false].map((marked): [string, string, Train, boolean] =>
        [name, marked ? "with" : "without", train, marked]));

    it.each(FUZZ)("never puts two people in one cell or anyone inside a wall, and always settles, on %s %s waiting marks", (_name, _with, train, marked) => {
        for (const [seed, crowd] of [[1, 60], [2, 60], [3, 160]] as const) {
            // The short platforms force everyone through the first car, the shortest of them through one door
            for (const length of [12, 21, 60]) {
                const layout = buildLayout(train, { side: seed % 2 === 0 ? "left" : "right", length }, marked);
                const aboard = riders(layout, Math.floor(layout.spots.length * 0.8), 0);
                aboard.forEach((passenger, i) => {
                    passenger.stopsLeft = i % 3 === 0 ? 1 : 0;
                });
                const sim = new StationSim(layout, aboard, crowdOf(crowd, seed), makeRng(seed), 1, marked);
                // A long train emptying through one door is only slow, so it gets twice as long
                runToRest(sim, true, 2 * TICK_CAP);
                expect(new Set(sim.boarded).size).toBe(sim.boarded.length);
                expect(new Set(sim.alighted).size).toBe(sim.alighted.length);
                const { aboard: left, leftBehind } = sim.depart();
                expect(left.length + leftBehind.length + sim.alighted.length).toBe(aboard.length + crowd);
            }
        }
    }, 60_000);

    it("settles in cars furnished at random, where two pairs of people could swap to and fro in step for ever", () => {
        const items = Object.keys(FURNITURE) as FurnitureKind[];
        // Out of a quarter of a million seeds tried, these are some that jammed while people shoved past each other at a fixed moment.
        // Such cars are slow going even so, with bunks and tables to climb over everywhere
        for (const seed of [3827, 7226, 31136, 95276]) {
            const rng = makeRng(seed);
            const car = makeCar(1, "cargo");
            for (let y = 0; y < CARS.cargo.length; y++) {
                for (let x = 0; x < TRAIN_WIDTH; x++) {
                    if (!canBuild("cargo", x, y) || rng() >= 0.7) continue;
                    car.cells[y * TRAIN_WIDTH + x] = pick(rng, items);
                    car.facing[y * TRAIN_WIDTH + x] = pick(rng, FACINGS);
                }
            }
            const layout = buildLayout({ locos: ["basic"], cars: [car] }, LONG);
            const withPace = (passenger: Passenger): Passenger => ({ ...passenger, stepTicks: randInt(rng, BASE_STEP_TICKS - 1, BASE_STEP_TICKS + 1) });
            const aboard = riders(layout, layout.spots.length, 0).map(withPace);
            const crowd = Array.from({ length: 60 }, (_, i) => withPace(makePassenger(1000 + i, 2, 10, BASE_STEP_TICKS)));
            runToRest(new StationSim(layout, aboard, crowd, makeRng(seed), 1, false), true, 4 * TICK_CAP);
        }
    });

    it("keeps people waiting to board out of a doorway while someone is about to come out of it", () => {
        // Nobody runs out of patience this early, so every step into a doorway has to be a polite one
        const EARLY = 40;
        const rude: string[] = [];
        let waited = 0;
        for (const seed of [1, 2, 3, 4]) {
            const layout = buildLayout(starterTrain(), { side: "left", length: 30 });
            const sim = new StationSim(layout, riders(layout, 16, 0), crowdOf(30, seed), makeRng(seed));
            /** Each open door and the platform cell in front of it, by cell. */
            const doorOf = new Map<number, number>();
            for (const door of layout.openDoors) {
                doorOf.set(door, door);
                for (const other of layout.adjacent[door] ?? []) if (layout.tiles[other] === "platform") doorOf.set(other, door);
            }
            /** Someone still inside the door's car, on their way out, within three rows of it. */
            const comingOut = (door: number): boolean => sim.passengers.some(p =>
                p.state === "alighting" && p.aboard && layout.carOf[p.cell] === layout.carOf[door]
                && Math.abs(Math.floor(p.cell / layout.width) - Math.floor(door / layout.width)) <= 3);

            while (sim.tick < EARLY) {
                const before = new Map(sim.passengers.map(p => [p, { cell: p.cell, aboard: p.aboard }]));
                const whoWasAt = new Map(sim.passengers.filter(p => p.state !== "gone").map(p => [p.cell, p]));
                const busy = new Set(layout.openDoors.filter(comingOut));
                sim.step();
                if (busy.size > 0 && sim.passengers.some(p => p.state === "boarding" && !p.aboard && p.blockedTicks > 0)) waited++;
                for (const passenger of sim.passengers) {
                    const was = before.get(passenger);
                    const door = doorOf.get(passenger.cell);
                    if (!was || was.aboard || was.cell === passenger.cell || door === undefined || passenger.state !== "boarding") continue;
                    // Changing places with someone who has just stepped out is how the two get past each other
                    if (whoWasAt.get(passenger.cell)?.cell === was.cell) continue;
                    // Still coming out after the step as well, so it was not someone getting clear in the same tick
                    if (busy.has(door) && comingOut(door)) rude.push(`seed ${seed} tick ${sim.tick}: passenger ${passenger.id} pushed into a doorway`);
                }
            }
        }
        expect(rude).toEqual([]);
        expect(waited).toBeGreaterThan(0);
    });

    const SEEDS_EACH = 40;
    /** Ticks until a stop settles, added up over many seeds. The same people in the same places with waiting marks as without. */
    const ticksOver = (train: Train, marked: boolean, stop: { aboard: number; off: number; on: number }): number => {
        let ticks = 0;
        for (let seed = 1; seed <= SEEDS_EACH; seed++) {
            const layout = buildLayout(train, { side: "left", length: 30 }, marked);
            const people = shuffle(makeRng(seed), riders(layout, layout.spots.length, 1)).slice(0, stop.aboard);
            for (const passenger of people.slice(0, stop.off)) passenger.stopsLeft = 0;
            const sim = new StationSim(layout, people, crowdOf(stop.on, seed), makeRng(seed), 1, marked);
            runToRest(sim);
            expect(sim.alighted).toHaveLength(stop.off);
            ticks += sim.tick;
        }
        return ticks;
    };
    const FULL_CAR: Train = { locos: ["basic"], cars: [fullCar(1, "basic")] };
    const TWO_FULL_CARS: Train = { locos: ["basic"], cars: [fullCar(1, "basic"), fullCar(2, "basic")] };

    it.each([
        ["the starter train", starterTrain(), { aboard: 16, off: 14, on: 24 }],
        ["a full car", FULL_CAR, { aboard: 30, off: 12, on: 22 }],
        ["a full car that nearly empties", FULL_CAR, { aboard: 36, off: 20, on: 30 }],
    ])("takes at least a fifth longer at a busy stop without waiting marks on %s", (_name, train, stop) => {
        expect(ticksOver(train, false, stop)).toBeGreaterThan(1.2 * ticksOver(train, true, stop));
    }, 60_000);

    it("takes about as long at a quiet stop with waiting marks as without: within three seconds, where a busy one is ten apart", () => {
        /** How many ticks more an average stop takes without marks. */
        const extra = (stop: { aboard: number; off: number; on: number }): number =>
            (ticksOver(FULL_CAR, false, stop) - ticksOver(FULL_CAR, true, stop)) / SEEDS_EACH;
        for (const quiet of [{ aboard: 16, off: 2, on: 5 }, { aboard: 12, off: 3, on: 6 }]) {
            expect(Math.abs(extra(quiet))).toBeLessThan(3 * TICKS_PER_SECOND);
        }
        expect(extra({ aboard: 30, off: 12, on: 22 })).toBeGreaterThan(10 * TICKS_PER_SECOND);
    });

    it("takes people longer to squeeze past each other in a doorway than anywhere else", () => {
        /** Ticks each change of places took, for every tick a step takes the one who made it. Over open floor only. */
        const took: { doorway: number[]; elsewhere: number[] } = { doorway: [], elsewhere: [] };
        for (const seed of [1, 2, 3]) {
            const layout = buildLayout(starterTrain(), { side: "left", length: 30 });
            const doorways = new Set(layout.openDoors.flatMap(door => [door, door - 1]));
            const sim = new StationSim(layout, riders(layout, 16, 0), crowdOf(30, seed), makeRng(seed), 1, false);
            while (!sim.settledDown && sim.tick < TICK_CAP) {
                const whoWasAt = new Map(sim.passengers.filter(p => p.state !== "gone").map(p => [p.cell, p]));
                const before = new Map(sim.passengers.map(p => [p, p.cell]));
                sim.step();
                for (const passenger of sim.passengers) {
                    const was = before.get(passenger);
                    if (was === undefined || was === passenger.cell || whoWasAt.get(passenger.cell)?.cell !== was) continue;
                    if (layout.stepScale[passenger.cell] !== 1) continue;
                    const where = doorways.has(was) || doorways.has(passenger.cell) ? "doorway" : "elsewhere";
                    took[where].push((passenger.moveEnd - passenger.moveStart) / passenger.stepTicks);
                }
            }
        }
        expect(took.doorway.length).toBeGreaterThan(0);
        expect(took.elsewhere.length).toBeGreaterThan(0);
        expect(Math.min(...took.doorway)).toBeGreaterThan(Math.max(...took.elsewhere));
    });

    it("leaves the way out of every door clear across the platform where there are waiting marks", () => {
        /** How often someone boarding stood in the row of a door, before anyone has run out of patience or finished getting off. */
        const inTheWay = (marked: boolean): number => {
            let times = 0;
            for (const seed of [1, 2, 3, 4]) {
                // More places than fit on the platform, so that some of those who walk on later are boarding too
                const layout = buildLayout(TWO_FULL_CARS, { side: "left", length: 30 }, marked);
                const rows = new Set(layout.openDoors.map(cellY));
                const sim = new StationSim(layout, riders(layout, layout.spots.length, 0), crowdOf(90, seed), makeRng(seed), 1, marked);
                while (sim.tick < 35) {
                    times += sim.passengers.filter(p => p.state === "boarding" && !p.aboard && rows.has(cellY(p.cell))).length;
                    sim.step();
                }
            }
            return times;
        };
        expect(inTheWay(true)).toBe(0);
        expect(inTheWay(false)).toBeGreaterThan(0);
    });

    it("has the crowd waiting in front of the doors as the train pulls in, unless there are waiting marks", () => {
        /** How many of the cells in front of an open door someone is standing in before anything has moved. */
        const inFront = (marked: boolean): number => {
            const layout = buildLayout(starterTrain(), LONG, marked);
            const sim = new StationSim(layout, [], crowdOf(30), makeRng(1), 1, marked);
            const fronts = layout.openDoors.map(door => door - 1);
            return fronts.filter(front => sim.passengers.some(p => p.cell === front)).length;
        };
        expect(inFront(true)).toBe(0);
        expect(inFront(false)).toBe(buildLayout(starterTrain(), LONG).openDoors.length);
    });

    it("keeps people out of the doorway only where there are waiting marks", () => {
        /** Whether someone boarding steps in front of the door while a passenger inside is walking up to it. */
        const stepsInTheWay = (marked: boolean): boolean => {
            const layout = buildLayout(starterTrain(), LONG, marked);
            const sim = new StationSim(layout, riders(layout, 16, 0), crowdOf(30), makeRng(1), 1, marked);
            const fronts = layout.openDoors.map(door => door - 1);
            let first: Passenger | undefined;
            while (!first && sim.tick < TICK_CAP) {
                sim.step();
                first = sim.passengers.find(p => fronts.includes(p.cell));
            }
            return first?.state === "boarding";
        };
        expect(stepsInTheWay(true)).toBe(false);
        expect(stepsInTheWay(false)).toBe(true);
    });

    it("works through a head-on meeting in a one-wide aisle behind a single door", () => {
        for (let seed = 1; seed <= 12; seed++) {
            // Twelve rows of platform reach the front door of the car and not the back one
            const layout = buildLayout({ locos: ["basic"], cars: [fullCar(1, "basic")] }, { side: "left", length: 12 });
            expect(layout.openDoors).toHaveLength(1);
            const aboard = riders(layout, layout.spots.length, 0);
            const sim = new StationSim(layout, aboard, crowdOf(aboard.length, seed), makeRng(seed));
            runToRest(sim, true);
            expect(sim.alighted).toHaveLength(aboard.length);
            expect(sim.boarded).toHaveLength(aboard.length);
        }
    }, 60_000);

    it("takes the same number of ticks from the same seed", () => {
        const ticks = (seed: number): number => {
            const layout = buildLayout(starterTrain(), LONG);
            const sim = new StationSim(layout, riders(layout, 12, 0), crowdOf(40, 5), makeRng(seed));
            runToRest(sim);
            return sim.tick;
        };
        expect(ticks(9)).toBe(ticks(9));
        expect(new Set([1, 2, 3, 4, 5].map(ticks)).size).toBeGreaterThan(1);
    });

    it("takes longer when the floors are wet", () => {
        const ticks = (slowdown: number): number => {
            const sim = new StationSim(buildLayout(starterTrain(), LONG), [], crowdOf(16), makeRng(1), slowdown);
            runToRest(sim);
            return sim.tick;
        };
        expect(ticks(1.5)).toBeGreaterThan(ticks(1));
    });
});
