import { COLOURS } from "../colours";
import type { Leg } from "../day";
import type { Game } from "../game";
import type { View } from "../render";
import { drawLayout, drawPassengers, fitView, scrollView, zoomFrom } from "../render";
import type { RunState } from "../run";
import { startDay } from "../run";
import { TICKS_PER_SECOND } from "../sim/station-sim";
import { button, clock, el, money, percent, sizeCanvas, wheelMeaning, wheelSteps } from "./dom";

export type StationOptions = {
    /** Ticks to run before the first frame, for looking at a busy platform straight away. */
    skip?: number;
    /** Start with the train running top to bottom rather than left to right. */
    upright?: boolean;
};

const SPEEDS = [1, 2, 4, 8, 16] as const;
/** Most ticks worked through in one frame, so a slow machine falls behind instead of freezing. */
const MAX_TICKS_PER_FRAME = 80;
/** Ticks the doors stay open at the very least, so a stop with nothing to do can still be seen. */
const SHORTEST_STOP = 15;
/** Milliseconds the picture holds still after pulling in, at normal speed. */
const ARRIVAL_PAUSE = 900;

const LEGEND: readonly [colour: string, label: string][] = [
    [COLOURS.boarding, "boarding"],
    [COLOURS.alighting, "getting off"],
    [COLOURS.settled, "in place"],
    [COLOURS.leaving, "no room, leaving"],
    [COLOURS.stuck, "cannot get off"],
];

