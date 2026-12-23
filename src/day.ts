import {
    CLEANING_PER_PASSENGER, LEFT_BEHIND_RATING, WILLINGNESS_SPREAD,
    compensation, crowdSize, lateFine, meanWillingness, nextPopularity, rateTrip, stationFee,
} from "./economy";
import type { Rng } from "./rng";
import { randNormal, randRange } from "./rng";
import type { DayEvent, Route, Station } from "./route";
import { noEvent } from "./route";
import { buildLayout } from "./sim/layout";
import type { Passenger } from "./sim/station-sim";
import { BASE_STEP_TICKS, StationSim, TICKS_PER_SECOND, makePassenger } from "./sim/station-sim";
import type { Train } from "./train";
import { dailyUpkeep, speedFactor, trainLength } from "./train";

/** Money in and out over one day. Everything but tickets and the windfall is a cost. */
export type Ledger = {
    tickets: number;
    windfall: number;
    accessFee: number;
    stationFees: number;
    upkeep: number;
    cleaning: number;
    lateFines: number;
    compensation: number;
};

export type Tally = {
    boarded: number;
    alighted: number;
    /** Came to the platform and did not get on. */
    leftBehind: number;
    /** Times a passenger was taken past their stop. */
    carriedPast: number;
    /** Stayed at home because of the price. */
    pricedOut: number;
    ratingSum: number;
    ratingCount: number;
    /** Most seconds behind the timetable at any arrival. */
    worstDelay: number;
};

/** What the run from one station to the next did to the timetable. */
export type Leg = {
    to: string;
    /** Speed against the timetable: 1 keeps time. */
    speed: number;
    /** Seconds late leaving, and arriving. */
    delayOut: number;
    delayIn: number;
    fine: number;
};

export type DaySummary = {
    routeName: string;
    eventName: string;
    ledger: Ledger;
    tally: Tally;
    income: number;
    costs: number;
    net: number;
    popularityBefore: number;
    popularityAfter: number;
};

export type DaySetup = {
    train: Train;
    /** Ticket price per stop. */
    price: number;
    popularity: number;
    route: Route;
    event: DayEvent | null;
    rng: Rng;
};

/** Chance that a passenger wants to go one stop further, asked again after each stop. */
const RIDE_ON_CHANCE = 0.45;

export const incomeOf = (ledger: Ledger): number => ledger.tickets + ledger.windfall;

export const costsOf = (ledger: Ledger): number =>
    ledger.accessFee + ledger.stationFees + ledger.upkeep + ledger.cleaning + ledger.lateFines + ledger.compensation;

/** One day on one line: a station simulation per stop, and the bookkeeping between them. */
export class Day {
    readonly route: Route;
    readonly event: DayEvent;
    readonly eventName: string;
    readonly train: Train;
    readonly price: number;
    readonly ledger: Ledger;
    readonly tally: Tally = {
        boarded: 0, alighted: 0, leftBehind: 0, carriedPast: 0, pricedOut: 0, ratingSum: 0, ratingCount: 0, worstDelay: 0,
    };
    stationIndex = 0;
    /** Seconds behind the timetable on arriving at the current station. */
    arrivalDelay = 0;
    /** True once the doors have closed at the last station. */
    done = false;
    sim: StationSim;

    private readonly popularity: number;
    private readonly rng: Rng;
    private aboard: Passenger[] = [];
    private nextId = 1;

    constructor(setup: DaySetup) {
        this.route = setup.route;
        this.event = setup.event ?? noEvent();
        this.eventName = setup.event?.name ?? "";
        this.train = setup.train;
        this.price = setup.price;
        this.popularity = setup.popularity;
        this.rng = setup.rng;
        this.ledger = {
            tickets: 0, windfall: this.event.cash, accessFee: setup.route.accessFee, stationFees: 0,
            upkeep: dailyUpkeep(setup.train), cleaning: 0, lateFines: 0, compensation: 0,
        };
        this.sim = this.arrive();
    }

    get station(): Station {
        const station = this.route.stations[this.stationIndex];
        if (!station) throw new Error("The day has run off the end of its route");
        return station;
    }

    get isTerminus(): boolean {
        return this.stationIndex === this.route.stations.length - 1;
    }

    /** Seconds the doors have been open. */
    get dwell(): number {
        return this.sim.tick / TICKS_PER_SECOND;
    }

    /** Seconds behind the timetable the train would be if it left now. */
    get delayNow(): number {
        return Math.max(0, this.arrivalDelay + this.dwell - this.station.dwell);
    }

