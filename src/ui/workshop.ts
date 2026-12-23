import type { FurnitureKind } from "../catalogue";
import { CARS, CAR_KINDS, FURNITURE, FURNITURE_KINDS, LIGHTING, LIGHTING_KINDS, LOCOS, LOCO_KINDS } from "../catalogue";
import { COLOURS } from "../colours";
import { MAX_PRICE, MIN_PRICE, RESTRUCTURING_RESALE, crowdSize, meanWillingness, stationFee } from "../economy";
import type { Game } from "../game";
import { ONLY_SELLING, carTaken, helpedBy, helpersOf, reachOf, restructuringNotice, seatTaken, walledAround } from "../hints";
import type { View } from "../render";
import {
    ART_CELL, drawBoost, drawFigures, drawFurniture, drawHelper, drawLayout, drawReach, drawWalls, pickUnit, sleepingFigures, toCanvas, toGrid, unitLabel, zoomFrom,
} from "../render";
import type { Route } from "../route";
import { markedStops } from "../route";
import type { RunState } from "../run";
import {
    MAX_CARS, MAX_LOCOS, buyCar, buyLoco, carPays, clearFurniture, dateOf, leaveRestructuring, licenceNotice, locoPays, moveCar, moveLoco, offersFor,
    placeFurniture, sellCar, sellLoco, setLighting, setPrice, sleeperAt, sleepersIn, turnFurniture,
} from "../run";
import { GRID_WIDTH, TRAIN_X, buildLayout, inspectTrain } from "../sim/layout";
import { scaleOf } from "../strip";
import type { Facing } from "../train";
import {
    FACINGS, cellAt, canBuild, dailyUpkeep, facingAt, isDoor, powerOf, speedFactor, trainLength, turned, weightOf,
} from "../train";
import { makeHistory, undoKey } from "../undo";
import type { Tone } from "./dom";
import { button, clock, el, heading, money, note, percent, row, sizeCanvas, wheelSteps } from "./dom";
import { stationStrip } from "./strip";

type Tool = FurnitureKind | "remove";

/** The workshop always shows the train front up, so each facing has an arrow. */
const ARROW: Record<Facing, string> = { forward: "^", right: ">", backward: "v", left: "<" };

/** Pixels per cell to begin with: twice the art, so it stays crisp. A long train scrolls instead of shrinking to fit. */
const START_CELL = ART_CELL * 2;
/** Zooming out stops here. Any smaller and the cells are too small to aim at. */
const SMALLEST_CELL = ART_CELL;
const TOP_MARGIN = 28;
/** How strongly the solid edges of the pieces around the cursor are marked, against 1 for the piece under it. */
const NEARBY_WALLS = 0.4;
/** How strongly a cell is ringed when the piece under the cursor would help something put there, against 1 where it helps now. */
const WOULD_HELP = 0.3;
/** How strongly a table or flower pot is tagged when the seat under the cursor already has all that count, against 1 where it counts. */
const SPARE_HELP = 0.4;

