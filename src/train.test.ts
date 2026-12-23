import { describe, expect, it } from "vitest";
import type { CarKind } from "./catalogue";
import { CARS, CAR_KINDS, FURNITURE, LOCOS } from "./catalogue";
import type { Train } from "./train";
import {
    CENTRE, MAX_SPEED, MIN_SPEED, TRAIN_WIDTH,
    canBuild, carResale, cellAt, dailyUpkeep, furnitureValue, locoResale, makeCar, potsNear, powerOf, speedFactor, starterTrain, trainLength, turned, unitsOf, wallsOf, weightOf,
} from "./train";

const trainOf = (locos: Train["locos"], ...cars: CarKind[]): Train => ({ locos, cars: cars.map((kind, i) => makeCar(i + 1, kind)) });

describe("lengths", () => {
    it("puts one coupling row between every two vehicles", () => {
        const units = unitsOf(trainOf(["basic", "cargo"], "basic", "cargo"));
        expect(units.map(unit => unit.type)).toEqual(["loco", "loco", "car", "car"]);
        expect(units.map(unit => unit.offset)).toEqual([0, 9, 19, 32]);
        expect(units.map(unit => unit.index)).toEqual([0, 1, 0, 1]);
    });

    it("measures the train without a coupling hanging off the back", () => {
        expect(trainLength(starterTrain())).toBe(21);
        expect(trainLength(trainOf(["basic", "cargo"], "basic", "cargo"))).toBe(48);
        expect(trainLength(trainOf([]))).toBe(0);
    });
});

describe("power and speed", () => {
    it("gives the first locomotive full power and stacks the rest by their own modifier", () => {
        expect(powerOf([])).toBe(0);
        expect(powerOf(["basic"])).toBe(100);
        expect(powerOf(["basic", "basic"])).toBeCloseTo(180);
        expect(powerOf(["basic", "basic", "basic"])).toBeCloseTo(244);
        expect(powerOf(["cargo", "cargo"])).toBeCloseTo(450);
        expect(powerOf(["basic", "cargo"])).toBeCloseTo(370);
        expect(powerOf(["cargo", "basic"])).toBeCloseTo(260);
    });

    it("runs at power over weight between the slowest and fastest speeds", () => {
        const four = trainOf(["basic"], "basic", "basic", "basic", "basic");
        expect(weightOf(four)).toBe(120);
        expect(speedFactor(four)).toBeCloseTo(100 / 120);
        expect(speedFactor(four, 0.7)).toBeCloseTo(70 / 120);
    });

    it("clamps the speed at both ends", () => {
        expect(speedFactor(starterTrain())).toBe(MAX_SPEED);
        expect(speedFactor(trainOf(["basic"]))).toBe(MAX_SPEED);
        expect(speedFactor(trainOf([], "basic"))).toBe(MIN_SPEED);
        expect(speedFactor(trainOf(["basic"], ...new Array<CarKind>(12).fill("cargo")))).toBe(MIN_SPEED);
    });
});

describe("canBuild", () => {
    it("refuses every door cell but allows the cell inside it", () => {
        for (const kind of CAR_KINDS) {
            for (const row of CARS[kind].doorRows) {
                expect(canBuild(kind, 0, row)).toBe(false);
                expect(canBuild(kind, TRAIN_WIDTH - 1, row)).toBe(false);
                expect(canBuild(kind, 1, row)).toBe(true);
            }
        }
    });

    it("refuses the gangway ends only in cars with a way through", () => {
        expect(canBuild("basic", CENTRE, 0)).toBe(false);
        expect(canBuild("basic", CENTRE, 11)).toBe(false);
        expect(canBuild("basic", CENTRE, 1)).toBe(true);
        expect(canBuild("cargo", CENTRE, 0)).toBe(true);
        expect(canBuild("cargo", CENTRE, 15)).toBe(true);
    });

    it("refuses anything outside the car", () => {
        expect(canBuild("basic", -1, 5)).toBe(false);
        expect(canBuild("basic", TRAIN_WIDTH, 5)).toBe(false);
        expect(canBuild("basic", 1, -1)).toBe(false);
        expect(canBuild("basic", 1, 12)).toBe(false);
    });
});

