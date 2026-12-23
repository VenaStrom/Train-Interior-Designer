import type { FurnitureKind } from "../catalogue";
import { CARS, FURNITURE, LIGHTING, LOCOS, PLANT_BONUS, PLANT_LIMIT, STANDING_COMFORT, TABLE_BONUS } from "../catalogue";
import type { Facing, Train, Unit } from "../train";
import { CENTRE, TRAIN_WIDTH, cellAt, facingAt, isDoor, isGangwayEnd, potsNear, trainLength, unitsOf, wallsOf } from "../train";

/** Cells of platform beside the train. The outermost column is the way out of the station. */
export const PLATFORM_WIDTH = 3;
/** The grid always has room for a platform on both sides, so a cell keeps its number from station to station. */
export const GRID_WIDTH = TRAIN_WIDTH + 2 * PLATFORM_WIDTH;
/** The grid column of the train's first column. */
export const TRAIN_X = PLATFORM_WIDTH;

/** What it costs a path to enter a cell of open floor, a door, a gangway or the platform. Every other cost is measured against it. */
export const FLOOR_COST = 2;
/** What it costs a path to enter a walkway. Half of open floor, so people go up to twice as far to stay on one. It takes them no less time. */
export const WALKWAY_COST = 1;
/** How many times worse than it really is a path counts a slow cell, so people keep to the aisle when there is one. */
const AISLE_PULL = 2;

/** What it costs a path to enter a cell with this in it. */
export const enterCostOf = (item: FurnitureKind | null): number => {
    if (item === "walkway") return WALKWAY_COST;
    return item && FURNITURE[item].slow > 1 ? Math.round(FURNITURE[item].slow * AISLE_PULL * FLOOR_COST) : FLOOR_COST;
};

export const SEAT_COST = enterCostOf("seat");

export const SIDES = ["left", "right"] as const;
/** Which side of the train the platform is on, looking from above with the front of the train at the top. */
export type Side = typeof SIDES[number];

export type Platform = {
    side: Side;
    /** Rows of train it reaches, from the front. Doors past it stay shut. */
    length: number;
};

export type TileKind = "void" | "floor" | "door" | "gangway" | "platform" | "loco";

/** Somewhere a passenger can travel: a seat, or a cell to stand in next to a pole. */
export type Spot = {
    cell: number;
    kind: "seat" | "stand";
    furniture: FurnitureKind | null;
    /** Of the spot itself, with any table beside it and the flower pots that reach it. The car's own comfort is separate. */
    comfort: number;
    drowsy: number;
    /** How many stops further whoever travels here rides. */
    extraStops: number;
    /** Which of the places in its piece this is, counted from 0. Only a piece that holds several has more than the one. */
    berth: number;
    /** The piece holds several people, who lie out of the way and leave its cell free. */
    shared: boolean;
    carIndex: number;
};

/** The train at a station, or in the workshop when there is no platform, as one grid of cells. */
export type Layout = {
    width: number;
    height: number;
    tiles: TileKind[];
    furniture: (FurnitureKind | null)[];
    /** Which way the furniture in each cell faces. */
    facing: Facing[];
    /** Index of the car each cell belongs to, or -1. */
    carOf: Int16Array;
    /** The cells a passenger can step to from each cell. A solid edge of a piece of furniture, like the back of a seat, takes the step across it away on both sides. */
    adjacent: number[][];
    /** What a path pays to enter each cell. 0 where nobody can walk. */
    enterCost: Uint8Array;
    /** How many times longer a step into each cell takes than a step over open floor. */
    stepScale: number[];
    spots: Spot[];
    /** Platform cells where passengers leave the station. */
    exits: number[];
    /** Door cells that open onto the platform. */
    openDoors: number[];
    platformCells: number[];
    /** Platform cells with a waiting mark: against the train, either side of the cell in front of each open door. Empty at a station without marks. */
    waitingMarks: number[];
    /** Per car: what its type, its lighting and the locomotives add to a trip rating. */
    carComfort: number[];
    /** Per car: how its lighting scales walking speed. */
    carSpeed: number[];
    units: Unit[];
    platform: Platform | null;
};

export const cellX = (cell: number): number => cell % GRID_WIDTH;
/** Whether a cell is in the one column of platform right against the train, on either side of it. */
export const isPlatformEdge = (cell: number): boolean => cell % GRID_WIDTH === TRAIN_X - 1 || cell % GRID_WIDTH === TRAIN_X + TRAIN_WIDTH;
export const cellY = (cell: number): number => Math.floor(cell / GRID_WIDTH);
export const cellOf = (x: number, y: number): number => y * GRID_WIDTH + x;

