import { Game } from "./game";
import { startDay } from "./run";
import { loadSprites } from "./sprites";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app to draw in");

const game = new Game(root, window.localStorage);
loadSprites(() => game.redraw?.());

/**
 * Ways straight into a screen, for looking at one without playing up to it:
 * ?demo=workshop, ?demo=station&skip=200&upright, ?demo=summary, each with an optional &seed=.
 * They start a throwaway run over the saved one.
 */
const params = new URLSearchParams(window.location.search);
const demo = params.get("demo");
if (demo) {
    game.begin(Number(params.get("seed") ?? 1));
    if (demo === "station") game.station({ skip: Number(params.get("skip") ?? 0), upright: params.has("upright") });
    else if (demo === "summary" && game.run) {
        const day = startDay(game.run);
        for (let guard = 0; !day.done && guard < 500000; guard++) {
            if (day.sim.settledDown) day.depart();
            else day.step();
        }
        game.summary(day.summary());
    }
}
else game.menu();
