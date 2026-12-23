import { describe, expect, it } from "vitest";
import { FURNITURE } from "./catalogue";
import type { DaySummary, Leg } from "./day";
import { Day, costsOf, incomeOf } from "./day";
import { CLEANING_PER_PASSENGER, lateFine, stationFee } from "./economy";
import { makeRng } from "./rng";
import type { DayEvent, Route, RouteKind, Station } from "./route";
import { ROUTE_KINDS, generateRoute, noEvent } from "./route";
import type { Passenger } from "./sim/station-sim";
import { TICKS_PER_SECOND } from "./sim/station-sim";
import type { Train } from "./train";
import { TRAIN_WIDTH, dailyUpkeep, makeCar, starterTrain, trainLength } from "./train";

const TICK_CAP = 300 * TICKS_PER_SECOND;
const PRICE = 8;

type Played = { summary: DaySummary; legs: Leg[]; fares: number };

const startDay = (train: Train, route: Route, seed: number, event: DayEvent | null = null): Day =>
    new Day({ train, price: PRICE, popularity: 0.5, route, event, rng: makeRng(seed) });

/** Runs a day to its end, holding each stop until `ready`, and adds the fares up separately from the ledger. */
const play = (day: Day, ready: (day: Day) => boolean = ({ sim }) => sim.settledDown): Played => {
    const legs: Leg[] = [];
    let fares = 0;
    while (!day.done) {
        const { sim } = day;
        while (!ready(day) && sim.tick < TICK_CAP) day.step();
        expect(ready(day), "ready to leave within the cap").toBe(true);
        const leg = day.depart();
        if (leg) legs.push(leg);
        for (const passenger of sim.boarded) fares += passenger.fare;
    }
    return { summary: day.summary(), legs, fares };
};

const checkBooks = ({ summary, legs, fares }: Played, train: Train, route: Route): void => {
    const { ledger, tally } = summary;
    expect(ledger.tickets).toBe(fares);
    expect(ledger.accessFee).toBe(route.accessFee);
    expect(ledger.stationFees).toBe(route.stations.length * stationFee(trainLength(train)));
    expect(ledger.upkeep).toBe(dailyUpkeep(train));
    expect(ledger.cleaning).toBe(Math.round(tally.boarded * CLEANING_PER_PASSENGER));
    expect(ledger.lateFines).toBe(legs.reduce((sum, leg) => sum + leg.fine, 0));
    expect(summary.income).toBe(ledger.tickets + ledger.windfall);
    expect(summary.costs).toBe(
        ledger.accessFee + ledger.stationFees + ledger.upkeep + ledger.cleaning + ledger.lateFines + ledger.compensation,
    );
    expect(summary.net).toBe(summary.income - summary.costs);
    expect(incomeOf(ledger) - costsOf(ledger)).toBe(summary.net);
    expect(tally.ratingCount).toBe(tally.alighted + tally.leftBehind + tally.carriedPast);
};

const routeOf = (kind: RouteKind, seed = 1): Route => generateRoute(makeRng(seed), kind, 0);

const station = (name: string, length: number, crowd: number): Station =>
    ({ name, platform: { side: "left", length }, crowd, dwell: 60, legTime: name === "A" ? 0 : 100, waitingMarks: true });

const lineOf = (...stations: Station[]): Route =>
    ({ kind: "regional", name: "Test line", blurb: "", stations, accessFee: 100, fareScale: 1 });

