import { describe, expect, it } from "vitest";
import { clock, money, percent, signed, wheelSteps } from "./dom";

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
