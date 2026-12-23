import type { Layout } from "./layout";

/** What a distance field holds for a cell nothing can be reached from. */
export const UNREACHABLE = 0xffff;

/**
 * How far every cell is from the nearest of `targets`, counted in what the steps cost.
 * A passenger then only has to step to whichever neighbour has the smaller number.
 */
export const distanceField = (layout: Layout, targets: readonly number[]): Uint16Array => {
    const field = new Uint16Array(layout.tiles.length).fill(UNREACHABLE);
    const queue: number[] = [];
    for (const target of targets) {
        if (layout.enterCost[target] === 0) continue;
        field[target] = 0;
        queue.push(target);
    }

    // Costs are 1 or a small number, so relaxing from a plain queue settles quickly
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head] ?? -1;
        // Stepping from a neighbour into this cell costs what this cell costs to enter
        const through = (field[cell] ?? UNREACHABLE) + (layout.enterCost[cell] ?? 1);
        for (const other of layout.adjacent[cell] ?? []) {
            if (through >= (field[other] ?? 0)) continue;
            field[other] = through;
            queue.push(other);
        }
    }
    return field;
};