/** The workshop: buy and arrange the train, set the price, pick tomorrow's line. */
export const showWorkshop = (root: HTMLElement, game: Game, run: RunState): (() => void) => {
    let tool: Tool = run.restructuring ? "remove" : "seat";
    /** The way the next thing placed will face. */
    let facing: Facing = "forward";
    /** The cell under the cursor, to preview what a click would place. */
    let hover: ReturnType<typeof pickUnit> = null;
    let layout = buildLayout(run.train, null);
    let selected = layout.units.findIndex(unit => unit.type === "car");
    let scroll = 0;
    let cell: number = START_CELL;
    const stepsOf = wheelSteps();
    let painting: "place" | "clear" | null = null;
    let hint = run.restructuring ? "Click furniture to sell it, or select a car or locomotive and sell it on the right." : "Pick something on the left and click a cell to place it. Drag to place a row. R turns it. Right-click removes.";
    const offers = offersFor(run);
    /** Paints the pictures on the route cards that are up now. */
    let drawStrips: (() => void)[] = [];
    /** Starts empty each time the workshop opens, so a day cannot be undone. */
    const history = makeHistory(run);

    const top = el("header", { class: "bar" });
    const left = el("aside", { class: "panel" });
    const right = el("aside", { class: "panel" });
    const status = el("footer", { class: "bar" });
    const canvas = el("canvas");
    const stage = el("div", { class: "stage" }, [canvas]);
    root.append(el("div", { class: "screen workshop" }, [top, left, stage, right, status]));

    const route = (): Route | undefined => offers.routes[run.routeChoice];

    const view = (): View => ({
        cell,
        x: Math.round((stage.clientWidth - GRID_WIDTH * cell) / 2),
        y: TOP_MARGIN - scroll,
        sideways: false,
    });

    /** Where the chosen line's short platforms end, so it shows which doors will stay shut. */
    const markers = (): { row: number; label: string }[] => {
        const length = trainLength(run.train);
        const byRow = new Map<number, string[]>();
        for (const station of route()?.stations ?? []) {
            if (station.platform.length >= length) continue;
            byRow.set(station.platform.length, [...(byRow.get(station.platform.length) ?? []), station.name]);
        }
        return [...byRow].map(([at, names]) => ({ row: at, label: "platform ends: " + names.join(", ") }));
    };

    const draw = (): void => {
        const { ctx, width, height } = sizeCanvas(canvas);
        const now = view();
        ctx.fillStyle = COLOURS.background;
        ctx.fillRect(0, 0, width, height);
        drawLayout(ctx, now, layout, { selectedUnit: selected, markers: markers() });
        drawFigures(ctx, now, sleepingFigures(layout, run.overnight), 0);

        const unit = hover ? layout.units[hover.unit] : undefined;
        if (hover && unit?.type === "car") {
            // A faint copy of what a click here would place, so its facing shows before it is bought
            const ghost = tool !== "remove" && !painting && canBuild(unit.car.kind, hover.x, hover.y) && !sleeperAt(run, unit.index, hover.x, hover.y)
                && !(cellAt(unit.car, hover.x, hover.y) === tool && facingAt(unit.car, hover.x, hover.y) === facing);
            if (ghost && tool !== "remove") {
                ctx.globalAlpha = 0.55;
                drawFurniture(ctx, now, tool, facing, TRAIN_X + hover.x, unit.offset + hover.y);
                ctx.globalAlpha = 1;
            }

            // What the piece under the cursor does good to, and for a flower pot how far it reaches
            const placing = ghost && tool !== "remove" ? { kind: tool, facing } : null;
            const pointed = placing?.kind ?? cellAt(unit.car, hover.x, hover.y);
            const reach = pointed ? reachOf(unit.car, hover.x, hover.y, pointed) : null;
            if (reach) drawReach(ctx, now, TRAIN_X + reach.x, unit.offset + reach.y, reach.across, reach.along);
            for (const cell of pointed ? helpedBy(unit.car, hover.x, hover.y, pointed) : []) {
                drawBoost(ctx, now, TRAIN_X + cell.x, unit.offset + cell.y, cell.now ? 1 : WOULD_HELP);
            }
            // And the other way round: what makes the seat under the cursor a good one
            for (const helper of pointed ? helpersOf(unit.car, hover.x, hover.y, pointed) : []) {
                drawHelper(ctx, now, TRAIN_X + helper.x, unit.offset + helper.y, helper.counts ? 1 : SPARE_HELP);
            }

            // The edges nobody can step across: bright on the piece under the cursor, fainter on the eight around it
            for (const piece of walledAround(unit.car, hover.x, hover.y, placing)) {
                drawWalls(ctx, now, piece.kind, piece.facing, TRAIN_X + piece.x, unit.offset + piece.y, piece.pointed ? 1 : NEARBY_WALLS);
            }
        }

        ctx.font = "12px monospace";
        ctx.textAlign = "right";
        ctx.textBaseline = "top";
        layout.units.forEach((unit, index) => {
            const [x, y] = toCanvas(now, TRAIN_X, unit.offset);
            ctx.fillStyle = index === selected ? COLOURS.text : COLOURS.dim;
            ctx.fillText(unitLabel(unit), x - 12, y + 2);
        });
    };

    const undoButton = button("undo", () => travel("undo"), { title: "Takes back the last change. Also Ctrl+Z." });
    const redoButton = button("redo", () => travel("redo"), { title: "Puts back what was undone. Also Ctrl+Shift+Z and Ctrl+Y." });

    /** Ends a step of the history. Everything since the last one is undone together. */
    const settle = (): void => {
        history.settle();
        undoButton.disabled = !history.canUndo();
        redoButton.disabled = !history.canRedo();
    };

    const travel = (way: "undo" | "redo"): void => {
        // In the middle of a drag there is no finished step to take back
        if (painting) return;
        const unit = layout.units[selected];
        if (!history[way]()) return;
        // The same car stays selected, wherever in the train it is now
        const car = unit?.type === "car" ? run.train.cars.findIndex(({ id }) => id === unit.car.id) : -1;
        if (car !== -1) selected = run.train.locos.length + car;
        refresh();
    };

    /** Across the whole top bar while the run is in restructuring: what is owed, and the way out once there is one. */
    const banner = (): HTMLElement => {
        const { text, wayOut } = restructuringNotice(run);
        const leave = (): void => {
            if (!leaveRestructuring(run)) return;
            game.save();
            // Opened afresh, so that an undo cannot lead back into restructuring
            game.workshop();
        };
        return el("div", { class: "banner" }, [
            el("span", { class: "title", text: "RESTRUCTURING" }),
            el("span", { class: "spacer", text }),
            wayOut === "close"
                ? button("Close the line", () => game.over(), { class: "primary" })
                : button("Leave restructuring", leave, { class: "primary", disabled: wayOut === null }),
        ]);
    };

    const renderTop = (): void => {
        const slider = el("input");
        slider.type = "range";
        slider.min = String(MIN_PRICE);
        slider.max = String(MAX_PRICE);
        slider.value = String(run.price);
        slider.disabled = run.restructuring;
        const shown = el("span", { class: "value", text: String(run.price) });
        slider.addEventListener("input", () => {
            setPrice(run, Number(slider.value));
            shown.textContent = String(run.price);
            game.save();
        });
        // Fires once the slider is let go, so a whole drag is one step
        slider.addEventListener("change", settle);
        const licence = licenceNotice(run);
        top.replaceChildren(
            el("span", { class: "title", text: "WORKSHOP" }),
            el("span", { text: dateOf(run.month) }),
            el("span", { text: "money: " + money(run.money) }),
            el("span", { class: licence.short ? "warn" : undefined, text: "licence: " + licence.text, title: "The licence to run trains is renewed at the end of every twelfth month, and costs more each year." }),
            el("span", { text: "popularity: " + percent(run.popularity) }),
            el("label", {}, ["ticket price per stop: ", slider, " ", shown]),
            el("span", { class: "spacer" }),
            el("div", { class: "line" }, [undoButton, redoButton, button("menu", () => game.menu())]),
            button("Start the day", () => game.station(), { class: "primary", disabled: run.restructuring, title: run.restructuring ? ONLY_SELLING : route()?.name }),
            ...(run.restructuring ? [banner()] : []),
        );
    };

    const renderLeft = (): void => {
        const barred = run.restructuring;
        const resale = Math.round(RESTRUCTURING_RESALE * 100) + "% of its price";
        const removeNote = "Sells furniture back at " + (barred ? resale : "full price") + ".";
        const pickTool = (next: Tool): void => {
            tool = next;
            renderLeft();
        };
        const tools = [
            button("x  Remove", () => pickTool("remove"), { active: tool === "remove", title: removeNote + " Right-click does the same." }),
            ...FURNITURE_KINDS.map((kind, index) => {
                const spec = FURNITURE[kind];
                return button(spec.glyph + "  " + spec.name.padEnd(11) + money(spec.price).padStart(4), () => pickTool(kind), {
                    active: tool === kind, disabled: barred, title: spec.note + " Key " + (index + 1) + ".",
                });
            }),
        ];

        const stock: HTMLElement[] = [];
        for (const kind of CAR_KINDS) {
            const spec = CARS[kind];
            stock.push(button("+ " + spec.name.padEnd(12) + money(spec.price).padStart(4), () => {
                if (buyCar(run, kind)) selected = layout.units.length;
                refresh();
            }, { disabled: barred || run.money < spec.price || run.train.cars.length >= MAX_CARS, title: spec.note }));
            stock.push(note(spec.length + " long, " + spec.doorRows.length + (spec.doorRows.length === 1 ? " door pair, " : " door pairs, ")
                + (spec.passthrough ? "walk-through" : "no way through"), "dim"));
        }
        for (const kind of LOCO_KINDS) {
            const spec = LOCOS[kind];
            stock.push(button("+ " + spec.name.padEnd(12) + money(spec.price).padStart(4), () => {
                buyLoco(run, kind);
                refresh();
            }, { disabled: barred || run.money < spec.price || run.train.locos.length >= MAX_LOCOS, title: spec.note }));
            stock.push(note("power " + spec.power + ", " + spec.length + " long, stacks at " + spec.stacking + "x", "dim"));
        }

        const turn = (next: Facing): void => {
            facing = next;
            renderLeft();
            draw();
        };
        left.replaceChildren(
            heading("Build"),
            el("div", { class: "stack" }, tools),
            el("div", { class: "line" }, [
                el("span", { class: "key", text: "facing: " }),
                ...FACINGS.map(way => button(ARROW[way], () => turn(way), { active: facing === way, disabled: barred, title: "Faces " + way + ". R turns a quarter." })),
            ]),
            note(tool === "remove" ? removeNote : FURNITURE[tool].note),
            heading("Rolling stock"),
            el("div", { class: "stack" }, stock),
            note(barred ? "Everything sells for " + resale + "." : "Cars and locomotives sell for half. Furniture sells for what it cost."),
        );
    };

    const selectedPanel = (): HTMLElement[] => {
        const unit = layout.units[selected];
        if (!unit) return [heading("Selected"), note("Click a car or a locomotive.")];

        if (unit.type === "loco") {
            const spec = LOCOS[unit.kind];
            return [
                heading("Selected: " + spec.name),
                row("power", String(spec.power)),
                row("upkeep", money(spec.upkeep) + " a day"),
                note(spec.note, "dim"),
                el("div", { class: "line" }, [
                    button("forward", () => { if (moveLoco(run, unit.index, -1)) selected--; refresh(); }, { disabled: run.restructuring || unit.index === 0 }),
                    button("back", () => { if (moveLoco(run, unit.index, 1)) selected++; refresh(); }, { disabled: run.restructuring || unit.index === run.train.locos.length - 1 }),
                    button("sell " + money(locoPays(run, unit.kind)), () => { sellLoco(run, unit.index); refresh(); }, { disabled: run.train.locos.length <= 1 }),
                ]),
            ];
        }

        const spec = CARS[unit.car.kind];
        const report = inspectTrain(run.train)[unit.index];
        return [
            heading("Selected: " + spec.name),
            el("div", { class: "flow" }, [
                row("seats", String(report?.seats ?? 0)),
                row("standing room", String(report?.standing ?? 0)),
                ...(report && report.cutOff > 0 ? [row("cut off from every door", String(report.cutOff), "bad")] : []),
                row("upkeep", money(spec.upkeep) + " a day"),
            ]),
            note(spec.note, "dim"),
            el("div", { class: "line" }, [
                el("span", { class: "key", text: "lighting: " }),
                ...LIGHTING_KINDS.map(kind => button(
                    LIGHTING[kind].name.toLowerCase() + (LIGHTING[kind].price && unit.car.lighting !== kind ? " " + LIGHTING[kind].price : ""),
                    () => { setLighting(run, unit.index, kind); refresh(); },
                    {
                        active: unit.car.lighting === kind,
                        disabled: run.restructuring || unit.car.lighting !== kind && run.money < LIGHTING[kind].price,
                        title: "walking speed x" + LIGHTING[kind].speed + ", comfort " + (LIGHTING[kind].comfort >= 0 ? "+" : "") + LIGHTING[kind].comfort,
                    },
                )),
            ]),
            el("div", { class: "line" }, [
                button("forward", () => { if (moveCar(run, unit.index, -1)) selected--; refresh(); }, { disabled: run.restructuring || unit.index === 0 }),
                button("back", () => { if (moveCar(run, unit.index, 1)) selected++; refresh(); }, { disabled: run.restructuring || unit.index === run.train.cars.length - 1 }),
                button("sell " + money(carPays(run, unit.car)), () => {
                    const aboard = sleepersIn(run, unit.index).length;
                    if (aboard > 0) refuse(carTaken(aboard));
                    else if (sellCar(run, unit.index)) refresh();
                }, { disabled: run.train.cars.length <= 1 }),
            ]),
        ];
    };

    const trainPanel = (): HTMLElement[] => {
        const reports = inspectTrain(run.train);
        const seats = reports.reduce((sum, report) => sum + report.seats, 0);
        const standing = reports.reduce((sum, report) => sum + report.standing, 0);
        const cutOff = reports.reduce((sum, report) => sum + report.cutOff, 0);
        const length = trainLength(run.train);
        const speed = speedFactor(run.train, offers.event?.power ?? 1);
        const verdict = speed < 0.995 ? "falls behind on every leg" : speed > 1.005 ? "can win back a delay" : "keeps time";
        return [
            heading("Train"),
            el("div", { class: "flow" }, [
                row("places", seats + " seats, " + standing + " standing"),
                row("aboard overnight", String(run.overnight.length)),
                ...(cutOff > 0 ? [row("cut off from every door", String(cutOff), "bad")] : []),
                row("length", length + " rows"),
                row("power / weight", Math.round(powerOf(run.train.locos) * (offers.event?.power ?? 1)) + " / " + weightOf(run.train)),
                row("speed", percent(speed) + ", " + verdict, speed < 0.995 ? "bad" : speed > 1.005 ? "good" : undefined),
                row("upkeep", money(dailyUpkeep(run.train)) + " a day"),
                row("station fee", money(stationFee(length)) + " a stop"),
            ]),
        ];
    };

    const routeCard = (offer: Route, index: number): HTMLElement => {
        const length = trainLength(run.train);
        const pays = meanWillingness(run.popularity, offer.fareScale, offers.event?.willingness ?? 1);
        const table = el("table", {}, [
            el("tr", {}, ["station", "platform", "marks", "crowd", "stop", "run"].map(text => el("th", { text }))),
            ...offer.stations.map((station, at) => {
                const short = station.platform.length < length;
                const last = at === offer.stations.length - 1;
                return el("tr", {}, [
                    el("td", { text: station.name }),
                    el("td", {
                        class: short ? "warn" : undefined,
                        text: station.platform.length + " " + station.platform.side,
                        title: short ? "The last " + (length - station.platform.length) + " rows of the train stop past the end of this platform." : undefined,
                    }),
                    el("td", { text: !last && station.waitingMarks ? "yes" : "-", title: "Waiting marks: passengers let others off before they board." }),
                    el("td", { text: last ? "-" : "~" + crowdSize(station.crowd, run.popularity, offers.event?.crowd ?? 1, 0) }),
                    el("td", { text: clock(station.dwell) }),
                    el("td", { text: at === 0 ? "-" : clock(station.legTime) }),
                ]);
            }),
        ]);
        const chosen = index === run.routeChoice;
        const shortest = Math.min(...offer.stations.map(station => station.platform.length));
        const strip = stationStrip(offer.stations, length, scaleOf(offers.routes.map(other => other.stations), length));
        drawStrips.push(strip.draw);
        const card = el("div", { class: "card" + (chosen ? " active" : "") }, [
            el("div", { class: "card-title", text: offer.name }),
            note(offer.blurb, "dim"),
            strip.canvas,
            el("div", { class: "flow" }, [
                row("track access", money(offer.accessFee)),
                row("passengers pay up to about", money(pays) + " a stop", run.price > pays ? "warn" : undefined),
            ]),
            // Only the chosen line shows its whole timetable, so all three fit without scrolling
            ...(chosen ? [table] : [row("stops", offer.stations.length + ", shortest platform " + shortest + " rows, marks at " + markedStops(offer), shortest < length ? "warn" : undefined)]),
        ]);
        card.addEventListener("click", () => {
            run.routeChoice = index;
            refresh();
        });
        return card;
    };

    const renderRight = (): void => {
        drawStrips = [];
        right.replaceChildren(
            ...selectedPanel(),
            ...trainPanel(),
            heading("Today: " + dateOf(run.month)),
            ...(offers.event
                ? [el("div", { class: "row" }, [el("span", { class: "warn", text: offers.event.name + ". " }), offers.event.blurb])]
                : [note("An ordinary day.", "dim")]),
            note(run.restructuring ? "No line can be run until the debt is paid." : "Pick a line to run."),
            ...offers.routes.map(routeCard),
        );
        for (const drawStrip of drawStrips) drawStrip();
    };

    const refresh = (): void => {
        layout = buildLayout(run.train, null);
        selected = Math.min(selected, layout.units.length - 1);
        const most = Math.max(0, layout.height * cell + 2 * TOP_MARGIN - stage.clientHeight);
        scroll = Math.round(Math.min(Math.max(0, scroll), most));
        renderTop();
        renderLeft();
        renderRight();
        showHint();
        draw();
        game.save();
        if (!painting) settle();
    };

    /** Zooms a step in for a positive direction and out for a negative one. The row at height `y` of the canvas stays where it is. */
    const zoom = (direction: number, y: number): void => {
        const next = Math.max(SMALLEST_CELL, zoomFrom(cell, direction));
        if (next === cell) return;
        const row = (y - TOP_MARGIN + scroll) / cell;
        cell = next;
        scroll = row * cell - (y - TOP_MARGIN);
        refresh();
    };

    const showHint = (tone?: Tone): void => {
        status.replaceChildren(
            el("span", { class: tone, text: hint }),
            el("span", { class: "spacer" }),
            button("-", () => zoom(-1, stage.clientHeight / 2), { title: "Zoom out. Also the - key, Ctrl and the wheel, or a pinch." }),
            button("+", () => zoom(1, stage.clientHeight / 2), { title: "Zoom in. Also the + key, Ctrl and the wheel, or a pinch." }),
        );
    };

    /** Says in the hint line why the player cannot do that. */
    const refuse = (why: string): void => {
        hint = why;
        showHint("bad");
    };

    const under = (event: MouseEvent): ReturnType<typeof pickUnit> => {
        const box = canvas.getBoundingClientRect();
        const [gridX, gridY] = toGrid(view(), event.clientX - box.left, event.clientY - box.top);
        return pickUnit(layout, gridX, gridY);
    };

    const describe = (picked: NonNullable<ReturnType<typeof pickUnit>>): string => {
        const unit = layout.units[picked.unit];
        if (!unit) return "";
        if (unit.type === "loco") return LOCOS[unit.kind].name + ". " + LOCOS[unit.kind].note;
        const item = cellAt(unit.car, picked.x, picked.y);
        const sleeper = sleeperAt(run, unit.index, picked.x, picked.y);
        if (item) {
            return FURNITURE[item].name + (FURNITURE[item].sit ? ", facing " + facingAt(unit.car, picked.x, picked.y) : "") + ". "
                + (sleeper ? seatTaken(sleeper.stops) : FURNITURE[item].note);
        }
        if (isDoor(unit.car.kind, picked.x, picked.y)) return "Door. Opens when the platform is on this side and reaches this far.";
        if (!canBuild(unit.car.kind, picked.x, picked.y)) return "Gangway to the next car. Kept clear.";
        return "Empty floor.";
    };

    const apply = (picked: NonNullable<ReturnType<typeof pickUnit>>, mode: "place" | "clear"): void => {
        const unit = layout.units[picked.unit];
        if (unit?.type !== "car") return;
        const sleeper = sleeperAt(run, unit.index, picked.x, picked.y);
        if (sleeper) return refuse(seatTaken(sleeper.stops));
        if (mode === "clear") {
            if (clearFurniture(run, unit.index, picked.x, picked.y)) refresh();
            return;
        }
        if (tool === "remove") return;
        if (placeFurniture(run, unit.index, picked.x, picked.y, tool, facing)) refresh();
        else if (canBuild(unit.car.kind, picked.x, picked.y) && cellAt(unit.car, picked.x, picked.y) !== tool && run.money < FURNITURE[tool].price) {
            refuse("Not enough money for a " + FURNITURE[tool].name.toLowerCase() + ".");
        }
    };

    const onDown = (event: MouseEvent): void => {
        const picked = under(event);
        if (!picked) return;
        painting = event.button === 2 || tool === "remove" ? "clear" : "place";
        if (selected !== picked.unit) {
            selected = picked.unit;
            refresh();
        }
        apply(picked, painting);
    };
    const onMove = (event: MouseEvent): void => {
        const picked = under(event);
        const moved = picked?.unit !== hover?.unit || picked?.x !== hover?.x || picked?.y !== hover?.y;
        hover = picked;
        if (!picked) {
            if (moved) draw();
            return;
        }
        if (painting) apply(picked, painting);
        else {
            hint = describe(picked);
            showHint();
        }
        if (moved) draw();
    };
    const onLeave = (): void => {
        hover = null;
        draw();
    };
    const onUp = (): void => {
        painting = null;
        settle();
        draw();
    };
    /** Turns what the cursor is on and takes up its facing, or with nothing under it turns what will be placed next. */
    const onTurn = (by: number): void => {
        if (run.restructuring) return refuse(ONLY_SELLING);
        const unit = hover ? layout.units[hover.unit] : undefined;
        const sleeper = hover && unit?.type === "car" ? sleeperAt(run, unit.index, hover.x, hover.y) : undefined;
        if (sleeper) return refuse(seatTaken(sleeper.stops));
        const now = hover && unit?.type === "car" ? turnFurniture(run, unit.index, hover.x, hover.y, by) : null;
        facing = now ?? turned(facing, by);
        refresh();
    };
    const onWheel = (event: WheelEvent): void => {
        event.preventDefault();
        // The wheel alone runs along the train. With Ctrl, which is also how a touchpad pinch arrives, it zooms
        if (event.ctrlKey) {
            const direction = stepsOf(event);
            if (direction !== 0) zoom(direction, event.clientY - canvas.getBoundingClientRect().top);
            return;
        }
        scroll += event.deltaY;
        refresh();
    };
    const onMenu = (event: Event): void => event.preventDefault();
    const onKey = (event: KeyboardEvent): void => {
        const way = undoKey(event);
        if (way) {
            event.preventDefault();
            travel(way);
            return;
        }
        if (event.key === "r" || event.key === "R") {
            onTurn(event.shiftKey ? -1 : 1);
            return;
        }
        if (event.key === "+" || event.key === "=" || event.key === "-") {
            zoom(event.key === "-" ? -1 : 1, stage.clientHeight / 2);
            return;
        }
        const kind = FURNITURE_KINDS[Number(event.key) - 1];
        if (kind && run.restructuring) return refuse(ONLY_SELLING);
        if (kind) tool = kind;
        else if (event.key === "x" || event.key === "0") tool = "remove";
        else return;
        renderLeft();
    };

    canvas.addEventListener("mousedown", onDown);
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onMenu);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("keydown", onKey);
    const redraw = (): void => {
        draw();
        for (const drawStrip of drawStrips) drawStrip();
    };
    window.addEventListener("resize", redraw);
    game.redraw = redraw;
    refresh();

    return (): void => {
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("resize", redraw);
    };
};
