import { describe, expect, it } from "vitest";
import type { FurnitureKind } from "./catalogue";
import { CARS, PLANT_RADIUS } from "./catalogue";
import { helpedBy, reachOf, walledAround } from "./hints";
import type { Car, Facing } from "./train";
import { TRAIN_WIDTH, makeCar } from "./train";

type Item = [x: number, y: number, kind: FurnitureKind, facing?: Facing];

const carWith = (...items: Item[]): Car => {
    const car = makeCar(1, "basic");
    for (const [x, y, item, facing] of items) {
        car.cells[y * TRAIN_WIDTH + x] = item;
        car.facing[y * TRAIN_WIDTH + x] = facing ?? "forward";
    }
    return car;
};

const sorted = <T extends { x: number; y: number }>(cells: T[]): T[] => [...cells].sort((a, b) => a.y - b.y || a.x - b.x);

describe("what a table helps", () => {
    it("is the seats beside it now, and the empty cells beside it once a seat goes there", () => {
        const car = carWith([1, 5, "seat"], [2, 4, "comfy"], [3, 5, "pole"], [3, 6, "seat"]);
        expect(sorted(helpedBy(car, 2, 5, "table"))).toEqual([
            { x: 2, y: 4, now: true },
            { x: 1, y: 5, now: true },
            { x: 2, y: 6, now: false },
        ]);
    });

    it("leaves out doors and whatever is outside the car", () => {
        const doorRow = CARS.basic.doorRows[0] ?? -1;
        const cells = helpedBy(carWith(), 0, doorRow + 1, "table");
        expect(sorted(cells)).toEqual([{ x: 1, y: doorRow + 1, now: false }, { x: 0, y: doorRow + 2, now: false }]);
    });
});

describe("what a pole helps", () => {
    it("is the empty floor beside it, and nothing that is taken", () => {
        const car = carWith([1, 5, "seat"], [2, 4, "table"]);
        expect(sorted(helpedBy(car, 2, 5, "pole"))).toEqual([{ x: 3, y: 5, now: true }, { x: 2, y: 6, now: true }]);
    });
});

describe("what a flower pot helps", () => {
    it("reaches a block round itself that stops at the walls of the car", () => {
        expect(reachOf(carWith(), 2, 5, "plant")).toEqual({ x: 0, y: 5 - PLANT_RADIUS, across: TRAIN_WIDTH, along: 2 * PLANT_RADIUS + 1 });
        expect(reachOf(carWith(), 0, 0, "plant")).toEqual({ x: 0, y: 0, across: PLANT_RADIUS + 1, along: PLANT_RADIUS + 1 });
        expect(reachOf(carWith(), 4, CARS.basic.length - 1, "plant"))
            .toEqual({ x: 4 - PLANT_RADIUS, y: CARS.basic.length - 1 - PLANT_RADIUS, across: PLANT_RADIUS + 1, along: PLANT_RADIUS + 1 });
        expect(reachOf(carWith(), 2, 5, "table")).toBeNull();
    });

    it("is the seats inside its reach and none outside it", () => {
        const car = carWith([0, 3, "seat"], [4, 7, "bunk"], [1, 5, "pole"], [0, 8, "seat"]);
        expect(sorted(helpedBy(car, 2, 5, "plant"))).toEqual([{ x: 0, y: 3, now: true }, { x: 4, y: 7, now: true }]);
    });

    it("only would help a seat that already has every pot that counts", () => {
        const pots: Item[] = [[0, 4, "plant"], [1, 4, "plant"], [3, 4, "plant"], [4, 4, "plant"]];
        const car = carWith(...pots, [2, 5, "seat"]);
        expect(helpedBy(car, 2, 6, "plant")).toEqual([{ x: 2, y: 5, now: false }]);
        // One of the four itself still counts: without it the seat would have three
        expect(helpedBy(car, 0, 4, "plant")).toEqual([{ x: 2, y: 5, now: true }]);
    });
});

describe("the solid edges round the cursor", () => {
    it("lists the pieces with walls in the nine cells, and marks the one pointed at", () => {
        const car = carWith([2, 5, "comfy", "left"], [1, 4, "seat"], [3, 6, "table"], [2, 7, "seat"]);
        expect(sorted(walledAround(car, 2, 5, null))).toEqual([
            { x: 1, y: 4, kind: "seat", facing: "forward", pointed: false },
            { x: 2, y: 5, kind: "comfy", facing: "left", pointed: true },
        ]);
    });

    it("shows what is about to be placed and not what it would replace", () => {
        const car = carWith([2, 5, "comfy", "left"]);
        expect(walledAround(car, 2, 5, { kind: "bunk", facing: "right" })).toEqual([{ x: 2, y: 5, kind: "bunk", facing: "right", pointed: true }]);
        expect(walledAround(car, 2, 5, { kind: "pole", facing: "forward" })).toEqual([]);
    });

    it("does not look outside the car", () => {
        expect(walledAround(carWith([0, 0, "seat"]), 0, 0, null)).toEqual([{ x: 0, y: 0, kind: "seat", facing: "forward", pointed: true }]);
    });
});
