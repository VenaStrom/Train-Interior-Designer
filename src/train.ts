import type { CarKind, FurnitureKind, LightingKind, LocoKind } from "./catalogue";
import { CARS, EDGES, FURNITURE, LOCOS, PLANT_RADIUS, RESALE } from "./catalogue";
import { clamp } from "./rng";

/** Every car is this many cells across. Space comes from length, which the platforms then limit. */
export const TRAIN_WIDTH = 5;
/** The column the gangway between two cars is in. */
export const CENTRE = 2;
/** Rows between two coupled vehicles. */
export const COUPLING = 1;

export const FACINGS = ["forward", "right", "backward", "left"] as const;
/** Which way a piece of furniture faces. Sides are as seen from above with the front of the train at the top. */
export type Facing = typeof FACINGS[number];

/** The facing a number of quarter turns on, clockwise seen from above. */
export const turned = (facing: Facing, by = 1): Facing =>
    FACINGS[((FACINGS.indexOf(facing) + by) % FACINGS.length + FACINGS.length) % FACINGS.length] ?? facing;

/** One cell that way, in columns and rows. */
export const STEP: Record<Facing, readonly [x: number, y: number]> = {
    forward: [0, -1],
    right: [1, 0],
    backward: [0, 1],
    left: [-1, 0],
};

/** The steps out of its cell that a piece of furniture facing this way walls off. */
export const wallsOf = (kind: FurnitureKind, facing: Facing): (readonly [x: number, y: number])[] =>
    FURNITURE[kind].walls.map(edge => STEP[turned(facing, EDGES.indexOf(edge))]);

export type Car = {
    id: number;
    kind: CarKind;
    lighting: LightingKind;
    /** Row by row from the front of the car, TRAIN_WIDTH cells a row. */
    cells: (FurnitureKind | null)[];
    /** Which way the furniture in each cell faces. Means nothing where the cell is empty. */
    facing: Facing[];
};

/** Locomotives lead, in order, then the cars. */
export type Train = {
    locos: LocoKind[];
    cars: Car[];
};

export const makeCar = (id: number, kind: CarKind): Car => ({
    id,
    kind,
    lighting: "neutral",
    cells: new Array<FurnitureKind | null>(TRAIN_WIDTH * CARS[kind].length).fill(null),
    facing: new Array<Facing>(TRAIN_WIDTH * CARS[kind].length).fill("forward"),
});

export const cellAt = (car: Car, x: number, y: number): FurnitureKind | null => car.cells[y * TRAIN_WIDTH + x] ?? null;

export const facingAt = (car: Car, x: number, y: number): Facing => car.facing[y * TRAIN_WIDTH + x] ?? "forward";

export const isDoor = (kind: CarKind, x: number, y: number): boolean =>
    (x === 0 || x === TRAIN_WIDTH - 1) && CARS[kind].doorRows.includes(y);

/** The cell at each end that the gangway opens onto. Kept clear so a car cannot wall itself off by accident. */
export const isGangwayEnd = (kind: CarKind, x: number, y: number): boolean =>
    CARS[kind].passthrough && x === CENTRE && (y === 0 || y === CARS[kind].length - 1);

export const inCar = (kind: CarKind, x: number, y: number): boolean =>
    x >= 0 && x < TRAIN_WIDTH && y >= 0 && y < CARS[kind].length;

export const canBuild = (kind: CarKind, x: number, y: number): boolean =>
    inCar(kind, x, y) && !isDoor(kind, x, y) && !isGangwayEnd(kind, x, y);

/**
 * How many flower pots reach a cell of the car. `without` leaves the furniture of one cell out of the count,
 * for asking what a pot put there would add.
 */
export const potsNear = (car: Car, x: number, y: number, without = -1): number => {
    let pots = 0;
    for (let otherY = y - PLANT_RADIUS; otherY <= y + PLANT_RADIUS; otherY++) {
        for (let otherX = x - PLANT_RADIUS; otherX <= x + PLANT_RADIUS; otherX++) {
            if (!inCar(car.kind, otherX, otherY) || otherY * TRAIN_WIDTH + otherX === without) continue;
            const item = cellAt(car, otherX, otherY);
            if (item && FURNITURE[item].helps === "around") pots++;
        }
    }
    return pots;
};

/** One vehicle of the train and the row its front is at, counting from the front of the train. */
export type Unit =
    | { type: "loco"; kind: LocoKind; index: number; offset: number; length: number }
    | { type: "car"; car: Car; index: number; offset: number; length: number };

export const unitsOf = (train: Train): Unit[] => {
    const units: Unit[] = [];
    let offset = 0;
    train.locos.forEach((kind, index) => {
        const length = LOCOS[kind].length;
        units.push({ type: "loco", kind, index, offset, length });
        offset += length + COUPLING;
    });
    train.cars.forEach((car, index) => {
        const length = CARS[car.kind].length;
        units.push({ type: "car", car, index, offset, length });
        offset += length + COUPLING;
    });
    return units;
};

/** Rows from the front of the first locomotive to the back of the last car. */
export const trainLength = (train: Train): number => {
    const last = unitsOf(train).at(-1);
    return last ? last.offset + last.length : 0;
};

/**
 * The first locomotive pulls at full power. Each one behind it gives its own power times its own
 * stacking modifier once per place back, so a third basic one is worth 0.8 x 0.8 of the first.
 */
export const powerOf = (locos: readonly LocoKind[]): number =>
    locos.reduce((sum, kind, place) => sum + LOCOS[kind].power * LOCOS[kind].stacking ** place, 0);

export const weightOf = (train: Train): number => train.cars.reduce((sum, car) => sum + CARS[car.kind].weight, 0);

/** Slowest and fastest a train runs compared with the timetable. Spare power only buys a little. */
export const MIN_SPEED = 0.3;
export const MAX_SPEED = 1.2;

/**
 * How fast the train runs against the timetable: 1 keeps time, less runs late,
 * and more can win back a delay. `powerScale` is for days when an engine is playing up.
 */
export const speedFactor = (train: Train, powerScale = 1): number => {
    const weight = weightOf(train);
    if (weight === 0) return MAX_SPEED;
    return clamp(powerOf(train.locos) * powerScale / weight, MIN_SPEED, MAX_SPEED);
};

export const furnitureValue = (car: Car): number =>
    car.cells.reduce((sum, kind) => sum + (kind ? FURNITURE[kind].price : 0), 0);

/** What selling the car pays: part of the shell, all of what is in it. */
export const carResale = (car: Car): number => Math.floor(CARS[car.kind].price * RESALE) + furnitureValue(car);

export const locoResale = (kind: LocoKind): number => Math.floor(LOCOS[kind].price * RESALE);

export const dailyUpkeep = (train: Train): number =>
    train.locos.reduce((sum, kind) => sum + LOCOS[kind].upkeep, 0)
    + train.cars.reduce((sum, car) => sum + CARS[car.kind].upkeep, 0);

/** What every run starts with: one locomotive and one car with sixteen seats in it, all facing the way the train goes. */
export const starterTrain = (): Train => {
    const car = makeCar(1, "basic");
    for (let y = 3; y <= 6; y++) {
        for (const x of [0, 1, 3, 4]) car.cells[y * TRAIN_WIDTH + x] = "seat";
    }
    return { locos: ["basic"], cars: [car] };
};
