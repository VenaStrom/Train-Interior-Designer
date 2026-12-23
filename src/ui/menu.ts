import type { Game } from "../game";
import { dateOf } from "../run";
import { button, el, money, note } from "./dom";

export const showMenu = (root: HTMLElement, game: Game): (() => void) => {
    const run = game.run;
    root.append(el("div", { class: "screen page" }, [el("div", { class: "sheet" }, [
        el("h1", { text: "TRAIN INTERIOR DESIGNER" }),
        note("The roguelike train designer.", "dim"),
        note("Lay out the inside of your cars, set a ticket price and run a line for a day. "
            + "How fast people get on and off through your doors and down your aisles decides whether you keep to the timetable. "
            + "One day is played each month, and every twelfth month the licence has to be renewed, for more each time. "
            + "In debt you can only sell. The run ends when there is nothing left to sell that would cover it."),
        ...(run ? [button("Continue: " + dateOf(run.month) + ", money " + money(run.money), () => game.workshop(), { class: "primary" })] : []),
        button("New run", () => game.begin(), { class: run ? undefined : "primary" }),
        ...(run ? [note("A new run replaces the one in progress.", "dim")] : []),
    ])]));

    return (): void => { /* nothing to undo */ };
};
