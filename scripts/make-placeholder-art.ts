/**
 * Writes a starting picture for every art slot into assets/art, as plain PNGs to open and paint over.
 * Each one copies the flat lettered tile the game draws when a slot is empty, so nothing changes
 * on screen until a file is edited.
 *
 *     yarn art:placeholders            writes only the files that are missing
 *     yarn art:placeholders --force    overwrites everything, including edited art
 *
 * The slots come from the catalogue, so new furniture or a new locomotive gets a picture by running this again.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import type { Edge, FurnitureKind } from "../src/catalogue";
import { CAR_KINDS, FURNITURE, FURNITURE_KINDS, LOCOS, LOCO_KINDS } from "../src/catalogue";
import { COLOURS, FLOOR_TINT } from "../src/colours";
import { TRAIN_WIDTH } from "../src/train";

/** Pixels to a cell. Has to match ART_CELL in src/render.ts, which this cannot import outside a browser. */
const CELL = 16;

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "art");
const force = process.argv.includes("--force");

type Colour = readonly [red: number, green: number, blue: number];

type Picture = {
    width: number;
    height: number;
    /** Four bytes a pixel. Starts fully transparent. */
    pixels: Uint8Array;
};

const hex = (colour: string): Colour => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)) as unknown as Colour;

const shade = (colour: Colour, by: number): Colour => colour.map(part => Math.max(0, Math.min(255, Math.round(part * by)))) as unknown as Colour;

const picture = (width: number, height: number): Picture => ({ width, height, pixels: new Uint8Array(width * height * 4) });

const rect = (into: Picture, x: number, y: number, width: number, height: number, colour: Colour): void => {
    for (let py = Math.max(0, y); py < Math.min(into.height, y + height); py++) {
        for (let px = Math.max(0, x); px < Math.min(into.width, x + width); px++) {
            into.pixels.set([...colour, 255], (py * into.width + px) * 4);
        }
    }
};

const disc = (into: Picture, centreX: number, centreY: number, radius: number, colour: Colour): void => {
    for (let py = 0; py < into.height; py++) {
        for (let px = 0; px < into.width; px++) {
            if ((px + 0.5 - centreX) ** 2 + (py + 0.5 - centreY) ** 2 <= radius ** 2) rect(into, px, py, 1, 1, colour);
        }
    }
};

/** Five by seven letters, enough for the glyphs in the catalogue and the names on the locomotives. */
const FONT: Record<string, readonly string[]> = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
};

/** Writes text with its middle at the given point. Letters the font lacks are left out, with a warning. */
const write = (into: Picture, text: string, centreX: number, centreY: number, scale: number, colour: Colour): void => {
    const letters = [...text].filter(letter => {
        if (!FONT[letter]) console.warn("  no letter '" + letter + "' in the placeholder font, left out");
        return FONT[letter];
    });
    const width = letters.length * 6 * scale - scale;
    let x = Math.round(centreX - width / 2);
    const y = Math.round(centreY - 7 * scale / 2);
    for (const letter of letters) {
        (FONT[letter] ?? []).forEach((line, row) => {
            [...line].forEach((bit, column) => {
                if (bit === "1") rect(into, x + column * scale, y + row * scale, scale, scale, colour);
            });
        });
        x += 6 * scale;
    }
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

const crc = (bytes: Uint8Array): number => {
    let c = 0xffffffff;
    for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Uint8Array): Buffer => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    out.set(data, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
};

/** An ordinary 32-bit PNG, written by hand so the project keeps its no-dependencies rule. */
const png = (from: Picture): Buffer => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(from.width, 0);
    header.writeUInt32BE(from.height, 4);
    header.set([8, 6, 0, 0, 0], 8);
    const lines = Buffer.alloc(from.height * (from.width * 4 + 1));
    for (let y = 0; y < from.height; y++) {
        lines.set(from.pixels.subarray(y * from.width * 4, (y + 1) * from.width * 4), y * (from.width * 4 + 1) + 1);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(lines)),
        chunk("IEND", new Uint8Array(0)),
    ]);
};

