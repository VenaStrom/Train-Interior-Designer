# Board

Kept up to date as work happens: a card moves when it is started, finished or blocked, and new ideas land in the backlog.
Ideas jotted in `notes.md` are copied here as cards; `notes.md` itself is left alone.

## Doing

Two agents still out, each on its own branch, merged into `main` one at a time once the checks pass.

- **Waiting marks by the doors**, as a station attribute: where there are none, boarders crowd the doorway. *(from notes.md)*
- **Passengers in bunks travel more stations.** *(from notes.md)*
- **Walkway tiles** that passengers prefer to walk on. *(from notes.md)*

## Next up

- **Passengers stay aboard between days.** They show in the workshop, sitting where they were, and their seat cannot be removed
  while they are in it. On the next day's line they pick a station and travel there. *(from notes.md)* Starts once the four
  above are merged, because it reaches into the same files as three of them.

## Waiting on you


- **Balance changes the playthroughs suggest.** None applied. In the order I would try them:
  crowds growing 6% a month instead of 3% (then a second car pays); engine trouble cutting power to 80% instead of 70%;
  comfy seats worth 0.3 instead of 0.2 together with a harsher mark for being left behind and popularity counting for more
  in what people will pay; and maybe 1,100 to start with instead of 1,000. Say which, if any.

## Yours, whenever

- **Redraw `passenger.png` from above, facing up.** The game now turns people to the way they walk or sit, so the face
  drawn from the front lies on its side half the time. `passenger-walk-1.png` and `passenger-walk-2.png` are new: the two
  frames of the walk, same size and facing. Until they match, walkers are a grey placeholder figure.
- **Try two-finger scrolling in the station on the real trackpad.** It should pan now, and a mouse wheel or pinch should
  still zoom. It was only tried with made-up events.
- **New art slot `station`**: the station building on the line picker, 16 x 16.
- **Art still on placeholders:** `loco-cargo`, `floor-basic`, `floor-subway`, `floor-cargo`, `platform`, `platform-edge`.
  `platform-edge` changed meaning: it is now the strip against the train, drawn for a platform on the left.

## Backlog

### Gameplay

- **Rising costs or another clock.** Once a run is stable nothing ends it. *To talk through first.*

### Balance, from `yarn balance` (20 seeds, 12 days, rerun 2026-12-23)

- **A third car never pays**, about 3,600 behind in every run: two cars already leave only about six people a day behind.
- **A second car pays back slowly**: more a day, but still about 480 behind in cash on day 12.
- **Comfort is a trap**: a car of comfy seats and flower pots ends about 4,700 behind a car full of plain seats.
- **A full single car snowballs** to about 6,000 with little worth buying.
- **Popularity hardly moves**: between about 46% and 65%.
- **Leaving a station early never pays.**
- **Engine trouble sinks three cars on one locomotive**: fines of about 400 that day. No bot buys a second locomotive, so that way out is untested.
- Someone who cannot reach a door is paid compensation at every stop they miss, and is not counted as off at the terminus.
- Someone carried past their stop vanishes and frees their seat.
- Seat backs, passable tables and the reach of flower pots did not move the results for these bots.

### Content from the design document

- Cars: fancy, sleeper, flat bed, modern.
- Locomotives: steam, modern electric, Shinkansen.
- Unlocks between runs, and challenges.

### Art slots that do not exist yet

- The shell of a car.
- Track and ground around the train.
- Several passenger pictures, picked at random.
- A favicon and a title picture.

## Done

- **Ctrl+Z in the workshop**, with Ctrl+Shift+Z or Ctrl+Y to redo and buttons in the top bar. A drag is one step; a day cannot be undone. *(from notes.md)*
- **A seat under the cursor tags what helps it**: the table beside it and the flower pots that reach it.
- **The line picker draws each line**: a station per stop, with its platform against the length of the train, amber where it is too short. *(from notes.md)*
- **Passengers face the way they walk and the way their seat faces**, with a two-frame walk cycle. *(from notes.md)*
- **Two fingers on a touchpad pan the station view**; a mouse wheel or a pinch still zooms.
- **Decided:** the rim round the cars stays, the station opens sideways, the pinch zoom works on the real trackpad, and work goes straight to `main` for now and gets pushed.
- **Tests caught up**: the hover marks, the zoom wheel, solid edges, the reach of flower pots, crossing a table, and boarders keeping
  out of a doorway while people come out. From now on a feature and its test land together.
- **The balance playthroughs live in the repo** as `yarn balance`, rerun, with what they found in the backlog.
- **The platform edge is one column, against the train**, mirrored for a platform on the right. The rest is plain platform.
- **Flower pots have a reach**: two cells in every direction inside their own car, not the whole car. Hovering one outlines the reach and rings the seats in it.
- **Tables can be climbed across**, five times slower than open floor, so a comfy seat facing one can be got into. Seats beside a table keep the bonus.
- **What a piece does good to shows on hover**: green rings on the seats a table helps, on the floor a pole turns into standing room, and on the seats a flower pot reaches. Fainter where it only would help, or where a pot is one too many to count.
- **Solid edges show in the workshop**: red on the piece under the cursor, fainter on the eight around it.
- **Comfy seats have solid arm rests**, so the only way in is from the front. Bunk ends stay open: you can squeeze by.
- **A collision map for furniture**: each piece lists its solid edges in the catalogue, and a bunk is closed on the side away from its ladder.
- **Zoom in the workshop**: Ctrl and the wheel, a pinch, + and -, or the buttons in the bottom bar.
- **`?demo=parts`**: a train with every part in it, and demos no longer touch the saved run.
- **Pinch zoom in the station**, with + and - keys and buttons.
- **Seats face a way, and their back is a wall.** R turns, the arrows pick, a preview shows under the cursor. *(from notes.md)*
- **Nothing painted under the train**, so see-through art shows the background.
- **Pixel art pipeline**: one 16-pixel PNG per part in `assets/art/`, drawn unsmoothed at whole multiples.
- **The MVP**: workshop, a day of stations with the boarding simulation, the end-of-day books, autosave, until the money runs out.
