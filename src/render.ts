import type { FurnitureKind } from "./catalogue";
import { CARS, FURNITURE, LOCOS } from "./catalogue";
import { COLOURS, FLOOR_TINT } from "./colours";
import type { Layout, Place, TileKind } from "./sim/layout";
import { GRID_WIDTH, TRAIN_X, cellX, cellY, isPlatformEdge, seatsAt } from "./sim/layout";
import type { Passenger, StationSim } from "./sim/station-sim";
import { spriteFor } from "./sprites";
import type { Facing, Unit } from "./train";
import { FACINGS, STEP, TRAIN_WIDTH, turned, wallsOf } from "./train";

/** Pixels to a cell in the art. Cells are drawn at whole multiples of it so pixel art stays crisp. */
export const ART_CELL = 16;

/** The cell sizes the station view zooms through. Below one art cell the art is shrunk, above it every step is a whole multiple. */
export const ZOOM_STEPS = [ART_CELL / 4, ART_CELL / 2, ART_CELL * 3 / 4, ART_CELL, ART_CELL * 2, ART_CELL * 3, ART_CELL * 4] as const;

/** The largest zoom step that is no bigger than `cell`. */
export const snapCell = (cell: number): number => {
    let best: number = ZOOM_STEPS[0];
    for (const step of ZOOM_STEPS) if (step <= cell) best = step;
    return best;
};

/** The zoom step next to `cell`: one closer for a positive `direction`, one further out for a negative one. Stops at either end. */
export const zoomFrom = (cell: number, direction: number): number => {
    const found = ZOOM_STEPS.findIndex(step => step >= cell);
    const at = found === -1 ? ZOOM_STEPS.length - 1 : found;
    return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, at + Math.sign(direction)))] ?? cell;
};

/** Where the grid sits on the canvas. */
export type View = {
    /** Pixels per cell. */
    cell: number;
    /** Canvas position of the grid's corner. */
    x: number;
    y: number;
    /** The train runs left to right, front at the left, instead of top to bottom. */
    sideways: boolean;
};

/** The view after scrolling by an amount of pixels: like a page, the picture goes the other way. */
export const scrollView = (view: View, deltaX: number, deltaY: number): View => ({ ...view, x: view.x - deltaX, y: view.y - deltaY });

/** The canvas position of a cell's top left corner. Takes fractions, for people between two cells. */
export const toCanvas = (view: View, gridX: number, gridY: number): [x: number, y: number] => view.sideways
    // Turned so the front points left, which puts the train's left side at the bottom
    ? [view.x + gridY * view.cell, view.y + (GRID_WIDTH - 1 - gridX) * view.cell]
    : [view.x + gridX * view.cell, view.y + gridY * view.cell];

/** The grid position under a point of the canvas, as whole cells. May be outside the grid. */
export const toGrid = (view: View, x: number, y: number): [gridX: number, gridY: number] => view.sideways
    ? [GRID_WIDTH - 1 - Math.floor((y - view.y) / view.cell), Math.floor((x - view.x) / view.cell)]
    : [Math.floor((x - view.x) / view.cell), Math.floor((y - view.y) / view.cell)];

/** The view that shows the whole grid in the middle of the canvas, as large as fits. */
export const fitView = (layout: Layout, width: number, height: number, sideways: boolean, margin = 24): View => {
    const across = sideways ? layout.height : GRID_WIDTH;
    const down = sideways ? GRID_WIDTH : layout.height;
    const cell = snapCell(Math.min((width - 2 * margin) / across, (height - 2 * margin) / down, ART_CELL * 3));
    return { cell, x: (width - across * cell) / 2, y: (height - down * cell) / 2, sideways };
};

/** The canvas rectangle covering a block of cells, wherever the view has turned it to. */
const boundsOf = (view: View, gridX: number, gridY: number, across: number, along: number): [left: number, top: number, width: number, height: number] => {
    const [x0, y0] = toCanvas(view, gridX, gridY);
    const [x1, y1] = toCanvas(view, gridX + across - 1, gridY + along - 1);
    return [Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) + view.cell, Math.abs(y1 - y0) + view.cell];
};

