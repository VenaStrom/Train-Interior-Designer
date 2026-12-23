import type { DaySummary } from "../day";
import type { Game } from "../game";
import type { RunState } from "../run";
import { dateOf, isBankrupt, lasted, moneyMoved } from "../run";
import { button, clock, el, heading, money, note, percent, row, signed } from "./dom";

/** The books for the day just run. The run has already been moved on by the time this shows. */
export const showSummary = (root: HTMLElement, game: Game, run: RunState, summary: DaySummary): (() => void) => {
    const { ledger, tally } = summary;
    const cost = (label: string, amount: number): HTMLElement[] => amount === 0 ? [] : [row(label, signed(-amount))];
    const { before, licence } = moneyMoved(run, summary);
    const bankrupt = isBankrupt(run);

    root.append(el("div", { class: "screen page" }, [el("div", { class: "sheet" }, [
        el("h1", { text: "END OF THE DAY" }),
        note(dateOf(run.month - 1) + ". " + summary.routeName + (summary.eventName ? ". " + summary.eventName + "." : "."), "dim"),

        heading("Money"),
        row("tickets", signed(ledger.tickets)),
        ...(ledger.windfall ? [row("grant", signed(ledger.windfall))] : []),
        ...cost("track access", ledger.accessFee),
        ...cost("station fees", ledger.stationFees),
        ...cost("upkeep", ledger.upkeep),
        ...cost("cleaning", ledger.cleaning),
        ...cost("fines for lateness", ledger.lateFines),
        ...cost("compensation", ledger.compensation),
        row("the day made", signed(summary.net), summary.net >= 0 ? "good" : "bad"),
        ...(licence > 0 ? [row("licence for the coming year", signed(-licence), "warn")] : []),
        row("money", money(before) + " to " + money(run.money), run.money < 0 ? "bad" : undefined),
        ...(run.restructuring ? [note("The line is in debt and goes into restructuring. Sell what it takes to pay it off. Word gets round, and popularity suffers.", "bad")] : []),

        heading("Passengers"),
        ...(tally.wokeAboard > 0 ? [row("aboard from the day before", String(tally.wokeAboard))] : []),
        row("carried", String(tally.boarded)),
        row("staying aboard overnight", String(tally.stayedAboard)),
        row("left on the platform", String(tally.leftBehind), tally.leftBehind > 0 ? "warn" : undefined),
        row("stayed away over the price", String(tally.pricedOut)),
        row("taken past their stop", String(tally.carriedPast), tally.carriedPast > 0 ? "bad" : undefined),
        row("latest arrival", tally.worstDelay > 0 ? clock(tally.worstDelay) + " late" : "on time", tally.worstDelay > 15 ? "bad" : undefined),
        row("average rating", tally.ratingCount ? percent(tally.ratingSum / tally.ratingCount) : "nobody to ask"),
        row("popularity", percent(summary.popularityBefore) + " to " + percent(summary.popularityAfter),
            summary.popularityAfter >= summary.popularityBefore ? "good" : "bad"),
        ...(run.restructuring ? [row("popularity once word of the debt is out", percent(run.popularity), "bad")] : []),

        bankrupt
            ? button("Nothing left to sell covers the debt", () => game.over(), { class: "primary" })
            : button(run.restructuring ? "Into restructuring" : "To the workshop", () => game.workshop(), { class: "primary" }),
    ])]));

    return (): void => { /* nothing to undo */ };
};

/** The run is over. Nothing is left of it but how long it lasted. */
export const showOver = (root: HTMLElement, game: Game, run: RunState): (() => void) => {
    root.append(el("div", { class: "screen page" }, [el("div", { class: "sheet" }, [
        el("h1", { text: "BANKRUPT" }),
        note("The line ran for " + lasted(run.month) + " and closed " + money(-run.money) + " in debt."),
        row("lasted until", dateOf(run.month - 1)),
        row("popularity at the end", percent(run.popularity)),
        button("New run", () => game.begin(), { class: "primary" }),
        button("Menu", () => game.menu()),
    ])]));

    return (): void => { /* nothing to undo */ };
};
