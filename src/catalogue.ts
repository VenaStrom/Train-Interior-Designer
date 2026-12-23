/**
 * Everything that can be bought. The numbers here are the whole balance of the game,
 * so they live in one place and nothing else hard-codes a price or a stat.
 */

export const FURNITURE_KINDS = ["seat", "comfy", "bunk", "pole", "table", "plant", "walkway"] as const;
export type FurnitureKind = typeof FURNITURE_KINDS[number];

export const EDGES = ["front", "right", "back", "left"] as const;
/**
 * An edge of the cell a piece of furniture stands in, named for the piece itself: on its picture, which is drawn
 * facing the front of the train, they are the top, right, bottom and left. They turn with the piece.
 */
export type Edge = typeof EDGES[number];

export type FurnitureSpec = {
    name: string;
    /** The letter drawn on the tile until there is art for it. */
    glyph: string;
    price: number;
    /** A passenger can travel in this cell. Others can still squeeze past through it, slowly. */
    sit: boolean;
    /**
     * How many people travel in it at once, none for what nobody sits in. Where it is more than one, as in a bunk,
     * they lie out of the way: the cell itself stays free for someone to stand in or step through.
     */
    holds: number;
    /** Nobody can walk through this cell. */
    blocks: boolean;
    /** How many times longer a step into this cell takes than a step over open floor: climbing over a seat, or across a table. */
    slow: number;
    /**
     * What it does good to. In the four cells beside it: seats there get the table bonus, or empty floor there becomes
     * standing room. Or every place around it, out to PLANT_RADIUS, as a flower pot does.
     */
    helps: "seats" | "standing" | "around" | null;
    /**
     * Its collision map: the edges of its cell that are solid, like the back rest of a seat. Nobody steps across
     * one in either direction, so the piece can only be got into, or past, over the edges not listed.
     */
    walls: readonly Edge[];
    /** Added to the trip rating of whoever travels here. */
    comfort: number;
    /** How many times slower a passenger gets up from here. Bunks send people to sleep. */
    drowsy: number;
    /** How many stops further than they came for whoever travels here rides, and pays for. What the line is too short for is ridden the next day. */
    extraStops: number;
    note: string;
};

export const FURNITURE: Record<FurnitureKind, FurnitureSpec> = {
    seat: { name: "Seat", glyph: "S", price: 40, sit: true, holds: 1, blocks: false, slow: 2, helps: null, walls: ["back"], comfort: 0.1, drowsy: 1, extraStops: 0, note: "A place to sit. Nobody climbs over its back." },
    comfy: { name: "Comfy seat", glyph: "C", price: 110, sit: true, holds: 1, blocks: false, slow: 2, helps: null, walls: ["back", "left", "right"], comfort: 0.2, drowsy: 1, extraStops: 0, note: "Passengers rate the trip higher. Arm rests: the only way in is from the front." },
    bunk: { name: "Bunk", glyph: "B", price: 160, sit: true, holds: 2, blocks: false, slow: 2, helps: null, walls: ["left"], comfort: 0.3, drowsy: 1.6, extraStops: 2, note: "Sleeps two. Loved, and sleepers ride two stops further, but they are slow to get off. Closed along the side away from its ladder." },
    pole: { name: "Pole", glyph: "P", price: 20, sit: false, holds: 0, blocks: true, slow: 1, helps: "standing", walls: [], comfort: 0, drowsy: 1, extraStops: 0, note: "Lets passengers stand in the cells next to it." },
    table: { name: "Table", glyph: "T", price: 60, sit: false, holds: 0, blocks: false, slow: 5, helps: "seats", walls: [], comfort: 0, drowsy: 1, extraStops: 0, note: "Seats next to it are more comfortable. Can be climbed across, very slowly." },
    plant: { name: "Flower pot", glyph: "F", price: 50, sit: false, holds: 0, blocks: true, slow: 1, helps: "around", walls: [], comfort: 0, drowsy: 1, extraStops: 0, note: "Lifts every place within two cells of it a little. Up to four pots count for a place." },
    walkway: { name: "Walkway", glyph: "W", price: 5, sit: false, holds: 0, blocks: false, slow: 1, helps: null, walls: [], comfort: 0, drowsy: 1, extraStops: 0, note: "Passengers go out of their way to walk on it, and nobody stands on it." },
};

