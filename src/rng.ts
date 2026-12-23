/** A source of numbers in [0, 1), like Math.random, but repeatable from a seed. */
export type Rng = () => number;

/** Mulberry32: small, fast and plenty random for crowds and routes. */
export const makeRng = (seed: number): Rng => {
    let state = seed >>> 0;
    return (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

/** Folds several numbers into one seed, so each day of a run gets its own stream that a reload reproduces. */
export const mixSeed = (...parts: number[]): number => {
    let hash = 0x811c9dc5;
    for (const part of parts) {
        hash ^= part >>> 0;
        hash = Math.imul(hash, 0x01000193) >>> 0;
        hash ^= hash >>> 13;
    }
    return hash >>> 0;
};

export const randRange = (rng: Rng, min: number, max: number): number => min + rng() * (max - min);

/** A whole number from min to max, both included. */
export const randInt = (rng: Rng, min: number, max: number): number => Math.floor(randRange(rng, min, max + 1));

export const pick = <T>(rng: Rng, items: readonly T[]): T => {
    const item = items[Math.floor(rng() * items.length)];
    if (item === undefined) throw new Error("Cannot pick from an empty list");
    return item;
};

/** Normally distributed, by Box-Muller. */
export const randNormal = (rng: Rng, mean: number, deviation: number): number => {
    const u = Math.max(rng(), 1e-9);
    const v = rng();
    return mean + deviation * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

/** Shuffles in place and returns the same array. */
export const shuffle = <T>(rng: Rng, items: T[]): T[] => {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const a = items[i];
        const b = items[j];
        if (a === undefined || b === undefined) continue;
        items[i] = b;
        items[j] = a;
    }
    return items;
};

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
