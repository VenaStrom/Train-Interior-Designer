/**
 * Undo and redo for the workshop. It keeps whole copies of the run instead of a list of what each action did,
 * so anything the workshop learns to change later can be undone without a word about it here.
 */
import type { RunState } from "./run";

export type History = {
    /**
     * Ends a step: whatever changed in the run since the last one becomes a single undo. With nothing changed there
     * is no step. Call it when an action is over, which for a drag is when the mouse is let go.
     */
    settle: () => void;
    /** Takes the last step back. Returns false when there is none. */
    undo: () => boolean;
    /** Puts back the step last undone. Returns false when there is none, or something else was done since. */
    redo: () => boolean;
    canUndo: () => boolean;
    canRedo: () => boolean;
};

/** Makes the run what it was in the copy, in place, so everyone holding the run sees it. */
const restore = (run: RunState, copy: RunState): void => {
    for (const key of Object.keys(run)) Reflect.deleteProperty(run, key);
    Object.assign(run, structuredClone(copy));
};

/** The run is saved as JSON, so two runs that read the same as JSON are the same run. */
const same = (one: RunState, other: RunState): boolean => JSON.stringify(one) === JSON.stringify(other);

/** Starts an empty history from the run as it is now. */
export const makeHistory = (run: RunState): History => {
    const past: RunState[] = [];
    const future: RunState[] = [];
    /** The run as it was when the last step ended. */
    let settled = structuredClone(run);

    const settle = (): void => {
        if (same(run, settled)) return;
        past.push(settled);
        future.length = 0;
        settled = structuredClone(run);
    };

    const step = (from: RunState[], to: RunState[]): boolean => {
        settle();
        const copy = from.pop();
        if (!copy) return false;
        to.push(settled);
        settled = copy;
        restore(run, copy);
        return true;
    };

    return {
        settle,
        undo: () => step(past, future),
        redo: () => step(future, past),
        canUndo: () => past.length > 0,
        canRedo: () => future.length > 0,
    };
};

/** What a key press asks of the history: Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo. Cmd counts as Ctrl. */
export const undoKey = (event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): "undo" | "redo" | null => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
    // With Shift or Caps Lock the key arrives as a capital
    const key = event.key.toLowerCase();
    if (key === "z") return event.shiftKey ? "redo" : "undo";
    return key === "y" && !event.shiftKey ? "redo" : null;
};