const fillCells = (ctx: CanvasRenderingContext2D, view: View, gridX: number, gridY: number, across: number, along: number, inset: number): void => {
    const [left, top, width, height] = boundsOf(view, gridX, gridY, across, along);
    ctx.fillRect(left + inset, top + inset, width - 2 * inset, height - 2 * inset);
};

/**
 * Fills a band around a block of cells, from `inner` pixels outside it to `outer`. Nothing is painted
 * under the cells themselves, so whatever is see-through in the art shows the background and not a slab.
 */
const frameCells = (ctx: CanvasRenderingContext2D, view: View, gridX: number, gridY: number, across: number, along: number, inner: number, outer: number): void => {
    const [left, top, width, height] = boundsOf(view, gridX, gridY, across, along);
    ctx.beginPath();
    ctx.rect(left - outer, top - outer, width + 2 * outer, height + 2 * outer);
    ctx.rect(left - inner, top - inner, width + 2 * inner, height + 2 * inner);
    ctx.fill("evenodd");
};

const drawGlyph = (ctx: CanvasRenderingContext2D, view: View, glyph: string, centreX: number, centreY: number, colour: string): void => {
    if (view.cell < 9) return;
    ctx.fillStyle = colour;
    ctx.font = "bold " + Math.round(view.cell * 0.6) + "px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, centreX, centreY + view.cell * 0.04);
};

/** Quarter turns clockwise as canvas transforms, written out so they are exact. */
const QUARTER_TURNS = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]] as const;

/** Quarter turns clockwise for something turned `turns` quarters from the front of the train. Art has the front up, and the sideways view has it at the left. */
export const quartersOf = (turns: number, sideways: boolean): number => (turns + (sideways ? 3 : 0)) % 4;

/**
 * Draws art over a block of cells, turned with the view and then `turns` quarters clockwise on top of that.
 * Returns false when there is no art for the id.
 */
const drawSprite = (ctx: CanvasRenderingContext2D, view: View, id: string, gridX: number, gridY: number, across: number, along: number, turns = 0, mirrored = false): boolean => {
    const image = spriteFor(id);
    if (!image) return false;
    const [x0, y0] = toCanvas(view, gridX, gridY);
    const [x1, y1] = toCanvas(view, gridX + across - 1, gridY + along - 1);
    // Whole pixels, or neighbouring tiles show a seam between them
    const left = Math.round(Math.min(x0, x1));
    const top = Math.round(Math.min(y0, y1));
    const width = Math.round(Math.max(x0, x1) + view.cell) - left;
    const height = Math.round(Math.max(y0, y1) + view.cell) - top;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(left + width / 2, top + height / 2);
    const quarters = quartersOf(turns, view.sideways);
    const [a, b, c, d] = QUARTER_TURNS[quarters] ?? QUARTER_TURNS[0];
    ctx.transform(a, b, c, d, 0, 0);
    if (mirrored) ctx.scale(-1, 1);
    const drawnWidth = quarters % 2 === 1 ? height : width;
    const drawnHeight = quarters % 2 === 1 ? width : height;
    ctx.drawImage(image, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight);
    ctx.restore();
    return true;
};

/** One cell: its art if there is any, otherwise a flat tile with a letter on it. */
const drawTile = (ctx: CanvasRenderingContext2D, view: View, id: string, gridX: number, gridY: number, colour: string, glyph: string, turns = 0, mirrored = false): void => {
    if (drawSprite(ctx, view, id, gridX, gridY, 1, 1, turns, mirrored)) return;
    ctx.fillStyle = colour;
    fillCells(ctx, view, gridX, gridY, 1, 1, Math.min(1, view.cell * 0.04));
    if (glyph) {
        const [x, y] = toCanvas(view, gridX, gridY);
        drawGlyph(ctx, view, glyph, x + view.cell / 2, y + view.cell / 2, COLOURS.text);
    }
};

