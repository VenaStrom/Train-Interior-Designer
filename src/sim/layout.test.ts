import { describe, expect, it } from "vitest";
import type { CarKind, FurnitureKind } from "../catalogue";
import { EDGES, FURNITURE, FURNITURE_KINDS, LIGHTING, LOCOS, PLANT_BONUS, PLANT_LIMIT, STANDING_COMFORT, TABLE_BONUS } from "../catalogue";
import type { Car, Facing } from "../train";
import { CENTRE, FACINGS, TRAIN_WIDTH, makeCar, starterTrain, trainLength } from "../train";
import type { Side } from "./layout";
import {
    FLOOR_COST, GRID_WIDTH, PLATFORM_WIDTH, SEAT_COST, SIDES, TRAIN_X, WALKWAY_COST,
    buildLayout, cellOf, cellX, cellY, enterCostOf, inspectTrain, isPlatformEdge, placeOf, seatAt, seatsAt,
} from "./layout";

type Item = [x: number, y: number, kind: FurnitureKind, facing?: Facing];

const carWith = (id: number, kind: CarKind, items: Item[] = []): Car => {
    const car = makeCar(id, kind);
    for (const [x, y, item, facing] of items) {
        car.cells[y * TRAIN_WIDTH + x] = item;
        car.facing[y * TRAIN_WIDTH + x] = facing ?? "forward";
    }
    return car;
};

/** The grid cell of a car cell, given the row the car starts at. */
const inTrain = (offset: number, x: number, y: number): number => cellOf(TRAIN_X + x, offset + y);

/** Where the first car starts behind one basic locomotive. */
const FIRST = 9;
const SECOND = FIRST + 13;

describe("doors", () => {
    it.each(SIDES.map(side => [side]))("opens doors only on the %s when the platform is there", (side: Side) => {
        const layout = buildLayout(starterTrain(), { side, length: 40 });
        const x = side === "left" ? 0 : TRAIN_WIDTH - 1;
        expect(layout.openDoors).toEqual([inTrain(FIRST, x, 2), inTrain(FIRST, x, 9)]);
    });

    it("keeps a door shut when it is past the end of the platform", () => {
        const near = inTrain(FIRST, 0, 2);
        const far = inTrain(FIRST, 0, 9);
        // A door in row 18 needs nineteen rows of platform
        expect(buildLayout(starterTrain(), { side: "left", length: cellY(far) }).openDoors).toEqual([near]);
        expect(buildLayout(starterTrain(), { side: "left", length: cellY(far) + 1 }).openDoors).toEqual([near, far]);
        expect(buildLayout(starterTrain(), { side: "left", length: 5 }).openDoors).toEqual([]);
    });

    it("joins train and platform nowhere but at the open doors", () => {
        const layout = buildLayout(starterTrain(), { side: "right", length: 30 });
        const crossings = new Set<number>();
        layout.adjacent.forEach((others, cell) => {
            for (const other of others) {
                if (layout.tiles[cell] !== "platform" && layout.tiles[other] === "platform") crossings.add(cell);
            }
        });
        expect([...crossings]).toEqual(layout.openDoors);
    });

    it("has no platform, exits or open doors in the workshop", () => {
        const layout = buildLayout(starterTrain(), null);
        expect(layout.height).toBe(21);
        expect(layout.openDoors).toEqual([]);
        expect(layout.exits).toEqual([]);
        expect(layout.platformCells).toEqual([]);
    });
});