describe("a full day", () => {
    it.each(ROUTE_KINDS.map(kind => [kind]))("runs a %s line to the end with books that add up", (kind: RouteKind) => {
        for (const seed of [1, 2, 3]) {
            const train = starterTrain();
            const route = routeOf(kind, seed);
            const day = startDay(train, route, seed);
            const played = play(day);
            expect(day.done).toBe(true);
            expect(played.legs).toHaveLength(route.stations.length - 1);
            checkBooks(played, train, route);

            const { tally, ledger } = played.summary;
            expect(tally.boarded).toBeGreaterThan(0);
            // Nobody was hurried, so everyone who got on also got off where they wanted
            expect(tally.boarded).toBe(tally.alighted);
            expect(tally.carriedPast).toBe(0);
            expect(ledger.compensation).toBe(0);
        }
    }, 60_000);

    it("gives the same summary from the same seed", () => {
        const run = (seed: number): DaySummary => play(startDay(starterTrain(), routeOf("commuter"), seed)).summary;
        expect(run(5)).toEqual(run(5));
        expect(run(5)).not.toEqual(run(6));
    });

    it("does nothing more once it is done", () => {
        const day = startDay(starterTrain(), routeOf("scenic"), 1);
        const { summary } = play(day);
        const { tick } = day.sim;
        day.step();
        expect(day.sim.tick).toBe(tick);
        expect(day.depart()).toBeNull();
        expect(day.summary()).toEqual(summary);
    });

    it("counts people aboard into the tickets before the doors close", () => {
        const day = startDay(starterTrain(), routeOf("regional"), 2);
        expect(day.ticketsSoFar).toBe(0);
        while (!day.sim.settledDown && day.sim.tick < TICK_CAP) day.step();
        const before = day.ticketsSoFar;
        expect(before).toBeGreaterThan(0);
        day.depart();
        expect(day.ledger.tickets).toBe(before);
    });

    it("adds a grant to the income", () => {
        const { summary } = play(startDay(starterTrain(), routeOf("scenic"), 1, { ...noEvent(), cash: 150 }));
        expect(summary.income).toBe(summary.ledger.tickets + 150);
    });
});

describe("waiting marks", () => {
    it("are on the platform of a station that has them and change how its stop goes", () => {
        const playWith = (waitingMarks: boolean): { marks: number[]; ticks: number[] } => {
            const line = lineOf(station("A", 30, 40), station("B", 30, 40), station("C", 30, 40), station("D", 30, 0));
            const day = startDay(starterTrain(), { ...line, stations: line.stations.map(each => ({ ...each, waitingMarks })) }, 1);
            const marks = [day.sim.layout.waitingMarks.length];
            const ticks: number[] = [];
            play(day, ({ sim }) => {
                if (!sim.settledDown) return false;
                marks[day.stationIndex] = sim.layout.waitingMarks.length;
                ticks[day.stationIndex] = sim.tick;
                return true;
            });
            return { marks, ticks };
        };
        const marked = playWith(true);
        const unmarked = playWith(false);
        expect(marked.marks).toEqual([4, 4, 4, 4]);
        expect(unmarked.marks).toEqual([0, 0, 0, 0]);
        // Nobody gets off at the first station, so there is nobody to hold back for
        expect(unmarked.ticks[0]).toBe(marked.ticks[0]);
        expect(unmarked.ticks[1]).not.toBe(marked.ticks[1]);
    });
});

describe("people travelling in bunks", () => {
    it("ride further, pay for every stop of it, and get off where the longer trip ends", () => {
        const car = makeCar(1, "basic");
        // Bunks down one side and seats down the other, so that both kinds of trip are taken
        for (const y of [3, 4, 5, 6, 7, 8]) {
            car.cells[y * TRAIN_WIDTH] = "bunk";
            car.cells[y * TRAIN_WIDTH + TRAIN_WIDTH - 1] = "seat";
        }
        const train: Train = { locos: ["basic"], cars: [car] };
        const route = lineOf(...["A", "B", "C", "D", "E", "F"].map((name, i) => station(name, 30, i === 5 ? 0 : 14)));
        const last = route.stations.length - 1;
        const day = startDay(train, route, 1);

        const boardedAt = new Map<Passenger, number>();
        const alightedAt = new Map<Passenger, number>();
        const inBunk = new Set<Passenger>();
        const played = play(day, ({ sim }) => {
            if (!sim.settledDown) return false;
            for (const passenger of sim.boarded) {
                boardedAt.set(passenger, day.stationIndex);
                if (sim.layout.spots[passenger.spot]?.furniture === "bunk") inBunk.add(passenger);
            }
            for (const passenger of sim.alighted) alightedAt.set(passenger, day.stationIndex);
            return true;
        });

        checkBooks(played, train, route);
        expect(played.summary.tally.boarded).toBe(boardedAt.size);
        expect(played.summary.tally.alighted).toBe(boardedAt.size);
        expect(inBunk.size).toBeGreaterThan(0);
        expect(inBunk.size).toBeLessThan(boardedAt.size);
        let longer = 0;
        for (const [passenger, from] of boardedAt) {
            const extra = inBunk.has(passenger) ? FURNITURE.bunk.extraStops : 0;
            expect(passenger.stops).toBe(Math.min(last - from, passenger.wanted + extra));
            expect(passenger.fare).toBe(PRICE * passenger.stops);
            expect(alightedAt.get(passenger)).toBe(from + passenger.stops);
            if (passenger.stops > passenger.wanted) longer++;
        }
        expect(longer).toBeGreaterThan(0);
    });
});

