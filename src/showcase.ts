import type { CarKind, FurnitureKind } from "./catalogue";
import type { Car, Facing, Train } from "./train";
import { CENTRE, TRAIN_WIDTH, canBuild, makeCar } from "./train";

type Piece = [x: number, y: number, kind: FurnitureKind, facing?: Facing];

const carWith = (id: number, kind: CarKind, pieces: Piece[]): Car => {
    const car = makeCar(id, kind);
    for (const [x, y, item, facing] of pieces) {
        if (!canBuild(kind, x, y)) throw new Error("The showcase puts a " + item + " where nothing can be built: " + kind + " car, " + x + ", " + y);
        car.cells[y * TRAIN_WIDTH + x] = item;
        car.facing[y * TRAIN_WIDTH + x] = facing ?? "forward";
    }
    return car;
};

/** The same piece in both window columns and both aisle columns of a row. */
const across = (y: number, kind: FurnitureKind, facing?: Facing): Piece[] => [0, 1, 3, 4].map((x): Piece => [x, y, kind, facing]);

/** One piece against each wall of a row, each with its back to its wall. */
const alongWalls = (y: number, kind: FurnitureKind): Piece[] => [[0, y, kind, "right"], [TRAIN_WIDTH - 1, y, kind, "left"]];

/**
 * A train with every part in it, for looking at the art in place: both locomotives, every kind of car,
 * every piece of furniture, and everything that can be sat in turned all four ways. Nobody could afford it.
 */
export const showcaseTrain = (): Train => ({
    locos: ["basic", "cargo"],
    cars: [
        // Seats in rows and round tables, comfy seats turned every way, and a walkway down the aisle from one gangway end to the other
        carWith(1, "basic", [
            ...across(0, "seat", "backward"),
            ...across(3, "seat", "forward"),
            ...across(4, "seat", "backward"),
            ...across(5, "table"),
            ...across(6, "seat", "forward"),
            ...alongWalls(7, "comfy"),
            ...alongWalls(8, "comfy"),
            [0, 10, "comfy", "forward"], [1, 10, "comfy", "forward"],
            [3, 10, "comfy", "backward"], [4, 10, "comfy", "backward"],
            [0, 1, "plant"], [4, 1, "plant"],
            ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((y): Piece => [CENTRE, y, "walkway"]),
        ]),
        // Benches along the walls and poles down the middle
        carWith(2, "subway", [
            [0, 0, "plant"], [4, 0, "plant"],
            ...[2, 3, 5, 6, 8, 9].flatMap(y => alongWalls(y, "seat")),
            [2, 2, "pole"], [2, 5, "pole"], [2, 8, "pole"],
            [0, 11, "table"], [4, 11, "table"],
        ]),
        // Bunks turned every way, each with its closed side to a wall and its ladder to the aisle, then a corner with one of everything else
        carWith(3, "cargo", [
            ...across(0, "bunk", "right"),
            ...[2, 3, 4, 5].flatMap((y): Piece[] => [[0, y, "bunk", "forward"], [TRAIN_WIDTH - 1, y, "bunk", "backward"]]),
            [0, 10, "table"], [4, 10, "table"],
            ...alongWalls(11, "comfy"),
            [2, 12, "pole"],
            ...alongWalls(13, "seat"),
            ...across(15, "bunk", "left"),
            [2, 15, "plant"],
        ]),
    ],
});
