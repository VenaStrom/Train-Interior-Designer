import { describe, expect, it } from "vitest";
import { CARS, FURNITURE, LIGHTING, LOCOS } from "./catalogue";
import { MIN_POPULARITY, RESTRUCTURING_POPULARITY, RESTRUCTURING_RESALE, START_MONEY, licenceFee } from "./economy";
import type { DaySummary, Overnight } from "./day";
import type { RunState, Store } from "./run";
import {
    MAX_CARS, buyCar, buyLoco, canBeSaved, carPays, clearFurniture, clearRun, dateOf, finishDay, isBankrupt, lasted, leaveRestructuring,
    licenceNotice, loadRun, locoPays, moneyMoved, moveCar, moveLoco, newRun, offersFor, placeFurniture, restructuringValue, saveRun, sellCar, sellLoco, setLighting, setPrice, startDay, turnFurniture,
} from "./run";
import { placeOf } from "./sim/layout";
import { TRAIN_WIDTH, facingAt } from "./train";

const memoryStore = (): Store & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
        data,
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => { data.set(key, value); },
        removeItem: key => { data.delete(key); },
    };
};

/** Plays the coming day to its end, waiting for everyone at every stop. */
const playedDay = (run: RunState): DaySummary => {
    const day = startDay(run);
    for (let guard = 0; !day.done && guard < 200000; guard++) {
        if (day.sim.settledDown) day.depart();
        else day.step();
    }
    expect(day.done).toBe(true);
    return day.summary();
};

/** The same, and books it. */
const playDay = (run: RunState): void => finishDay(run, playedDay(run));

/** Someone aboard overnight in the first seat of the starter train. */
const sleeper = (changes: Partial<Overnight> = {}): Overnight =>
    ({ carId: 1, cell: 3 * TRAIN_WIDTH, stops: 2, price: 8, fare: 24, willingness: 12, stepTicks: 4, comfort: 0.1, drowsy: 1, ...changes });

describe("a new run", () => {
    it("starts with the starter train and the starting money", () => {
        const run = newRun(7);
        expect(run.money).toBe(START_MONEY);
        expect(run.train.locos).toEqual(["basic"]);
        expect(run.train.cars).toHaveLength(1);
    });

    it("offers the same routes for the same seed and month, and other ones the month after", () => {
        const run = newRun(7);
        expect(offersFor(run)).toEqual(offersFor(newRun(7)));
        const first = offersFor(run).routes.map(route => route.name);
        run.month = 1;
        expect(offersFor(run).routes.map(route => route.name)).not.toEqual(first);
    });

    it("counts twelve days to the year", () => {
        expect(dateOf(0)).toBe("Year 1, month 1");
        expect(dateOf(11)).toBe("Year 1, month 12");
        expect(dateOf(12)).toBe("Year 2, month 1");
    });
});

