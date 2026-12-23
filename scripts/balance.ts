/**
 * Plays the game with a handful of simple strategies and prints how each one fares, as plain text.
 * Nothing in it passes or fails: it is for reading after a number in the catalogue or the economy has moved,
 * to see whether the start can be survived, whether growing pays and who goes bankrupt.
 *
 *     yarn balance                     takes about a minute
 *     yarn balance > before.txt        keep one from before a change, to compare with
 *
 * Every strategy plays the same seeds, and a seed gives the same offers, events and crowds as it does in the
 * game, so two reports from the same code are the same to the letter and any difference comes from the change.
 */
import type { CarKind, FurnitureKind } from "../src/catalogue";
import { CARS, FURNITURE } from "../src/catalogue";
import type { DaySummary, Ledger, Tally } from "../src/day";
import { Day } from "../src/day";
import { makeRng, mixSeed } from "../src/rng";
import type { DayEvent, Route, RouteKind } from "../src/route";
import { ROUTE_KINDS, generateRoute } from "../src/route";
import type { RunState } from "../src/run";
import { buyCar, finishDay, isBankrupt, newRun, offersFor, placeFurniture, setPrice, sleeperAt } from "../src/run";
import { inspectTrain } from "../src/sim/layout";
import { TICKS_PER_SECOND } from "../src/sim/station-sim";
import type { Facing } from "../src/train";
import { CENTRE, TRAIN_WIDTH, canBuild, carResale, cellAt } from "../src/train";

const SEEDS = 20;
const DAYS = 12;
/** What a bot keeps back once it is up and running, so that one poor day does not end it. */
const RESERVE = 100;
/** A station still going after this many ticks has jammed. The bot leaves, and the report counts it. */
const JAMMED_AT = 3000;
/** Kinds of station visited less often than this say too little to print. */
const FEWEST_VISITS = 60;

type Strategy = {
    name: string;
    price: number;
    /**
     * - starter: the sixteen seats the run begins with, and nothing else.
     * - seats: a seat everywhere but the centre aisle, all facing forward.
     * - comfort: the same, then row by row two comfy seats facing the aisle with flower pots behind them.
     */
    interior: "starter" | "seats" | "comfort";
    /** Cars to buy behind the first, in order, each as soon as there is money for its shell. */
    extraCars: readonly CarKind[];
    /** Best tries all the offered lines on an ordinary day and takes the one that earns most. Turns takes each kind in turn, good or bad. */
    route: "best" | "turns";
    /**
     * - settled: once everyone is in their place.
     * - timetable: when the timetable says so, or as soon after as nobody is still getting off.
     * - on the dot: when the timetable says so, whoever is still in the doorway.
     */
    leaves: "settled" | "timetable" | "on the dot";
};

const BASE: Strategy = { name: "", price: 8, interior: "seats", extraCars: [], route: "best", leaves: "settled" };

const onEitherRoute = (strategy: Strategy): Strategy[] => [
    { ...strategy, name: strategy.name + ", best line" },
    { ...strategy, name: strategy.name + ", lines in turn", route: "turns" },
];

const FILLED: Strategy = { ...BASE, name: "Filled car, price 8" };
const STARTER: Strategy = { ...BASE, name: "Starter car, price 8", interior: "starter" };
const TWO_CARS: Strategy = { ...BASE, name: "Two cars, price 8", extraCars: ["basic"] };
const FILLED_12: Strategy = { ...BASE, name: "Filled car, price 12", price: 12 };

