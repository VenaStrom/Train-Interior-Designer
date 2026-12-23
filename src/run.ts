import type { CarKind, FurnitureKind, LightingKind, LocoKind } from "./catalogue";
import { CARS, CAR_KINDS, FURNITURE, FURNITURE_KINDS, LIGHTING, LIGHTING_KINDS, LOCOS, LOCO_KINDS } from "./catalogue";
import { Day } from "./day";
import type { DaySummary, Overnight } from "./day";
import {
    MAX_PRICE, MIN_POPULARITY, MIN_PRICE, MONTHS_PER_YEAR, RESTRUCTURING_POPULARITY, RESTRUCTURING_RESALE, START_MONEY, START_POPULARITY, START_PRICE,
    licenceTaken, monthsToRenewal, nextLicenceFee,
} from "./economy";
import { clamp, makeRng, mixSeed } from "./rng";
import type { DayEvent, Route } from "./route";
import { generateOffers, rollEvent } from "./route";
import type { Car, Facing, Train } from "./train";
import { FACINGS, TRAIN_WIDTH, canBuild, carResale, cellAt, facingAt, locoResale, makeCar, starterTrain, turned } from "./train";

/** Bumped whenever a saved run from before would no longer load as it is. */
const SAVE_VERSION = 4;
const SAVE_KEY = "train-rogue-run";

export const MAX_CARS = 8;
export const MAX_LOCOS = 3;

/** Everything that survives from one day to the next, and across a reload. */
export type RunState = {
    version: number;
    seed: number;
    /** Days played. One day is played per month, so twelve of them is a year. */
    month: number;
    money: number;
    /** From 0 to 1. Decides how many people turn up and what they will pay. */
    popularity: number;
    /** Ticket price per stop. */
    price: number;
    train: Train;
    nextCarId: number;
    /** Which of the day's offered routes is picked. */
    routeChoice: number;
    /** The people who stayed in their seats when the last day's line ended. They ride on with the next one. */
    overnight: Overnight[];
    /** In debt: until it is paid off things can only be sold, at a loss, and no line can be run. */
    restructuring: boolean;
};

export const newRun = (seed: number): RunState => ({
    version: SAVE_VERSION,
    seed,
    month: 0,
    money: START_MONEY,
    popularity: START_POPULARITY,
    price: START_PRICE,
    train: starterTrain(),
    nextCarId: 2,
    routeChoice: 0,
    overnight: [],
    restructuring: false,
});

export const dateOf = (month: number): string => "Year " + (Math.floor(month / MONTHS_PER_YEAR) + 1) + ", month " + (month % MONTHS_PER_YEAR + 1);

export type Offers = {
    event: DayEvent | null;
    routes: Route[];
};

/** The coming day's event and routes. They come from the seed and the month alone, so a reload shows the same ones. */
export const offersFor = (run: RunState): Offers => {
    const rng = makeRng(mixSeed(run.seed, run.month, 1));
    const event = rollEvent(rng, run.month);
    return { event, routes: generateOffers(rng, run.month) };
};

/** Sends a copy of the train out on the chosen route, so nothing the day does can reach back into the run. */
export const startDay = (run: RunState): Day => {
    if (run.restructuring) throw new Error("No line can be run while the company is being restructured");
    const offers = offersFor(run);
    const route = offers.routes[run.routeChoice] ?? offers.routes[0];
    if (!route) throw new Error("There is no route to run today");
    return new Day({
        train: structuredClone(run.train),
        price: run.price,
        popularity: run.popularity,
        route,
        event: offers.event,
        rng: makeRng(mixSeed(run.seed, run.month, 2)),
        overnight: run.overnight,
    });
};

/**
 * Books a day that is over, and takes the licence fee when that day was the last of its year. If that leaves a debt
 * which selling things could cover, the run goes into restructuring. If it could not, the run is over: see isBankrupt.
 */
export const finishDay = (run: RunState, summary: DaySummary): void => {
    run.month++;
    run.money += summary.net - licenceTaken(run.month);
    run.popularity = summary.popularityAfter;
    run.routeChoice = 0;
    run.overnight = summary.overnight;
    if (run.money < 0 && !isBankrupt(run)) {
        run.restructuring = true;
        run.popularity = Math.max(MIN_POPULARITY, run.popularity - RESTRUCTURING_POPULARITY);
    }
};

