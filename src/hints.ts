/**
 * What the workshop points out about the piece under the cursor: which cells it does good to, how far it
 * reaches, what does good to it, and which edges nobody can step across. And why it turns the player down where
 * someone is aboard. Worked out here, apart from the drawing, so it can be tested.
 */
import type { FurnitureKind } from "./catalogue";
import { FURNITURE, PLANT_LIMIT, PLANT_RADIUS } from "./catalogue";
import { RESTRUCTURING_RESALE } from "./economy";
import type { RunState } from "./run";
import { canBeSaved, restructuringValue } from "./run";
import type { Car, Facing } from "./train";
import { FACINGS, STEP, TRAIN_WIDTH, canBuild, cellAt, facingAt, inCar, potsNear } from "./train";

/** A cell a piece does good to. `now` is false where it only would: if a seat were put there, or if the place did not already have every pot that counts. */
export type Helped = { x: number; y: number; now: boolean };

/** A piece that makes a seat a better one. `counts` is false where the seat already has all it can get of its kind. */
export type Helper = { x: number; y: number; counts: boolean };

/** A block of cells, by its front left corner. */
export type Block = { x: number; y: number; across: number; along: number };

/** A piece with solid edges near the cursor. `pointed` is the one right under it. */
export type Walled = { x: number; y: number; kind: FurnitureKind; facing: Facing; pointed: boolean };

/** Why nothing can be done to what someone aboard overnight sits in, given the stops they still want to go. */
export const seatTaken = (stops: number): string =>
    "Someone is aboard here with " + stops + (stops === 1 ? " stop" : " stops") + " to go. Their seat stays as it is until they get off.";

/** Why a car with this many people aboard overnight cannot be sold. */
export const carTaken = (people: number): string =>
    (people === 1 ? "Someone is" : people + " people are") + " aboard this car overnight. It cannot be sold until they get off.";

/** Why nothing can be bought, built or run while the line is being restructured. */
export const ONLY_SELLING = "The line is being restructured. Things can only be sold until the debt is paid.";

/** What the banner says while the line is being restructured, and which way out there is: none until the debt is paid. */
export const restructuringNotice = (run: RunState): { text: string; wayOut: "leave" | "close" | null } => {
    const figure = (amount: number): string => amount.toLocaleString("en-GB");
    if (run.money >= 0) return { text: "The debt is paid. Leave restructuring to build and run trains again.", wayOut: "leave" };
    const owed = "You owe " + figure(-run.money) + ". ";
    if (!canBeSaved(run)) return { text: owed + "What is left to sell cannot cover it. Undo a sale, or close the line.", wayOut: "close" };
    return {
        text: owed + "Until it is paid you can only sell, and everything sells for " + Math.round(RESTRUCTURING_RESALE * 100)
            + "% of its price. All there is to sell would bring in " + figure(restructuringValue(run)) + ".",
        wayOut: null,
    };
};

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
 * What does good to `piece`, standing at this cell or about to be put there: for something to sit in, the tables
 * beside it and the flower pots that reach it. The nearest are the ones said to count, one table and up to
 * PLANT_LIMIT pots, though any others would do as well.
 */
export const helpersOf = (car: Car, x: number, y: number, piece: FurnitureKind): Helper[] => {
    if (!FURNITURE[piece].sit) return [];
    const tables = FACINGS
        .map(way => ({ x: x + STEP[way][0], y: y + STEP[way][1] }))
        .filter(({ x: otherX, y: otherY }) => {
            const beside = inCar(car.kind, otherX, otherY) ? cellAt(car, otherX, otherY) : null;
            return beside !== null && FURNITURE[beside].helps === "seats";
        });

    const pots: { x: number; y: number }[] = [];
    for (let otherY = y - PLANT_RADIUS; otherY <= y + PLANT_RADIUS; otherY++) {
        for (let otherX = x - PLANT_RADIUS; otherX <= x + PLANT_RADIUS; otherX++) {
            // A pot in the seat's own cell is about to be replaced by it
            if (!inCar(car.kind, otherX, otherY) || (otherX === x && otherY === y)) continue;
            const item = cellAt(car, otherX, otherY);
            if (item && FURNITURE[item].helps === "around") pots.push({ x: otherX, y: otherY });
        }
    }
    pots.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));

    return [
        // A second table beside a seat adds nothing
        ...tables.map((table, at) => ({ ...table, counts: at === 0 })),
        ...pots.map((pot, at) => ({ ...pot, counts: at < PLANT_LIMIT })),
    ];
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
