import { describe, expect, it } from "vitest";
import type { Trip } from "./economy";
import {
    BASE_WILLINGNESS, CROWD_GROWTH, LATE_FINE_PER_SECOND, LATE_GRACE, LICENCE_FEE, LICENCE_GROWTH, MAX_POPULARITY, MIN_POPULARITY,
    compensation, crowdGrowth, crowdSize, lateFine, licenceFee, licenceTaken, meanWillingness, monthsToRenewal, nextLicenceFee, nextPopularity, rateTrip, stationFee,
} from "./economy";

const trip = (changes: Partial<Trip> = {}): Trip => ({ comfort: 0.1, willingness: 10, price: 8, delay: 0, wronged: false, ...changes });

describe("rateTrip", () => {
    it("stays between nothing and one whatever the trip was like", () => {
        for (const comfort of [-5, -0.3, 0, 0.3, 5]) {
            for (const price of [0, 8, 10, 40]) {
                for (const delay of [0, 60, 100_000]) {
                    const rating = rateTrip(trip({ comfort, price, delay }));
                    expect(rating).toBeGreaterThanOrEqual(0);
                    expect(rating).toBeLessThanOrEqual(1);
                }
            }
        }
    });

    it("gives nothing for being taken past the stop, however nice the seat", () => {
        expect(rateTrip(trip({ comfort: 1, price: 0, wronged: true }))).toBe(0);
    });

    it("rises with comfort and a bargain and falls with a delay past the grace period", () => {
        const ordinary = rateTrip(trip());
        expect(rateTrip(trip({ comfort: 0.2 }))).toBeGreaterThan(ordinary);
        expect(rateTrip(trip({ price: 4 }))).toBeGreaterThan(ordinary);
        expect(rateTrip(trip({ delay: LATE_GRACE }))).toBe(ordinary);
        expect(rateTrip(trip({ delay: LATE_GRACE + 60 }))).toBeLessThan(ordinary);
    });
});

describe("fines and fees", () => {
    it("forgives a delay within the grace period and charges by the second after it", () => {
        expect(lateFine(0, 1)).toBe(0);
        expect(lateFine(LATE_GRACE, 1)).toBe(0);
        expect(lateFine(LATE_GRACE + 100, 1)).toBe(100 * LATE_FINE_PER_SECOND);
        expect(lateFine(LATE_GRACE + 100, 2)).toBe(200 * LATE_FINE_PER_SECOND);
    });

    it("charges a longer train more to stop", () => {
        expect(stationFee(21)).toBeGreaterThan(0);
        expect(stationFee(47)).toBeGreaterThan(stationFee(21));
    });

    it("pays back more than the fare, scaled by the day", () => {
        expect(compensation(16, 1)).toBe(52);
        expect(compensation(16, 2)).toBe(104);
    });
});

describe("the licence", () => {
    it("starts at its first fee and grows by the same share every year, in round numbers", () => {
        expect(licenceFee(1)).toBe(LICENCE_FEE);
        for (const year of [1, 2, 3, 4, 8]) {
            expect(licenceFee(year) % 100).toBe(0);
            expect(licenceFee(year + 1) / licenceFee(year)).toBeCloseTo(1 + LICENCE_GROWTH, 1);
        }
    });

    it("comes up after every twelfth day and at no other time", () => {
        const taken = Array.from({ length: 37 }, (_, month) => licenceTaken(month));
        expect(taken.flatMap((fee, month) => fee > 0 ? [month] : [])).toEqual([12, 24, 36]);
        expect([taken[12], taken[24], taken[36]]).toEqual([licenceFee(1), licenceFee(2), licenceFee(3)]);
    });

    it("counts down to the renewal, and always says what that one will take", () => {
        expect([0, 1, 11, 12, 23, 24].map(monthsToRenewal)).toEqual([12, 11, 1, 12, 1, 12]);
        for (let month = 0; month < 40; month++) expect(nextLicenceFee(month)).toBe(licenceTaken(month + monthsToRenewal(month)));
    });
});

describe("demand", () => {
    it("brings the base crowd at middling popularity and more with a better name", () => {
        expect(crowdSize(20, 0.5, 1, 0)).toBe(20);
        expect(crowdSize(20, 1, 1, 0)).toBeGreaterThan(20);
        expect(crowdSize(20, 0.05, 1, 0)).toBeLessThan(20);
        expect(crowdSize(20, 0.5, 1.5, 0)).toBe(30);
    });

    it("loses at most half the crowd to a delay", () => {
        expect(crowdSize(20, 0.5, 1, 100)).toBe(15);
        expect(crowdSize(20, 0.5, 1, 100_000)).toBe(10);
    });

    it("finds people willing to pay more on a dearer line and for a better name", () => {
        expect(meanWillingness(0.5, 1, 1)).toBeCloseTo(BASE_WILLINGNESS);
        expect(meanWillingness(0.5, 1.5, 1)).toBeCloseTo(1.5 * BASE_WILLINGNESS);
        expect(meanWillingness(0.8, 1, 1)).toBeGreaterThan(BASE_WILLINGNESS);
    });
});

describe("crowdGrowth", () => {
    it("starts from nothing and adds the same share every month, with no ceiling", () => {
        expect(crowdGrowth(0)).toBe(1);
        for (const month of [0, 11, 50, 200]) expect(crowdGrowth(month + 1) / crowdGrowth(month)).toBeCloseTo(1 + CROWD_GROWTH);
    });
});

describe("nextPopularity", () => {
    it("moves towards the day's average without reaching it in one day", () => {
        const up = nextPopularity(0.5, 9, 10);
        expect(up).toBeGreaterThan(0.5);
        expect(up).toBeLessThan(0.9);
        const down = nextPopularity(0.5, 1, 10);
        expect(down).toBeLessThan(0.5);
        expect(down).toBeGreaterThan(0.1);
        expect(nextPopularity(0.5, 5, 10)).toBeCloseTo(0.5);
    });

    it("slips a little on a day nobody travelled", () => {
        const next = nextPopularity(0.5, 0, 0);
        expect(next).toBeLessThan(0.5);
        expect(next).toBeGreaterThan(0.4);
    });

    it("stays in bounds however long things go well or badly", () => {
        let best = 0.5;
        let worst = 0.5;
        for (let day = 0; day < 100; day++) {
            best = nextPopularity(best, 20, 10);
            worst = nextPopularity(worst, 0, 10);
        }
        expect(best).toBe(MAX_POPULARITY);
        expect(worst).toBe(MIN_POPULARITY);
        expect(nextPopularity(MIN_POPULARITY, 0, 0)).toBe(MIN_POPULARITY);
    });
});