const STRATEGIES: readonly Strategy[] = [
    ...onEitherRoute(STARTER),
    ...onEitherRoute(FILLED),
    ...onEitherRoute(TWO_CARS),
    ...onEitherRoute({ ...BASE, name: "Filled car, price 4", price: 4 }),
    ...onEitherRoute(FILLED_12),
    ...onEitherRoute({ ...BASE, name: "Filled car, price 16", price: 16 }),
    { ...STARTER, name: "Starter car, price 12", price: 12 },
    { ...TWO_CARS, name: "Two cars, price 12", price: 12 },
    { ...BASE, name: "Three cars, price 8", extraCars: ["basic", "basic"] },
    { ...BASE, name: "Three cars, price 12", price: 12, extraCars: ["basic", "basic"] },
    { ...STARTER, name: "Starter car, price 8, leaves by the timetable", leaves: "timetable" },
    { ...FILLED, name: "Filled car, price 8, leaves by the timetable", leaves: "timetable" },
    { ...TWO_CARS, name: "Two cars, price 8, leaves by the timetable", leaves: "timetable" },
    { ...FILLED, name: "Filled car, price 8, leaves on the dot", leaves: "on the dot" },
    { ...FILLED_12, name: "Comfy car, price 12", interior: "comfort" },
    { ...BASE, name: "Basic and cargo car, price 8", extraCars: ["cargo"] },
];

/** Pairs that differ in one thing only, so the gap between them is what that thing is worth. */
const COMPARISONS: readonly (readonly [question: string, changed: string, from: string])[] = [
    ["Filling the starter car", "Filled car, price 8, best line", "Starter car, price 8, best line"],
    ["A second car at price 8", "Two cars, price 8, best line", "Filled car, price 8, best line"],
    ["A second car at price 12", "Two cars, price 12", "Filled car, price 12, best line"],
    ["A third car at price 8", "Three cars, price 8", "Two cars, price 8, best line"],
    ["A third car at price 12", "Three cars, price 12", "Two cars, price 12"],
    ["A cargo car behind the first", "Basic and cargo car, price 8", "Filled car, price 8, best line"],
    ["Comfy seats and flower pots", "Comfy car, price 12", "Filled car, price 12, best line"],
    ["Leaving by the timetable", "Filled car, price 8, leaves by the timetable", "Filled car, price 8, best line"],
    ["Leaving on the dot", "Filled car, price 8, leaves on the dot", "Filled car, price 8, best line"],
];

/** How long one station took to settle, against what the timetable gave it. Both in ticks. */
type Visit = {
    ticks: number;
    dwell: number;
    /** Whether the platform has waiting marks, or null at the end of the line, where nobody boards. */
    marked: boolean | null;
};

type PlayedDay = {
    kind: RouteKind;
    summary: DaySummary;
    money: number;
    visits: Visit[];
    jammed: number;
};

type PlayedRun = {
    days: PlayedDay[];
    /** The day the money ran out, counted from 1, or null. */
    bankruptOn: number | null;
    endMoney: number;
    /** The money and what the cars would sell for, so that a car bought late does not look like money thrown away. */
    endWorth: number;
    cars: number;
    places: number;
    cutOff: number;
};

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

const ascending = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b);

/** The value that a share of the others are below. 0.5 is the median. */
const quantile = (values: readonly number[], share: number): number =>
    ascending(values)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? 0;

const percent = (part: number, whole: number): string => (whole === 0 ? 0 : 100 * part / whole).toFixed(1) + "%";

const groupBy = <T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const key = keyOf(item);
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
    }
    return groups;
};

const mayLeave = (day: Day, leaves: Strategy["leaves"]): boolean => {
    if (day.sim.settledDown) return true;
    if (leaves === "settled" || day.dwell < day.station.dwell) return false;
    return leaves === "on the dot" || day.sim.counts.toAlight === 0;
};

const playDay = (run: RunState, route: Route, event: DayEvent | null, seed: number, leaves: Strategy["leaves"]): Omit<PlayedDay, "money"> => {
    const day = new Day({ train: run.train, price: run.price, popularity: run.popularity, route, event, rng: makeRng(seed), overnight: run.overnight });
    const visits: Visit[] = [];
    let jammed = 0;
    while (!day.done) {
        while (!mayLeave(day, leaves) && day.sim.tick < JAMMED_AT) day.step();
        if (day.sim.tick >= JAMMED_AT) jammed++;
        visits.push({ ticks: day.sim.tick, dwell: day.station.dwell * TICKS_PER_SECOND, marked: day.isTerminus ? null : day.station.waitingMarks });
        day.depart();
    }
    return { kind: route.kind, summary: day.summary(), visits, jammed };
};

