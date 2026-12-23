import type { Rng } from "./rng";
import { pick, randInt, shuffle } from "./rng";
import type { Platform } from "./sim/layout";

export type Station = {
    name: string;
    platform: Platform;
    /** People who would travel from here on an ordinary day with an ordinary reputation. */
    crowd: number;
    /** Seconds the timetable allows at the platform. */
    dwell: number;
    /** Seconds the timetable allows for the run here from the station before. */
    legTime: number;
    /** Waiting marks are painted on the platform, so people boarding stand beside the doors until others are off. */
    waitingMarks: boolean;
};

export const ROUTE_KINDS = ["commuter", "regional", "scenic", "express"] as const;
export type RouteKind = typeof ROUTE_KINDS[number];

export type Route = {
    kind: RouteKind;
    name: string;
    blurb: string;
    stations: Station[];
    /** Paid once for running on the line that day. */
    accessFee: number;
    /** Scales what passengers on this line are willing to pay. */
    fareScale: number;
};

type Range = readonly [min: number, max: number];

type RouteSpec = {
    label: string;
    blurb: string;
    stops: Range;
    crowd: Range;
    platform: Range;
    dwell: Range;
    leg: Range;
    /** Chance that a station has waiting marks. */
    waitingMarks: number;
    accessFee: number;
    fareScale: number;
};

/** The starter train is 21 rows long, and no platform is ever shorter than that. */
const ROUTES: Record<RouteKind, RouteSpec> = {
    commuter: {
        label: "commuter line", blurb: "Big crowds, short platforms, short stops. Pays little per head.",
        stops: [6, 7], crowd: [18, 32], platform: [21, 34], dwell: [28, 36], leg: [80, 140], waitingMarks: 0.7, accessFee: 80, fareScale: 0.75,
    },
    regional: {
        label: "regional line", blurb: "A bit of everything.",
        stops: [5, 5], crowd: [12, 24], platform: [30, 55], dwell: [38, 48], leg: [140, 240], waitingMarks: 0.4, accessFee: 100, fareScale: 1,
    },
    scenic: {
        label: "scenic line", blurb: "Few passengers who pay well. Tiny halts, unhurried stops.",
        stops: [4, 4], crowd: [6, 12], platform: [21, 30], dwell: [50, 65], leg: [240, 380], waitingMarks: 0.15, accessFee: 80, fareScale: 2,
    },
    express: {
        label: "express", blurb: "Long platforms and long legs. A weak engine falls far behind.",
        stops: [4, 5], crowd: [22, 40], platform: [45, 80], dwell: [40, 50], leg: [380, 560], waitingMarks: 0.7, accessFee: 240, fareScale: 1.25,
    },
};

const STATION_NAMES = [
    "Alder Halt", "Brook End", "Cinder Hill", "Dunmere", "Eastwick", "Fallow Bridge", "Gorse Lane", "Hollin Cross",
    "Ivy Quay", "Juniper Road", "Kestrel Moor", "Larkfield", "Marrow Green", "Nettlecombe", "Oxbow", "Pike Street",
    "Quarry Bank", "Rushmere", "Saltings", "Thornaby", "Underhill", "Vale Junction", "Wren Park", "Yarrow",
    "Ashgrove", "Bellweir", "Coldharbour", "Dapple Wood", "Elm Row", "Foxhollow", "Grange Wharf", "Heron Lock",
] as const;

/** Crowds grow a little every month as the towns do, up to double. */
const crowdGrowth = (month: number): number => Math.min(2, 1 + 0.03 * month);

/** A line whose stations have no waiting marks yet. */
const layLine = (rng: Rng, kind: RouteKind, month: number): Route => {
    const spec = ROUTES[kind];
    const stops = randInt(rng, spec.stops[0], spec.stops[1]);
    const names = shuffle(rng, [...STATION_NAMES]).slice(0, stops);
    const stations = names.map((name, index): Station => ({
        name,
        platform: { side: pick(rng, ["left", "right"] as const), length: randInt(rng, spec.platform[0], spec.platform[1]) },
        crowd: Math.round(randInt(rng, spec.crowd[0], spec.crowd[1]) * crowdGrowth(month)),
        dwell: randInt(rng, spec.dwell[0], spec.dwell[1]),
        legTime: index === 0 ? 0 : randInt(rng, spec.leg[0], spec.leg[1]),
        waitingMarks: false,
    }));
    const first = stations[0]?.name ?? "";
    const last = stations.at(-1)?.name ?? "";
    return {
        kind, stations,
        name: first + " to " + last + " " + spec.label,
        blurb: spec.blurb,
        accessFee: spec.accessFee,
        fareScale: spec.fareScale,
    };
};

/** Decides which stations have waiting marks. Drawn after everything else, so changing the chances never moves a station. */
const paintMarks = (rng: Rng, route: Route): Route => ({
    ...route,
    stations: route.stations.map(station => ({ ...station, waitingMarks: rng() < ROUTES[route.kind].waitingMarks })),
});

export const generateRoute = (rng: Rng, kind: RouteKind, month: number): Route => paintMarks(rng, layLine(rng, kind, month));

/** How many stations have waiting marks, not counting the last one, where nobody boards. */
export const markedStops = (route: Route): number => route.stations.slice(0, -1).filter(station => station.waitingMarks).length;

/** How many lines there are to choose between each day. */
export const OFFER_COUNT = 3;

export const generateOffers = (rng: Rng, month: number): Route[] =>
    shuffle(rng, [...ROUTE_KINDS]).slice(0, OFFER_COUNT)
        .map(kind => layLine(rng, kind, month))
        .map(route => paintMarks(rng, route));

/** Something that makes one day different. Every number is a multiplier except the cash. */
export type DayEvent = {
    name: string;
    blurb: string;
    power: number;
    crowd: number;
    willingness: number;
    /** Scales how long every leg really takes, while the timetable stays as it was. */
    legTime: number;
    /** Scales how long every step takes. */
    walking: number;
    /** Scales fines and compensation. */
    fines: number;
    cash: number;
};

const ORDINARY: DayEvent = { name: "", blurb: "", power: 1, crowd: 1, willingness: 1, legTime: 1, walking: 1, fines: 1, cash: 0 };

export const EVENTS: readonly DayEvent[] = [
    { ...ORDINARY, name: "Engine trouble", blurb: "The locomotives give 30% less power today.", power: 0.7 },
    { ...ORDINARY, name: "Public holiday", blurb: "Half as many passengers again at every station.", crowd: 1.5 },
    { ...ORDINARY, name: "Rival line closed", blurb: "More passengers, and they will pay more.", crowd: 1.25, willingness: 1.15 },
    { ...ORDINARY, name: "Signal fault", blurb: "Every leg takes a fifth longer. The timetable does not care.", legTime: 1.2 },
    { ...ORDINARY, name: "Heavy rain", blurb: "Wet floors. Everyone walks a quarter slower.", walking: 1.25 },
    { ...ORDINARY, name: "Inspection", blurb: "Fines and compensation are doubled.", fines: 2 },
    { ...ORDINARY, name: "Heritage grant", blurb: "The council sends 150 for keeping the line alive.", cash: 150 },
];

/** Chance that a day after the first has an event. */
const EVENT_CHANCE = 0.6;

export const rollEvent = (rng: Rng, month: number): DayEvent | null => {
    // Both numbers are always drawn so the stream stays in step whatever the month
    const roll = rng();
    const event = pick(rng, EVENTS);
    return month > 0 && roll < EVENT_CHANCE ? event : null;
};

/** What an ordinary day multiplies everything by. */
export const noEvent = (): DayEvent => ORDINARY;