describe("the workshop", () => {
    it("sells furniture back for what it cost", () => {
        const run = newRun(1);
        expect(placeFurniture(run, 0, 0, 0, "comfy")).toBe(true);
        expect(run.money).toBe(START_MONEY - FURNITURE.comfy.price);
        expect(clearFurniture(run, 0, 0, 0)).toBe(true);
        expect(run.money).toBe(START_MONEY);
    });

    it("charges only the difference when one thing replaces another", () => {
        const run = newRun(1);
        placeFurniture(run, 0, 0, 0, "seat");
        placeFurniture(run, 0, 0, 0, "comfy");
        expect(run.money).toBe(START_MONEY - FURNITURE.comfy.price);
    });

    it("places furniture the way it is told to face, and turns what is there for free", () => {
        const run = newRun(1);
        const car = run.train.cars[0];
        if (!car) throw new Error("The run has no car");
        expect(placeFurniture(run, 0, 0, 0, "seat", "left")).toBe(true);
        expect(facingAt(car, 0, 0)).toBe("left");
        const money = run.money;
        expect(placeFurniture(run, 0, 0, 0, "seat", "left")).toBe(false);
        expect(placeFurniture(run, 0, 0, 0, "seat", "backward")).toBe(true);
        expect(facingAt(car, 0, 0)).toBe("backward");
        expect(turnFurniture(run, 0, 0, 0)).toBe("left");
        expect(turnFurniture(run, 0, 0, 0, -1)).toBe("backward");
        expect(run.money).toBe(money);
        // An empty cell has nothing to turn, and a cleared one forgets which way it faced
        expect(turnFurniture(run, 0, 1, 0)).toBeNull();
        clearFurniture(run, 0, 0, 0);
        expect(facingAt(car, 0, 0)).toBe("forward");
    });

    it("will not build on a door, on a gangway end, or without the money", () => {
        const run = newRun(1);
        expect(placeFurniture(run, 0, 0, CARS.basic.doorRows[0] ?? -1, "seat")).toBe(false);
        expect(placeFurniture(run, 0, 2, 0, "seat")).toBe(false);
        run.money = FURNITURE.seat.price - 1;
        expect(placeFurniture(run, 0, 0, 0, "seat")).toBe(false);
        expect(run.money).toBe(FURNITURE.seat.price - 1);
    });

    it("buys cars up to the limit and never sells the last one", () => {
        const run = newRun(1);
        run.money = 100000;
        while (buyCar(run, "basic")) { /* until refused */ }
        expect(run.train.cars).toHaveLength(MAX_CARS);
        expect(new Set(run.train.cars.map(car => car.id)).size).toBe(MAX_CARS);
        while (sellCar(run, 0)) { /* until refused */ }
        expect(run.train.cars).toHaveLength(1);
    });

    it("pays half the shell and all the furniture when a car is sold", () => {
        const run = newRun(1);
        run.money = CARS.basic.price + FURNITURE.seat.price;
        buyCar(run, "basic");
        placeFurniture(run, 1, 0, 0, "seat");
        expect(run.money).toBe(0);
        sellCar(run, 1);
        expect(run.money).toBe(CARS.basic.price / 2 + FURNITURE.seat.price);
    });

    it("never sells the last locomotive", () => {
        const run = newRun(1);
        expect(sellLoco(run, 0)).toBe(false);
        run.money = LOCOS.cargo.price;
        expect(buyLoco(run, "cargo")).toBe(true);
        expect(sellLoco(run, 0)).toBe(true);
        expect(run.train.locos).toEqual(["cargo"]);
    });

    it("reorders cars for free and refuses to move one off the end", () => {
        const run = newRun(1);
        run.money = 5000;
        buyCar(run, "cargo");
        const before = run.money;
        expect(moveCar(run, 1, -1)).toBe(true);
        expect(run.train.cars.map(car => car.kind)).toEqual(["cargo", "basic"]);
        expect(moveCar(run, 0, -1)).toBe(false);
        expect(run.money).toBe(before);
    });

    it("charges for a change of lighting, except back to neutral", () => {
        const run = newRun(1);
        expect(setLighting(run, 0, "warm")).toBe(true);
        expect(run.money).toBe(START_MONEY - LIGHTING.warm.price);
        expect(setLighting(run, 0, "neutral")).toBe(true);
        expect(run.money).toBe(START_MONEY - LIGHTING.warm.price);
    });

    it("keeps the ticket price whole and within its limits", () => {
        const run = newRun(1);
        setPrice(run, 12.6);
        expect(run.price).toBe(13);
        setPrice(run, -5);
        expect(run.price).toBe(1);
    });
});