const UNIT = CELL / 16;
const TEXT = hex(COLOURS.text);

/** A tile that fills its cell, with a darker line along two edges so a floor of them still shows its grid. */
const floorTile = (colour: Colour): Picture => {
    const tile = picture(CELL, CELL);
    rect(tile, 0, 0, CELL, CELL, shade(colour, 0.8));
    rect(tile, 0, 0, CELL - UNIT, CELL - UNIT, colour);
    return tile;
};

/**
 * A door for the left wall: the bright strip down the left edge is the two door leaves, seen from above.
 * It carries no letter, because the game mirrors this picture for the right wall.
 */
const doorTile = (colour: Colour): Picture => {
    const tile = floorTile(colour);
    rect(tile, 0, 0, 3 * UNIT, CELL, shade(colour, 1.4));
    rect(tile, 0, CELL / 2 - UNIT, 3 * UNIT, UNIT, shade(colour, 0.6));
    return tile;
};

/**
 * The strip of platform against the train, for a platform on the left: the bright line down the right edge is
 * the side the train is on. The game mirrors this picture for a platform on the right.
 */
const platformEdgeTile = (colour: Colour): Picture => {
    const tile = floorTile(colour);
    rect(tile, CELL - 3 * UNIT, 0, 2 * UNIT, CELL, shade(colour, 1.7));
    return tile;
};

/**
 * A waiting mark, painted on the platform beside a door: an empty box, clear of the bright line of the platform edge.
 * The rest is see-through, and it is mirrored together with the edge.
 */
const platformMarkTile = (colour: Colour): Picture => {
    const tile = picture(CELL, CELL);
    const box = 10 * UNIT;
    rect(tile, 2 * UNIT, 3 * UNIT, box, UNIT, colour);
    rect(tile, 2 * UNIT, 12 * UNIT, box, UNIT, colour);
    rect(tile, 2 * UNIT, 3 * UNIT, UNIT, box, colour);
    rect(tile, 11 * UNIT, 3 * UNIT, UNIT, box, colour);
    return tile;
};

const gangwayTile = (): Picture => {
    const colour = hex(COLOURS.gangway);
    const tile = picture(CELL, CELL);
    rect(tile, 0, 0, CELL, CELL, colour);
    rect(tile, 0, 0, 2 * UNIT, CELL, shade(colour, 0.7));
    rect(tile, CELL - 2 * UNIT, 0, 2 * UNIT, CELL, shade(colour, 0.7));
    return tile;
};

/**
 * Furniture sits on the floor, so one pixel of floor shows around it. It is drawn facing the front of the train,
 * which puts a back rest along the bottom edge, and each solid edge gets a dark bar. The game turns the picture
 * to the way each piece faces.
 */
const furnitureTile = (colour: Colour, glyph: string, walls: readonly Edge[]): Picture => {
    const tile = picture(CELL, CELL);
    const inner = CELL - 2 * UNIT;
    const dark = shade(colour, 0.5);
    rect(tile, UNIT, UNIT, inner, inner, colour);
    if (walls.includes("front")) rect(tile, UNIT, UNIT, inner, 2 * UNIT, dark);
    if (walls.includes("back")) rect(tile, UNIT, CELL - 3 * UNIT, inner, 2 * UNIT, dark);
    if (walls.includes("left")) rect(tile, UNIT, UNIT, 2 * UNIT, inner, dark);
    if (walls.includes("right")) rect(tile, CELL - 3 * UNIT, UNIT, 2 * UNIT, inner, dark);
    write(tile, glyph, CELL / 2, CELL / 2, UNIT, TEXT);
    return tile;
};

/**
 * A walkway fills its cell like a floor, so a row of them runs on without gaps. Its four studs look the same from
 * every side, because it is furniture and the game turns it like any other piece.
 */
const walkwayTile = (colour: Colour): Picture => {
    const tile = picture(CELL, CELL);
    rect(tile, 0, 0, CELL, CELL, colour);
    for (const x of [3, 11]) {
        for (const y of [3, 11]) rect(tile, x * UNIT, y * UNIT, 2 * UNIT, 2 * UNIT, shade(colour, 1.3));
    }
    return tile;
};

