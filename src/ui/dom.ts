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

/** Wheel travel that zooms one step. A notch of a mouse wheel is about 100. */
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
        if (Math.sign(event.deltaY) !== Math.sign(travel)) travel = 0;
        travel += event.deltaY;
        if (Math.abs(travel) < (event.ctrlKey ? PINCH_PER_STEP : WHEEL_PER_STEP)) return 0;
        const direction = -Math.sign(travel);
        travel = 0;
        return direction;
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