const isWalkable = (tile: TileKind | undefined, furniture: FurnitureKind | null | undefined): boolean => {
    if (tile === undefined || tile === "void" || tile === "loco") return false;
    return !(furniture && FURNITURE[furniture].blocks);
};

/** The platform cells beside the way out of each open door, along the train. Doors are always at least three rows apart, so none is in front of another. */
const marksBeside = (openDoors: readonly number[], tiles: readonly TileKind[]): number[] =>
    openDoors
        .map(door => cellX(door) === TRAIN_X ? door - 1 : door + 1)
        .flatMap(front => [front - GRID_WIDTH, front + GRID_WIDTH])
        .filter(cell => tiles[cell] === "platform");

export const buildLayout = (train: Train, platform: Platform | null, marked = false): Layout => {
    const units = unitsOf(train);
    const height = Math.max(trainLength(train), platform?.length ?? 0);
    const size = GRID_WIDTH * height;
    const tiles = new Array<TileKind>(size).fill("void");
    const furniture = new Array<FurnitureKind | null>(size).fill(null);
    const facing = new Array<Facing>(size).fill("forward");
    const carOf = new Int16Array(size).fill(-1);
    const reserved = new Uint8Array(size);

    for (const unit of units) {
        for (let y = 0; y < unit.length; y++) {
            for (let x = 0; x < TRAIN_WIDTH; x++) {
                const cell = cellOf(TRAIN_X + x, unit.offset + y);
                if (unit.type === "loco") {
                    tiles[cell] = "loco";
                    continue;
                }
                tiles[cell] = isDoor(unit.car.kind, x, y) ? "door" : "floor";
                furniture[cell] = cellAt(unit.car, x, y);
                facing[cell] = facingAt(unit.car, x, y);
                carOf[cell] = unit.index;
                if (isGangwayEnd(unit.car.kind, x, y)) reserved[cell] = 1;
            }
        }
    }

    // A gangway needs both cars to allow it
    for (let i = 0; i + 1 < units.length; i++) {
        const front = units[i];
        const back = units[i + 1];
        if (front?.type !== "car" || back?.type !== "car") continue;
        if (!CARS[front.car.kind].passthrough || !CARS[back.car.kind].passthrough) continue;
        tiles[cellOf(TRAIN_X + CENTRE, back.offset - 1)] = "gangway";
    }

    const platformCells: number[] = [];
    const exits: number[] = [];
    if (platform) {
        const first = platform.side === "left" ? 0 : TRAIN_X + TRAIN_WIDTH;
        const exitX = platform.side === "left" ? 0 : GRID_WIDTH - 1;
        for (let y = 0; y < platform.length; y++) {
            for (let x = first; x < first + PLATFORM_WIDTH; x++) {
                const cell = cellOf(x, y);
                tiles[cell] = "platform";
                platformCells.push(cell);
                if (x === exitX) exits.push(cell);
            }
        }
    }

    // Every pair of cells with a solid edge of some furniture between them. No step crosses one, either way
    const wallKey = (from: number, to: number): number => Math.min(from, to) * size + Math.max(from, to);
    const walls = new Set<number>();
    furniture.forEach((item, cell) => {
        if (!item) return;
        for (const [x, y] of wallsOf(item, facing[cell] ?? "forward")) walls.add(wallKey(cell, cell + y * GRID_WIDTH + x));
    });

    const enterCost = new Uint8Array(size);
    const stepScale = new Array<number>(size).fill(1);
    const adjacent: number[][] = [];
    const openDoors: number[] = [];
    for (let cell = 0; cell < size; cell++) {
        const here: number[] = [];
        adjacent.push(here);
        const tile = tiles[cell];
        const item = furniture[cell];
        if (!isWalkable(tile, item)) continue;
        enterCost[cell] = enterCostOf(item ?? null);
        stepScale[cell] = item ? FURNITURE[item].slow : 1;

        const x = cellX(cell);
        const neighbours = [cell - GRID_WIDTH, cell + GRID_WIDTH];
        if (x > 0) neighbours.push(cell - 1);
        if (x < GRID_WIDTH - 1) neighbours.push(cell + 1);
        for (const other of neighbours) {
            if (other < 0 || other >= size) continue;
            const otherTile = tiles[other];
            if (!isWalkable(otherTile, furniture[other])) continue;
            if (walls.has(wallKey(cell, other))) continue;
            // The only way between train and platform is a door
            if ((tile === "platform") !== (otherTile === "platform")) {
                const trainSide = tile === "platform" ? otherTile : tile;
                if (trainSide !== "door") continue;
                if (tile === "door") openDoors.push(cell);
            }
            here.push(other);
        }
    }

    const locoAppeal = train.locos.length === 0
        ? 0
        : train.locos.reduce((sum, kind) => sum + LOCOS[kind].appeal, 0) / train.locos.length;
    const carComfort = train.cars.map(car => CARS[car.kind].appeal + LIGHTING[car.lighting].comfort + locoAppeal);
    const carSpeed = train.cars.map(car => LIGHTING[car.lighting].speed);

    const spots: Spot[] = [];
    const helpedWith = (cell: number, help: "seats" | "standing"): boolean => {
        const x = cellX(cell);
        const around = [cell - GRID_WIDTH, cell + GRID_WIDTH];
        if (x > 0) around.push(cell - 1);
        if (x < GRID_WIDTH - 1) around.push(cell + 1);
        return around.some(other => {
            const item = furniture[other];
            return item && FURNITURE[item].helps === help && carOf[other] === carOf[cell];
        });
    };
    const carUnits = units.filter(unit => unit.type === "car");
    for (let cell = 0; cell < size; cell++) {
        const carIndex = carOf[cell] ?? -1;
        const unit = carUnits[carIndex];
        if (unit?.type !== "car") continue;
        const item = furniture[cell] ?? null;
        const pots = Math.min(potsNear(unit.car, cellX(cell) - TRAIN_X, cellY(cell) - unit.offset), PLANT_LIMIT) * PLANT_BONUS;
        if (item && FURNITURE[item].sit) {
            const comfort = FURNITURE[item].comfort + (helpedWith(cell, "seats") ? TABLE_BONUS : 0) + pots;
            const { drowsy, extraStops, holds } = FURNITURE[item];
            for (let berth = 0; berth < holds; berth++) {
                spots.push({ cell, kind: "seat", furniture: item, comfort, drowsy, extraStops, berth, shared: holds > 1, carIndex });
            }
        }
        else if (!item && tiles[cell] === "floor" && !reserved[cell] && helpedWith(cell, "standing")) {
            spots.push({ cell, kind: "stand", furniture: null, comfort: STANDING_COMFORT + pots, drowsy: 1, extraStops: 0, berth: 0, shared: false, carIndex });
        }
    }

    return {
        width: GRID_WIDTH, height, tiles, furniture, facing, carOf, adjacent, enterCost, stepScale,
        spots, exits, openDoors, platformCells, waitingMarks: marked ? marksBeside(openDoors, tiles) : [], carComfort, carSpeed, units, platform,
    };
};