/**
 * One piece of furniture, turned to the way it faces. Art is drawn facing the front of the train,
 * so a seat's back rest is along the bottom of its picture.
 */
export const drawFurniture = (ctx: CanvasRenderingContext2D, view: View, kind: FurnitureKind, facing: Facing, gridX: number, gridY: number): void => {
    const hadArt = spriteFor(kind) !== undefined;
    drawTile(ctx, view, kind, gridX, gridY, COLOURS[kind], FURNITURE[kind].glyph, FACINGS.indexOf(facing));
    if (hadArt) return;
    // Without art, a dark bar along each solid edge
    ctx.fillStyle = COLOURS.body;
    fillWalls(ctx, view, kind, facing, gridX, gridY, Math.max(2, Math.round(view.cell * 0.2)));
};

/** Fills a bar just inside each solid edge of a piece of furniture, in whatever colour is set. */
const fillWalls = (ctx: CanvasRenderingContext2D, view: View, kind: FurnitureKind, facing: Facing, gridX: number, gridY: number, bar: number): void => {
    const [left, top, width, height] = boundsOf(view, gridX, gridY, 1, 1);
    for (const [wallX, wallY] of wallsOf(kind, facing)) {
        const [stepX, stepY] = view.sideways ? [wallY, -wallX] : [wallX, wallY];
        if (stepX !== 0) ctx.fillRect(stepX > 0 ? left + width - bar : left, top, bar, height);
        else ctx.fillRect(left, stepY > 0 ? top + height - bar : top, width, bar);
    }
};

/** Rings a cell that something beside it does good to. `strength` is 1 where it does so now, less where it only would. */
export const drawBoost = (ctx: CanvasRenderingContext2D, view: View, gridX: number, gridY: number, strength = 1): void => {
    const band = Math.max(2, Math.round(view.cell * 0.1));
    ctx.globalAlpha = strength;
    ctx.fillStyle = COLOURS.boost;
    frameCells(ctx, view, gridX, gridY, 1, 1, -1 - band, -1);
    ctx.globalAlpha = 1;
};

/**
 * Tags a piece that does good to the seat under the cursor: a filled corner with a plus in it, so it does not read
 * as the ring round a cell that is being helped. `strength` is 1 where it counts, less where the seat has enough already.
 */
export const drawHelper = (ctx: CanvasRenderingContext2D, view: View, gridX: number, gridY: number, strength = 1): void => {
    // Drawn on a seven by seven grid of whole pixels, like the art, so the plus is even at every zoom
    const unit = Math.max(1, Math.round(view.cell / ART_CELL));
    const [x, y] = toCanvas(view, gridX, gridY);
    const left = x + view.cell - 7 * unit;
    ctx.globalAlpha = strength;
    ctx.fillStyle = COLOURS.boost;
    ctx.fillRect(left, y, 7 * unit, 7 * unit);
    ctx.fillStyle = COLOURS.body;
    ctx.fillRect(left + unit, y + 3 * unit, 5 * unit, unit);
    ctx.fillRect(left + 3 * unit, y + unit, unit, 5 * unit);
    ctx.globalAlpha = 1;
};

/** Outlines a block of cells that something reaches, faintly, so it shows how far it reaches. */
export const drawReach = (ctx: CanvasRenderingContext2D, view: View, gridX: number, gridY: number, across: number, along: number): void => {
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = COLOURS.boost;
    frameCells(ctx, view, gridX, gridY, across, along, -2, 0);
    ctx.globalAlpha = 1;
};

/** Marks the edges of a piece that nobody can step across. `strength` is 1 for the piece being pointed at, less for the ones around it. */
export const drawWalls = (ctx: CanvasRenderingContext2D, view: View, kind: FurnitureKind, facing: Facing, gridX: number, gridY: number, strength = 1): void => {
    ctx.globalAlpha = strength;
    ctx.fillStyle = COLOURS.wall;
    fillWalls(ctx, view, kind, facing, gridX, gridY, Math.max(2, Math.round(view.cell * 0.1)));
    ctx.globalAlpha = 1;
};

