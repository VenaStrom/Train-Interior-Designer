/**
 * The picture of a line on its card: a track with a stop for every station, and at each one the platform drawn against
 * the train. Worked out here in pixels, apart from the drawing, so it can be tested.
 */
import { COLOURS } from "./colours";
import type { Station } from "./route";

/** A station building is one picture at its own size, so it stays crisp. */
export const BUILDING = 16;
/** How thick a platform and the train are drawn. */
const BAR = 4;
/** Pixels between a platform and what is on either side of it. */
const GAP = 1;
const RAIL = 2;
/** Kept clear between the longest bar of one stop and the next stop. */
const STOP_GAP = 10;
/** A tag is a square this big, in a row to the right of the building. */
const TAG = 5;
const TAG_GAP = 2;

const ABOVE_Y = BUILDING + 2 * GAP;
const TRAIN_Y = ABOVE_Y + BAR + GAP;
const BELOW_Y = TRAIN_Y + BAR + GAP;
/** How tall the whole picture is. */
export const STRIP_HEIGHT = BELOW_Y + BAR;

export type Box = { x: number; y: number; width: number; height: number };

/** Something worth knowing about a station, shown as a small coloured square by its building. */
export type StationTag = { colour: string; title: string };

/** The tags of a station. A station attribute that should show on the line picker adds its own here. */
export const tagsOf = (station: Station): StationTag[] =>
    station.waitingMarks ? [{ colour: COLOURS.platformMark, title: "Waiting marks by the doors: people boarding keep out of the way of those getting off" }] : [];

export type StripStop = {
    station: Station;
    building: Box;
    platform: Box;
    /** The train standing at the platform, front at the left. */
    train: Box;
    /** The part of the train past the end of the platform, whose doors stay shut. Null when all of it fits. */
    over: Box | null;
    tags: (Box & StationTag)[];
};

export type Strip = {
    /** How far apart the stops are. */
    pitch: number;
    track: Box;
    stops: StripStop[];
};

/** What the lines on offer share, so that a stop or a row of platform is as long on one card as on the next. */
export type StripScale = {
    /** Stops on the line with the most of them. */
    stops: number;
    /** Rows of the longest platform, or of the train when that is longer. */
    rows: number;
};

export const scaleOf = (lines: readonly (readonly Station[])[], trainRows: number): StripScale => ({
    stops: Math.max(1, ...lines.map(stations => stations.length)),
    rows: Math.max(1, trainRows, ...lines.flat().map(station => station.platform.length)),
});

/**
 * Lays a line out over `width` pixels. Platforms are on the side the station view shows them on, where the train
 * runs with its front at the left: a platform on the left of the train is below the track, one on the right above it.
 */
export const layStrip = (stations: readonly Station[], trainRows: number, width: number, scale: StripScale, tags = tagsOf): Strip => {
    const pitch = width / scale.stops;
    const perRow = Math.max(0, pitch - STOP_GAP) / scale.rows;
    const trainWidth = Math.max(2, Math.round(trainRows * perRow));

    const stops = stations.map((station, index): StripStop => {
        const x = Math.round(index * pitch);
        const short = station.platform.length < trainRows;
        const rounded = Math.max(1, Math.round(station.platform.length * perRow));
        // One row too few can be less than a pixel, and still has to show
        const platformWidth = short ? Math.min(rounded, trainWidth - 1) : rounded;
        return {
            station,
            building: { x, y: 0, width: BUILDING, height: BUILDING },
            platform: { x, y: station.platform.side === "left" ? BELOW_Y : ABOVE_Y, width: platformWidth, height: BAR },
            train: { x, y: TRAIN_Y, width: trainWidth, height: BAR },
            over: short ? { x: x + platformWidth, y: TRAIN_Y, width: trainWidth - platformWidth, height: BAR } : null,
            tags: tags(station).map((tag, at) => ({
                ...tag, x: x + BUILDING + TAG_GAP + at * (TAG + TAG_GAP), y: BUILDING - TAG, width: TAG, height: TAG,
            })),
        };
    });

    const last = stops.at(-1);
    const end = last ? Math.max(last.building.x + last.building.width, last.train.x + last.train.width, last.platform.x + last.platform.width) : 0;
    return { pitch, track: { x: 0, y: TRAIN_Y + (BAR - RAIL) / 2, width: end, height: RAIL }, stops };
};

/** The stop at a distance along the picture, for naming the one under the cursor. */
export const stopAt = (strip: Strip, x: number): StripStop | null => strip.stops[Math.floor(x / strip.pitch)] ?? null;