const furnitureArt = (kind: FurnitureKind): Picture =>
    kind === "walkway" ? walkwayTile(hex(COLOURS[kind])) : furnitureTile(hex(COLOURS[kind]), FURNITURE[kind].glyph, FURNITURE[kind].walls);

/** The whole vehicle, front at the top. The pale band is the nose, so it is plain which way it faces. */
const loco = (length: number, name: string): Picture => {
    const colour = hex(COLOURS.loco);
    const body = picture(TRAIN_WIDTH * CELL, length * CELL);
    rect(body, 0, 0, body.width, body.height, shade(colour, 0.7));
    rect(body, UNIT, UNIT, body.width - 2 * UNIT, body.height - 2 * UNIT, colour);
    rect(body, UNIT, UNIT, body.width - 2 * UNIT, 4 * UNIT, shade(colour, 1.4));
    write(body, name, body.width / 2, body.height / 2, 2 * UNIT, TEXT);
    return body;
};

/**
 * Shoulders and a head, facing up, with a pale nose to show it. Someone walking has one foot out in front and the
 * other behind. Kept small, because the game draws a disc under it in the colour of what the person is doing.
 */
const passenger = (footAhead: "left" | "right" | null): Picture => {
    const person = picture(CELL, CELL);
    const colour = hex(COLOURS.background);
    if (footAhead) {
        const [ahead, behind] = footAhead === "left" ? [4, 9] : [9, 4];
        rect(person, ahead * UNIT, 2 * UNIT, 3 * UNIT, 4 * UNIT, colour);
        rect(person, behind * UNIT, 10 * UNIT, 3 * UNIT, 4 * UNIT, colour);
    }
    disc(person, CELL / 2, CELL / 2, 4.5 * UNIT, shade(colour, 1.6));
    disc(person, CELL / 2, CELL / 2, 2.5 * UNIT, colour);
    rect(person, CELL / 2 - UNIT, 4 * UNIT, 2 * UNIT, 2 * UNIT, TEXT);
    return person;
};

/** A station on the line picker: a roof with a ridge, on see-through ground. */
const stationTile = (colour: Colour): Picture => {
    const tile = picture(CELL, CELL);
    rect(tile, 0, 2 * UNIT, CELL, CELL - 4 * UNIT, shade(colour, 0.6));
    rect(tile, UNIT, 3 * UNIT, CELL - 2 * UNIT, CELL - 6 * UNIT, colour);
    write(tile, "S", CELL / 2, CELL / 2, UNIT, TEXT);
    return tile;
};

const slots: [name: string, art: Picture][] = [
    ...CAR_KINDS.map((kind): [string, Picture] => ["floor-" + kind, floorTile(hex(FLOOR_TINT[kind]))]),
    ["door", doorTile(hex(COLOURS.doorShut))],
    ["door-open", doorTile(hex(COLOURS.doorOpen))],
    ["gangway", gangwayTile()],
    ["platform", floorTile(hex(COLOURS.platform))],
    ["platform-edge", platformEdgeTile(hex(COLOURS.platformEdge))],
    ["platform-mark", platformMarkTile(hex(COLOURS.platformMark))],
    ...FURNITURE_KINDS.map((kind): [string, Picture] => [kind, furnitureArt(kind)]),
    ...LOCO_KINDS.map((kind): [string, Picture] => ["loco-" + kind, loco(LOCOS[kind].length, kind === "basic" ? "LOCO" : kind.toUpperCase())]),
    ["passenger", passenger(null)],
    ["passenger-walk-1", passenger("left")],
    ["passenger-walk-2", passenger("right")],
    ["station", stationTile(hex(COLOURS.station))],
];

mkdirSync(OUT, { recursive: true });
for (const [name, art] of slots) {
    const path = join(OUT, name + ".png");
    const size = art.width + " x " + art.height;
    if (existsSync(path) && !force) {
        console.log("kept   " + name + ".png");
        continue;
    }
    writeFileSync(path, png(art));
    console.log("wrote  " + name + ".png  " + size);
}