const tileLook = (layout: Layout, cell: number, tile: TileKind, open: boolean): [id: string, colour: string, glyph: string] => {
    if (tile === "door") return open ? ["door-open", COLOURS.doorOpen, "D"] : ["door", COLOURS.doorShut, "D"];
    if (tile === "gangway") return ["gangway", COLOURS.gangway, ""];
    if (tile === "platform") return isPlatformEdge(cell) ? ["platform-edge", COLOURS.platformEdge, ""] : ["platform", COLOURS.platform, ""];
    const unit = layout.units.find(u => u.type === "car" && u.index === layout.carOf[cell]);
    const kind = unit?.type === "car" ? unit.car.kind : "basic";
    return ["floor-" + kind, FLOOR_TINT[kind], ""];
};

export type DrawOptions = {
    /** The vehicle to outline, as an index into layout.units. */
    selectedUnit?: number;
    /** Rows to mark across the train with a label, such as where each platform ends. */
    markers?: { row: number; label: string }[];
};

export const unitLabel = (unit: Unit): string => unit.type === "loco" ? LOCOS[unit.kind].name : CARS[unit.car.kind].name;

/** Draws the train, its furniture and the platform. People are drawn separately, on top. */
export const drawLayout = (ctx: CanvasRenderingContext2D, view: View, layout: Layout, options: DrawOptions = {}): void => {
    const edge = Math.max(2, Math.round(view.cell * 0.14));

    layout.units.forEach((unit, index) => {
        if (index === options.selectedUnit) {
            ctx.fillStyle = COLOURS.selected;
            frameCells(ctx, view, TRAIN_X, unit.offset, TRAIN_WIDTH, unit.length, edge, edge * 2);
        }
        ctx.fillStyle = COLOURS.body;
        if (unit.type !== "loco") {
            // The shell of a car is only a rim round its floor
            frameCells(ctx, view, TRAIN_X, unit.offset, TRAIN_WIDTH, unit.length, 0, edge);
            return;
        }
        // Locomotive art brings its own outline
        if (drawSprite(ctx, view, "loco-" + unit.kind, TRAIN_X, unit.offset, TRAIN_WIDTH, unit.length)) return;
        fillCells(ctx, view, TRAIN_X, unit.offset, TRAIN_WIDTH, unit.length, -edge);
        ctx.fillStyle = COLOURS.loco;
        fillCells(ctx, view, TRAIN_X, unit.offset, TRAIN_WIDTH, unit.length, 0);
        const [x0, y0] = toCanvas(view, TRAIN_X, unit.offset);
        const [x1, y1] = toCanvas(view, TRAIN_X + TRAIN_WIDTH - 1, unit.offset + unit.length - 1);
        drawGlyph(ctx, view, unit.kind === "basic" ? "LOCO" : "CARGO", (x0 + x1 + view.cell) / 2, (y0 + y1 + view.cell) / 2, COLOURS.text);
    });

    const open = new Set(layout.openDoors);
    layout.tiles.forEach((tile, cell) => {
        if (tile === "void" || tile === "loco") return;
        const [id, colour, glyph] = tileLook(layout, cell, tile, open.has(cell));
        // Door art is drawn for the left wall, and platform edge art for a platform on the left. Both are flipped for the right
        const flipped = (tile === "door" && cellX(cell) === TRAIN_X + TRAIN_WIDTH - 1) || (tile === "platform" && cellX(cell) === TRAIN_X + TRAIN_WIDTH);
        drawTile(ctx, view, id, cellX(cell), cellY(cell), colour, glyph, 0, flipped);
        const item = layout.furniture[cell];
        if (item) drawFurniture(ctx, view, item, layout.facing[cell] ?? "forward", cellX(cell), cellY(cell));
    });

    // Waiting marks lie on top of the platform, and like its edge they are drawn for a platform on the left
    for (const cell of layout.waitingMarks) {
        if (drawSprite(ctx, view, "platform-mark", cellX(cell), cellY(cell), 1, 1, 0, cellX(cell) === TRAIN_X + TRAIN_WIDTH)) continue;
        const inset = Math.round(view.cell * 0.2);
        ctx.fillStyle = COLOURS.platformMark;
        frameCells(ctx, view, cellX(cell), cellY(cell), 1, 1, -inset - Math.max(1, Math.round(view.cell * 0.1)), -inset);
    }

    for (const marker of options.markers ?? []) {
        // Starts just clear of the train, where the vehicle names end
        const [x0, y0] = toCanvas(view, TRAIN_X - 0.3, marker.row);
        const [x1, y1] = toCanvas(view, GRID_WIDTH, marker.row);
        ctx.fillStyle = COLOURS.marker;
        if (view.sideways) ctx.fillRect(x0 - 1, Math.min(y0, y1), 2, Math.abs(y1 - y0) + view.cell);
        else ctx.fillRect(x0, y0 - 1, x1 - x0, 2);
        ctx.font = "12px monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText(marker.label, view.sideways ? x0 + 4 : x1 + 6, view.sideways ? Math.min(y0, y1) - 2 : y0 + 5);
    }
};