describe("people taken past their stop", () => {
    it("pays off everyone still getting off when the doors close, and loses them for good", () => {
        const train = starterTrain();
        const route = routeOf("regional", 3);
        // Long enough for some to get on, too short for everyone to get off
        const played = play(startDay(train, route, 3), day => day.dwell >= 9);
        checkBooks(played, train, route);
        const { tally, ledger } = played.summary;
        expect(tally.carriedPast).toBeGreaterThan(0);
        expect(tally.alighted).toBeGreaterThan(0);
        expect(tally.boarded).toBe(tally.alighted + tally.carriedPast);
        expect(ledger.compensation).toBeGreaterThanOrEqual(tally.carriedPast * (2 * PRICE + 20));
    });

    it("lets people stuck behind a shut door off at the next stop", () => {
        const car = makeCar(1, "cargo");
        // Backs to the end wall, or nobody could get into them
        for (let x = 0; x < TRAIN_WIDTH; x++) {
            car.cells[x] = "seat";
            car.facing[x] = "backward";
        }
        const train: Train = { locos: ["basic"], cars: [car] };
        // The cargo car's door is in row 17, which the middle platform does not reach
        const route = lineOf(station("A", 30, 12), station("B", 12, 0), station("C", 30, 0), station("D", 30, 0));
        const day = startDay(train, route, 1);
        const waiting: number[] = [];
        const played = play(day, ({ sim }) => {
            if (!sim.settledDown) return false;
            waiting[day.stationIndex] = sim.passengers.filter(p => p.aboard && p.stopsLeft <= 0).length;
            return true;
        });
        // Some wanted off at B and could not, and none of those is still waiting once a door opens at C
        expect(waiting[1]).toBeGreaterThan(0);
        expect(waiting[2]).toBe(0);
        const alightedAtTheEnd = day.sim.alighted.filter(p => p.wronged).length;
        expect(alightedAtTheEnd).toBe(0);
        checkBooks(played, train, route);
        const { tally, ledger } = played.summary;
        expect(tally.boarded).toBe(5);
        expect(tally.carriedPast).toBeGreaterThan(0);
        expect(tally.alighted).toBe(tally.boarded);
        expect(ledger.compensation).toBeGreaterThan(0);
    });
});

describe("the timetable", () => {
    it("fines a train too weak for its cars", () => {
        const train: Train = { locos: ["basic"], cars: [1, 2, 3, 4, 5].map(id => makeCar(id, "basic")) };
        const played = play(startDay(train, routeOf("express"), 1));
        expect(played.legs.every(leg => leg.speed < 1 && leg.delayIn > leg.delayOut)).toBe(true);
        expect(played.summary.tally.worstDelay).toBeGreaterThan(100);
        expect(played.summary.ledger.lateFines).toBeGreaterThan(0);
        checkBooks(played, train, routeOf("express"));
    });

    it("keeps a strong train on time when it leaves on time", () => {
        const { summary } = play(startDay(starterTrain(), routeOf("express"), 1), () => true);
        expect(summary.tally.worstDelay).toBe(0);
        expect(summary.ledger.lateFines).toBe(0);
    });

    it("carries a late departure into the arrival and wins some of it back", () => {
        const day = startDay(starterTrain(), lineOf(station("A", 30, 0), station("B", 30, 0)), 1);
        // Two minutes at a stop that allows one
        for (let i = 0; i < 120 * TICKS_PER_SECOND; i++) day.step();
        expect(day.delayNow).toBeCloseTo(60);
        const leg = day.depart();
        expect(leg?.delayOut).toBeCloseTo(60);
        expect(leg?.delayIn).toBeCloseTo(60 + 100 / 1.2 - 100);
        expect(leg?.fine).toBe(lateFine(60 + 100 / 1.2 - 100, 1));
        expect(day.arrivalDelay).toBe(leg?.delayIn);
    });
});
