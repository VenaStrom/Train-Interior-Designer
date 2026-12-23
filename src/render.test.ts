import { describe, expect, it } from "vitest";
import type { View } from "./render";
import {
    ART_CELL, ZOOM_STEPS, berthShift, fitView, passengerLook, quartersOf, scrollView, sleepingFigures, snapCell, toCanvas, toGrid, zoomFrom,
} from "./render";
import { TRAIN_X, buildLayout, cellOf } from "./sim/layout";
import type { Facing } from "./train";
import { FACINGS, STEP, TRAIN_WIDTH, starterTrain, turned } from "./train";

describe("zoomFrom", () => {
    it("moves one step at a time and stops at both ends", () => {
        expect(zoomFrom(ART_CELL, 1)).toBe(ART_CELL * 2);
        expect(zoomFrom(ART_CELL, -1)).toBe(ART_CELL * 3 / 4);
        expect(zoomFrom(ART_CELL, -250)).toBe(ART_CELL * 3 / 4);
        expect(zoomFrom(ART_CELL * 4, 1)).toBe(ART_CELL * 4);
        expect(zoomFrom(ART_CELL / 4, -1)).toBe(ART_CELL / 4);
    });
});

describe("the view", () => {
    const views: View[] = [
        { cell: 32, x: 40, y: 12, sideways: false },
        { cell: 16, x: -30, y: 100, sideways: true },
    ];

    it("finds the cell a point is in, upright and sideways", () => {
        for (const view of views) {
            for (const [gridX, gridY] of [[0, 0], [3, 9], [10, 20]] as const) {
                const [x, y] = toCanvas(view, gridX, gridY);
                expect(toGrid(view, x + 1, y + 1)).toEqual([gridX, gridY]);
                expect(toGrid(view, x + view.cell - 1, y + view.cell - 1)).toEqual([gridX, gridY]);
            }
        }
    });

    it("scrolls like a page, the picture going the other way, turned or not", () => {
        for (const view of views) {
            expect(scrollView(view, 10, -4)).toEqual({ ...view, x: view.x - 10, y: view.y + 4 });
        }
    });

    it("puts the front of the train at the left when sideways", () => {
        const view: View = { cell: 16, x: 0, y: 0, sideways: true };
        expect(toCanvas(view, 0, 5)[0]).toBeGreaterThan(toCanvas(view, 0, 0)[0]);
    });
});

describe("how a passenger is drawn", () => {
    const always = (): boolean => true;
    /** Someone taking a step from a cell, between ticks 10 and 14. */
    const stepping = (x: number, y: number, heading: Facing = "right"): Parameters<typeof passengerLook>[0] =>
        ({ heading, fromCell: cellOf(x, y), moveStart: 10, moveEnd: 14 });

    it("puts the other foot forward each step, whichever way the steps go", () => {
        const frames = [[4, 5], [5, 5], [5, 6], [5, 7], [4, 7]].map(([x = 0, y = 0]) => passengerLook(stepping(x, y), 12, always).frame);
        expect(frames).toEqual(["passenger-walk-2", "passenger-walk-1", "passenger-walk-2", "passenger-walk-1", "passenger-walk-2"]);
    });

    it("walks only while a step is under way", () => {
        const frameAt = (tick: number): string => passengerLook(stepping(5, 5), tick, always).frame;
        expect([10, 13.9].map(frameAt)).toEqual(["passenger-walk-1", "passenger-walk-1"]);
        expect([14, 30].map(frameAt)).toEqual(["passenger", "passenger"]);
    });

    it("stands in for a walking picture that has no art", () => {
        expect(passengerLook(stepping(5, 5), 12, () => false).frame).toBe("passenger");
        expect(passengerLook(stepping(5, 5), 12, frame => frame !== "passenger-walk-2").frame).toBe("passenger-walk-1");
        expect(passengerLook(stepping(4, 5), 12, frame => frame !== "passenger-walk-2").frame).toBe("passenger");
    });

    it("turns the picture a quarter clockwise for each way round from the front of the train", () => {
        expect(FACINGS.map(facing => passengerLook(stepping(5, 5, facing), 12, always).turns)).toEqual([0, 1, 2, 3]);
        expect(passengerLook(stepping(5, 5, "left"), 99, always).turns).toBe(3);
    });

    it("points the picture the way the step goes on the canvas, upright and sideways", () => {
        for (const sideways of [false, true]) {
            const view: View = { cell: 1, x: 0, y: 0, sideways };
            for (const facing of FACINGS) {
                const [fromX, fromY] = toCanvas(view, 5, 5);
                const [toX, toY] = toCanvas(view, 5 + STEP[facing][0], 5 + STEP[facing][1]);
                // Art faces up, which is what "forward" is on an upright canvas
                const [x, y] = STEP[turned("forward", quartersOf(FACINGS.indexOf(facing), sideways))];
                expect([toX - fromX, toY - fromY]).toEqual([x, y]);
            }
        }
    });
});