/** Puts a seat in every free cell outside the aisle, front to back, while that leaves the reserve alone. */
const fillWithSeats = (run: RunState, carIndex: number, reserve: number): void => {
    const car = run.train.cars[carIndex];
    if (!car) return;
    const { length, doorRows } = CARS[car.kind];
    for (let y = 0; y < length; y++) {
        // The rows between the doors stay clear too, so that a crowd has somewhere to go
        if (doorRows.includes(y)) continue;
        for (let x = 0; x < TRAIN_WIDTH; x++) {
            if (x === CENTRE || !canBuild(car.kind, x, y) || cellAt(car, x, y)) continue;
            if (run.money - FURNITURE.seat.price >= reserve) placeFurniture(run, carIndex, x, y, "seat");
        }
    }
};

/** A comfy seat can only be got into from its front, so the pair in a row face each other across the aisle. */
const COMFY_ROW: readonly (readonly [x: number, kind: FurnitureKind, facing: Facing])[] = [
    [0, "plant", "forward"],
    [1, "comfy", "right"],
    [3, "comfy", "left"],
    [4, "plant", "forward"],
];

/** Turns rows of seats into comfy ones, a whole row at a time, while that leaves the reserve alone. */
const upgradeRows = (run: RunState, carIndex: number, reserve: number): void => {
    const car = run.train.cars[carIndex];
    if (!car) return;
    const { length, doorRows } = CARS[car.kind];
    for (let y = 0; y < length; y++) {
        if (doorRows.includes(y)) continue;
        // A row with someone aboard in it waits for another morning
        if (COMFY_ROW.some(([x]) => sleeperAt(run, carIndex, x, y))) continue;
        const cost = COMFY_ROW.reduce((sum, [x, kind]) => {
            const old = cellAt(car, x, y);
            return sum + FURNITURE[kind].price - (old ? FURNITURE[old].price : 0);
        }, 0);
        if (cost === 0 || run.money - cost < reserve) continue;
        for (const [x, kind, facing] of COMFY_ROW) placeFurniture(run, carIndex, x, y, kind, facing);
    }
};

const visitWorkshop = (run: RunState, strategy: Strategy): void => {
    if (strategy.interior === "starter") return;
    // The first morning everything goes on seats: they are the only thing that earns
    fillWithSeats(run, 0, run.month === 0 ? 0 : RESERVE);
    for (const kind of strategy.extraCars.slice(run.train.cars.length - 1)) {
        if (!buyCar(run, kind)) break;
        fillWithSeats(run, run.train.cars.length - 1, 0);
    }
    run.train.cars.forEach((_, index) => {
        if (index > 0) fillWithSeats(run, index, RESERVE);
        if (strategy.interior === "comfort") upgradeRows(run, index, RESERVE);
    });
};

const chooseRoute = (run: RunState, strategy: Strategy, offers: readonly Route[]): Route => {
    if (strategy.route === "turns") {
        const kind = ROUTE_KINDS[(run.month + run.seed) % ROUTE_KINDS.length] ?? "commuter";
        return generateRoute(makeRng(mixSeed(run.seed, run.month, 3)), kind, run.month);
    }
    // Tried without the day's event and with another crowd than the real one, so this is a good guess and not foresight
    const tried = offers.map(route => ({
        route,
        net: playDay(run, route, null, mixSeed(run.seed, run.month, 99), strategy.leaves).summary.net,
    }));
    const best = tried.sort((a, b) => b.net - a.net)[0];
    if (!best) throw new Error("There is no route to run today");
    return best.route;
};

