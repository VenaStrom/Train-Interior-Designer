import { describe, expect, it } from "vitest";
import { CAR_KINDS, FURNITURE, FURNITURE_KINDS, LOCO_KINDS } from "./catalogue";
import { showcaseTrain } from "./showcase";
import { buildLayout, inspectTrain } from "./sim/layout";
import { FACINGS, speedFactor } from "./train";

describe("the showcase train", () => {
    const train = showcaseTrain();
    const pieces = train.cars.flatMap(car => car.cells.flatMap((kind, at) => kind ? [{ kind, facing: car.facing[at] }] : []));

    it("has every locomotive and every car", () => {
        expect(new Set(train.locos)).toEqual(new Set(LOCO_KINDS));
        expect(new Set(train.cars.map(car => car.kind))).toEqual(new Set(CAR_KINDS));
    });

    it("has every piece of furniture, and every seat turned all four ways", () => {
        for (const kind of FURNITURE_KINDS) {
            const facings = new Set(pieces.filter(piece => piece.kind === kind).map(piece => piece.facing));
            expect(facings.size, kind).toBeGreaterThan(0);
            if (FURNITURE[kind].sit) expect(facings, kind).toEqual(new Set(FACINGS));
        }
    });

    it("has a gangway, and no place a passenger could not get to", () => {
        expect(buildLayout(train, null).tiles).toContain("gangway");
        expect(inspectTrain(train).map(report => report.cutOff)).toEqual([0, 0, 0]);
    });

    it("can be pulled by its locomotives", () => {
        expect(speedFactor(train)).toBeGreaterThanOrEqual(1);
    });
});
