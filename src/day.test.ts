import { describe, expect, it } from "vitest";
import { FURNITURE } from "./catalogue";
import type { DaySummary, Leg, Overnight } from "./day";
import { Day, costsOf, incomeOf } from "./day";
import { CLEANING_PER_PASSENGER, THROUGH_STOPS, compensation, lateFine, rateTrip, stationFee } from "./economy";
import { makeRng } from "./rng";
import type { DayEvent, Route, RouteKind, Station } from "./route";
import { ROUTE_KINDS, generateRoute, noEvent } from "./route";
import { TRAIN_X, cellOf } from "./sim/layout";
import type { Passenger } from "./sim/station-sim";
import { BASE_STEP_TICKS, TICKS_PER_SECOND } from "./sim/station-sim";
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
            // Nobody was hurried, so everyone who got on also got off where they wanted, or is still in their seat
            expect(tally.boarded).toBe(tally.alighted + tally.stayedAboard);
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

describe("people who do not get on", () => {
    const line = lineOf(station("A", 30, 40), station("B", 30, 0));

    it("give the worst rating there is when there was no room for them", () => {
        const { tally } = play(startDay({ locos: ["basic"], cars: [makeCar(1, "basic")] }, line, 1)).summary;
        expect(tally.leftBehind).toBeGreaterThan(0);
        expect([tally.ratingSum, tally.ratingCount]).toEqual([0, tally.leftBehind]);
    });

    it("give it too when the doors closed on them", () => {
        const day = startDay(starterTrain(), line, 1);
        day.depart();
        expect(day.tally.leftBehind).toBeGreaterThan(0);
        expect([day.tally.ratingSum, day.tally.ratingCount]).toEqual([0, day.tally.leftBehind]);
    });

    it("say nothing when it was the price that kept them at home", () => {
        const day = new Day({ train: starterTrain(), price: 1000, popularity: 0.5, route: line, event: null, rng: makeRng(1) });
        const { tally } = play(day).summary;
        expect(tally.pricedOut).toBeGreaterThan(0);
        expect(tally.ratingCount).toBe(0);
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
        // Where people get both on and off, the stop goes differently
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
        expect(played.summary.tally.alighted).toBe(alightedAt.size);
        expect(played.summary.tally.stayedAboard).toBe(boardedAt.size - alightedAt.size);
        expect(inBunk.size).toBeGreaterThan(0);
        expect(inBunk.size).toBeLessThan(boardedAt.size);
        let longer = 0;
        for (const [passenger, from] of boardedAt) {
            const extra = inBunk.has(passenger) ? FURNITURE.bunk.extraStops : 0;
            expect(passenger.stops).toBe(Math.min(last - from, passenger.wanted + extra));
            expect(passenger.fare).toBe(PRICE * passenger.stops);
            // Whoever has further to go than the line does not get off at all today
            expect(alightedAt.get(passenger)).toBe(passenger.wanted + extra > last - from ? undefined : from + passenger.stops);
            if (passenger.stops > passenger.wanted) longer++;
        }
        expect(longer).toBeGreaterThan(0);
    });
});

