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
- **Furniture faces up:** every piece is drawn facing the front of the train, and the game turns the picture to whichever
  of the four ways the piece was placed. So one picture per piece is enough.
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
| `platform-edge.png` | 16 x 16 | darker warm grey, bright line down the right edge | The one strip of platform right against the train. Draw it for a platform on the **left** of the train, so the train is past the right edge of the picture. The game mirrors it for a platform on the right. The rest of the platform, out to where people enter and leave, is `platform.png` |
| `platform-mark.png` | 16 x 16 | yellow outline of a box, transparent around it | A waiting mark, painted on the ground either side of each open door at the stations that have them. Drawn on top of `platform-edge.png`, so keep the background transparent. Like the edge, draw it for a platform on the **left**, with the train past the right edge. The game mirrors it for a platform on the right |

### Furniture

One cell each, transparent background, drawn over the car floor. Draw each one **facing the top of the picture**.
For a seat that means the back rest runs along the **bottom** edge and the sitter looks up. The game turns the picture
a quarter, a half or three quarters when the piece is placed facing another way.

| File | Pixels | Placeholder | What it is |
|---|---|---|---|
| `seat.png` | 16 x 16 | blue, letter S, dark bar along the bottom | Ordinary seat. Its back rest is a wall in the game: nobody steps across the bottom edge, so make that edge read as solid |
| `comfy.png` | 16 x 16 | purple, letter C, dark bars along the bottom and both sides | Comfy seat. Its back and both arm rests are walls, so the only way in is from the front, the top edge. Should read as clearly nicer than the seat |
| `bunk.png` | 16 x 16 | teal, letter B, dark bar along the left | A bunk that sleeps two, head at the top and ladder on the right. Turned like the seats. Its left edge, the side away from the ladder, is solid and is the one that goes against a wall. The two people in it are drawn at half size, side by side across it |
| `pole.png` | 16 x 16 | light grey, letter P | A grab pole. Passengers stand in the cells around it |
| `table.png` | 16 x 16 | brown, letter T | A table. Makes the seats next to it more comfortable. Passengers can climb across it, very slowly, so it is not a wall |
| `plant.png` | 16 x 16 | green, letter F | A flower pot. Lifts the places within two cells of it |
| `walkway.png` | 16 x 16 | pale blue-grey with four studs, no letter | A marked walkway on the floor, which passengers prefer to walk on. The one piece that fills its cell completely, like a floor, and sits edge to edge with the next, so it should tile. People walk over it |

Poles, tables, flower pots and walkways are turned as well, which only shows if their picture is not the same from every side.

Which edges of a piece are solid is its collision map: the `walls` list on each piece in `src/catalogue.ts`, naming edges
of the picture as `front` (top), `right`, `back` (bottom) and `left`. Nobody steps across a listed edge. The comfy seat's
list is `["back", "left", "right"]`, for its back and arm rests. In the workshop the solid edges of the piece under the cursor
are marked in red, and those of the pieces around it more faintly.

### Locomotives

One picture for the whole vehicle, front at the top. The pale band on the placeholder is the nose.

| File | Cells | Pixels | Placeholder |
|---|---|---|---|
| `loco-basic.png` | 5 x 8 | 80 x 128 | red-brown, "LOCO" |
| `loco-cargo.png` | 5 x 9 | 80 x 144 | red-brown, "CARGO" |

### People

| File | Pixels | Placeholder | What it is |
|---|---|---|---|
| `passenger.png` | 16 x 16 | dark grey blob, pale nose at the top | One person standing or sitting, transparent background |
| `passenger-walk-1.png` | 16 x 16 | the same with the left foot out in front | The same person in the middle of a step |
| `passenger-walk-2.png` | 16 x 16 | the same with the right foot out in front | The same person in the middle of the next step |

Draw people from straight above and **facing the top of the picture**, like the furniture. The game turns the picture a
quarter, a half or three quarters to the way the person walks, and to the way their seat faces once they sit.

**`passenger.png` needs redrawing for this.** It is a face seen from the front, and now that the game turns people it lies
on its side or upside down much of the time. It looks right once it is a person seen from above, facing up.

While someone walks, the two walking pictures take turns, one a step. They are still placeholders, so for now people change
from the grey blob to `passenger.png` when they stop. Without the walking pictures, `passenger.png` is used for everything:
delete the two files to see it that way.

The game draws a disc under each person in the colour of what they are doing (yellow boarding, red getting off,
white in place, grey leaving, pink cannot get off). Leave a pixel or two of transparent space around the figure so its rim shows.

### The line picker

| File | Pixels | Placeholder | What it is |
|---|---|---|---|
| `station.png` | 16 x 16 | red-brown roof, letter S | A station building, transparent background. One stands at every stop on the route cards in the workshop, always this way up and at this exact size, on a dark card. Small coloured squares can appear to its right for what is special about a station, so nothing has to be left clear inside the picture |

The track, the platforms and the train beside it are plain bars drawn by the game.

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