/** Standing is allowed only in a cell next to a pole, and nobody enjoys it. */
export const STANDING_COMFORT = -0.1;
/** What a table adds to each seat beside it. */
export const TABLE_BONUS = 0.05;
/** What each flower pot adds to every place it reaches, and how many pots count for one place. */
export const PLANT_BONUS = 0.03;
export const PLANT_LIMIT = 4;
/** How many cells a flower pot reaches in every direction, diagonals included, inside its own car. */
export const PLANT_RADIUS = 2;

export const CAR_KINDS = ["basic", "subway", "cargo"] as const;
export type CarKind = typeof CAR_KINDS[number];

export type CarSpec = {
    name: string;
    /** Cells along the train. Longer cars hold more and need more platform. */
    length: number;
    /** Rows that have a door on each side. The door cells cannot be built on. */
    doorRows: readonly number[];
    /** Passengers can walk through the ends into the next car. */
    passthrough: boolean;
    price: number;
    /** What the locomotives have to pull. */
    weight: number;
    /** Added to the trip rating of everyone travelling in it. */
    appeal: number;
    /** Paid every day the car runs. */
    upkeep: number;
    note: string;
};

export const CARS: Record<CarKind, CarSpec> = {
    basic: { name: "Basic car", length: 12, doorRows: [2, 9], passthrough: true, price: 600, weight: 30, appeal: 0, upkeep: 30, note: "All-rounder." },
    subway: { name: "Subway car", length: 12, doorRows: [1, 4, 7, 10], passthrough: true, price: 900, weight: 30, appeal: -0.05, upkeep: 35, note: "Four door pairs, but they eat floor." },
    cargo: { name: "Cargo car", length: 16, doorRows: [8], passthrough: false, price: 350, weight: 40, appeal: -0.2, upkeep: 15, note: "Huge and cheap. One door, no way through." },
};

export const LOCO_KINDS = ["basic", "cargo"] as const;
export type LocoKind = typeof LOCO_KINDS[number];

export type LocoSpec = {
    name: string;
    /** Cells of platform it takes up. Nobody rides in it. */
    length: number;
    power: number;
    /** Each locomotive after the first gives its power times this, once per place back in the stack. */
    stacking: number;
    price: number;
    appeal: number;
    upkeep: number;
    note: string;
};

export const LOCOS: Record<LocoKind, LocoSpec> = {
    basic: { name: "Basic loco", length: 8, power: 100, stacking: 0.8, price: 800, appeal: 0, upkeep: 90, note: "All-rounder. Stacks at 0.8x." },
    cargo: { name: "Cargo loco", length: 9, power: 180, stacking: 1.5, price: 900, appeal: -0.05, upkeep: 110, note: "Power over looks. Stacks at 1.5x." },
};

export const LIGHTING_KINDS = ["neutral", "warm", "cold"] as const;
export type LightingKind = typeof LIGHTING_KINDS[number];

export type LightingSpec = {
    name: string;
    /** Multiplies how fast people walk inside the car. */
    speed: number;
    comfort: number;
    /** Paid each time the car is switched to it. */
    price: number;
};

export const LIGHTING: Record<LightingKind, LightingSpec> = {
    neutral: { name: "Neutral", speed: 1, comfort: 0, price: 0 },
    warm: { name: "Warm", speed: 0.9, comfort: 0.05, price: 80 },
    cold: { name: "Cold", speed: 1.15, comfort: -0.05, price: 80 },
};

/** Share of the price that comes back when a car or locomotive is sold. Furniture comes back in full. */
export const RESALE = 0.5;
