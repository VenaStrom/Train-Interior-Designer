import { describe, expect, it } from "vitest";
import { CAR_KINDS, FURNITURE_KINDS } from "../catalogue";
import { MAX_CARS, MAX_LOCOS } from "../run";
import type { Car } from "../train";
import { TRAIN_WIDTH, makeCar, starterTrain } from "../train";
import { FLOOR_COST, SEAT_COST, TRAIN_X, buildLayout, cellOf, enterCostOf } from "./layout";
import { UNREACHABLE, distanceField } from "./paths";

/** Row the only car starts at, behind one basic locomotive. */
const FIRST = 9;
const at = (x: number, y: number): number => cellOf(TRAIN_X + x, FIRST + y);

/** A car whose row 5 is filled right across. Seats face sideways, so their backs are not in the way along the car. */
const carWithRow = (kind: "seat" | "plant"): Car => {
    const car = makeCar(1, "basic");
    for (let x = 0; x < TRAIN_WIDTH; x++) {
        car.cells[5 * TRAIN_WIDTH + x] = kind;
        car.facing[5 * TRAIN_WIDTH + x] = "right";
    }
    return car;
};

describe("distanceField", () => {
    it("grows by the cost of open floor for each step over it", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [makeCar(1, "basic")] }, null);
        const field = distanceField(layout, [at(2, 5)]);
        expect(field[at(2, 5)]).toBe(0);
        expect(field[at(2, 6)]).toBe(FLOOR_COST);
        expect(field[at(4, 8)]).toBe(5 * FLOOR_COST);
    });

    it("charges more for going through a seat", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWithRow("seat")] }, null);
        const field = distanceField(layout, [at(2, 3)]);
        expect(field[at(2, 4)]).toBe(FLOOR_COST);
        // Entering the seat's row is dear for whoever comes from behind it
        expect(field[at(2, 5)]).toBe(2 * FLOOR_COST);
        expect(field[at(2, 6)]).toBe(2 * FLOOR_COST + SEAT_COST);
    });

    it("goes round a seat when the way round is cheaper", () => {
        const car = makeCar(1, "basic");
        car.cells[5 * TRAIN_WIDTH + 2] = "seat";
        const field = distanceField(buildLayout({ locos: ["basic"], cars: [car] }, null), [at(2, 4)]);
        expect(field[at(2, 6)]).toBe(4 * FLOOR_COST);
    });

    it("changes along every step by exactly what the step costs, or less", () => {
        const layout = buildLayout(starterTrain(), { side: "left", length: 30 });
        const field = distanceField(layout, layout.exits);
        layout.adjacent.forEach((others, cell) => {
            if (others.length === 0 || field[cell] === 0) return;
            const best = Math.min(...others.map(other => (field[other] ?? UNREACHABLE) + (layout.enterCost[other] ?? 0)));
            expect(field[cell]).toBe(best);
        });
    });

    it("measures to the nearest of several targets", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [makeCar(1, "basic")] }, null);
        const field = distanceField(layout, [at(2, 1), at(2, 10)]);
        expect(field[at(2, 3)]).toBe(2 * FLOOR_COST);
        expect(field[at(2, 8)]).toBe(2 * FLOOR_COST);
    });

    it("holds UNREACHABLE behind a wall, inside furniture and outside the train", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWithRow("plant")] }, null);
        const field = distanceField(layout, [at(2, 3)]);
        expect(field[at(2, 4)]).toBe(FLOOR_COST);
        expect(field[at(2, 5)]).toBe(UNREACHABLE);
        expect(field[at(2, 6)]).toBe(UNREACHABLE);
        expect(field[cellOf(0, 0)]).toBe(UNREACHABLE);
        expect(field[cellOf(TRAIN_X, 0)]).toBe(UNREACHABLE);
    });

    it("has numbers large enough for the longest way through the longest train there can be", () => {
        for (const kind of FURNITURE_KINDS) expect(enterCostOf(kind), kind).toBeLessThanOrEqual(0xff);
        for (const kind of CAR_KINDS) {
            const cars = Array.from({ length: MAX_CARS }, (_, index) => {
                const car = makeCar(index, kind);
                car.cells.fill("table");
                return car;
            });
            // Longer than the platform of any line. No path enters a cell twice, so none costs more than all of them together
            const layout = buildLayout({ locos: new Array<"cargo">(MAX_LOCOS).fill("cargo"), cars }, { side: "left", length: 200 });
            expect(layout.enterCost.reduce((sum, cost) => sum + cost, 0), kind).toBeLessThan(UNREACHABLE);
        }
    });

    it("reaches nothing without a target anyone can stand on", () => {
        const layout = buildLayout({ locos: ["basic"], cars: [carWithRow("plant")] }, null);
        expect(distanceField(layout, []).every(distance => distance === UNREACHABLE)).toBe(true);
        expect(distanceField(layout, [at(2, 5)]).every(distance => distance === UNREACHABLE)).toBe(true);
    });
});