describe("the platform", () => {
    it("fills its side for its whole length, with the way out on the outer edge", () => {
        for (const side of SIDES) {
            const layout = buildLayout(starterTrain(), { side, length: 34 });
            expect(layout.height).toBe(34);
            expect(layout.platformCells).toHaveLength(34 * PLATFORM_WIDTH);
            expect(layout.exits).toHaveLength(34);
            expect(layout.exits.every(cell => cellX(cell) === (side === "left" ? 0 : GRID_WIDTH - 1))).toBe(true);
        }
    });

    it("has one column of edge, the one against the train", () => {
        for (const side of SIDES) {
            const layout = buildLayout(starterTrain(), { side, length: 34 });
            const edge = layout.platformCells.filter(isPlatformEdge);
            expect(edge).toHaveLength(34);
            expect(edge.every(cell => cellX(cell) === (side === "left" ? TRAIN_X - 1 : TRAIN_X + TRAIN_WIDTH))).toBe(true);
            expect(edge.some(cell => layout.exits.includes(cell))).toBe(false);
        }
    });

    it("makes the grid as long as the train when the train is longer", () => {
        const train = starterTrain();
        expect(buildLayout(train, { side: "left", length: 10 }).height).toBe(trainLength(train));
    });
});

describe("waiting marks", () => {
    it.each(SIDES.map(side => [side]))("are against the train on the %s, one row either side of each open door", (side: Side) => {
        const layout = buildLayout(starterTrain(), { side, length: 40 }, true);
        const x = side === "left" ? TRAIN_X - 1 : TRAIN_X + TRAIN_WIDTH;
        expect(layout.waitingMarks).toEqual([1, 3, 8, 10].map(y => cellOf(x, FIRST + y)));
        expect(layout.waitingMarks.every(isPlatformEdge)).toBe(true);
    });

    it("leave out doors that stay shut and cells past the end of the platform", () => {
        // The platform ends level with the front door
        const layout = buildLayout(starterTrain(), { side: "left", length: FIRST + 3 }, true);
        expect(layout.waitingMarks).toEqual([cellOf(TRAIN_X - 1, FIRST + 1)]);
    });

    it("never lie in front of a door or twice in one place, even with doors close together", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "subway"), carWith(2, "subway")] }, { side: "left", length: 60 }, true);
        expect(layout.waitingMarks).toHaveLength(2 * layout.openDoors.length);
        expect(new Set(layout.waitingMarks).size).toBe(layout.waitingMarks.length);
        for (const door of layout.openDoors) expect(layout.waitingMarks).not.toContain(door - 1);
    });

    it("are missing at a station without them, and in the workshop", () => {
        expect(buildLayout(starterTrain(), { side: "left", length: 40 }, false).waitingMarks).toEqual([]);
        expect(buildLayout(starterTrain(), null, true).waitingMarks).toEqual([]);
    });
});

describe("gangways", () => {
    const gangwaysOf = (...kinds: CarKind[]): number[] => {
        const layout = buildLayout({ locos: ["basic"], cars: kinds.map((kind, i) => carWith(i, kind)) }, null);
        return layout.tiles.flatMap((tile, cell) => tile === "gangway" ? [cell] : []);
    };

    it("joins two cars that both have a way through", () => {
        expect(gangwaysOf("basic", "subway")).toEqual([cellOf(TRAIN_X + CENTRE, SECOND - 1)]);
        const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic"), carWith(2, "subway")] }, null);
        const gangway = inTrain(SECOND, CENTRE, -1);
        expect([...layout.adjacent[gangway] ?? []].sort((a, b) => a - b)).toEqual([gangway - GRID_WIDTH, gangway + GRID_WIDTH]);
    });

    it("needs both cars to allow it", () => {
        expect(gangwaysOf("basic", "cargo")).toEqual([]);
        expect(gangwaysOf("cargo", "basic")).toEqual([]);
        expect(gangwaysOf("cargo", "cargo")).toEqual([]);
    });

    it("never joins a locomotive to a car", () => {
        expect(gangwaysOf("basic")).toEqual([]);
        const layout = buildLayout(starterTrain(), null);
        expect(layout.adjacent[inTrain(FIRST, CENTRE, 0)]).not.toContain(inTrain(FIRST, CENTRE, -1));
    });
});