describe("money in the train", () => {
    it("returns half the shell and all of the furniture when a car is sold", () => {
        const car = makeCar(1, "basic");
        expect(carResale(car)).toBe(CARS.basic.price / 2);
        car.cells[0] = "seat";
        car.cells[1] = "plant";
        expect(furnitureValue(car)).toBe(FURNITURE.seat.price + FURNITURE.plant.price);
        expect(carResale(car)).toBe(CARS.basic.price / 2 + FURNITURE.seat.price + FURNITURE.plant.price);
    });

    it("returns half the price of a locomotive", () => {
        expect(locoResale("basic")).toBe(LOCOS.basic.price / 2);
        expect(locoResale("cargo")).toBe(LOCOS.cargo.price / 2);
    });

    it("charges upkeep for every vehicle", () => {
        expect(dailyUpkeep(trainOf(["basic", "cargo"], "subway", "cargo"))).toBe(LOCOS.basic.upkeep + LOCOS.cargo.upkeep + CARS.subway.upkeep + CARS.cargo.upkeep);
    });
});

describe("facings", () => {
    it("turn clockwise seen from above, and come back round either way", () => {
        expect(turned("forward")).toBe("right");
        expect(turned("left")).toBe("forward");
        expect(turned("forward", -1)).toBe("left");
        expect(turned("right", 2)).toBe("left");
        expect(turned("backward", 4)).toBe("backward");
    });
});

describe("solid edges", () => {
    it("turn with the piece: a seat's back is behind it whichever way it faces", () => {
        expect(wallsOf("seat", "forward")).toEqual([[0, 1]]);
        expect(wallsOf("seat", "right")).toEqual([[-1, 0]]);
        expect(wallsOf("seat", "backward")).toEqual([[0, -1]]);
        expect(wallsOf("seat", "left")).toEqual([[1, 0]]);
    });

    it("leave a comfy seat open only at the front, and a pole with none at all", () => {
        expect(wallsOf("comfy", "forward")).toHaveLength(3);
        expect(wallsOf("comfy", "forward")).not.toContainEqual([0, -1]);
        expect(wallsOf("comfy", "right")).not.toContainEqual([1, 0]);
        expect(wallsOf("pole", "forward")).toEqual([]);
    });
});

describe("potsNear", () => {
    it("counts the flower pots within reach, diagonals included, and can leave one cell out", () => {
        const car = makeCar(1, "basic");
        car.cells[5 * TRAIN_WIDTH] = "plant";
        car.cells[7 * TRAIN_WIDTH + 4] = "plant";
        car.cells[5 * TRAIN_WIDTH + 1] = "table";
        expect(potsNear(car, 2, 5)).toBe(2);
        expect(potsNear(car, 2, 3)).toBe(1);
        expect(potsNear(car, 3, 5)).toBe(1);
        expect(potsNear(car, 2, 5, 5 * TRAIN_WIDTH)).toBe(1);
        expect(potsNear(car, 2, 10)).toBe(0);
    });
});

describe("starterTrain", () => {
    it("has sixteen seats, all of them where building is allowed", () => {
        const car = starterTrain().cars[0];
        if (!car) throw new Error("The starter train has no car");
        let seats = 0;
        for (let y = 0; y < CARS[car.kind].length; y++) {
            for (let x = 0; x < TRAIN_WIDTH; x++) {
                if (cellAt(car, x, y) === null) continue;
                seats++;
                expect(cellAt(car, x, y)).toBe("seat");
                expect(canBuild(car.kind, x, y)).toBe(true);
            }
        }
        expect(seats).toBe(16);
    });

    it("hands out a fresh car every time", () => {
        const first = starterTrain();
        first.cars[0]?.cells.fill(null);
        expect(starterTrain()).not.toEqual(first);
    });
});
