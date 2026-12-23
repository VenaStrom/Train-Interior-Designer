/** Every colour the game draws with. Flat fills only. The placeholder art is generated from these too. */
export const COLOURS = {
    background: "#2e2e2e",
    text: "#f2f2f2",
    dim: "#9a9a9a",
    body: "#16222b",
    floor: "#3d4f5c",
    doorShut: "#6e5a36",
    doorOpen: "#e0a93f",
    gangway: "#56636e",
    platform: "#77776d",
    platformEdge: "#63635b",
    platformMark: "#d8c56a",
    /** A platform on the line picker, where it is a thin bar on a dark card and has to stand out more than a floor. */
    platformBar: "#a9a99c",
    station: "#a0522d",
    loco: "#9c4630",
    seat: "#3f7fbf",
    comfy: "#7a5fc4",
    bunk: "#2f8f83",
    pole: "#b9b9b9",
    table: "#8a6a45",
    plant: "#4f9a4a",
    walkway: "#6d8594",
    selected: "#f2f2f2",
    hover: "#ffffff",
    wall: "#ff5252",
    boost: "#5fd38d",
    marker: "#e0a93f",
    boarding: "#f2c14e",
    settled: "#e9e9e9",
    alighting: "#ef6f6c",
    leaving: "#8d8d8d",
    stuck: "#ff2e88",
} as const;

/** The floor of each kind of car. */
export const FLOOR_TINT = { basic: "#3d4f5c", subway: "#48505f", cargo: "#4f4a40" } as const;