describe("walking", () => {
    it("takes a cell with blocking furniture out of everyone's reach", () => {
        for (const kind of ["pole", "plant"] as const) {
            const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[2, 5, kind]])] }, null);
            const cell = inTrain(FIRST, 2, 5);
            expect(layout.adjacent[cell]).toEqual([]);
            expect(layout.enterCost[cell]).toBe(0);
            expect(layout.adjacent.some(others => others.includes(cell))).toBe(false);
        }
    });

    it("lets people climb across a table from every side, at a far higher cost than a seat", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[2, 5, "table"]])] }, null);
        const table = inTrain(FIRST, 2, 5);
        expect(layout.adjacent[table]).toHaveLength(4);
        expect(layout.stepScale[table]).toBe(FURNITURE.table.slow);
        expect(layout.enterCost[table]).toBe(enterCostOf("table"));
        expect(enterCostOf("table")).toBeGreaterThan(2 * SEAT_COST);
        expect(enterCostOf(null)).toBe(FLOOR_COST);
    });

    it("makes a walkway open from every side, cheaper to path over than floor and no quicker to walk", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[2, 5, "walkway"]])] }, null);
        const walkway = inTrain(FIRST, 2, 5);
        expect(layout.adjacent[walkway]).toHaveLength(4);
        expect(layout.enterCost[walkway]).toBe(WALKWAY_COST);
        expect(WALKWAY_COST).toBeGreaterThan(0);
        expect(WALKWAY_COST).toBeLessThan(FLOOR_COST);
        expect(layout.stepScale[walkway]).toBe(1);
    });

    it("charges doors, gangways, gangway ends and the platform as open floor", () => {
        const train = { locos: ["basic" as const], cars: [carWith(1, "basic"), carWith(2, "basic")] };
        const layout = buildLayout(train, { side: "left", length: 40 });
        const cells = [inTrain(FIRST, 0, 2), inTrain(FIRST, CENTRE, 0), inTrain(SECOND, CENTRE, -1), cellOf(0, 0)];
        expect(cells.map(cell => layout.tiles[cell])).toEqual(["door", "floor", "gangway", "platform"]);
        for (const cell of cells) expect(layout.enterCost[cell]).toBe(FLOOR_COST);
    });

    it("lets people into a comfy seat across the table it faces", () => {
        // Arm rests and back are solid, so the table's cell is the only way in
        const car = carWith(1, "basic", [[0, 5, "comfy", "right"], [1, 5, "table"]]);
        expect(inspectTrain({ locos: ["basic"], cars: [car] })).toEqual([{ seats: 1, standing: 0, cutOff: 0 }]);
    });

    it("lets people through a seat at a higher cost, but not over its back", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[2, 5, "seat"]])] }, null);
        const seat = inTrain(FIRST, 2, 5);
        // Facing forward, so the back is towards row 6
        expect([...layout.adjacent[seat] ?? []].sort()).toEqual([inTrain(FIRST, 2, 4), inTrain(FIRST, 1, 5), inTrain(FIRST, 3, 5)].sort());
        expect(layout.adjacent[inTrain(FIRST, 2, 6)]).not.toContain(seat);
        expect(layout.enterCost[seat]).toBe(SEAT_COST);
        expect(layout.enterCost[inTrain(FIRST, 2, 6)]).toBe(FLOOR_COST);
    });

    it("puts the wall behind a seat whichever way it is turned", () => {
        const behind: Record<Facing, [x: number, y: number]> = { forward: [2, 6], right: [1, 5], backward: [2, 4], left: [3, 5] };
        for (const facing of FACINGS) {
            const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[2, 5, "seat", facing]])] }, null);
            const seat = inTrain(FIRST, 2, 5);
            const walled = inTrain(FIRST, ...behind[facing]);
            expect(layout.facing[seat]).toBe(facing);
            expect(layout.adjacent[seat]).toHaveLength(3);
            expect(layout.adjacent[seat]).not.toContain(walled);
            expect(layout.adjacent[walled]).not.toContain(seat);
        }
    });

    it("walls off exactly the edges the catalogue lists for a piece, turned with it", () => {
        const step: Record<Facing, [x: number, y: number]> = { forward: [0, -1], right: [1, 0], backward: [0, 1], left: [-1, 0] };
        for (const kind of ["seat", "comfy", "bunk"] as const) {
            for (const facing of FACINGS) {
                const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[2, 5, kind, facing]])] }, null);
                const open = EDGES.filter(edge => !FURNITURE[kind].walls.includes(edge))
                    .map(edge => step[FACINGS[(FACINGS.indexOf(facing) + EDGES.indexOf(edge)) % 4] ?? "forward"])
                    .map(([x, y]) => inTrain(FIRST, 2 + x, 5 + y));
                expect([...layout.adjacent[inTrain(FIRST, 2, 5)] ?? []].sort(), kind + " facing " + facing).toEqual(open.sort());
            }
        }
    });

    it("makes every step possible in both directions and none into a locomotive or thin air", () => {
        const train = { locos: ["basic" as const], cars: [carWith(1, "basic", [[1, 4, "table"], [3, 4, "seat"]]), carWith(2, "basic")] };
        const layout = buildLayout(train, { side: "left", length: 25 });
        layout.adjacent.forEach((others, cell) => {
            if (layout.tiles[cell] === "void" || layout.tiles[cell] === "loco") expect(others).toEqual([]);
            for (const other of others) expect(layout.adjacent[other]).toContain(cell);
        });
    });
});