/** How the last day booked moved the money: what there was before it, and what the licence took after it. */
export const moneyMoved = (run: RunState, summary: DaySummary): { before: number; licence: number } => {
    const licence = licenceTaken(run.month);
    return { before: run.money + licence - summary.net, licence };
};

/** With this many days or fewer to a renewal, the workshop warns when there is not enough money for it. */
const LICENCE_WARNING = 3;

/** What the licence will cost and when, and whether it is time to worry about it. */
export const licenceNotice = (run: RunState): { text: string; short: boolean } => {
    const fee = nextLicenceFee(run.month);
    const months = monthsToRenewal(run.month);
    return {
        text: fee.toLocaleString("en-GB") + " due " + (months === 1 ? "after today" : "in " + months + " months"),
        short: months <= LICENCE_WARNING && run.money < fee,
    };
};

/** What anything with this price sells for in restructuring. */
const soldOff = (price: number): number => Math.round(price * RESTRUCTURING_RESALE);

/**
 * The most that restructuring could still raise. One locomotive and one car have to stay, so the cheapest of each do,
 * unless someone is aboard a car overnight: that car stays anyway, and so does what they sit in.
 */
export const restructuringValue = (run: RunState): number => {
    const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
    const locos = run.train.locos.map(kind => soldOff(LOCOS[kind].price));
    const shells = run.train.cars.filter((_, index) => sleepersIn(run, index).length === 0).map(car => soldOff(CARS[car.kind].price));
    const everyCarIsFree = shells.length === run.train.cars.length;
    const furniture = run.train.cars.flatMap(car => car.cells.map((kind, cell) =>
        kind && !run.overnight.some(person => person.carId === car.id && person.cell === cell) ? soldOff(FURNITURE[kind].price) : 0));
    return sum(locos) - Math.min(...locos) + sum(shells) - (everyCarIsFree ? Math.min(...shells) : 0) + sum(furniture);
};

/** Whether there is no debt, or enough left to sell to pay it off. */
export const canBeSaved = (run: RunState): boolean => run.money + restructuringValue(run) >= 0;

/** The run ends when it is in debt and selling everything that may be sold would not cover it. */
export const isBankrupt = (run: RunState): boolean => run.money < 0 && !canBeSaved(run);

/** Goes back to running trains. Refused until the debt is paid. */
export const leaveRestructuring = (run: RunState): boolean => {
    if (!run.restructuring || run.money < 0) return false;
    run.restructuring = false;
    return true;
};

/** How long a run was, in words, from the months it lasted. */
export const lasted = (months: number): string => {
    const count = (amount: number, unit: string): string[] => amount === 0 ? [] : [amount + " " + unit + (amount === 1 ? "" : "s")];
    const parts = [...count(Math.floor(months / MONTHS_PER_YEAR), "year"), ...count(months % MONTHS_PER_YEAR, "month")];
    return parts.join(" and ") || "no time at all";
};

export const setPrice = (run: RunState, price: number): void => {
    if (run.restructuring) return;
    run.price = clamp(Math.round(price), MIN_PRICE, MAX_PRICE);
};

// The workshop. Each of these does nothing and returns false when it is not allowed or not affordable.
// In restructuring only the ones that sell are allowed.

/** What a piece of furniture sells for now: what it cost, or in restructuring only a share of it. */
export const furniturePays = (run: RunState, kind: FurnitureKind): number =>
    run.restructuring ? soldOff(FURNITURE[kind].price) : FURNITURE[kind].price;

/** What a car and everything in it sells for now. */
export const carPays = (run: RunState, car: Car): number => run.restructuring
    ? car.cells.reduce((sum, kind) => sum + (kind ? furniturePays(run, kind) : 0), soldOff(CARS[car.kind].price))
    : carResale(car);

/** What a locomotive sells for now. */
export const locoPays = (run: RunState, kind: LocoKind): number => run.restructuring ? soldOff(LOCOS[kind].price) : locoResale(kind);

