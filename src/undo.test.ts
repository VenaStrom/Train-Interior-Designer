import { describe, expect, it } from "vitest";
import { buyCar, clearFurniture, moveCar, newRun, placeFurniture, setPrice, sleeperAt, turnFurniture } from "./run";
import { makeHistory, undoKey } from "./undo";

describe("the workshop's history", () => {
    it("takes back everything an action changed, and puts it back again", () => {
        const run = newRun(1);
        run.money = 5000;
        const before = structuredClone(run);
        const history = makeHistory(run);
        expect(buyCar(run, "subway")).toBe(true);
        history.settle();
        const after = structuredClone(run);

        expect(history.undo()).toBe(true);
        expect(run).toEqual(before);
        expect(history.redo()).toBe(true);
        expect(run).toEqual(after);
    });

    it("walks back through the steps one at a time, and stops at the start", () => {
        const run = newRun(1);
        const history = makeHistory(run);
        const start = run.price;
        for (const price of [start + 1, start + 2]) {
            setPrice(run, price);
            history.settle();
        }
        expect([history.undo(), run.price]).toEqual([true, start + 1]);
        expect([history.undo(), run.price]).toEqual([true, start]);
        expect([history.undo(), run.price]).toEqual([false, start]);
        expect([history.redo(), run.price]).toEqual([true, start + 1]);
        expect([history.redo(), run.price]).toEqual([true, start + 2]);
        expect([history.redo(), run.price]).toEqual([false, start + 2]);
    });

    it("counts everything between two settles as one step, as a drag is", () => {
        const run = newRun(1);
        const before = structuredClone(run);
        const history = makeHistory(run);
        for (const x of [0, 1, 2]) placeFurniture(run, 0, x, 8, "pole");
        clearFurniture(run, 0, 0, 3);
        history.settle();
        expect(history.undo()).toBe(true);
        expect(run).toEqual(before);
        expect(history.canUndo()).toBe(false);
    });

    it("leaves no step when nothing changed, or it was changed back", () => {
        const run = newRun(1);
        const history = makeHistory(run);
        history.settle();
        placeFurniture(run, 0, 0, 8, "pole");
        clearFurniture(run, 0, 0, 8);
        history.settle();
        expect(history.canUndo()).toBe(false);
    });

    it("keeps what can be redone until something else is done", () => {
        const run = newRun(1);
        const history = makeHistory(run);
        setPrice(run, run.price + 1);
        history.settle();
        history.undo();
        history.settle();
        expect(history.canRedo()).toBe(true);
        turnFurniture(run, 0, 0, 3);
        history.settle();
        expect(history.canRedo()).toBe(false);
        expect(history.redo()).toBe(false);
    });

    it("undoes a change nobody had settled yet", () => {
        const run = newRun(1);
        const history = makeHistory(run);
        const price = run.price;
        setPrice(run, price + 3);
        expect(history.undo()).toBe(true);
        expect(run.price).toBe(price);
    });

    it("knows nothing of the fields, so new ones are undone too, and gone where they did not exist", () => {
        const run = newRun(1) as ReturnType<typeof newRun> & { aboard?: { seat: number }[] };
        const history = makeHistory(run);
        run.aboard = [{ seat: 4 }];
        history.settle();
        run.aboard.push({ seat: 9 });
        history.settle();
        history.undo();
        expect(run.aboard).toEqual([{ seat: 4 }]);
        history.undo();
        expect("aboard" in run).toBe(false);
    });

    it("never frees the seat of someone aboard overnight, back or forth", () => {
        const run = newRun(1);
        run.money = 5000;
        run.overnight = [{ carId: 1, cell: 15, stops: 2, price: 8, fare: 8, willingness: 12, stepTicks: 4, comfort: 0.1, drowsy: 1 }];
        const history = makeHistory(run);
        const steps = [
            (): unknown => clearFurniture(run, 0, 0, 3), (): unknown => clearFurniture(run, 0, 1, 3),
            (): unknown => buyCar(run, "basic"), (): unknown => moveCar(run, 0, 1),
        ];
        const seatIsKept = (): void => {
            const at = run.train.cars.findIndex(car => car.id === 1);
            expect(run.train.cars[at]?.cells[15]).toBe("seat");
            expect(sleeperAt(run, at, 0, 3)).toBeDefined();
            expect(clearFurniture(run, at, 0, 3)).toBe(false);
        };
        for (const step of steps) {
            step();
            history.settle();
            seatIsKept();
        }
        while (history.undo()) seatIsKept();
        while (history.redo()) seatIsKept();
    });

    it("takes back a sale made in restructuring, and nothing of the debt", () => {
        const run = newRun(1);
        run.money = -100;
        run.restructuring = true;
        const history = makeHistory(run);
        clearFurniture(run, 0, 0, 3);
        history.settle();
        expect(history.undo()).toBe(true);
        expect([run.money, run.restructuring, run.train.cars[0]?.cells[15]]).toEqual([-100, true, "seat"]);
    });

    it("cannot be spoiled by what happens to the run after an undo", () => {
        const run = newRun(1);
        const history = makeHistory(run);
        placeFurniture(run, 0, 0, 8, "pole");
        history.settle();
        const placed = structuredClone(run);
        history.undo();
        history.redo();
        clearFurniture(run, 0, 0, 3);
        history.settle();
        history.undo();
        expect(run).toEqual(placed);
    });
});

describe("undoKey", () => {
    const press = (key: string, held: { ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}): ReturnType<typeof undoKey> =>
        undoKey({ key, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...held });

    it("undoes on Ctrl+Z and redoes on Ctrl+Shift+Z and Ctrl+Y", () => {
        expect(press("z", { ctrlKey: true })).toBe("undo");
        expect(press("Z", { ctrlKey: true, shiftKey: true })).toBe("redo");
        expect(press("y", { ctrlKey: true })).toBe("redo");
        expect(press("z", { metaKey: true })).toBe("undo");
    });

    it("leaves every other key alone", () => {
        expect(press("z")).toBeNull();
        expect(press("y")).toBeNull();
        expect(press("x", { ctrlKey: true })).toBeNull();
        expect(press("z", { ctrlKey: true, altKey: true })).toBeNull();
    });
});
