import { clamp } from "./rng";

export const START_MONEY = 1000;
export const START_POPULARITY = 0.5;
export const START_PRICE = 8;
export const MIN_PRICE = 1;
export const MAX_PRICE = 40;

/** Share of the people who turn up that want to go past the end of the line. With something to sit in they stay aboard overnight. */
export const THROUGH_SHARE = 0.1;
/** Most stops past the end of the line that one of them wants to go. */
export const THROUGH_STOPS = 3;

/** What an ordinary passenger on an ordinary line will pay per stop when the train's reputation is middling. */
export const BASE_WILLINGNESS = 10;
/** How far apart passengers are in what they will pay, as a share of the average. */
export const WILLINGNESS_SPREAD = 0.3;

/** What the crowds grow by each month, on top of the month before and for ever. Platforms and timetables stay as they are. */
export const CROWD_GROWTH = 0.06;

/** One day is played per month. */
export const MONTHS_PER_YEAR = 12;
/**
 * What the licence to run trains costs at the end of the first year, and what it grows by every year after that. Set with
 * `yarn balance` so that the train a run starts with cannot pay it once, and a single full car not much more than twice.
 */
export const LICENCE_FEE = 6500;
export const LICENCE_GROWTH = 0.6;
/** The fee is rounded to a whole number of these. */
const LICENCE_ROUNDING = 100;

/** Share of its price that anything sells for while the line is being restructured, furniture included. */
export const RESTRUCTURING_RESALE = 0.4;
/** What popularity loses, once, when debt puts the line into restructuring. */
export const RESTRUCTURING_POPULARITY = 0.15;

export const CLEANING_PER_PASSENGER = 1;
/** Seconds late that nobody minds. */
export const LATE_GRACE = 15;
export const LATE_FINE_PER_SECOND = 1;

/** Popularity never leaves these, so a run cannot lock itself at nobody or at everybody. */
export const MIN_POPULARITY = 0.05;
export const MAX_POPULARITY = 1;
/** How far popularity moves each day towards what that day's passengers thought. */
const POPULARITY_PULL = 0.35;
/** What popularity loses on a day nobody travelled. */
const POPULARITY_DECAY = 0.03;
/** What being left on the platform counts as, as a trip rating: the worst there is, whether there was no room or the doors closed. */
export const LEFT_BEHIND_RATING = 0;

/** How many times bigger the crowds are after this many months than when the run began. */
export const crowdGrowth = (month: number): number => (1 + CROWD_GROWTH) ** month;

/** What renewing the licence costs at the end of a year. The first year is 1. */
export const licenceFee = (year: number): number =>
    Math.round(LICENCE_FEE * (1 + LICENCE_GROWTH) ** (year - 1) / LICENCE_ROUNDING) * LICENCE_ROUNDING;

/** The fee of the next renewal, with this many months played. */
export const nextLicenceFee = (month: number): number => licenceFee(Math.floor(month / MONTHS_PER_YEAR) + 1);

/** Days left to earn it in, with this many months played. The renewal comes after the last of them, so this is never 0. */
export const monthsToRenewal = (month: number): number => MONTHS_PER_YEAR - month % MONTHS_PER_YEAR;

/** What the licence takes when this many months have just been played: a fee at the end of a year, otherwise nothing. */
export const licenceTaken = (month: number): number =>
    month > 0 && month % MONTHS_PER_YEAR === 0 ? licenceFee(month / MONTHS_PER_YEAR) : 0;

/** Charged at every stop. A longer train takes up more of the station. */
export const stationFee = (trainLength: number): number => Math.round(20 + 1.2 * trainLength);

/** Charged on arriving `delay` seconds behind the timetable. */
export const lateFine = (delay: number, scale: number): number =>
    Math.round(Math.max(0, delay - LATE_GRACE) * LATE_FINE_PER_SECOND * scale);

/** Paid to a passenger taken past their stop: the fare back twice over, and something for the trouble. */
export const compensation = (fare: number, scale: number): number => Math.round((2 * fare + 20) * scale);

/** How many people turn up wanting to travel, before any of them has seen the price. */
export const crowdSize = (base: number, popularity: number, eventScale: number, delay: number): number => {
    // A late train finds some of its passengers have given up, at most half of them
    const patience = 1 - Math.min(0.5, delay / 400);
    return Math.round(base * (0.4 + 1.2 * popularity) * eventScale * patience);
};

export const meanWillingness = (popularity: number, fareScale: number, eventScale: number): number =>
    BASE_WILLINGNESS * (0.6 + 0.8 * popularity) * fareScale * eventScale;

export type Trip = {
    comfort: number;
    willingness: number;
    /** What they paid per stop. */
    price: number;
    /** Seconds late at their stop. */
    delay: number;
    /** Taken past their stop at some point. */
    wronged: boolean;
};

/** What a passenger thought of their trip, from 0 to 1. Popularity drifts towards the day's average. */
export const rateTrip = (trip: Trip): number => {
    if (trip.wronged) return 0;
    const bargain = 0.2 * clamp((trip.willingness - trip.price) / trip.willingness, 0, 1);
    const lateness = Math.min(0.3, Math.max(0, trip.delay - LATE_GRACE) * 0.001);
    return clamp(0.45 + trip.comfort + bargain - lateness, 0, 1);
};

export const nextPopularity = (popularity: number, ratingSum: number, ratingCount: number): number => {
    const next = ratingCount === 0
        ? popularity - POPULARITY_DECAY
        : popularity + POPULARITY_PULL * (ratingSum / ratingCount - popularity);
    return clamp(next, MIN_POPULARITY, MAX_POPULARITY);
};