    /** Ticket money so far, counting people who have stepped aboard at this stop. */
    get ticketsSoFar(): number {
        return this.ledger.tickets + this.sim.boarded.reduce((sum, p) => sum + this.fareFor(p), 0);
    }

    step(): void {
        if (!this.done) this.sim.step();
    }

    /** Closes the doors and runs to the next station. Returns null at the end of the line. */
    depart(): Leg | null {
        if (this.done) return null;
        const terminus = this.isTerminus;
        const departure = this.sim.depart(terminus);

        for (const passenger of this.sim.boarded) {
            passenger.fare = this.fareFor(passenger);
            this.ledger.tickets += passenger.fare;
            this.tally.boarded++;
        }
        for (const passenger of this.sim.alighted) {
            this.tally.alighted++;
            this.rate(rateTrip({
                comfort: passenger.comfort, willingness: passenger.willingness, price: this.price,
                delay: this.arrivalDelay, wronged: passenger.wronged,
            }));
        }
        for (const _ of departure.leftBehind) {
            this.tally.leftBehind++;
            this.rate(LEFT_BEHIND_RATING);
        }
        for (const passenger of departure.carriedPast) this.wrong(passenger);
        for (const passenger of departure.stuck) {
            this.wrong(passenger);
            // They try again at the next stop
            passenger.wronged = true;
            passenger.stopsLeft = 1;
        }

        if (terminus) {
            this.ledger.cleaning = Math.round(this.tally.boarded * CLEANING_PER_PASSENGER);
            this.done = true;
            return null;
        }

        const delayOut = this.delayNow;
        this.stationIndex++;
        const next = this.station;
        const speed = speedFactor(this.train, this.event.power);
        const delayIn = Math.max(0, delayOut + next.legTime * this.event.legTime / speed - next.legTime);
        const fine = lateFine(delayIn, this.event.fines);
        this.ledger.lateFines += fine;
        this.arrivalDelay = delayIn;
        this.tally.worstDelay = Math.max(this.tally.worstDelay, delayIn);

        this.aboard = departure.aboard;
        for (const passenger of this.aboard) passenger.stopsLeft--;
        this.sim = this.arrive();
        return { to: next.name, speed, delayOut, delayIn, fine };
    }

    summary(): DaySummary {
        const income = incomeOf(this.ledger);
        const costs = costsOf(this.ledger);
        return {
            routeName: this.route.name,
            eventName: this.eventName,
            ledger: { ...this.ledger },
            tally: { ...this.tally },
            income, costs,
            net: income - costs,
            popularityBefore: this.popularity,
            popularityAfter: nextPopularity(this.popularity, this.tally.ratingSum, this.tally.ratingCount),
        };
    }

    private fareFor(passenger: Passenger): number {
        return Math.round(this.price * passenger.stops);
    }

    private rate(rating: number): void {
        this.tally.ratingSum += rating;
        this.tally.ratingCount++;
    }

    /** Someone was taken past their stop: they are paid off, and they tell everyone. */
    private wrong(passenger: Passenger): void {
        this.tally.carriedPast++;
        this.ledger.compensation += compensation(passenger.fare, this.event.fines);
        this.rate(0);
    }

    private arrive(): StationSim {
        const station = this.station;
        this.ledger.stationFees += stationFee(trainLength(this.train));
        // Everyone gets off at the end of the line, wherever they meant to go
        if (this.isTerminus) for (const passenger of this.aboard) passenger.stopsLeft = 0;
        const layout = buildLayout(this.train, station.platform, station.waitingMarks);
        return new StationSim(layout, this.aboard, this.isTerminus ? [] : this.crowd(station), this.rng, this.event.walking, station.waitingMarks);
    }

    /** The people who come to this station today and can stomach the price. */
    private crowd(station: Station): Passenger[] {
        const size = crowdSize(station.crowd, this.popularity, this.event.crowd, this.arrivalDelay);
        const mean = meanWillingness(this.popularity, this.route.fareScale, this.event.willingness);
        const furthest = this.route.stations.length - 1 - this.stationIndex;
        const crowd: Passenger[] = [];
        for (let i = 0; i < size; i++) {
            const willingness = Math.max(1, randNormal(this.rng, mean, mean * WILLINGNESS_SPREAD));
            let stops = 1;
            while (stops < furthest && this.rng() < RIDE_ON_CHANCE) stops++;
            const stepTicks = Math.round(BASE_STEP_TICKS / randRange(this.rng, 0.8, 1.25));
            if (willingness < this.price) {
                this.tally.pricedOut++;
                continue;
            }
            crowd.push(makePassenger(this.nextId++, stops, willingness, stepTicks, furthest));
        }
        return crowd;
    }
}
