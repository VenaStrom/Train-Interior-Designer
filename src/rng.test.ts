import { describe, expect, it } from "vitest";
import { clamp, makeRng, mixSeed, pick, randInt, randNormal, randRange, shuffle } from "./rng";

const SAMPLES = 5000;

describe("makeRng", () => {
    it("repeats the same stream from the same seed", () => {
        const a = makeRng(42);
        const b = makeRng(42);
        for (let i = 0; i < 100; i++) expect(a()).toBe(b());
    });

    it("gives different streams from different seeds", () => {
        const a = makeRng(1);
        const b = makeRng(2);
        expect(Array.from({ length: 5 }, a)).not.toEqual(Array.from({ length: 5 }, b));
    });

    it("stays in [0, 1) and averages about a half", () => {
        const rng = makeRng(7);
        const values = Array.from({ length: SAMPLES }, rng);
        expect(values.every(value => value >= 0 && value < 1)).toBe(true);
        expect(values.reduce((sum, value) => sum + value, 0) / SAMPLES).toBeCloseTo(0.5, 1);
    });
});

describe("mixSeed", () => {
    it("is repeatable and depends on every part and on their order", () => {
        expect(mixSeed(5, 1)).toBe(mixSeed(5, 1));
        expect(mixSeed(5, 1)).not.toBe(mixSeed(5, 2));
        expect(mixSeed(5, 1)).not.toBe(mixSeed(1, 5));
    });

    it("gives every day of many runs its own seed", () => {
        const seeds = new Set<number>();
        for (let run = 0; run < 50; run++) {
            for (let day = 0; day < 50; day++) seeds.add(mixSeed(run, day));
        }
        expect(seeds.size).toBe(2500);
    });
});

describe("drawing numbers", () => {
    it("draws whole numbers with both ends included", () => {
        const rng = makeRng(3);
        const seen = new Set(Array.from({ length: 500 }, () => randInt(rng, 2, 5)));
        expect([...seen].sort()).toEqual([2, 3, 4, 5]);
    });

    it("keeps a range between its ends", () => {
        const rng = makeRng(4);
        for (let i = 0; i < 500; i++) {
            const value = randRange(rng, -2, 3);
            expect(value).toBeGreaterThanOrEqual(-2);
            expect(value).toBeLessThan(3);
        }
    });

    it("draws normal numbers with the mean and deviation asked for", () => {
        const rng = makeRng(5);
        const values = Array.from({ length: SAMPLES }, () => randNormal(rng, 10, 3));
        const mean = values.reduce((sum, value) => sum + value, 0) / SAMPLES;
        const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / SAMPLES;
        expect(Math.abs(mean - 10)).toBeLessThan(0.2);
        expect(Math.abs(Math.sqrt(variance) - 3)).toBeLessThan(0.2);
    });
});

describe("picking and shuffling", () => {
    it("picks every item sooner or later and refuses an empty list", () => {
        const rng = makeRng(6);
        const seen = new Set(Array.from({ length: 200 }, () => pick(rng, ["a", "b", "c"])));
        expect(seen.size).toBe(3);
        expect(() => pick(rng, [])).toThrow();
    });

    it("shuffles in place without losing anything", () => {
        const items = Array.from({ length: 20 }, (_, i) => i);
        const shuffled = shuffle(makeRng(8), items);
        expect(shuffled).toBe(items);
        expect(shuffled).not.toEqual(Array.from({ length: 20 }, (_, i) => i));
        expect([...shuffled].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    });
});

describe("clamp", () => {
    it("holds a value between its limits", () => {
        expect(clamp(-1, 0, 1)).toBe(0);
        expect(clamp(0.4, 0, 1)).toBe(0.4);
        expect(clamp(9, 0, 1)).toBe(1);
    });
});
