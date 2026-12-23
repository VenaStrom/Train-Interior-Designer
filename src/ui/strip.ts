import { COLOURS } from "../colours";
import type { Station } from "../route";
import { spriteFor } from "../sprites";
import type { Box, StripScale, StripStop } from "../strip";
import { STRIP_HEIGHT, layStrip, stopAt } from "../strip";
import { el, sizeCanvas } from "./dom";

const fill = (ctx: CanvasRenderingContext2D, box: Box, colour: string): void => {
    ctx.fillStyle = colour;
    ctx.fillRect(box.x, box.y, box.width, box.height);
};

/** The station's picture, or without art a flat roof with a ridge along it. */
const drawBuilding = (ctx: CanvasRenderingContext2D, box: Box): void => {
    const art = spriteFor("station");
    if (art) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(art, box.x, box.y, box.width, box.height);
        return;
    }
    fill(ctx, { x: box.x + 1, y: box.y + 3, width: box.width - 2, height: box.height - 5 }, COLOURS.station);
    fill(ctx, { x: box.x + 1, y: box.y + box.height / 2, width: box.width - 2, height: 1 }, COLOURS.body);
};

const describeStop = ({ station, over, tags }: StripStop, trainRows: number): string => [
    station.name + ": platform " + station.platform.length + " rows, on the " + station.platform.side,
    ...(over ? ["The last " + (trainRows - station.platform.length) + " rows of the train stop past its end."] : []),
    ...tags.map(tag => tag.title),
].join("\n");

/** A line's stations as a picture for its card. `draw` paints it, once it is on the page and has a width. */
export const stationStrip = (stations: readonly Station[], trainRows: number, scale: StripScale): { canvas: HTMLCanvasElement; draw: () => void } => {
    const canvas = el("canvas", { class: "strip" });
    canvas.style.height = STRIP_HEIGHT + "px";

    const draw = (): void => {
        const { ctx, width, height } = sizeCanvas(canvas);
        const strip = layStrip(stations, trainRows, width, scale);
        ctx.clearRect(0, 0, width, height);
        fill(ctx, strip.track, COLOURS.gangway);
        for (const stop of strip.stops) {
            drawBuilding(ctx, stop.building);
            fill(ctx, stop.platform, stop.over ? COLOURS.marker : COLOURS.platformBar);
            fill(ctx, stop.train, COLOURS.text);
            if (stop.over) fill(ctx, stop.over, COLOURS.wall);
            for (const tag of stop.tags) fill(ctx, tag, tag.colour);
        }
    };

    canvas.addEventListener("mousemove", event => {
        const stop = stopAt(layStrip(stations, trainRows, canvas.clientWidth, scale), event.offsetX);
        canvas.title = stop ? describeStop(stop, trainRows) : "";
    });
    return { canvas, draw };
};