describe("spots", () => {
    const layoutOf = (...items: Item[]): ReturnType<typeof buildLayout> =>
        buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", items)] }, null);

    it("makes a spot of everything people can sit or lie in", () => {
        const { spots } = layoutOf([0, 4, "seat"], [0, 5, "comfy"], [0, 6, "bunk"]);
        // A bunk is two places in the one cell
        expect(spots.map(spot => spot.furniture)).toEqual(["seat", "comfy", "bunk", "bunk"]);
        expect(spots.map(spot => [spot.berth, spot.shared])).toEqual([[0, false], [0, false], [0, true], [1, true]]);
        expect(spots[2]?.cell).toBe(spots[3]?.cell);
        for (const kind of FURNITURE_KINDS) {
            expect(FURNITURE[kind].holds > 0, kind).toBe(FURNITURE[kind].sit);
            expect(layoutOf([0, 4, kind]).spots.filter(spot => spot.kind === "seat"), kind).toHaveLength(FURNITURE[kind].holds);
        }
        for (const spot of spots) {
            expect(spot.kind).toBe("seat");
            expect(spot.comfort).toBe(FURNITURE[spot.furniture ?? "pole"].comfort);
            expect(spot.drowsy).toBe(FURNITURE[spot.furniture ?? "pole"].drowsy);
            expect(spot.extraStops).toBe(FURNITURE[spot.furniture ?? "pole"].extraStops);
        }
    });

    it("offers standing room only in the empty cells beside a pole", () => {
        expect(layoutOf().spots).toEqual([]);
        const { spots } = layoutOf([2, 5, "pole"], [1, 5, "plant"]);
        expect(spots.map(spot => spot.cell)).toEqual([inTrain(FIRST, 2, 4), inTrain(FIRST, 3, 5), inTrain(FIRST, 2, 6)]);
        // The flower pot gives no standing room, but it is near enough to lift what the pole gives
        for (const spot of spots) {
            expect(spot.kind).toBe("stand");
            expect(spot.comfort).toBeCloseTo(STANDING_COMFORT + PLANT_BONUS);
        }
    });

    it("never makes standing room of a walkway, even beside a pole", () => {
        const { spots } = layoutOf([2, 5, "pole"], [2, 4, "walkway"], [2, 6, "walkway"]);
        expect(spots.map(spot => spot.cell)).toEqual([inTrain(FIRST, 1, 5), inTrain(FIRST, 3, 5)]);
    });

    it("never lets anyone stand in a doorway or at a gangway end", () => {
        // Beside the door in row 2, and beside the gangway end in row 0
        const cells = layoutOf([1, 2, "pole"], [1, 0, "pole"]).spots.map(spot => spot.cell);
        expect(cells).not.toContain(inTrain(FIRST, 0, 2));
        expect(cells).not.toContain(inTrain(FIRST, CENTRE, 0));
        expect(cells).toContain(inTrain(FIRST, 0, 0));
        expect(cells).toContain(inTrain(FIRST, CENTRE, 2));
    });

    it("adds the table bonus once to seats beside a table and not to seats further off", () => {
        const { spots } = layoutOf([1, 5, "table"], [0, 5, "seat"], [0, 6, "seat"], [2, 5, "seat"], [3, 5, "table"]);
        const comfortAt = (x: number, y: number): number | undefined => spots.find(spot => spot.cell === inTrain(FIRST, x, y))?.comfort;
        expect(comfortAt(0, 5)).toBeCloseTo(FURNITURE.seat.comfort + TABLE_BONUS);
        expect(comfortAt(2, 5)).toBeCloseTo(FURNITURE.seat.comfort + TABLE_BONUS);
        expect(comfortAt(0, 6)).toBeCloseTo(FURNITURE.seat.comfort);
    });

    it("lifts the places a flower pot reaches, diagonals included, and no others", () => {
        const { spots } = layoutOf([0, 5, "plant"], [2, 3, "seat"], [2, 7, "seat"], [3, 5, "seat"], [0, 8, "seat"]);
        const comfortAt = (x: number, y: number): number | undefined => spots.find(spot => spot.cell === inTrain(FIRST, x, y))?.comfort;
        expect(comfortAt(2, 3)).toBeCloseTo(FURNITURE.seat.comfort + PLANT_BONUS);
        expect(comfortAt(2, 7)).toBeCloseTo(FURNITURE.seat.comfort + PLANT_BONUS);
        expect(comfortAt(3, 5)).toBeCloseTo(FURNITURE.seat.comfort);
        expect(comfortAt(0, 8)).toBeCloseTo(FURNITURE.seat.comfort);
    });

    it("counts at most four flower pots for one place", () => {
        const pots = [0, 1, 3, 4].map((x): Item => [x, 5, "plant"]);
        const comfortOf = (...items: Item[]): number | undefined => layoutOf(...items, [2, 5, "seat"]).spots[0]?.comfort;
        expect(comfortOf(...pots.slice(0, 3))).toBeCloseTo(FURNITURE.seat.comfort + 3 * PLANT_BONUS);
        expect(comfortOf(...pots)).toBeCloseTo(FURNITURE.seat.comfort + PLANT_LIMIT * PLANT_BONUS);
        expect(comfortOf(...pots, [0, 6, "plant"])).toBeCloseTo(FURNITURE.seat.comfort + PLANT_LIMIT * PLANT_BONUS);
    });

    it("does not let a flower pot reach into the next car", () => {
        const train = { locos: ["basic" as const], cars: [carWith(1, "basic", [[1, 11, "plant"]]), carWith(2, "basic", [[1, 0, "seat"]])] };
        expect(buildLayout(train, null).spots[0]?.comfort).toBeCloseTo(FURNITURE.seat.comfort);
    });

    it("adds lighting and the average locomotive to everyone in the car", () => {
        const car = carWith(1, "basic");
        car.lighting = "warm";
        const layout = buildLayout({ locos: ["basic", "cargo"], cars: [car] }, null);
        const locos = (LOCOS.basic.appeal + LOCOS.cargo.appeal) / 2;
        expect(layout.carComfort[0]).toBeCloseTo(LIGHTING.warm.comfort + locos);
        expect(layout.carSpeed[0]).toBe(LIGHTING.warm.speed);
    });
});