describe("people aboard overnight", () => {
    it("are drawn in their places, at rest and turned the way the seat faces", () => {
        const train = starterTrain();
        train.cars[0]?.facing.fill("left", 4 * TRAIN_WIDTH, 5 * TRAIN_WIDTH);
        const places = [{ carId: 1, cell: 3 * TRAIN_WIDTH }, { carId: 1, cell: 4 * TRAIN_WIDTH + 3 }];
        const figures = sleepingFigures(buildLayout(train, null), places);
        // The car starts nine rows down, behind the locomotive
        expect(figures.map(({ cell, heading, state }) => [cell, heading, state])).toEqual([
            [cellOf(TRAIN_X, 12), "forward", "settled"], [cellOf(TRAIN_X + 3, 13), "left", "settled"],
        ]);
        for (const figure of figures) expect(passengerLook(figure, 0, () => true).frame).toBe("passenger");
    });

    it("lie two to a bunk, each in a berth, and no more than it holds", () => {
        const train = starterTrain();
        const car = train.cars[0];
        if (!car) throw new Error("The starter train has no car");
        car.cells[8 * TRAIN_WIDTH] = "bunk";
        const place = { carId: 1, cell: 8 * TRAIN_WIDTH };
        const figures = sleepingFigures(buildLayout(train, null), [place, place, place, { carId: 1, cell: 3 * TRAIN_WIDTH }]);
        expect(figures.map(({ cell, berth }) => [cell, berth])).toEqual([
            [cellOf(TRAIN_X, 17), 0], [cellOf(TRAIN_X, 17), 1], [cellOf(TRAIN_X, 12), -1],
        ]);
    });

    it("draws the two in a bunk a quarter of a cell to either side of the way it faces, and everyone else in the middle", () => {
        expect(berthShift(-1, 0, false)).toEqual([0, 0]);
        for (const sideways of [false, true]) {
            for (const facing of FACINGS) {
                const turns = FACINGS.indexOf(facing);
                const [aheadX, aheadY] = STEP[turned("forward", quartersOf(turns, sideways))];
                const [oneX, oneY] = berthShift(0, turns, sideways);
                const [twoX, twoY] = berthShift(1, turns, sideways);
                expect(Math.hypot(oneX, oneY)).toBeCloseTo(0.25);
                expect([twoX, twoY]).toEqual([-oneX, -oneY]);
                // Across the way the piece faces, never along it
                expect(oneX * aheadX + oneY * aheadY).toBeCloseTo(0);
            }
        }
    });

    it("are not drawn where there is no seat for them", () => {
        expect(sleepingFigures(buildLayout(starterTrain(), null), [{ carId: 1, cell: 0 }, { carId: 2, cell: 3 * TRAIN_WIDTH }])).toEqual([]);
    });
});

describe("cell sizes", () => {
    it("snaps down to a zoom step", () => {
        expect(snapCell(ART_CELL * 2 + 5)).toBe(ART_CELL * 2);
        expect(snapCell(ART_CELL - 1)).toBe(ART_CELL * 3 / 4);
        expect(snapCell(0.5)).toBe(ZOOM_STEPS[0]);
        expect(snapCell(9999)).toBe(ZOOM_STEPS.at(-1));
    });

    it("draws art at whole multiples once a cell is as big as the art", () => {
        for (const step of ZOOM_STEPS) if (step >= ART_CELL) expect(step % ART_CELL).toBe(0);
    });

    it("fits the train on the canvas at a zoom step, centred", () => {
        const layout = buildLayout(starterTrain(), { side: "left", length: 30 });
        for (const sideways of [false, true]) {
            const view = fitView(layout, 1600, 800, sideways);
            expect(ZOOM_STEPS).toContain(view.cell);
            const across = (sideways ? layout.height : layout.width) * view.cell;
            expect(view.x).toBeCloseTo((1600 - across) / 2);
            expect(view.x).toBeGreaterThanOrEqual(0);
        }
    });
});