export const buyCar = (run: RunState, kind: CarKind): boolean => {
    if (run.restructuring || run.train.cars.length >= MAX_CARS || run.money < CARS[kind].price) return false;
    run.money -= CARS[kind].price;
    run.train.cars.push(makeCar(run.nextCarId++, kind));
    return true;
};

/** Everyone who is aboard overnight in a car. It cannot be sold from under them. */
export const sleepersIn = (run: RunState, carIndex: number): Overnight[] => {
    const id = run.train.cars[carIndex]?.id;
    return run.overnight.filter(person => person.carId === id);
};

/** Whoever is aboard overnight in a cell. What they sit in stays as it is until they get off. */
export const sleeperAt = (run: RunState, carIndex: number, x: number, y: number): Overnight | undefined =>
    sleepersIn(run, carIndex).find(person => person.cell === y * TRAIN_WIDTH + x);

export const sellCar = (run: RunState, index: number): boolean => {
    const car = run.train.cars[index];
    if (!car || run.train.cars.length <= 1 || sleepersIn(run, index).length > 0) return false;
    run.money += carPays(run, car);
    run.train.cars.splice(index, 1);
    return true;
};

export const buyLoco = (run: RunState, kind: LocoKind): boolean => {
    if (run.restructuring || run.train.locos.length >= MAX_LOCOS || run.money < LOCOS[kind].price) return false;
    run.money -= LOCOS[kind].price;
    run.train.locos.push(kind);
    return true;
};

export const sellLoco = (run: RunState, index: number): boolean => {
    const kind = run.train.locos[index];
    if (!kind || run.train.locos.length <= 1) return false;
    run.money += locoPays(run, kind);
    run.train.locos.splice(index, 1);
    return true;
};

/** Moves a vehicle `by` places along its list, towards the front when negative. Rearranging is free. */
const moveIn = <T>(list: T[], index: number, by: number): boolean => {
    const target = index + by;
    const item = list[index];
    if (item === undefined || target < 0 || target >= list.length) return false;
    list.splice(index, 1);
    list.splice(target, 0, item);
    return true;
};

export const moveCar = (run: RunState, index: number, by: number): boolean => !run.restructuring && moveIn(run.train.cars, index, by);

export const moveLoco = (run: RunState, index: number, by: number): boolean => !run.restructuring && moveIn(run.train.locos, index, by);

/**
 * Puts furniture in a cell, facing the given way. Whatever was there is handed back at full price first,
 * so placing the same thing again only turns it, for free.
 */
export const placeFurniture = (run: RunState, carIndex: number, x: number, y: number, kind: FurnitureKind, facing: Facing = "forward"): boolean => {
    const car = run.train.cars[carIndex];
    if (run.restructuring || !car || !canBuild(car.kind, x, y) || sleeperAt(run, carIndex, x, y)) return false;
    const old = cellAt(car, x, y);
    if (old === kind && facingAt(car, x, y) === facing) return false;
    const cost = FURNITURE[kind].price - (old ? FURNITURE[old].price : 0);
    if (run.money < cost) return false;
    run.money -= cost;
    car.cells[y * TRAIN_WIDTH + x] = kind;
    car.facing[y * TRAIN_WIDTH + x] = facing;
    return true;
};

/** Turns what is in a cell a quarter clockwise, or the other way for a negative `by`. Returns the way it now faces, or null when the cell is empty, someone is sitting in it or nothing may be turned. */
export const turnFurniture = (run: RunState, carIndex: number, x: number, y: number, by = 1): Facing | null => {
    const car = run.train.cars[carIndex];
    if (run.restructuring || !car || !cellAt(car, x, y) || sleeperAt(run, carIndex, x, y)) return null;
    const facing = turned(facingAt(car, x, y), by);
    car.facing[y * TRAIN_WIDTH + x] = facing;
    return facing;
};

export const clearFurniture = (run: RunState, carIndex: number, x: number, y: number): boolean => {
    const car = run.train.cars[carIndex];
    const old = car ? cellAt(car, x, y) : null;
    if (!car || !old || sleeperAt(run, carIndex, x, y)) return false;
    run.money += furniturePays(run, old);
    car.cells[y * TRAIN_WIDTH + x] = null;
    car.facing[y * TRAIN_WIDTH + x] = "forward";
    return true;
};

