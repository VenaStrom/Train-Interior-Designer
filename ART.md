# Art job

The game is pixel art at **16 pixels to a cell**. Every picture it can use is a slot, and every slot already has
a placeholder PNG in `assets/art/`: a flat tile with a letter on it. To do a piece of art, open its file, paint
over it, save, and reload the game. No code changes.

## Rules for every picture

- **Size:** 16 x 16 pixels for a cell. Things bigger than a cell are that many times 16, as listed below. The game draws
  them unsmoothed at whole multiples (16, 32, 48 or 64 pixels a cell), so every pixel stays square.
- **View:** straight down from above.
- **Which way is up:** the front of the train is the top of the picture. The game turns the art itself when the train is
  shown running left to right, which is why the placeholder letters lie on their side in the station view.
- **Background:** transparent unless the slot says it is a floor or a platform. Furniture and people are drawn on top of the floor.
- **Formats:** `.png`, and also `.svg` or `.webp`. The file name without the extension is the slot name. Keep one file per slot.
- A slot can be done on its own. Finished art and placeholders mix fine.

## Slots

### Floors and structure

These fill their cell completely and sit edge to edge, so they should tile. The placeholders have a darker line on two
edges so the grid stays visible; real art can drop it.

| File | Pixels | Placeholder | What it is |
|---|---|---|---|
| `floor-basic.png` | 16 x 16 | blue-grey | Floor of the basic car |
| `floor-subway.png` | 16 x 16 | grey-violet | Floor of the subway car |
| `floor-cargo.png` | 16 x 16 | brown-grey | Floor of the cargo car |
| `door.png` | 16 x 16 | dark amber, bright strip on the left edge | A shut door. Draw it for the **left** wall of the car, with the outside on the left edge. The game mirrors it for the right wall, so no lettering |
| `door-open.png` | 16 x 16 | bright amber, bright strip on the left edge | The same door, open onto a platform. Passengers walk across this cell |
| `gangway.png` | 16 x 16 | grey with dark sides | The bridge between two coupled cars. One cell wide, passengers walk across it |
| `platform.png` | 16 x 16 | warm grey | Station platform |
| `platform-edge.png` | 16 x 16 | darker warm grey | The outermost strip of platform, away from the train, where people enter and leave the station |

### Furniture

One cell each, transparent background, drawn over the car floor.

| File | Pixels | Placeholder | What it is |
|---|---|---|---|
| `seat.png` | 16 x 16 | blue, letter S | Ordinary seat |
| `comfy.png` | 16 x 16 | purple, letter C | Comfy seat. Should read as clearly nicer than the seat |
| `bunk.png` | 16 x 16 | teal, letter B | A bunk someone sleeps in |
| `pole.png` | 16 x 16 | light grey, letter P | A grab pole. Passengers stand in the cells around it |
| `table.png` | 16 x 16 | brown, letter T | A table. Makes the seats next to it more comfortable |
| `plant.png` | 16 x 16 | green, letter F | A flower pot |

Seats are all drawn the same way round for now. If you want them to face the aisle or each other, say so and I will add facing.

### Locomotives

One picture for the whole vehicle, front at the top. The pale band on the placeholder is the nose.

| File | Cells | Pixels | Placeholder |
|---|---|---|---|
| `loco-basic.png` | 5 x 8 | 80 x 128 | red-brown, "LOCO" |
| `loco-cargo.png` | 5 x 9 | 80 x 144 | red-brown, "CARGO" |

### People

| File | Pixels | Placeholder | What it is |
|---|---|---|---|
| `passenger.png` | 16 x 16 | dark grey blob | One person from above, transparent background. Not turned with the train, so keep it readable either way up |

The game draws a disc under each person in the colour of what they are doing (yellow boarding, red getting off,
white in place, grey leaving, pink cannot get off). Leave a pixel or two of transparent space around the figure so its rim shows.

## Starting a slot again

```sh
yarn art:placeholders            # writes placeholders for slots that have no file, and leaves the rest alone
yarn art:placeholders --force    # overwrites every file, edited art included
```

To get one placeholder back, delete its file and run the first command. The pictures are made by
`scripts/make-placeholder-art.ts` from the catalogue, so new furniture or a new locomotive gets one the same way.
With no file at all in a slot, the game falls back to drawing a lettered tile itself.

## Not slots yet

These are drawn by code or do not exist. Tell me which you want to draw and I will make slots for them.

- The shell of a car (currently a dark border around its floor).
- Track and ground under and around the train (currently the plain background).
- Passenger variety: several people pictures picked at random.
- A favicon and a title picture for the menu.
- The cars and locomotives from the design document that are not in the game yet (fancy, sleeper, flat bed, modern cars; steam, modern electric and Shinkansen locomotives).

## Colours in use

The placeholder colours are in `src/colours.ts`, and the interface colours are at the top of `style/main.css`.
Nothing depends on the art matching them.