/** A cell of a car, said in a way that still holds when the cars change places: the car's id, and where the cell is in `car.cells`. */
export type Place = { carId: number; cell: number };

/** The place in its car that a spot of the layout is. */
export const placeOf = (layout: Layout, spot: Spot): Place => {
    const unit = layout.units.find(each => each.type === "car" && each.index === spot.carIndex);
    if (unit?.type !== "car") throw new Error("A spot is in no car");
    return { carId: unit.car.id, cell: (cellY(spot.cell) - unit.offset) * TRAIN_WIDTH + cellX(spot.cell) - TRAIN_X };
};

/** The indexes in `layout.spots` of what there is to sit in at this place: none, one, or one for each berth of a bunk. */
export const seatsAt = (layout: Layout, { carId, cell }: Place): number[] =>
    layout.spots.flatMap((spot, index) => {
        if (spot.kind !== "seat") return [];
        const place = placeOf(layout, spot);
        return place.carId === carId && place.cell === cell ? [index] : [];
    });

/** The first of them, or -1 when there is nothing to sit in there. */
export const seatAt = (layout: Layout, place: Place): number => seatsAt(layout, place)[0] ?? -1;

/** What the workshop shows about one car. */
export type CarReport = {
    seats: number;
    standing: number;
    /** Seats and standing cells no door can be reached from. Nobody will ever use them. */
    cutOff: number;
};

/** Counts the places in each car, and which of them a passenger could never get to from any door. */
export const inspectTrain = (train: Train): CarReport[] => {
    const layout = buildLayout(train, null);
    const reached = new Uint8Array(layout.tiles.length);
    const queue: number[] = [];
    layout.tiles.forEach((tile, cell) => {
        if (tile !== "door") return;
        reached[cell] = 1;
        queue.push(cell);
    });
    for (let head = 0; head < queue.length; head++) {
        for (const other of layout.adjacent[queue[head] ?? -1] ?? []) {
            if (reached[other]) continue;
            reached[other] = 1;
            queue.push(other);
        }
    }

    const reports: CarReport[] = train.cars.map(() => ({ seats: 0, standing: 0, cutOff: 0 }));
    for (const spot of layout.spots) {
        const report = reports[spot.carIndex];
        if (!report) continue;
        if (!reached[spot.cell]) report.cutOff++;
        else if (spot.kind === "seat") report.seats++;
        else report.standing++;
    }
    return reports;
};