const PASSENGER_COLOUR = {
    boarding: COLOURS.boarding,
    settled: COLOURS.settled,
    alighting: COLOURS.alighting,
    leaving: COLOURS.leaving,
    gone: COLOURS.leaving,
} as const;

/** As much of a passenger as it takes to draw one. */
export type Figure = Pick<Passenger, "state" | "stuck" | "cell" | "fromCell" | "moveStart" | "moveEnd" | "heading" | "berth">;

/** The people aboard overnight as figures to draw: each still in their seat and turned the way it faces, two to a bunk in a berth each. */
export const sleepingFigures = (layout: Layout, overnight: readonly Place[]): Figure[] => {
    const taken = new Set<number>();
    return overnight.flatMap((place): Figure[] => {
        const index = seatsAt(layout, place).find(each => !taken.has(each));
        const spot = index === undefined ? undefined : layout.spots[index];
        if (index === undefined || !spot) return [];
        taken.add(index);
        const { cell } = spot;
        return [{
            state: "settled", stuck: false, cell, fromCell: cell, moveStart: 0, moveEnd: 0,
            heading: layout.facing[cell] ?? "forward", berth: spot.shared ? spot.berth : -1,
        }];
    });
};

/** How much smaller someone lying in a berth is drawn, so that two fit their piece. A half keeps pixel art on whole pixels. */
const BERTH_SCALE = 0.5;

/**
 * How far from the middle of its cell someone in a berth is drawn, in cells: a quarter to one side of the way the
 * piece faces for the first berth, and to the other for the second, so that two lie side by side.
 */
export const berthShift = (berth: number, turns: number, sideways: boolean): [x: number, y: number] => {
    if (berth < 0) return [0, 0];
    const [aheadX, aheadY] = STEP[turned("forward", quartersOf(turns, sideways))];
    const side = berth % 2 === 0 ? -0.25 : 0.25;
    return [-aheadY * side, aheadX * side];
};

const colourOf = (passenger: Figure): string => passenger.stuck ? COLOURS.stuck : PASSENGER_COLOUR[passenger.state];

export type PassengerFrame = "passenger" | "passenger-walk-1" | "passenger-walk-2";

/**
 * Which picture of a person to draw at a tick, and how many quarters clockwise it is turned from facing the front
 * of the train. Every step changes the cell's column or row by one, so whether they add up to an odd or an even
 * number swaps each step, and the feet with it.
 */
