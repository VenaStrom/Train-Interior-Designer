/** The few helpers the screens build their panels with. There is no framework: a screen redraws a panel by replacing its children. */

export type Child = Node | string;

export type Attrs = {
    class?: string;
    text?: string;
    title?: string;
};

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, children: readonly Child[] = []): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (attrs.class) node.className = attrs.class;
    if (attrs.text !== undefined) node.textContent = attrs.text;
    if (attrs.title) node.title = attrs.title;
    node.append(...children);
    return node;
};

export type ButtonOptions = {
    disabled?: boolean;
    title?: string;
    /** Shown as the one that is switched on. */
    active?: boolean;
    class?: string;
};

export const button = (label: string, onClick: () => void, options: ButtonOptions = {}): HTMLButtonElement => {
    const node = el("button", { text: label, title: options.title, class: options.class });
    node.type = "button";
    node.disabled = options.disabled ?? false;
    if (options.active) node.classList.add("active");
    node.addEventListener("click", onClick);
    return node;
};

export type Tone = "good" | "bad" | "warn" | "dim";

/** A line of plain `key: value` text. */
export const row = (key: string, value: string, tone?: Tone): HTMLDivElement =>
    el("div", { class: "row" }, [el("span", { class: "key", text: key + ": " }), el("span", { class: tone, text: value })]);

export const heading = (text: string): HTMLHeadingElement => el("h2", { text });

export const note = (text: string, tone?: Tone): HTMLParagraphElement => el("p", { class: "note" + (tone ? " " + tone : ""), text });

export const money = (amount: number): string => Math.round(amount).toLocaleString("en-GB");

/** Money with its sign always shown, for gains and losses. */
export const signed = (amount: number): string => (amount >= 0 ? "+" : "-") + money(Math.abs(amount));

export const percent = (share: number): string => Math.round(share * 100) + "%";

/** Seconds as minutes and seconds. */
export const clock = (seconds: number): string => {
    const whole = Math.max(0, Math.round(seconds));
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
};

/** What the numbers of a wheel event count, as its deltaMode gives it. Anything else is pixels. */
const DELTA_LINES = 1;
const DELTA_PAGES = 2;
/** Pixels that a line and a page of wheel travel are taken as. A notch of a mouse wheel is usually three lines. */
const LINE_PIXELS = 40;
const PAGE_PIXELS = 800;

/** Wheel travel that zooms one step, in pixels. A notch of a mouse wheel is about 100. */
const WHEEL_PER_STEP = 60;
/**
 * The same for a pinch on a touchpad. The browser hands a pinch over as wheel events with ctrl held,
 * and their numbers are far smaller: spreading the fingers to twice as far apart adds up to about 70.
 */
const PINCH_PER_STEP = 20;

/**
 * Turns wheel events into zoom steps. Zooming goes in whole steps so the art is never stretched unevenly,
 * and a touchpad sends many small nudges, so the travel is added up: the answer is 1 to zoom in a step,
 * -1 to zoom out, and 0 while there has not been enough of it yet.
 */
export const wheelSteps = (): ((event: WheelEvent) => number) => {
    let travel = 0;
    return (event): number => {
        // The mode is read before the travel on purpose, see wheelMeaning
        const mode = event.deltaMode;
        const deltaY = event.deltaY * (mode === DELTA_LINES ? LINE_PIXELS : mode === DELTA_PAGES ? PAGE_PIXELS : 1);
        if (Math.sign(deltaY) !== Math.sign(travel)) travel = 0;
        travel += deltaY;
        if (Math.abs(travel) < (event.ctrlKey ? PINCH_PER_STEP : WHEEL_PER_STEP)) return 0;
        const direction = -Math.sign(travel);
        travel = 0;
        return direction;
    };
};

/** The least a mouse wheel sends for a notch, in pixels, in browsers that report it so. They send 100 or 120, less on a zoomed page. */
const NOTCH_PIXELS = 50;
/** Milliseconds without a wheel event after which the fingers count as lifted off the touchpad. */
const PAN_GAP = 200;

/**
 * Tells what a wheel event asks for where the wheel zooms: "pan" for two fingers on a touchpad, "zoom" for a mouse
 * wheel or a pinch. Nothing in the event names the device, so it is worked out:
 *
 * - A pinch arrives with ctrl held.
 * - Firefox counts a mouse wheel in lines and a touchpad in pixels, so lines are always a mouse wheel.
 * - Other browsers count both in pixels. There a wheel sends whole notches with nothing sideways, and a touchpad
 *   starts with small amounts. A quick swipe grows as large as a notch, so once two fingers are panning they go on
 *   panning until they rest.
 */
export const wheelMeaning = (): ((event: WheelEvent) => "zoom" | "pan") => {
    let lastPan = -Infinity;
    return (event): "zoom" | "pan" => {
        // The mode has to be read before deltaX and deltaY. A browser may turn lines into pixels for a page that
        // reads the travel without having asked for its unit, and then a mouse wheel looks like a touchpad
        const mode = event.deltaMode;
        if (event.ctrlKey || mode === DELTA_LINES || mode === DELTA_PAGES) return "zoom";
        const isNotch = event.deltaX === 0 && Math.abs(event.deltaY) >= NOTCH_PIXELS;
        if (isNotch && event.timeStamp - lastPan > PAN_GAP) return "zoom";
        lastPan = event.timeStamp;
        return "pan";
    };
};

export type Surface = {
    ctx: CanvasRenderingContext2D;
    /** Size in CSS pixels, which is what everything draws in. */
    width: number;
    height: number;
};

/** Matches the canvas's pixels to the size it is shown at, and hands back a context that draws in CSS pixels. */
export const sizeCanvas = (canvas: HTMLCanvasElement): Surface => {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot draw on a canvas");
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return { ctx, width, height };
};
