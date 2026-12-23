/**
 * What the workshop points out about the piece under the cursor: which cells it does good to, how far it
 * reaches, and which edges nobody can step across. Worked out here, apart from the drawing, so it can be tested.
 */
import type { FurnitureKind } from "./catalogue";
import { FURNITURE, PLANT_LIMIT, PLANT_RADIUS } from "./catalogue";
import type { Car, Facing } from "./train";
import { FACINGS, STEP, TRAIN_WIDTH, canBuild, cellAt, facingAt, inCar, potsNear } from "./train";

/** A cell a piece does good to. `now` is false where it only would: if a seat were put there, or if the place did not already have every pot that counts. */
export type Helped = { x: number; y: number; now: boolean };

/** A block of cells, by its front left corner. */
export type Block = { x: number; y: number; across: number; along: number };

/** A piece with solid edges near the cursor. `pointed` is the one right under it. */
export type Walled = { x: number; y: number; kind: FurnitureKind; facing: Facing; pointed: boolean };

/** The block a piece at this cell reaches, cut off at the walls of its car. Only a flower pot has one. */
export const reachOf = (car: Car, x: number, y: number, piece: FurnitureKind): Block | null => {
    if (FURNITURE[piece].helps !== "around") return null;
    const left = Math.max(0, x - PLANT_RADIUS);
    const front = Math.max(0, y - PLANT_RADIUS);
    const right = Math.min(TRAIN_WIDTH - 1, x + PLANT_RADIUS);
    const back = Math.min(car.cells.length / TRAIN_WIDTH - 1, y + PLANT_RADIUS);
    return { x: left, y: front, across: right - left + 1, along: back - front + 1 };
};

/** The cells that `piece`, standing at this cell or about to be put there, does good to. */
export const helpedBy = (car: Car, x: number, y: number, piece: FurnitureKind): Helped[] => {
    const helps = FURNITURE[piece].helps;
    const cells: Helped[] = [];

    // A flower pot lifts every seat it reaches, unless the seat already has all the pots that count without it
    const reach = reachOf(car, x, y, piece);
    for (let otherY = reach?.y ?? 0; reach && otherY < reach.y + reach.along; otherY++) {
        for (let otherX = reach.x; otherX < reach.x + reach.across; otherX++) {
            const item = cellAt(car, otherX, otherY);
            if (!item || !FURNITURE[item].sit) continue;
            cells.push({ x: otherX, y: otherY, now: potsNear(car, otherX, otherY, y * TRAIN_WIDTH + x) < PLANT_LIMIT });
        }
    }

    // A table helps the seats in the four cells beside it, and a pole turns empty floor there into standing room
    for (const way of helps === "seats" || helps === "standing" ? FACINGS : []) {
        const otherX = x + STEP[way][0];
        const otherY = y + STEP[way][1];
        if (!inCar(car.kind, otherX, otherY)) continue;
        const beside = cellAt(car, otherX, otherY);
        const empty = !beside && canBuild(car.kind, otherX, otherY);
        const now = helps === "seats" ? beside !== null && FURNITURE[beside].sit : empty;
        if (now || (helps === "seats" && empty)) cells.push({ x: otherX, y: otherY, now });
    }
    return cells;
};

/**
 * The pieces with solid edges at this cell and in the eight around it. `placing` stands in for whatever
 * is at the cell itself, to show what a click would put there.
 */
export const walledAround = (car: Car, x: number, y: number, placing: { kind: FurnitureKind; facing: Facing } | null): Walled[] => {
    const pieces: Walled[] = [];
    for (let otherY = y - 1; otherY <= y + 1; otherY++) {
        for (let otherX = x - 1; otherX <= x + 1; otherX++) {
            if (!inCar(car.kind, otherX, otherY)) continue;
            const pointed = otherX === x && otherY === y;
            const kind = pointed && placing ? placing.kind : cellAt(car, otherX, otherY);
            if (!kind || FURNITURE[kind].walls.length === 0) continue;
            const facing = pointed && placing ? placing.facing : facingAt(car, otherX, otherY);
            pieces.push({ x: otherX, y: otherY, kind, facing, pointed });
        }
    }
    return pieces;
};