describe("the workshop with someone aboard overnight", () => {
    /** The starter car with someone in its first seat, a second car behind it, and money for anything. */
    const occupied = (): RunState => {
        const run = newRun(1);
        run.money = 5000;
        buyCar(run, "basic");
        run.overnight = [sleeper()];
        return run;
    };

    it("will not remove, replace or turn what they sit in, and takes no money for trying", () => {
        const run = occupied();
        const before = structuredClone(run);
        expect(clearFurniture(run, 0, 0, 3)).toBe(false);
        expect(placeFurniture(run, 0, 0, 3, "comfy")).toBe(false);
        expect(placeFurniture(run, 0, 0, 3, "seat", "left")).toBe(false);
        expect(turnFurniture(run, 0, 0, 3)).toBeNull();
        expect(run).toEqual(before);
    });

    it("leaves every other seat free to change, and the same cell of another car", () => {
        const run = occupied();
        expect(clearFurniture(run, 0, 1, 3)).toBe(true);
        expect(turnFurniture(run, 0, 3, 3)).toBe("right");
        expect(placeFurniture(run, 1, 0, 3, "comfy")).toBe(true);
        expect(clearFurniture(run, 1, 0, 3)).toBe(true);
    });

    it("will not sell their car, wherever it has been moved to", () => {
        const run = occupied();
        const before = structuredClone(run);
        expect(sellCar(run, 0)).toBe(false);
        expect(run).toEqual(before);
        expect(moveCar(run, 0, 1)).toBe(true);
        expect(sellCar(run, 1)).toBe(false);
        expect(clearFurniture(run, 1, 0, 3)).toBe(false);
        expect(sellCar(run, 0)).toBe(true);
    });

    it("frees everything again once they are gone", () => {
        const run = occupied();
        run.overnight = [];
        expect(clearFurniture(run, 0, 0, 3)).toBe(true);
        expect(sellCar(run, 0)).toBe(true);
    });
});

describe("a day of the run", () => {
    it("works on a copy of the train", () => {
        const run = newRun(3);
        const day = startDay(run);
        expect(day.train).toEqual(run.train);
        expect(day.train).not.toBe(run.train);
    });

    it("moves the money, the popularity and the month on when it ends", () => {
        const run = newRun(3);
        const day = startDay(run);
        for (let guard = 0; !day.done && guard < 200000; guard++) {
            if (day.sim.settledDown) day.depart();
            else day.step();
        }
        expect(day.done).toBe(true);
        const summary = day.summary();
        finishDay(run, summary);
        expect(run.money).toBe(START_MONEY + summary.net);
        expect(run.popularity).toBe(summary.popularityAfter);
        expect(run.month).toBe(1);
    });

    it("keeps whoever stays aboard, in their seats, for the next day and no longer", () => {
        let carried = 0;
        for (const seed of [1, 2, 3, 4]) {
            const run = newRun(seed);
            run.money = 5000;
            buyCar(run, "cargo");
            for (let y = 0; y < CARS.cargo.length; y++) placeFurniture(run, 1, 0, y, "bunk");
            playDay(run);
            const aboard = run.overnight;
            carried += aboard.length;
            // The cars may change places in between
            moveCar(run, 1, -1);
            const day = startDay(run);
            expect(day.tally.wokeAboard).toBe(aboard.length);
            expect(day.sim.passengers.filter(p => p.aboard).map(p => {
                const spot = day.sim.layout.spots[p.spot];
                return spot && { ...placeOf(day.sim.layout, spot), price: p.price };
            })).toEqual(aboard.map(({ carId, cell, price }) => ({ carId, cell, price })));
            setPrice(run, 9);
            playDay(run);
            expect(run.overnight.every(({ price }) => price === 9)).toBe(true);
        }
        expect(carried).toBeGreaterThan(0);
    });

    it("takes the licence fee after the last day of the year, apart from what the day made", () => {
        const run = newRun(3);
        run.money = 10000;
        run.month = 10;
        const summary = playedDay(run);
        finishDay(run, summary);
        expect(run.money).toBe(10000 + summary.net);
        expect(moneyMoved(run, summary)).toEqual({ before: 10000, licence: 0 });
        const before = run.money;
        finishDay(run, summary);
        expect(run.month).toBe(12);
        expect(run.money).toBe(before + summary.net - licenceFee(1));
        expect(moneyMoved(run, summary)).toEqual({ before, licence: licenceFee(1) });
        run.month = 23;
        run.money = 10000;
        finishDay(run, summary);
        expect(run.money).toBe(10000 + summary.net - licenceFee(2));
    });

    it("says what the licence costs and when, and worries only when it is close and the money is short", () => {
        const run = newRun(3);
        const at = (month: number, money: number): ReturnType<typeof licenceNotice> => licenceNotice({ ...run, month, money });
        expect(at(0, 0)).toEqual({ text: licenceFee(1).toLocaleString("en-GB") + " due in 12 months", short: false });
        expect(at(8, 0).short).toBe(false);
        expect(at(9, 0).short).toBe(true);
        expect(at(9, licenceFee(1) - 1).short).toBe(true);
        expect(at(9, licenceFee(1)).short).toBe(false);
        expect(at(11, 0)).toEqual({ text: licenceFee(1).toLocaleString("en-GB") + " due after today", short: true });
        expect(at(12, 0).text).toContain(licenceFee(2).toLocaleString("en-GB"));
    });

});