const playRun = (strategy: Strategy, seed: number): PlayedRun => {
    const run = newRun(seed);
    setPrice(run, strategy.price);
    const days: PlayedDay[] = [];
    while (run.month < DAYS && !isBankrupt(run)) {
        visitWorkshop(run, strategy);
        const { event, routes } = offersFor(run);
        const route = chooseRoute(run, strategy, routes);
        // The same seed for the crowd as startDay gives it
        const played = playDay(run, route, event, mixSeed(run.seed, run.month, 2), strategy.leaves);
        finishDay(run, played.summary);
        days.push({ ...played, money: run.money });
    }
    const reports = inspectTrain(run.train);
    return {
        days,
        bankruptOn: isBankrupt(run) ? run.month : null,
        endMoney: run.money,
        endWorth: run.money + run.train.cars.reduce((sum, car) => sum + carResale(car), 0),
        cars: run.train.cars.length,
        places: reports.reduce((sum, report) => sum + report.seats + report.standing, 0),
        cutOff: reports.reduce((sum, report) => sum + report.cutOff, 0),
    };
};

const line = (label: string, text: string): string => "  " + label.padEnd(14) + text;

/** One figure per day, in columns, over the runs that got that far. */
const byDay = (runs: readonly PlayedRun[], figure: (days: readonly PlayedDay[]) => string): string =>
    Array.from({ length: DAYS }, (_, index) => {
        const days = runs.flatMap(run => run.days[index] ?? []);
        return (days.length === 0 ? "-" : figure(days)).padStart(6);
    }).join("");

const LEDGER_LINES: readonly (readonly [label: string, key: keyof Ledger])[] = [
    ["tickets", "tickets"], ["windfall", "windfall"], ["access fee", "accessFee"], ["station fees", "stationFees"],
    ["upkeep", "upkeep"], ["cleaning", "cleaning"], ["late fines", "lateFines"], ["compensation", "compensation"],
];

const TALLY_LINES: readonly (readonly [label: string, key: keyof Tally])[] = [
    ["boarded", "boarded"], ["left behind", "leftBehind"], ["priced out", "pricedOut"],
    ["carried past", "carriedPast"], ["stayed aboard overnight", "stayedAboard"], ["worst delay in seconds", "worstDelay"],
];

const averages = <Key extends string>(lines: readonly (readonly [label: string, key: Key])[], records: readonly Record<Key, number>[]): string =>
    lines.map(([label, key]) => label + " " + mean(records.map(record => record[key])).toFixed(1)).join(", ");

const describe = (strategy: Strategy, runs: readonly PlayedRun[]): string => {
    const days = runs.flatMap(run => run.days);
    const summaries = days.map(day => day.summary);
    const bankruptOn = ascending(runs.flatMap(run => run.bankruptOn ?? []));
    const end = runs.map(run => run.endMoney);
    const netByKind = [...groupBy(days, day => day.kind)].map(([kind, group]) =>
        kind + " " + Math.round(mean(group.map(day => day.summary.net))) + " over " + group.length + " days");
    const cutOff = runs.reduce((sum, run) => sum + run.cutOff, 0);
    const jammed = days.reduce((sum, day) => sum + day.jammed, 0);

    const lines = [
        strategy.name,
        line("bankrupt", bankruptOn.length + " of " + runs.length + (bankruptOn.length === 0 ? "" : ", on day " + bankruptOn.join(", "))),
        line("end money", "min " + Math.min(...end) + ", median " + quantile(end, 0.5) + ", max " + Math.max(...end)),
        line("end train", mean(runs.map(run => run.cars)).toFixed(1) + " cars, " + mean(runs.map(run => run.places)).toFixed(1) + " places"),
        line("day", Array.from({ length: DAYS }, (_, index) => String(index + 1).padStart(6)).join("")),
        line("still running", byDay(runs, group => String(group.length))),
        line("money", byDay(runs, group => String(Math.round(mean(group.map(day => day.money)))))),
        line("popularity", byDay(runs, group => mean(group.map(day => day.summary.popularityAfter)).toFixed(2))),
        line("a day", averages(TALLY_LINES, summaries.map(summary => summary.tally))),
        line("the books", averages(LEDGER_LINES, summaries.map(summary => summary.ledger))),
        line("net", mean(summaries.map(summary => summary.net)).toFixed(0) + " a day: " + netByKind.join(", ")),
    ];
    if (cutOff > 0) lines.push(line("WARNING", cutOff + " places that no door leads to"));
    if (jammed > 0) lines.push(line("WARNING", jammed + " stations never settled"));
    return lines.join("\n");
};

