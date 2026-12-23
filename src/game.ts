import type { DaySummary } from "./day";
import type { RunState, Store } from "./run";
import { clearRun, finishDay, isBankrupt, loadRun, newRun, saveRun } from "./run";
import { showMenu } from "./ui/menu";
import type { StationOptions } from "./ui/station";
import { showStation } from "./ui/station";
import { showOver, showSummary } from "./ui/summary";
import { showWorkshop } from "./ui/workshop";

/** Builds a screen into the root and returns what to call when it is left. */
type Screen = (root: HTMLElement) => (() => void);

/** Holds the run and decides which screen is up. */
export class Game {
    run: RunState | null;
    /** Redraws whatever canvas is showing. Called when art finishes loading. */
    redraw: (() => void) | null = null;

    private readonly root: HTMLElement;
    private readonly store: Store;
    private leave: (() => void) | null = null;

    constructor(root: HTMLElement, store: Store) {
        this.root = root;
        this.store = store;
        this.run = loadRun(store);
    }

    save(): void {
        if (this.run) saveRun(this.store, this.run);
    }

    menu(): void {
        this.show(root => showMenu(root, this));
    }

    /** Starts a run from scratch, over any run in progress. */
    begin(seed: number = Date.now() >>> 0): void {
        this.run = newRun(seed);
        this.save();
        this.workshop();
    }

    workshop(): void {
        const run = this.run;
        if (!run) return this.menu();
        // A run saved when nothing could save it any more ends here, however it is opened again
        if (isBankrupt(run)) return this.over();
        this.show(root => showWorkshop(root, this, run));
    }

    station(options: StationOptions = {}): void {
        const run = this.run;
        if (!run) return this.menu();
        if (run.restructuring) return this.workshop();
        this.show(root => showStation(root, this, run, options));
    }

    /** Books the day into the run straight away, so reloading on the summary cannot undo a bad day. */
    summary(summary: DaySummary): void {
        const run = this.run;
        if (!run) return this.menu();
        finishDay(run, summary);
        this.save();
        this.show(root => showSummary(root, this, run, summary));
    }

    over(): void {
        const run = this.run;
        if (!run) return this.menu();
        this.run = null;
        clearRun(this.store);
        this.show(root => showOver(root, this, run));
    }

    private show(screen: Screen): void {
        this.leave?.();
        this.redraw = null;
        this.root.replaceChildren();
        this.leave = screen(this.root);
    }
}
