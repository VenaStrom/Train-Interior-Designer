import { describe, expect, it } from "vitest";
import { clock, money, percent, signed, wheelMeaning, wheelSteps } from "./dom";

const wheel = (deltaY: number, ctrlKey = false): WheelEvent => ({ deltaY, ctrlKey }) as WheelEvent;

describe("wheelSteps", () => {
    it("zooms in a step for one notch of a mouse wheel away from the user, and out for one towards", () => {
        const steps = wheelSteps();
        expect(steps(wheel(-100))).toBe(1);
        expect(steps(wheel(100))).toBe(-1);
    });

    it("adds up the small nudges of a touchpad until they come to a step", () => {
        const steps = wheelSteps();
        expect([-25, -25, -25].map(delta => steps(wheel(delta)))).toEqual([0, 0, 1]);
        // And starts counting again from nothing
        expect(steps(wheel(-25))).toBe(0);
    });

    it("needs far less travel for a pinch, which arrives with ctrl held", () => {
        const steps = wheelSteps();
        expect([-7, -7, -7].map(delta => steps(wheel(delta, true)))).toEqual([0, 0, 1]);
        expect([7, 7, 7].map(delta => steps(wheel(delta, true)))).toEqual([0, 0, -1]);
        expect([-7, -7, -7].map(delta => wheelSteps()(wheel(delta)))).toEqual([0, 0, 0]);
    });

    it("forgets what it had added up when the direction turns", () => {
        const steps = wheelSteps();
        expect([-50, 50, -50].map(delta => steps(wheel(delta)))).toEqual([0, 0, 0]);
    });
});

/**
 * A wheel event from a browser that, like Firefox, gives a mouse wheel in lines only to a page that asks for the
 * unit first, and otherwise turns it into pixels.
 */
const firefoxNotch = (lines: number, ctrlKey = false): WheelEvent => {
    let unit: "lines" | "pixels" | null = null;
    return {
        ctrlKey,
        deltaX: 0,
        timeStamp: 0,
        get deltaMode() {
            unit ??= "lines";
            return unit === "lines" ? 1 : 0;
        },
        get deltaY() {
            unit ??= "pixels";
            return unit === "lines" ? lines : lines * 16;
        },
    } as WheelEvent;
};

describe("wheelSteps with a wheel counted in lines", () => {
    it("zooms a step for each notch, small as the numbers are", () => {
        const steps = wheelSteps();
        expect([-3, -3, 3].map(lines => steps(firefoxNotch(lines)))).toEqual([1, 1, -1]);
        expect(steps(firefoxNotch(-3, true))).toBe(1);
    });
});

describe("wheelMeaning", () => {
    const nudge = (deltaX: number, deltaY: number, timeStamp = 0, ctrlKey = false): WheelEvent =>
        ({ deltaMode: 0, deltaX, deltaY, timeStamp, ctrlKey }) as WheelEvent;

    it("zooms for a mouse wheel counted in lines, asking for the unit before the travel", () => {
        const event = firefoxNotch(3);
        expect(wheelMeaning()(event)).toBe("zoom");
        expect(event.deltaY).toBe(3);
        // Even straight after panning
        const meaning = wheelMeaning();
        expect(meaning(nudge(0, 4))).toBe("pan");
        expect(meaning(firefoxNotch(3))).toBe("zoom");
    });

    it("pans for the small or sideways amounts of a touchpad", () => {
        for (const [x, y] of [[0, 2], [0, -14.5], [7, 0], [-80, 3], [120, 120]] as const) expect(wheelMeaning()(nudge(x, y))).toBe("pan");
    });

    it("zooms for a pinch, however small, and in the middle of panning", () => {
        const meaning = wheelMeaning();
        expect(meaning(nudge(3, 5, 0))).toBe("pan");
        expect(meaning(nudge(0, -2, 10, true))).toBe("zoom");
    });

    it("zooms for the whole notches of a mouse wheel counted in pixels", () => {
        const meaning = wheelMeaning();
        expect([120, -120, 100, 66.7].map((y, i) => meaning(nudge(0, y, i * 20)))).toEqual(["zoom", "zoom", "zoom", "zoom"]);
    });

    it("goes on panning through a quick swipe until the fingers rest", () => {
        const meaning = wheelMeaning();
        expect([[8, 0], [90, 16], [140, 32], [120, 210]].map(([y = 0, at = 0]) => meaning(nudge(0, y, at)))).toEqual(["pan", "pan", "pan", "pan"]);
        expect(meaning(nudge(0, 120, 1000))).toBe("zoom");
    });
});

describe("how numbers are written", () => {
    it("writes money whole, with a sign when asked", () => {
        expect(money(1234.4)).toBe("1,234");
        expect(signed(250)).toBe("+250");
        expect(signed(-1250)).toBe("-1,250");
        expect(signed(0)).toBe("+0");
    });

    it("writes shares as whole percents and seconds as minutes and seconds", () => {
        expect(percent(0.456)).toBe("46%");
        expect(clock(0)).toBe("0:00");
        expect(clock(65.4)).toBe("1:05");
        expect(clock(-3)).toBe("0:00");
    });
});