export const passengerLook = (
    passenger: Pick<Passenger, "heading" | "fromCell" | "moveStart" | "moveEnd">,
    tick: number,
    hasArt: (frame: PassengerFrame) => boolean,
): { frame: PassengerFrame; turns: number } => {
    const turns = FACINGS.indexOf(passenger.heading);
    const walking = tick >= passenger.moveStart && tick < passenger.moveEnd;
    if (!walking) return { frame: "passenger", turns };
    const step = (cellX(passenger.fromCell) + cellY(passenger.fromCell)) % 2 === 0 ? "passenger-walk-1" : "passenger-walk-2";
    return { frame: hasArt(step) ? step : "passenger", turns };
};

/** Fills a point sticking out of a disc, so that someone without art still shows which way they are turned. */
const drawNose = (ctx: CanvasRenderingContext2D, view: View, turns: number, centreX: number, centreY: number): void => {
    const [aheadX, aheadY] = STEP[turned("forward", quartersOf(turns, view.sideways))];
    const at = (ahead: number, aside: number): [x: number, y: number] => [
        centreX + (aheadX * ahead - aheadY * aside) * view.cell,
        centreY + (aheadY * ahead + aheadX * aside) * view.cell,
    ];
    ctx.beginPath();
    ctx.moveTo(...at(0.48, 0));
    ctx.lineTo(...at(0.24, 0.22));
    ctx.lineTo(...at(0.24, -0.22));
    ctx.fill();
};

/** Draws people where they are at a tick, which may be a fraction, so steps slide instead of jumping. */
export const drawFigures = (ctx: CanvasRenderingContext2D, view: View, figures: readonly Figure[], tick: number): void => {
    for (const passenger of figures) {
        if (passenger.state === "gone") continue;
        const span = passenger.moveEnd - passenger.moveStart;
        const progress = span <= 0 ? 1 : Math.min(1, Math.max(0, (tick - passenger.moveStart) / span));
        const gridX = cellX(passenger.fromCell) + (cellX(passenger.cell) - cellX(passenger.fromCell)) * progress;
        const gridY = cellY(passenger.fromCell) + (cellY(passenger.cell) - cellY(passenger.fromCell)) * progress;
        const [x, y] = toCanvas(view, gridX, gridY);
        const centreX = x + view.cell / 2;
        const centreY = y + view.cell / 2;

        // The disc says what they are doing. Art for the person goes on top of it and leaves its rim showing
        const { frame, turns } = passengerLook(passenger, tick, id => spriteFor(id) !== undefined);
        const art = spriteFor(frame);
        ctx.save();
        if (passenger.berth >= 0) {
            // Lying in a berth: half the size and off to one side, so the two in a bunk show apart
            const [shiftX, shiftY] = berthShift(passenger.berth, turns, view.sideways);
            ctx.translate(Math.round(centreX + shiftX * view.cell), Math.round(centreY + shiftY * view.cell));
            ctx.scale(BERTH_SCALE, BERTH_SCALE);
            ctx.translate(-centreX, -centreY);
        }
        ctx.fillStyle = colourOf(passenger);
        ctx.beginPath();
        ctx.arc(centreX, centreY, view.cell * (art ? 0.44 : 0.33), 0, 2 * Math.PI);
        ctx.fill();
        if (art) drawSprite(ctx, view, frame, gridX, gridY, 1, 1, turns);
        else drawNose(ctx, view, turns, centreX, centreY);
        ctx.restore();
    }
};

/** Draws everyone in the station. */
export const drawPassengers = (ctx: CanvasRenderingContext2D, view: View, sim: StationSim, tick: number): void => drawFigures(ctx, view, sim.passengers, tick);

/** The unit and the cell inside it under a grid position, for clicks in the workshop. */
export const pickUnit = (layout: Layout, gridX: number, gridY: number): { unit: number; x: number; y: number } | null => {
    const x = gridX - TRAIN_X;
    if (x < 0 || x >= TRAIN_WIDTH) return null;
    const unit = layout.units.findIndex(u => gridY >= u.offset && gridY < u.offset + u.length);
    const found = layout.units[unit];
    return found ? { unit, x, y: gridY - found.offset } : null;
};