/** The day itself: one station after another, watched from above. */
export const showStation = (root: HTMLElement, game: Game, run: RunState, options: StationOptions = {}): (() => void) => {
    const day = startDay(run);
    for (let i = 0; i < (options.skip ?? 0) && !day.sim.settledDown; i++) day.step();

    let speed: number = SPEEDS[0];
    let paused = false;
    let auto = true;
    let sideways = !options.upright;
    let lastLeg: Leg | null = null;
    let holdUntil = 0;
    let pending = 0;
    let last = performance.now();
    let frame = 0;
    let view: View | null = null;
    let dragging = false;
    const stepsOf = wheelSteps();
    const meaningOf = wheelMeaning();

    const top = el("header", { class: "bar" });
    const stats = el("header", { class: "bar" });
    const controls = el("footer", { class: "bar" });
    const canvas = el("canvas");
    const stage = el("div", { class: "stage" }, [canvas]);
    root.append(el("div", { class: "screen station" }, [top, stats, stage, controls]));

    const fit = (): void => {
        view = fitView(day.sim.layout, stage.clientWidth, stage.clientHeight, sideways);
    };

    const renderTop = (): void => {
        const station = day.station;
        const stops = day.route.stations.length;
        top.replaceChildren(
            el("span", { class: "title", text: station.name.toUpperCase() }),
            el("span", { text: "stop " + (day.stationIndex + 1) + " of " + stops + (day.isTerminus ? ", end of the line" : "") }),
            el("span", { text: day.route.name }),
            ...(day.eventName ? [el("span", { class: "warn", text: day.eventName })] : []),
            el("span", { text: "platform: " + station.platform.length + " rows, " + station.platform.side + " side" }),
            el("span", {
                class: station.waitingMarks ? undefined : "dim",
                text: station.waitingMarks ? "waiting marks" : "no waiting marks",
                title: station.waitingMarks ? "Passengers wait beside the doors until others are off." : "Passengers push in while others are still getting off.",
            }),
            ...(lastLeg ? [el("span", {
                class: lastLeg.delayIn > 0 ? "bad" : "dim",
                text: "ran here at " + percent(lastLeg.speed) + " speed"
                    + (lastLeg.delayIn > 0 ? ", arrived " + clock(lastLeg.delayIn) + " late" : ", on time")
                    + (lastLeg.fine > 0 ? ", fined " + money(lastLeg.fine) : ""),
            })] : []),
        );
    };

    const renderStats = (): void => {
        const counts = day.sim.counts;
        const over = day.dwell > day.station.dwell;
        stats.replaceChildren(
            el("span", { class: over ? "bad" : undefined, text: "doors open: " + clock(day.dwell) + " of " + clock(day.station.dwell) }),
            el("span", { class: day.delayNow > 0 ? "bad" : "good", text: day.delayNow > 0 ? "running " + clock(day.delayNow) + " late" : "on time" }),
            el("span", { text: "to board: " + counts.toBoard }),
            el("span", { text: "to get off: " + counts.toAlight }),
            el("span", { text: "aboard: " + counts.aboard }),
            ...(counts.noRoom > 0 ? [el("span", { class: "warn", text: "no room for: " + counts.noRoom })] : []),
            ...(counts.stuck > 0 ? [el("span", { class: "bad", text: "cannot get off: " + counts.stuck })] : []),
            el("span", { text: "tickets today: " + money(day.ticketsSoFar) }),
        );
    };

    const depart = (): void => {
        if (day.done) return;
        const leg = day.depart();
        if (!leg) return;
        lastLeg = leg;
        holdUntil = performance.now() + ARRIVAL_PAUSE / speed;
        pending = 0;
        fit();
        renderTop();
        renderControls();
    };

    const renderControls = (): void => {
        const setSpeed = (next: number): void => {
            speed = next;
            paused = false;
            renderControls();
        };
        controls.replaceChildren(
            button(paused ? "resume" : "pause", () => { paused = !paused; renderControls(); }, { active: paused, title: "Space" }),
            ...SPEEDS.map((each, index) => button(each + "x", () => setSpeed(each), { active: !paused && speed === each, title: "Key " + (index + 1) })),
            button("leave when ready: " + (auto ? "on" : "off"), () => { auto = !auto; renderControls(); }, {
                active: auto, title: "Closes the doors as soon as nobody is still getting on or off.",
            }),
            button(day.isTerminus ? "end the day" : "leave now", depart, {
                class: "primary", title: "Enter. Leaving early strands whoever is still in the doorway.",
            }),
            button("turn view", () => { sideways = !sideways; fit(); }, { title: "R" }),
            button("fit", fit, { title: "F" }),
            button("-", () => zoom(-1, stage.clientWidth / 2, stage.clientHeight / 2), { title: "Zoom out. Also the - key, a mouse wheel, or a pinch." }),
            button("+", () => zoom(1, stage.clientWidth / 2, stage.clientHeight / 2), { title: "Zoom in. Also the + key, a mouse wheel, or a pinch." }),
            el("span", { class: "legend" }, LEGEND.flatMap(([colour, label]) => {
                const swatch = el("i");
                swatch.style.backgroundColor = colour;
                return [swatch, label];
            })),
        );
    };

    const draw = (): void => {
        const { ctx, width, height } = sizeCanvas(canvas);
        if (!view) fit();
        if (!view) return;
        ctx.fillStyle = COLOURS.background;
        ctx.fillRect(0, 0, width, height);
        drawLayout(ctx, view, day.sim.layout);
        drawPassengers(ctx, view, day.sim, day.sim.tick + (paused ? 0 : pending));
    };

    const tick = (now: number): void => {
        const elapsed = Math.min(0.1, (now - last) / 1000);
        last = now;

        if (!paused && now >= holdUntil) {
            pending += elapsed * speed * TICKS_PER_SECOND;
            const due = Math.min(Math.floor(pending), MAX_TICKS_PER_FRAME);
            pending = Math.min(pending - due, 1);
            for (let i = 0; i < due && !day.done; i++) {
                day.step();
                if (auto && day.sim.settledDown && day.sim.tick >= SHORTEST_STOP) {
                    if (day.isTerminus) day.depart();
                    else depart();
                    break;
                }
            }
        }

        if (day.done) {
            game.summary(day.summary());
            return;
        }
        renderStats();
        draw();
        frame = requestAnimationFrame(tick);
    };

    const endOrDepart = (): void => {
        if (day.isTerminus) {
            day.depart();
            game.summary(day.summary());
        }
        else depart();
    };

    const onKey = (event: KeyboardEvent): void => {
        const chosen = SPEEDS[Number(event.key) - 1];
        if (chosen) speed = chosen;
        else if (event.key === " ") paused = !paused;
        else if (event.key === "Enter") endOrDepart();
        else if (event.key === "r") { sideways = !sideways; fit(); }
        else if (event.key === "f") fit();
        else if (event.key === "+" || event.key === "=") zoom(1, stage.clientWidth / 2, stage.clientHeight / 2);
        else if (event.key === "-") zoom(-1, stage.clientWidth / 2, stage.clientHeight / 2);
        else return;
        event.preventDefault();
        renderControls();
    };
    const onWheel = (event: WheelEvent): void => {
        if (!view) return;
        event.preventDefault();
        // Asked before anything else is read from the event, because it has to see the unit of the travel first
        if (meaningOf(event) === "pan") {
            view = scrollView(view, event.deltaX, event.deltaY);
            return;
        }
        const box = canvas.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        const direction = stepsOf(event);
        if (direction !== 0) zoom(direction, x, y);
    };
    /** Zooms one step in for a positive direction and out for a negative one, keeping the given point of the canvas where it is. */
    const zoom = (direction: number, x: number, y: number): void => {
        if (!view) return;
        const cell = zoomFrom(view.cell, direction);
        const scale = cell / view.cell;
        view = { ...view, cell, x: x - (x - view.x) * scale, y: y - (y - view.y) * scale };
    };
    const onDown = (): void => {
        dragging = true;
    };
    const onUp = (): void => {
        dragging = false;
    };
    const onMove = (event: MouseEvent): void => {
        if (!dragging || !view) return;
        view = { ...view, x: view.x + event.movementX, y: view.y + event.movementY };
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", fit);
    game.redraw = draw;

    fit();
    renderTop();
    renderStats();
    renderControls();
    draw();
    frame = requestAnimationFrame(tick);

    return (): void => {
        cancelAnimationFrame(frame);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("resize", fit);
    };
};
