import { describe, expect, it } from "vitest";
import type { View } from "./render";
import { ART_CELL, ZOOM_STEPS, fitView, snapCell, toCanvas, toGrid, zoomFrom } from "./render";
import { buildLayout } from "./sim/layout";
import { starterTrain } from "./train";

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

    it("puts the front of the train at the left when sideways", () => {
        const view: View = { cell: 16, x: 0, y: 0, sideways: true };
        expect(toCanvas(view, 0, 5)[0]).toBeGreaterThan(toCanvas(view, 0, 0)[0]);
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