/** A summary of a day that made this much, for booking without playing one. */
const dayThatMade = (run: RunState, net: number): DaySummary => ({ ...startDay(run).summary(), net, popularityAfter: 0.5, overnight: [] });

/** A run with a second car and locomotive, in debt after its last day. */
const inDebt = (debt: number): RunState => {
    const run = newRun(1);
    run.money = 10000;
    buyCar(run, "subway");
    placeFurniture(run, 1, 0, 0, "comfy");
    buyLoco(run, "cargo");
    run.money = 0;
    finishDay(run, dayThatMade(run, -debt));
    return run;
};

const share = (price: number): number => Math.round(price * RESTRUCTURING_RESALE);

/** What there is to sell in the run above: the dearer of each vehicle, and all the furniture. */
const ALL_OF_IT = share(LOCOS.cargo.price) + share(CARS.subway.price) + share(FURNITURE.comfy.price) + 16 * share(FURNITURE.seat.price);

describe("restructuring", () => {
    it("begins when a day ends in debt, and costs popularity once", () => {
        const run = inDebt(100);
        expect([run.money, run.restructuring]).toEqual([-100, true]);
        expect(run.popularity).toBeCloseTo(0.5 - RESTRUCTURING_POPULARITY);
        expect(inDebt(0).restructuring).toBe(false);
        expect(inDebt(0).popularity).toBe(0.5);
    });

    it("begins when it is the licence that leaves the debt, after a day that made money", () => {
        const run = newRun(1);
        run.month = 11;
        run.money = licenceFee(1) - 150;
        finishDay(run, dayThatMade(run, 100));
        expect([run.money, run.restructuring]).toEqual([-50, true]);
    });

    it("never takes popularity below its floor", () => {
        const run = newRun(1);
        run.money = 0;
        finishDay(run, { ...dayThatMade(run, -1), popularityAfter: MIN_POPULARITY });
        expect([run.restructuring, run.popularity]).toEqual([true, MIN_POPULARITY]);
    });

    it("allows nothing but selling", () => {
        const run = inDebt(100);
        // Even with the money for it, until the player has left restructuring
        run.money = 5000;
        const before = structuredClone(run);
        expect(buyCar(run, "basic")).toBe(false);
        expect(buyLoco(run, "basic")).toBe(false);
        expect(placeFurniture(run, 0, 0, 0, "walkway")).toBe(false);
        expect(placeFurniture(run, 0, 0, 3, "seat", "left")).toBe(false);
        expect(turnFurniture(run, 0, 0, 3)).toBeNull();
        expect(setLighting(run, 0, "warm")).toBe(false);
        expect(moveCar(run, 0, 1)).toBe(false);
        expect(moveLoco(run, 0, 1)).toBe(false);
        setPrice(run, 20);
        expect(() => startDay(run)).toThrow();
        expect(run).toEqual(before);
    });

    it("sells everything for the same low share of its price, as the labels say", () => {
        const run = inDebt(500);
        expect(clearFurniture(run, 0, 0, 3)).toBe(true);
        expect(run.money).toBe(-500 + share(FURNITURE.seat.price));
        run.money = 0;
        const [, car] = run.train.cars;
        if (!car) throw new Error("The run has no second car");
        const pays = carPays(run, car);
        expect(pays).toBe(share(CARS.subway.price) + share(FURNITURE.comfy.price));
        expect(sellCar(run, 1)).toBe(true);
        expect(run.money).toBe(pays);
        expect(locoPays(run, "cargo")).toBe(share(LOCOS.cargo.price));
        expect(sellLoco(run, 1)).toBe(true);
        expect(run.money).toBe(pays + share(LOCOS.cargo.price));
    });

    it("can be left only once the debt is paid, and then play goes on as usual", () => {
        const run = inDebt(200);
        expect(leaveRestructuring(run)).toBe(false);
        expect(run.restructuring).toBe(true);
        sellCar(run, 1);
        expect(run.money).toBeGreaterThanOrEqual(0);
        expect(leaveRestructuring(run)).toBe(true);
        expect(leaveRestructuring(run)).toBe(false);
        const before = run.money;
        clearFurniture(run, 0, 0, 3);
        expect(run.money).toBe(before + FURNITURE.seat.price);
        expect(placeFurniture(run, 0, 0, 3, "seat")).toBe(true);
        expect(() => startDay(run)).not.toThrow();
    });

    it("can come again after a later day", () => {
        const run = inDebt(200);
        sellCar(run, 1);
        leaveRestructuring(run);
        finishDay(run, dayThatMade(run, -run.money - 1));
        expect(run.restructuring).toBe(true);
    });

    it("knows the most it could raise, which is what selling it all brings in", () => {
        const run = inDebt(100);
        expect(restructuringValue(run)).toBe(ALL_OF_IT);
        sellLoco(run, 1);
        sellCar(run, 1);
        for (let y = 0; y < CARS.basic.length; y++) {
            for (let x = 0; x < TRAIN_WIDTH; x++) clearFurniture(run, 0, x, y);
        }
        expect(run.money).toBe(-100 + ALL_OF_IT);
        expect(restructuringValue(run)).toBe(0);
    });

    it("counts out the seat of someone aboard overnight and the shell of their car, but not the other seats in it", () => {
        const run = inDebt(100);
        run.overnight = [sleeper({ carId: 2, cell: 0 })];
        // Their car is the dearer one, and it is now the one that stays
        expect(restructuringValue(run)).toBe(ALL_OF_IT - share(FURNITURE.comfy.price) - share(CARS.subway.price) + share(CARS.basic.price));
        run.overnight.push(sleeper());
        expect(restructuringValue(run)).toBe(share(LOCOS.cargo.price) + 15 * share(FURNITURE.seat.price));
        expect(clearFurniture(run, 0, 0, 3)).toBe(false);
        expect(sellCar(run, 0)).toBe(false);
        expect(clearFurniture(run, 0, 1, 3)).toBe(true);
    });

    it("is skipped, and the run over, when selling everything would not cover the debt", () => {
        const saved = inDebt(ALL_OF_IT);
        expect([canBeSaved(saved), isBankrupt(saved), saved.restructuring]).toEqual([true, false, true]);
        const lost = inDebt(ALL_OF_IT + 1);
        expect([canBeSaved(lost), isBankrupt(lost), lost.restructuring]).toEqual([false, true, false]);
        expect(isBankrupt(newRun(1))).toBe(false);
    });

    it("can be lost inside, by selling the cheaper of two vehicles and keeping the dearer", () => {
        const run = inDebt(ALL_OF_IT);
        sellLoco(run, 0);
        expect(isBankrupt(run)).toBe(true);
    });
});

