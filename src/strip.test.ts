import { describe, expect, it } from "vitest";
import { COLOURS } from "./colours";
import type { Station } from "./route";
import type { Side } from "./sim/layout";
import { STRIP_HEIGHT, layStrip, scaleOf, stopAt, tagsOf } from "./strip";

const station = (length: number, side: Side = "left", waitingMarks = false): Station =>
    ({ name: "Stop " + length, platform: { side, length }, crowd: 10, dwell: 30, legTime: 60, waitingMarks });

/** Wide enough that a row is one pixel: a stop is the longest bar and the ten pixels kept clear after it. */
const WIDTH = 4 * 90;
const SCALE = { stops: 4, rows: 80 };

describe("the picture of a line", () => {
    it("has one stop for each station, in order and evenly spaced", () => {
        const stations = [station(40), station(50, "right"), station(60)];
        const { stops } = layStrip(stations, 21, WIDTH, SCALE);
        expect(stops.map(stop => stop.station)).toEqual(stations);
        expect(stops.map(stop => stop.building.x)).toEqual([0, 90, 180]);
    });

    it("draws platforms and train in proportion to their rows", () => {
        const { stops } = layStrip([station(40), station(80)], 21, WIDTH, SCALE);
        expect(stops.map(stop => stop.platform.width)).toEqual([40, 80]);
        expect(stops.map(stop => stop.train.width)).toEqual([21, 21]);
    });

    it("puts a platform on the left of the train below the track and one on the right above it", () => {
        const { stops, track } = layStrip([station(40, "left"), station(40, "right")], 21, WIDTH, SCALE);
        expect(stops[0]?.platform.y).toBeGreaterThan(track.y);
        expect(stops[1]?.platform.y).toBeLessThan(track.y);
    });

    it("marks what sticks out past a platform shorter than the train, and nothing when it fits exactly", () => {
        const { stops } = layStrip([station(30), station(50), station(60)], 50, WIDTH, SCALE);
        expect(stops[0]?.over).toMatchObject({ x: 30, width: 20 });
        expect(stops[1]?.over).toBeNull();
        expect(stops[2]?.over).toBeNull();
    });

    it("still shows a platform that is a single row short when a row is less than a pixel", () => {
        const { stops } = layStrip([station(100)], 101, 280, { stops: 7, rows: 200 });
        const stop = stops[0];
        expect(stop?.over?.width).toBeGreaterThanOrEqual(1);
        expect((stop?.platform.width ?? 0) + (stop?.over?.width ?? 0)).toBe(stop?.train.width);
    });

    it("keeps everything inside the picture and clear of the next stop, on the busiest line with the longest train", () => {
        const stations = [21, 34, 80, 25, 30, 21, 80].map(length => station(length));
        const { stops, track } = layStrip(stations, 160, 420, scaleOf([stations], 160));
        stops.forEach((stop, index) => {
            for (const box of [stop.building, stop.platform, stop.train]) {
                expect(box.x + box.width).toBeLessThan(stops[index + 1]?.building.x ?? 420);
                expect(box.y + box.height).toBeLessThanOrEqual(STRIP_HEIGHT);
            }
        });
        expect(track.x + track.width).toBeLessThanOrEqual(420);
    });
});

describe("the scale the lines share", () => {
    it("comes from the line with the most stops and the longest platform of any", () => {
        expect(scaleOf([[station(40), station(30), station(25)], [station(80)]], 21)).toEqual({ stops: 3, rows: 80 });
    });

    it("makes room for a train longer than every platform", () => {
        expect(scaleOf([[station(40)]], 95).rows).toBe(95);
    });
});

describe("tags by a station", () => {
    it("are one for a station with waiting marks, and none for one without", () => {
        expect(tagsOf(station(40))).toEqual([]);
        expect(tagsOf(station(40, "left", true))).toEqual([{ colour: COLOURS.platformMark, title: expect.stringContaining("Waiting marks") as string }]);
    });

    it("stand in a row beside the building, off the platform, with their colour and title", () => {
        const [stop] = layStrip([station(40, "right")], 21, WIDTH, SCALE, () => [{ colour: "#ff0000", title: "one" }, { colour: "#00ff00", title: "two" }]).stops;
        const [one, two] = stop?.tags ?? [];
        expect(one).toMatchObject({ colour: "#ff0000", title: "one" });
        expect(one?.x).toBeGreaterThan(16);
        expect(two?.x).toBeGreaterThan((one?.x ?? 0) + (one?.width ?? 0));
        expect((two?.y ?? 0) + (two?.height ?? 0)).toBeLessThan(stop?.platform.y ?? 0);
    });
});

describe("stopAt", () => {
    it("finds the stop under the cursor, and none past the last one", () => {
        const strip = layStrip([station(40), station(50)], 21, WIDTH, SCALE);
        expect(stopAt(strip, 5)?.station.name).toBe("Stop 40");
        expect(stopAt(strip, 95)?.station.name).toBe("Stop 50");
        expect(stopAt(strip, 185)).toBeNull();
    });
});
