import {
    CLEANING_PER_PASSENGER, LEFT_BEHIND_RATING, THROUGH_SHARE, THROUGH_STOPS, WILLINGNESS_SPREAD,
    compensation, crowdSize, lateFine, meanWillingness, nextPopularity, rateTrip, stationFee,
} from "./economy";
import type { Rng } from "./rng";
import { randInt, randNormal, randRange } from "./rng";
import type { DayEvent, Route, Station } from "./route";
import { noEvent } from "./route";
import type { Place } from "./sim/layout";
import { buildLayout, placeOf, seatsAt } from "./sim/layout";
import type { Passenger } from "./sim/station-sim";
import { BASE_STEP_TICKS, StationSim, TICKS_PER_SECOND, makePassenger } from "./sim/station-sim";
import type { Train } from "./train";
import { dailyUpkeep, speedFactor, trainLength } from "./train";

/** Someone who stays in their seat when the line ends, to ride on the next day. */
export type Overnight = Place & {
    /** Stops they still want to go. */
    stops: number;
    /** What they pay for each of them: the ticket price on the day they boarded. */
    price: number;
    /** What they have paid so far. */
    fare: number;
    willingness: number;
    stepTicks: number;
    /** Of the place, as it was when they boarded. */
    comfort: number;
    drowsy: number;
};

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
    /** Were aboard from the day before when the day began. */
    wokeAboard: number;
    boarded: number;
    alighted: number;
    /** Were still in their seats when the line ended, with further to go. */
    stayedAboard: number;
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
    /** The people counted in `tally.stayedAboard`. */
    overnight: Overnight[];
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
    /** The people still aboard from the day before. Anyone whose seat is not in the train any more is left out. */
    overnight?: readonly Overnight[];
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
        wokeAboard: 0, boarded: 0, alighted: 0, stayedAboard: 0, leftBehind: 0, carriedPast: 0, pricedOut: 0, ratingSum: 0, ratingCount: 0, worstDelay: 0,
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
    private readonly overnight: Overnight[] = [];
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
        this.wake(setup.overnight ?? []);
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
                comfort: passenger.comfort, willingness: passenger.willingness, price: passenger.price,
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
            for (const passenger of departure.aboard) if (!passenger.stuck && passenger.stopsLeft > 0) this.keepOvernight(passenger);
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
            overnight: [...this.overnight],
            income, costs,
            net: income - costs,
            popularityBefore: this.popularity,
            popularityAfter: nextPopularity(this.popularity, this.tally.ratingSum, this.tally.ratingCount),
        };
    }

    private fareFor(passenger: Passenger): number {
        return Math.round(passenger.price * passenger.stops);
    }

    /**
     * Puts the people from the day before back in their seats, and takes the fare for what they ride today.
     * Whoever would go past the end of this line too gets off there: nobody stays aboard for two nights.
     */
    private wake(people: readonly Overnight[]): void {
        if (people.length === 0) return;
        const layout = buildLayout(this.train, null);
        const furthest = this.route.stations.length - 1;
        const taken = new Set<number>();
        for (const person of people) {
            // Two people in one bunk have the same place, and each gets a berth of it
            const spot = seatsAt(layout, person).find(each => !taken.has(each));
            if (spot === undefined) continue;
            taken.add(spot);
            const stops = Math.min(person.stops, furthest);
            const passenger = makePassenger(this.nextId++, stops, person.willingness, person.stepTicks, furthest, person.price);
            const fare = this.fareFor(passenger);
            passenger.fare = person.fare + fare;
            passenger.spot = spot;
            passenger.comfort = person.comfort;
            passenger.drowsy = person.drowsy;
            this.ledger.tickets += fare;
            this.tally.wokeAboard++;
            this.aboard.push(passenger);
        }
    }

    private keepOvernight(passenger: Passenger): void {
        const spot = this.sim.layout.spots[passenger.spot];
        if (!spot) throw new Error("A passenger staying aboard has no place in this train");
        this.tally.stayedAboard++;
        this.overnight.push({
            ...placeOf(this.sim.layout, spot), stops: passenger.stopsLeft, price: passenger.price, fare: passenger.fare,
            willingness: passenger.willingness, stepTicks: passenger.stepTicks, comfort: passenger.comfort, drowsy: passenger.drowsy,
        });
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
            const wanted = this.rng() < THROUGH_SHARE ? furthest + randInt(this.rng, 1, THROUGH_STOPS) : stops;
            const stepTicks = Math.round(BASE_STEP_TICKS / randRange(this.rng, 0.8, 1.25));
            if (willingness < this.price) {
                this.tally.pricedOut++;
                continue;
            }
            crowd.push(makePassenger(this.nextId++, wanted, willingness, stepTicks, furthest, this.price));
        }
        return crowd;
    }
}