export const setLighting = (run: RunState, carIndex: number, kind: LightingKind): boolean => {
    const car = run.train.cars[carIndex];
    if (run.restructuring || !car || car.lighting === kind || run.money < LIGHTING[kind].price) return false;
    run.money -= LIGHTING[kind].price;
    car.lighting = kind;
    return true;
};

/** The part of localStorage the game uses, so tests can hand in a plain object. */
export type Store = {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
};

export const saveRun = (store: Store, run: RunState): void => {
    store.setItem(SAVE_KEY, JSON.stringify(run));
};

export const clearRun = (store: Store): void => {
    store.removeItem(SAVE_KEY);
};

const isOneOf = <T extends string>(kinds: readonly T[], value: unknown): value is T =>
    typeof value === "string" && (kinds as readonly string[]).includes(value);

const isCar = (value: unknown): value is Car => {
    if (typeof value !== "object" || value === null) return false;
    const car = value as Partial<Car>;
    if (typeof car.id !== "number" || !isOneOf(CAR_KINDS, car.kind) || !isOneOf(LIGHTING_KINDS, car.lighting)) return false;
    if (!Array.isArray(car.cells) || car.cells.length !== TRAIN_WIDTH * CARS[car.kind].length) return false;
    if (!car.cells.every(cell => cell === null || isOneOf(FURNITURE_KINDS, cell))) return false;
    return Array.isArray(car.facing) && car.facing.length === car.cells.length && car.facing.every(facing => isOneOf(FACINGS, facing));
};

const isOvernight = (value: unknown): value is Overnight => {
    if (typeof value !== "object" || value === null) return false;
    const { carId, cell, stops, price, fare, willingness, stepTicks, comfort, drowsy } = value as Partial<Overnight>;
    if (![carId, cell, stops, price, fare, willingness, stepTicks, comfort, drowsy].every(n => typeof n === "number" && Number.isFinite(n))) return false;
    // Someone with no way to go would want off before the doors have opened, and nobody walks a cell in no time
    return Number.isInteger(stops) && Number(stops) >= 1 && Number(stepTicks) >= 1 && Number(willingness) > 0 && Number(drowsy) > 0;
};

/** Saves from version 1 had no facings. Everything in them faced forward, so that is what they are given. */
const faceForward = (train: unknown): void => {
    const cars: unknown = (train as Partial<Train> | undefined)?.cars;
    if (!Array.isArray(cars)) return;
    for (const car of cars as (Partial<Car> | null)[]) {
        if (car && Array.isArray(car.cells) && car.facing === undefined) car.facing = car.cells.map((): Facing => "forward");
    }
};

/** Reads the saved run back. Anything missing, damaged or from a version it cannot bring up to date counts as no save at all. */
export const loadRun = (store: Store): RunState | null => {
    const text = store.getItem(SAVE_KEY);
    if (!text) return null;
    let data: unknown;
    try {
        data = JSON.parse(text);
    }
    catch {
        return null;
    }
    if (typeof data !== "object" || data === null) return null;
    const run = data as Partial<RunState>;
    if (run.version === 1) {
        faceForward(run.train);
        run.version = 2;
    }
    if (run.version === 2) {
        // Everyone got off at the end of the line then
        run.overnight = [];
        run.version = 3;
    }
    if (run.version === 3) {
        // Debt ended a run at once then. One saved on its last day is given the chance it would have now
        run.restructuring = Number(run.money) < 0;
        run.version = SAVE_VERSION;
    }
    const numbers = [run.seed, run.month, run.money, run.popularity, run.price, run.nextCarId, run.routeChoice];
    if (run.version !== SAVE_VERSION || !numbers.every(n => typeof n === "number" && Number.isFinite(n))) return null;
    const train = run.train as Partial<Train> | undefined;
    if (!train || !Array.isArray(train.locos) || !Array.isArray(train.cars)) return null;
    if (train.locos.length === 0 || train.cars.length === 0) return null;
    if (!train.locos.every(kind => isOneOf(LOCO_KINDS, kind)) || !train.cars.every(isCar)) return null;
    if (typeof run.restructuring !== "boolean") return null;
    if (!Array.isArray(run.overnight) || !run.overnight.every(isOvernight)) return null;
    return run as RunState;
};