describe("a place in a car", () => {
    it("finds the same seat again after the cars have changed places", () => {
        const front = carWith(7, "basic", [[0, 5, "seat"], [4, 6, "bunk"]]);
        const back = carWith(3, "cargo", [[1, 2, "comfy"]]);
        const before = buildLayout({ locos: ["basic"], cars: [front, back] }, null);
        const after = buildLayout({ locos: ["basic", "cargo"], cars: [back, front] }, { side: "left", length: 60 });
        const places = before.spots.map(spot => placeOf(before, spot));
        const bunk = { carId: 7, cell: 6 * TRAIN_WIDTH + 4 };
        expect(places).toEqual([{ carId: 7, cell: 5 * TRAIN_WIDTH }, bunk, bunk, { carId: 3, cell: 2 * TRAIN_WIDTH + 1 }]);
        // Both berths of the bunk are found, and they are different places to be in
        expect(seatsAt(after, bunk).map(index => after.spots[index]?.berth)).toEqual([0, 1]);
        expect(seatsAt(after, { carId: 7, cell: 0 })).toEqual([]);
        for (const place of places) {
            const spot = after.spots[seatAt(after, place)];
            expect(spot && placeOf(after, spot)).toEqual(place);
        }
    });

    it("is nowhere without that car, without the seat, or where there is only room to stand", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWith(1, "basic", [[1, 5, "pole"], [4, 5, "seat"]])] }, null);
        expect(seatAt(layout, { carId: 1, cell: 5 * TRAIN_WIDTH + 4 })).not.toBe(-1);
        expect(seatAt(layout, { carId: 2, cell: 5 * TRAIN_WIDTH + 4 })).toBe(-1);
        expect(seatAt(layout, { carId: 1, cell: 5 * TRAIN_WIDTH + 3 })).toBe(-1);
        expect(seatAt(layout, { carId: 1, cell: 5 * TRAIN_WIDTH })).toBe(-1);
    });
});

