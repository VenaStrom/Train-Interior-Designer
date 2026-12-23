import { Game } from "./game";
import type { Store } from "./run";
import { offersFor, startDay } from "./run";
import { showcaseTrain } from "./showcase";
import { loadSprites } from "./sprites";
import { trainLength } from "./train";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app to draw in");

/**
 * Ways straight into a screen, for looking at one without playing up to it:
 * ?demo=workshop, ?demo=station&skip=200&upright, ?demo=summary, each with an optional &seed=.
 * ?demo=morning plays a day and opens the workshop on the morning after, with whoever stayed aboard in their seats.
 * ?demo=parts opens the workshop on a train with every part in it, and &parts puts that train into the others.
 * &month= and &money= start any of them that many months in, with that much: ?demo=summary&month=11&money=9000 shows a
 * licence being renewed, and ?demo=morning&parts&month=11&money=5000 opens the workshop in restructuring.
 * ?demo=over plays a day and shows the end of the run.
 */
const params = new URLSearchParams(window.location.search);
const demo = params.get("demo");

/** Demos play in a store that goes when the page does, so they cannot touch the saved run. */
const scratchStore = (): Store => {
    const data = new Map<string, string>();
    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => { data.set(key, value); },
        removeItem: key => { data.delete(key); },
    };
};

const game = new Game(root, demo ? scratchStore() : window.localStorage);
loadSprites(() => game.redraw?.());

/** Swaps in the train with every part, and looks for a day whose first platform is long enough to open all its doors. */
const useShowcase = (seed: number): void => {
    for (let tries = 0; tries < 200; tries++) {
        game.begin(seed + tries);
        const run = game.run;
        if (!run) return;
        run.train = showcaseTrain();
        run.nextCarId = run.train.cars.length + 1;
        run.money = 100000;
        const length = trainLength(run.train);
        const choice = offersFor(run).routes.findIndex(route => (route.stations[0]?.platform.length ?? 0) >= length);
        if (choice === -1) continue;
        run.routeChoice = choice;
        break;
    }
    game.workshop();
};

if (demo) {
    const seed = Number(params.get("seed") ?? 1);
    if (demo === "parts" || params.has("parts")) useShowcase(seed);
    else game.begin(seed);
    if (game.run && (params.has("month") || params.has("money"))) {
        game.run.month = Number(params.get("month") ?? game.run.month);
        game.run.money = Number(params.get("money") ?? game.run.money);
        game.workshop();
    }
    if (demo === "station") game.station({ skip: Number(params.get("skip") ?? 0), upright: params.has("upright") });
    else if ((demo === "summary" || demo === "morning" || demo === "over") && game.run) {
        const day = startDay(game.run);
        for (let guard = 0; !day.done && guard < 500000; guard++) {
            if (day.sim.settledDown) day.depart();
            else day.step();
        }
        game.summary(day.summary());
        if (demo === "morning") game.workshop();
        if (demo === "over") game.over();
    }
}
else game.menu();
