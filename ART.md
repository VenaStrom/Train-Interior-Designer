# Art job

Everything in the game is drawn as a flat coloured tile with a letter on it. Each of those tiles is a slot
for a picture. To fill a slot, save an image with the slot's name into `assets/art/` and reload: the game
uses it instead of the tile. No code changes. Delete the file and the lettered tile comes back.

## Rules for every picture

- **Formats:** `.png`, `.svg` or `.webp`. The file name without the extension is the slot name, exactly as written below.
- **View:** straight down from above.
- **Which way is up:** the front of the train is the top of the picture. The game turns the art itself when the train is shown running left to right.
- **Size:** a cell is drawn at up to 60 px on screen, so 64 px per cell is plenty for raster art. Any size works; it is stretched to fit its cells.
- **Background:** transparent unless the slot says it is a floor or a platform. Furniture and people are drawn on top of the floor tile.
- A slot can be filled on its own. Mixing finished art with lettered tiles works.

## Slots

### Floors and structure

These fill their cell completely and sit edge to edge, so they should tile.

| File name | Cells | Looks like now | What it is |
|---|---|---|---|
| `floor-basic` | 1 x 1 | blue-grey tile | Floor of the basic car |
| `floor-subway` | 1 x 1 | grey-violet tile | Floor of the subway car |
| `floor-cargo` | 1 x 1 | brown-grey tile | Floor of the cargo car |
| `door` | 1 x 1 | dark amber tile, letter D | A shut door. Draw it for the **left** wall of the car, with the outside on the left edge of the picture. It is mirrored for the right wall |
| `door-open` | 1 x 1 | bright amber tile, letter D | The same door, open onto a platform. Passengers walk across this cell |
| `gangway` | 1 x 1 | grey tile | The bridge between two coupled cars. One cell wide, passengers walk across it |
| `platform` | 1 x 1 | warm grey tile | Station platform |
| `platform-edge` | 1 x 1 | darker warm grey tile | The outermost strip of platform, away from the train, where people enter and leave the station |

### Furniture

One cell each, transparent background, drawn over the car floor.

| File name | Looks like now | What it is |
|---|---|---|
| `seat` | blue tile, letter S | Ordinary seat |
| `comfy` | purple tile, letter C | Comfy seat. Should read as clearly nicer than `seat` |
| `bunk` | teal tile, letter B | A bunk someone sleeps in |
| `pole` | light grey tile, letter P | A grab pole. Passengers stand in the cells around it |
| `table` | brown tile, letter T | A table. Makes the seats next to it more comfortable |
| `plant` | green tile, letter F | A flower pot |

Seats are all drawn the same way round for now. If you want them to face the aisle or each other, say so and I will add facing.

### Locomotives

One picture for the whole vehicle, front at the top.

| File name | Cells (across x along) | Suggested pixels | Looks like now |
|---|---|---|---|
| `loco-basic` | 5 x 8 | 320 x 512 | red-brown block, "LOCO" |
| `loco-cargo` | 5 x 9 | 320 x 576 | red-brown block, "CARGO" |

### People

| File name | Cells | Looks like now | What it is |
|---|---|---|---|
| `passenger` | 1 x 1 | a filled circle | One person from above, transparent background. Not turned with the train, so keep it readable either way up |

With art, the game adds a small coloured dot in the corner to show what the person is doing
(yellow boarding, red getting off, white in place, grey leaving, pink cannot get off), so the picture itself does not need to.

## Not slots yet

These are drawn by code or do not exist. Tell me which you want to draw and I will make slots for them.

- The shell of a car (currently a dark border around its floor).
- Track and ground under and around the train (currently the plain background).
- Passenger variety: several people pictures picked at random.
- A favicon and a title picture for the menu.
- The cars and locomotives from the design document that are not in the game yet (fancy, sleeper, flat bed, modern cars; steam, modern electric and Shinkansen locomotives).

## Colours in use

The placeholder colours are in `COLOURS` at the top of `src/render.ts`, and the interface colours are at the top
of `style/main.css`. Nothing depends on the art matching them.
