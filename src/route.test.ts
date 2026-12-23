import { describe, expect, it } from "vitest";
import { crowdGrowth } from "./economy";
import { makeRng } from "./rng";
import type { Route, RouteKind } from "./route";
import { EVENTS, OFFER_COUNT, ROUTE_KINDS, generateOffers, generateRoute, markedStops, noEvent, rollEvent } from "./route";
import { starterTrain, trainLength } from "./train";

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe("generateOffers", () => {
    it("offers three lines of different kinds", () => {
        for (const seed of SEEDS) {
            const offers = generateOffers(makeRng(seed), 0);
            expect(offers).toHaveLength(OFFER_COUNT);
            expect(new Set(offers.map(route => route.kind)).size).toBe(OFFER_COUNT);
        }
    });

    it("makes the same offers from the same seed", () => {
        expect(generateOffers(makeRng(11), 4)).toEqual(generateOffers(makeRng(11), 4));
        expect(generateOffers(makeRng(11), 4)).not.toEqual(generateOffers(makeRng(12), 4));
    });
});

describe("generateRoute", () => {
    it("starts the timetable at the first station and allows time for every leg after it", () => {
        for (const seed of SEEDS) {
            for (const kind of ROUTE_KINDS) {
                const [first, ...rest] = generateRoute(makeRng(seed), kind, 0).stations;
                expect(first?.legTime).toBe(0);
                expect(rest.length).toBeGreaterThan(0);
                expect(rest.every(station => station.legTime > 0)).toBe(true);
            }
        }
    });

    it("never has a platform shorter than the starter train", () => {
        expect(trainLength(starterTrain())).toBe(21);
        for (const seed of SEEDS) {
            for (const kind of ROUTE_KINDS) {
                const { stations } = generateRoute(makeRng(seed), kind, 0);
                expect(Math.min(...stations.map(station => station.platform.length))).toBeGreaterThanOrEqual(21);
            }
        }
    });

    it("names each station once and the line after its two ends", () => {
        const route = generateRoute(makeRng(3), "commuter", 0);
        const names = route.stations.map(station => station.name);
        expect(new Set(names).size).toBe(names.length);
        expect(route.name).toContain(names[0]);
        expect(route.name).toContain(names.at(-1));
    });

    it("draws crowds that keep growing for ever, on platforms and by timetables that do not", () => {
        const crowdIn = (month: number): number =>
            generateRoute(makeRng(3), "express", month).stations.reduce((sum, station) => sum + station.crowd, 0);
        for (const month of [12, 60, 120]) expect(crowdIn(month) / crowdIn(0)).toBeCloseTo(crowdGrowth(month), 0);
        const withoutCrowds = (month: number): unknown[] =>
            generateRoute(makeRng(3), "express", month).stations.map(station => ({ ...station, crowd: 0 }));
        expect(withoutCrowds(60)).toEqual(withoutCrowds(0));
    });
});

describe("waiting marks", () => {
    /** Share of all the stations of one kind of line that are marked, over many lines. */
    const shareMarked = (kind: RouteKind): number => {
        const stations = Array.from({ length: 300 }, (_, i) => generateRoute(makeRng(i + 1), kind, 0).stations).flat();
        return stations.filter(station => station.waitingMarks).length / stations.length;
    };

    it("are common on commuter and express lines, less so on regional ones and rare on scenic ones", () => {
        expect(shareMarked("commuter")).toBeGreaterThan(0.6);
        expect(shareMarked("express")).toBeGreaterThan(0.6);
        expect(shareMarked("regional")).toBeGreaterThan(0.3);
        expect(shareMarked("regional")).toBeLessThan(0.5);
        expect(shareMarked("scenic")).toBeGreaterThan(0);
        expect(shareMarked("scenic")).toBeLessThan(0.25);
    });

    it("are on the stations of the lines on offer too", () => {
        const stations = SEEDS.flatMap(seed => generateOffers(makeRng(seed), 0)).flatMap(route => route.stations);
        expect(new Set(stations.map(station => station.waitingMarks))).toEqual(new Set([true, false]));
    });

    it("are counted for every station but the last, where nobody boards", () => {
        const route = generateRoute(makeRng(3), "regional", 0);
        const withMarks = (...marks: boolean[]): Route =>
            ({ ...route, stations: route.stations.slice(0, marks.length).map((station, i) => ({ ...station, waitingMarks: marks[i] ?? false })) });
        expect(markedStops(withMarks(true, false, true, true))).toBe(2);
        expect(markedStops(withMarks(false, false, true))).toBe(0);
    });
});

describe("rollEvent", () => {
    it("never has an event on the first day", () => {
        for (const seed of SEEDS) expect(rollEvent(makeRng(seed), 0)).toBeNull();
    });

    it("has every event sooner or later, and some ordinary days", () => {
        const rng = makeRng(1);
        const rolled = new Set(Array.from({ length: 300 }, () => rollEvent(rng, 1)?.name ?? ""));
        expect(rolled).toEqual(new Set(["", ...EVENTS.map(event => event.name)]));
    });

    it("draws as many numbers in the first month as in any other", () => {
        const first = makeRng(8);
        const later = makeRng(8);
        rollEvent(first, 0);
        rollEvent(later, 5);
        expect(first()).toBe(later());
    });

    it("changes nothing on an ordinary day", () => {
        const { power, crowd, willingness, legTime, walking, fines, cash } = noEvent();
        expect([power, crowd, willingness, legTime, walking, fines]).toEqual([1, 1, 1, 1, 1, 1]);
        expect(cash).toBe(0);
    });
});