describe("how long a run lasted", () => {
    it("is said in years and months, leaving out what there is none of", () => {
        expect([0, 1, 7, 12, 13, 24, 38].map(lasted)).toEqual([
            "no time at all", "1 month", "7 months", "1 year", "1 year and 1 month", "2 years", "3 years and 2 months",
        ]);
    });
});

describe("saving", () => {
    it("loads back exactly what was saved", () => {
        const store = memoryStore();
        const run = newRun(9);
        run.money = 5000;
        buyCar(run, "subway");
        placeFurniture(run, 1, 1, 1, "bunk", "right");
        placeFurniture(run, 1, 2, 5, "walkway");
        setLighting(run, 1, "cold");
        run.overnight = [sleeper()];
        saveRun(store, run);
        expect(loadRun(store)).toEqual(run);
    });

    it("has nothing to load before a save or after a clear", () => {
        const store = memoryStore();
        expect(loadRun(store)).toBeNull();
        saveRun(store, newRun(9));
        clearRun(store);
        expect(loadRun(store)).toBeNull();
    });

    it("treats a damaged or outdated save as no save", () => {
        const store = memoryStore();
        saveRun(store, newRun(9));
        const [key, text] = [...store.data.entries()][0] ?? ["", ""];

        store.setItem(key, "{not json");
        expect(loadRun(store)).toBeNull();

        store.setItem(key, text.replace(/"version":\d+/, '"version":0'));
        expect(loadRun(store)).toBeNull();

        store.setItem(key, text.replace('"seat"', '"throne"'));
        expect(loadRun(store)).toBeNull();

        store.setItem(key, text.replace('"restructuring":false', '"restructuring":"maybe"'));
        expect(loadRun(store)).toBeNull();

        store.setItem(key, text.replace('"forward"', '"sideways"'));
        expect(loadRun(store)).toBeNull();
    });

    it("treats a save with someone aboard who makes no sense as no save", () => {
        const store = memoryStore();
        const load = (overnight: unknown): RunState | null => {
            saveRun(store, { ...newRun(9), overnight: overnight as Overnight[] });
            return loadRun(store);
        };
        expect(load([sleeper()])).not.toBeNull();
        expect(load([sleeper({ stops: 0 })])).toBeNull();
        expect(load([sleeper({ stepTicks: 0 })])).toBeNull();
        expect(load([{ ...sleeper(), willingness: "plenty" }])).toBeNull();
        expect(load([null])).toBeNull();
        expect(load("nobody")).toBeNull();
        expect(load(undefined)).toBeNull();
    });

    it("keeps a run in restructuring there across a reload", () => {
        const store = memoryStore();
        const run = inDebt(100);
        saveRun(store, run);
        expect(loadRun(store)).toEqual(run);
    });

    it("brings a save from before restructuring up to date, in it only where there is a debt", () => {
        for (const money of [500, -10]) {
            const store = memoryStore();
            const run = { ...newRun(9), money };
            const { restructuring: _, ...old } = { ...run, version: 3 };
            saveRun(store, old as RunState);
            expect(loadRun(store)).toEqual({ ...run, restructuring: money < 0 });
        }
    });

    it("brings a save from before anyone stayed aboard up to date", () => {
        const store = memoryStore();
        const run = newRun(9);
        saveRun(store, run);
        const [key, text] = [...store.data.entries()][0] ?? ["", ""];
        const old = JSON.parse(text) as Partial<RunState>;
        old.version = 2;
        delete old.overnight;
        delete old.restructuring;
        store.setItem(key, JSON.stringify(old));
        expect(loadRun(store)).toEqual(run);
    });

    it("brings a save from before furniture had a facing up to date", () => {
        const store = memoryStore();
        const run = newRun(9);
        saveRun(store, run);
        const [key, text] = [...store.data.entries()][0] ?? ["", ""];
        const old = JSON.parse(text) as { version: number; overnight?: unknown; restructuring?: unknown; train: { cars: { facing?: unknown }[] } };
        old.version = 1;
        delete old.overnight;
        delete old.restructuring;
        for (const car of old.train.cars) delete car.facing;
        store.setItem(key, JSON.stringify(old));
        expect(loadRun(store)).toEqual(run);
    });
});