describe("inspectTrain", () => {
    it("counts the starter train's sixteen seats, all within reach", () => {
        expect(inspectTrain(starterTrain())).toEqual([{ seats: 16, standing: 0, cutOff: 0 }]);
    });

    it("counts a seat walled in by flower pots as cut off", () => {
        const car = carWith(1, "basic", [[0, 5, "seat"], [0, 4, "plant"], [1, 5, "plant"], [0, 6, "plant"], [4, 5, "seat"]]);
        expect(inspectTrain({ locos: ["basic"], cars: [car] })).toEqual([{ seats: 1, standing: 0, cutOff: 1 }]);
    });

    it("counts a seat that can only be reached over its own back as cut off", () => {
        const boxed: Item[] = [[0, 4, "plant"], [0, 6, "plant"]];
        const open = carWith(1, "basic", [...boxed, [0, 5, "seat", "right"]]);
        expect(inspectTrain({ locos: ["basic"], cars: [open] })).toEqual([{ seats: 1, standing: 0, cutOff: 0 }]);
        // Turned to face the wall, the only way in is across its back
        const shut = carWith(1, "basic", [...boxed, [0, 5, "seat", "left"]]);
        expect(inspectTrain({ locos: ["basic"], cars: [shut] })).toEqual([{ seats: 0, standing: 0, cutOff: 1 }]);
    });

    it("counts standing room apart from seats, car by car", () => {
        const cars = [carWith(1, "basic", [[2, 5, "pole"]]), carWith(2, "cargo", [[0, 0, "seat"]])];
        expect(inspectTrain({ locos: ["basic"], cars })).toEqual([
            { seats: 0, standing: 4, cutOff: 0 },
            { seats: 1, standing: 0, cutOff: 0 },
        ]);
    });
});