const compare = (played: ReadonlyMap<string, readonly PlayedRun[]>): string => {
    const lines = COMPARISONS.map(([question, changed, from]) => {
        const after = played.get(changed);
        const before = played.get(from);
        if (!after || !before) throw new Error("No strategy to compare for: " + question);
        // Run by run, because both played the same seeds
        const gapIn = (figure: "endMoney" | "endWorth"): string => {
            const gaps = after.map((run, index) => run[figure] - (before[index]?.[figure] ?? 0));
            const ahead = gaps.filter(gap => gap > 0).length;
            return String(quantile(gaps, 0.5)).padStart(8) + (ahead + " of " + gaps.length).padStart(10);
        };
        return "  " + question.padEnd(30) + gapIn("endMoney") + gapIn("endWorth");
    });
    return [
        "What one change does by the end of the last day: the median gain, and in how many runs it came out ahead",
        "  " + "".padEnd(30) + "money".padStart(8) + "ahead".padStart(10) + "worth".padStart(8) + "ahead".padStart(10) + "   (worth: with the cars sold)",
        ...lines,
    ].join("\n");
};

/** Only from strategies that wait for everyone: the others cut a slow station short, which would hide it here. */
const describeStations = (played: ReadonlyMap<string, readonly PlayedRun[]>): string => {
    const waiting = STRATEGIES.filter(strategy => strategy.leaves === "settled");
    const stops = waiting.flatMap(strategy => (played.get(strategy.name) ?? []).flatMap(run => run.days.flatMap(day => {
        const train = strategy.interior + ", " + (strategy.extraCars.length === 0 ? "one car" : "up to " + (1 + strategy.extraCars.length) + " cars")
            + (strategy.extraCars.includes("cargo") ? " with cargo" : "");
        return day.visits.map(visit => ({ ...visit, kind: day.kind, group: day.kind.padEnd(10) + train }));
    })));
    const row = (name: string, visits: readonly Visit[]): string => {
        const ticks = visits.map(visit => visit.ticks);
        const over = visits.filter(visit => visit.ticks > visit.dwell);
        const cells = [
            visits.length, quantile(ticks, 0.5), quantile(ticks, 0.9), Math.max(...ticks), Math.round(mean(visits.map(visit => visit.dwell))),
            percent(over.length, visits.length), Math.round(mean(over.map(visit => visit.ticks - visit.dwell))),
        ];
        return "  " + name.padEnd(40) + cells.map(cell => String(cell).padStart(8)).join("");
    };
    const rows = [...groupBy(stops, stop => stop.group)]
        .filter(([, visits]) => visits.length >= FEWEST_VISITS)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, visits]) => row(name, visits));
    // Within one kind of line, because the kinds with the biggest crowds also have the most marks
    const marks = ROUTE_KINDS.flatMap(kind => [true, false].map(marked =>
        row(kind.padEnd(10) + (marked ? "with" : "without") + " waiting marks", stops.filter(stop => stop.kind === kind && stop.marked === marked))));
    const heading = ["visits", "median", "90%", "longest", "dwell", "over", "by"].map(cell => cell.padStart(8)).join("");
    return [
        "Ticks until a station settles, " + TICKS_PER_SECOND + " to a second, against the dwell in the timetable",
        "  " + "".padEnd(40) + heading,
        ...rows,
        row("all of them", stops),
        ...marks,
    ].join("\n");
};

const played = new Map<string, readonly PlayedRun[]>();
console.log("Balance over " + SEEDS + " seeds of " + DAYS + " days. Figures for a day are averages over every day played.\n");
for (const strategy of STRATEGIES) {
    const runs = Array.from({ length: SEEDS }, (_, index) => playRun(strategy, index + 1));
    played.set(strategy.name, runs);
    console.log(describe(strategy, runs) + "\n");
}
console.log(compare(played) + "\n");
console.log(describeStations(played));