describe("people staying aboard overnight", () => {
    /** Seats down both walls and poles down the middle, so that a crowd fills the seats and then stands. */
    const mixedTrain = (): Train => {
        const car = makeCar(1, "basic");
        for (const y of [3, 4, 5, 6, 7, 8]) {
            car.cells[y * TRAIN_WIDTH] = y < 6 ? "seat" : "bunk";
            car.cells[y * TRAIN_WIDTH + TRAIN_WIDTH - 1] = "seat";
        }
        for (const y of [4, 7]) car.cells[y * TRAIN_WIDTH + 2] = "pole";
        return { locos: ["basic"], cars: [car] };
    };
    const lineWithCrowds = (...crowds: number[]): Route => lineOf(...crowds.map((crowd, i) => station("ABCDEFGH"[i] ?? "", 30, crowd)));
    const quiet = (stops: number): Route => lineWithCrowds(...new Array<number>(stops).fill(0));
    const sleeper = (changes: Partial<Overnight> = {}): Overnight =>
        ({ carId: 1, cell: 3 * TRAIN_WIDTH, stops: 2, price: PRICE, fare: 24, willingness: 12, stepTicks: BASE_STEP_TICKS, comfort: 0.1, drowsy: 1, ...changes });
    const nextDay = (train: Train, route: Route, overnight: Overnight[], price = PRICE): Day =>
        new Day({ train, price, popularity: 0.5, route, event: null, rng: makeRng(9), overnight });

    it("are the ones with something to sit in and further to go than the line, and nobody who stands", () => {
        let stayed = 0;
        let stoodThrough = 0;
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const route = lineWithCrowds(30, 30, 30, 0);
            const day = startDay(mixedTrain(), route, seed);
            const beyondTheLine = new Map<Passenger, number>();
            const played = play(day, ({ sim }) => {
                if (!sim.settledDown) return false;
                for (const passenger of sim.boarded) {
                    const spot = sim.layout.spots[passenger.spot];
                    const beyond = passenger.wanted + (spot?.extraStops ?? 0) - passenger.furthest;
                    if (beyond > 0 && spot?.kind === "seat") beyondTheLine.set(passenger, beyond);
                    else if (beyond > 0) stoodThrough++;
                }
                return true;
            });
            const expected = [...beyondTheLine.values()];
            checkBooks(played, day.train, route);
            const { overnight, tally } = played.summary;
            expect(overnight.map(({ stops }) => stops).sort()).toEqual(expected.sort());
            expect(tally.stayedAboard).toBe(overnight.length);
            expect(tally.boarded).toBe(tally.alighted + tally.stayedAboard);
            expect(Math.max(0, ...overnight.map(({ stops }) => stops))).toBeLessThanOrEqual(THROUGH_STOPS + FURNITURE.bunk.extraStops);
            stayed += overnight.length;
        }
        expect(stayed).toBeGreaterThan(0);
        expect(stoodThrough).toBeGreaterThan(0);
    });

    it("are back in the same seat at the first station and get off where their remaining stops point to", () => {
        const people = [sleeper({ stops: 1 }), sleeper({ cell: 4 * TRAIN_WIDTH, stops: 3 }), sleeper({ cell: 5 * TRAIN_WIDTH, stops: 2 })];
        const day = nextDay(mixedTrain(), quiet(5), people);
        expect(day.sim.passengers.map(p => [p.state, p.aboard, p.stopsLeft])).toEqual([["settled", true, 1], ["settled", true, 3], ["settled", true, 2]]);
        const seats = day.sim.passengers.map(p => p.cell);
        expect(seats).toEqual([3, 4, 5].map(y => cellOf(TRAIN_X, 9 + y)));
        const offAt: number[] = [];
        play(day, ({ sim }) => {
            if (!sim.settledDown) return false;
            offAt[day.stationIndex] = sim.alighted.length;
            return true;
        });
        expect(offAt).toEqual([0, 1, 1, 1, 0]);
    });

    it("pay for the rest of the trip once, at the price they boarded at, and rate it by that price", () => {
        const person = sleeper({ stops: 2 });
        const day = nextDay(mixedTrain(), quiet(4), [person], 30);
        expect(day.ledger.tickets).toBe(2 * PRICE);
        const { summary } = play(day);
        expect(summary.ledger.tickets).toBe(2 * PRICE);
        expect(summary.ledger.cleaning).toBe(0);
        expect(summary.tally).toMatchObject({ wokeAboard: 1, boarded: 0, alighted: 1, stayedAboard: 0, ratingCount: 1 });
        expect(summary.tally.ratingSum).toBe(rateTrip({ comfort: person.comfort, willingness: person.willingness, price: PRICE, delay: 0, wronged: false }));
    });

    it("wake two to a bunk, each in a berth of their own, and a third who has no berth there is left out", () => {
        const bunk = 6 * TRAIN_WIDTH;
        const day = nextDay(mixedTrain(), quiet(4), [sleeper({ cell: bunk }), sleeper({ cell: bunk }), sleeper({ cell: bunk })]);
        expect(day.sim.passengers.map(p => p.berth).sort()).toEqual([0, 1]);
        const { summary } = play(day);
        expect(summary.tally).toMatchObject({ wokeAboard: 2, alighted: 2, stayedAboard: 0 });
        expect(summary.ledger.tickets).toBe(2 * 2 * PRICE);
    });

    it("never stay a second night: a trip past the end of the second line is cut there, and paid for only that far", () => {
        const day = nextDay(mixedTrain(), quiet(3), [sleeper({ stops: 5 })]);
        const { summary } = play(day);
        expect(summary.ledger.tickets).toBe(2 * PRICE);
        expect(summary.overnight).toEqual([]);
        expect(summary.tally).toMatchObject({ wokeAboard: 1, alighted: 1, stayedAboard: 0 });
    });

    it("leave the books of both days adding up", () => {
        for (const seed of [1, 2, 3, 4]) {
            const route = lineWithCrowds(30, 30, 30, 0);
            const first = play(startDay(mixedTrain(), route, seed)).summary;
            expect(first.overnight.length).toBeGreaterThan(0);
            const second = nextDay(mixedTrain(), route, first.overnight, 9);
            const owed = first.overnight.reduce((sum, { stops, price }) => sum + Math.min(stops, 3) * price, 0);
            expect(second.ledger.tickets).toBe(owed);
            const played = play(second);
            checkBooks({ ...played, fares: played.fares + owed }, second.train, route);
            const { tally } = played.summary;
            expect(tally.wokeAboard).toBe(first.tally.stayedAboard);
            expect(tally.wokeAboard + tally.boarded).toBe(tally.alighted + tally.stayedAboard);
            // Two days on, only people who boarded on the second are still there, and they paid its price
            expect(played.summary.overnight.every(({ price }) => price === 9)).toBe(true);
        }
    });

    it("are paid off at every stop they miss when their seat has been walled in", () => {
        const train = mixedTrain();
        const car = train.cars[0];
        // The seat behind the door row, with its own back to the row behind it
        for (const cell of [2 * TRAIN_WIDTH + 1, 3 * TRAIN_WIDTH + 1, 4 * TRAIN_WIDTH + 1]) if (car) car.cells[cell] = "plant";
        if (car) car.facing[3 * TRAIN_WIDTH] = "backward";
        const person = sleeper({ stops: 1 });
        const { summary } = play(nextDay(train, quiet(4), [person]));
        expect(summary.tally).toMatchObject({ wokeAboard: 1, alighted: 0, carriedPast: 3, stayedAboard: 0 });
        expect(summary.ledger.compensation).toBe(3 * compensation(person.fare + PRICE, 1));
    });

    it("are left out when their seat is gone, or someone else has it", () => {
        const people = [sleeper(), sleeper(), sleeper({ carId: 99 }), sleeper({ cell: 0 })];
        const { summary } = play(nextDay(mixedTrain(), quiet(4), people));
        expect(summary.tally).toMatchObject({ wokeAboard: 1, alighted: 1 });
        expect(summary.ledger.tickets).toBe(2 * PRICE);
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
        expect(tally.boarded).toBe(tally.alighted + tally.carriedPast + tally.stayedAboard);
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
        expect(tally.alighted + tally.stayedAboard).toBe(tally.boarded);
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
