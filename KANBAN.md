# Board

Kept up to date as work happens: a card moves when it is started, finished or blocked, and new ideas land in the backlog.
Ideas jotted in `notes.md` are copied here as cards; `notes.md` itself is left alone.

## Doing

Nothing in progress.

## Next up

Nothing queued. Pull from the backlog.

## Waiting on you


- **The first licence is 6,500, not the 3,000 we talked about.** At 3,000 one full car still had about 17,700 after its third
  renewal, so nothing pushed it to grow. Say if the first year should be gentler (`LICENCE_FEE` in `src/economy.ts`).
- **A run cannot yet go on for ever.** The fee grows 60% a year and eight cars of seats top out near 100,000 a year, so the best
  bots end in year 8 or 9. Either the fee levels off, or trains get ways to earn more: that is what unlocks could be for.
- **Restructuring rarely saves a missed licence** in later years: selling a full car raises about 900 against a five-figure fee.
  It mostly rescues small debts from a bad day. Should a missed licence be payable in instalments instead?
- **How should comfort pay?** My proposal: a ticket class for each car, with its own price. First class costs far more to
  fit out and fills slowly, but each seat earns several times a standard one, so metro cars and luxury cars can share a train.
- **What carries over between runs?** My proposal: reputation earned by how many years a run lasts, spent on unlocking parts
  (cars, locomotives, furniture) and on upgrades to parts, plus one or two modifiers picked at the start of a run.
- **What keeps a long run from going stale?** My proposal: at every licence renewal the market shifts for the coming year,
  one lasting change drawn at random, on top of the events a day can have now.
- **Balance changes the playthroughs suggest.** None applied. In the order I would try them:
  crowds growing 6% a month instead of 3% (then a second car pays); engine trouble cutting power to 80% instead of 70%;
  comfy seats worth 0.3 instead of 0.2 together with a harsher mark for being left behind and popularity counting for more
  in what people will pay; and maybe 1,100 to start with instead of 1,000. Say which, if any.

## Yours, whenever

- **New art slots:** `walkway` (a floor tile), `platform-mark` (the waiting mark beside a door, drawn for a platform on the left).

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

- **Comfort that pays**: a far higher price to get in, a longer wait to earn it back, so that metro and luxury trains both work.
- **A roguelite layer**: parts to unlock, upgrades to parts, and modifiers for a run such as waiting marks at every station.
- **Something new every year** so that a run that lasts does not go stale.

### Balance, from `yarn balance` (4 seeds, 3 years, rerun 2026-12-23)

- **The starter train left alone fails its first renewal.** One full car gets through two years and is out of money in the third.
- **Growing pays now**: two cars have about 23,000 after the third renewal, three about 31,000.
- **Stops run over their timetable far more**: 22% of them, and about half of the busy ones without waiting marks. Late fines
  are about 100 to 140 a day for a train that keeps growing.
- **Comfort is still a trap**: a car of comfy seats and flower pots fails its first renewal.
- **Leaving a station early still never pays.**
- **Popularity still hardly moves**, drifting down to about 45% as crowds outgrow the train.
- **A long train at a short platform can take over five minutes to settle.** The run counts those as never settling; they do, slowly.
- Someone who cannot reach a door is paid compensation at every stop they miss, and is not counted as off at the terminus.
- Someone carried past their stop vanishes and frees their seat.
- No bot buys bunks, walkways or a second kind of car for comfort, so those are unmeasured.
- Very rarely someone who has boarded is also counted as having got off at the same stop.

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

- **The yearly licence**: 6,500 at the end of year one and 60% more each year, shown in the workshop's top bar and on the day's books.
- **Crowds grow 6% a month, for ever**, and anyone left on the platform gives the worst rating there is. Once the train is
  full the rest of the crowd is turned away at the entrance.
- **Restructuring in place of instant bankruptcy**: in debt nothing can be bought, everything sells for 40% of its price,
  popularity drops, and the run ends only when nothing left would cover the debt.
- **Waiting marks matter**: a busy stop takes a third to 60% longer without them. With marks the crowd keeps the whole way out
  of each door clear; squeezing past someone in a doorway is slow everywhere.
- **Decided, on rising costs:** a yearly fee with a deadline, not a creep. Crowds grow for ever, and people who cannot get on
  rate the line really poorly. Debt means restructuring: sell at a loss and limp on. A run may last for ever if it keeps up.
- **Decided:** one in ten passengers travel on past the end of the line. The extra money it brings in is for rising costs to take back.
- **A bunk holds two people.** They lie out of the way, so its cell stays free to step through, and each takes a slow step to get up.
- **Passengers stay aboard between days.** People going past the end of the line, and sleepers in bunks near it, keep their seats
  overnight, show in the workshop, and ride on the next day. Their seat cannot be changed and their car cannot be sold. `?demo=morning` shows it. *(from notes.md)*
- **Without waiting marks the crowd stands in front of the doors** as the train pulls in, as well as pushing into the doorway.
- **Walkway tiles**: a cheap floor marking, key 7. People go up to twice as far to stay on one, and nobody stands on one. *(from notes.md)*
- **Waiting marks by the doors**, a station attribute shown on the line picker, in the timetable and on the platform. Where there
  are none, people boarding push into the doorway. They shorten a stop by about 0.1 to 2 seconds. *(from notes.md)*
- **Passengers in bunks ride two stations further** and pay for them. *(from notes.md)*
- **People go round a seat when that is cheaper.** Choosing a step used to ignore what the step itself cost, so they climbed
  over seats the costs said to avoid. Stations running over their timetable went from 8.7% to 6.4% in the balance run.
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
