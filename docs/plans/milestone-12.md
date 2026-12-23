# Milestone 12: chapters 4, 5 and 6

**Status:** planned on 2026-12-23; tasks 12.1 to 12.17 are built and reviewed; the first gate run passed, fixes from the browser pass are in, and the closing run is pending (results in [implementation-plan.md](../implementation-plan.md)). Where the build differs from this plan, the sentence says "(changed in the build: …)". Needs [Milestone 11](milestone-11.md).

**Goal:** three new chapters with five stages each: a busy street, hot-air balloons and the rim of a volcano. The game then has six chapters, 30 stages and 90 stars. The food stays the same; the kitchens themselves are the new challenge.

Part A says what the players get. Part B is for the builders.

# Part A: the game

## The owner's request

Made on 2026-12-23. The owner left the open questions to us.

- **Chapter 4:** cook in the middle of a street. People walk through and make it harder to get around. In some stages cars drive through and can run you over; you come back after 2 seconds, as a penalty.
- **Chapter 5:** cook on two or three hot-air balloons, each with its own job. One or more planks turn round a balloon, about every 5 seconds. You can cross only while a plank joins two balloons.
- **Chapter 6:** cook on the rim of a volcano. It erupts often. Embers fall on the floor and burn, and the extinguisher puts them out.

## Rules for all three chapters

- A stage is won with 1 star and opens the next one, as today. Stage 4-1 opens after 3-7.
- No new dishes, ingredients or stations. The menus come from the 37 dishes, mostly those with 3 and 4 ingredients.
- Each stage of a chapter is harder than the one before, and the last is the hardest.
- Every stage can be won alone with 1 star. Nothing can lock a kitchen for good.
- Chapters 1 to 3 do not change.

## Chapter 4: Phố Đông Người (Busy Street)

- **People walk along fixed paths** through the kitchen, in at one gate and out at another. You cannot walk through them and they never stop for you: they push you aside. If there is no room beside you, they squeeze past while you hold your place.
- They never push you onto the road, and they never touch food or stations. (changed in the build: this holds for a chef who walks or stands; a dashing chef can glance off a station's corner onto the road, and a walker's push can cause the same.)
- **Cars drive on the road** on a fixed timetable. A sign at the road's end blinks and a horn sounds 2 seconds before a car comes.
- **A car that touches you on the road knocks you out.** (changed in the build: beside the road you are always safe.) What you hold falls on the nearest free floor beside the road, and you stand at your starting place again after 2 seconds. Food lying on the road is not harmed.
- Stages 4-1 and 4-2 have only people. Cars come in 4-3.

| Stage | Name | What is new | Dishes (ingredients) | Time |
|---|---|---|---|---|
| 4-1 | Góc Phố (Street Corner) | People walk through the kitchen | Bánh mì thịt xà lách (3), Bánh mì thịt dưa chuột (3), Bánh mì trứng dưa chuột (3), Bánh mì đặc biệt (4) | 4:00 |
| 4-2 | Vỉa Hè Đông (Crowded Pavement) | Two crossing streams of people | Phở bò (3), Phở gà (3), Cuốn thịt nướng (3), Cuốn chay (3) | 4:30 |
| 4-3 | Qua Đường (Crossing the Road) | The first road, one lane | Cơm thịt nướng dưa chuột (3), Cơm chiên cà rốt (3), Cơm chiên hành (3), Cơm thịt nướng trứng (4) | 4:30 |
| 4-4 | Đường Hai Chiều (Two-Way Street) | Two lanes, cars both ways | Phở bò đặc biệt (4), Phở gà đặc biệt (4), Bánh mì đặc biệt (4), Cuốn tôm xà lách (3) | 5:00 |
| 4-5 | Giờ Tan Tầm (Rush Hour) | People and cars together | Bánh mì đặc biệt (4), Bánh mì thịt trứng (4), Cơm thịt nướng trứng (4), Cơm chiên thập cẩm (4), Cuốn thịt nướng bún (4) | 5:00 |

## Chapter 5: Khinh Khí Cầu (Sky Balloons)

- **Each balloon has its own job,** for example ingredients and boards on one, stoves on another, plates and the serving window on the third.
- Between the balloons is **open sky.** You cannot walk there. What falls is lost, as in the water; plates, pots and the extinguisher come back after a moment.
- **A plank is fixed at one end beside a balloon and turns a quarter turn at a time.** It rests for 5 to 8 seconds, then turns. You can cross only while it rests between two balloons.
- A lamp on the plank blinks for the last 1.5 seconds. (changed in the build: the lamp stands beside the fixed end of the plank, over the sky, and does not turn with it; every plank's lamp blinks before the turn, also one that joins nothing just then.) When the plank turns, a chef on it is put on the nearest balloon, and food lying on it is lost.
- You can also throw ingredients from balloon to balloon.

| Stage | Name | What is new | Dishes (ingredients) | Time |
|---|---|---|---|---|
| 5-1 | Chuyến Bay Đầu (First Flight) | Two balloons, one slow plank | Mì trứng (3), Mì gà (3), Mì tôm tươi (3), Cuốn chay (3) | 4:30 |
| 5-2 | Hai Tấm Ván (Two Planks) | Two planks that take turns | Cà ri gà (3), Cà ri khoai tây (3), Cơm thịt nướng dưa chuột (3), Cơm chiên cà rốt (3) | 4:30 |
| 5-3 | Ba Chiếc Giỏ (Three Baskets) | A third balloon; one plank serves two | Phở bò đặc biệt (4), Phở gà (3), Cuốn tôm xà lách (3), Cuốn thịt nướng (3) | 5:00 |
| 5-4 | Chong Chóng (Paper Windmill) | Four planks round the middle balloon | Cà ri gà (3), Cà ri gà khoai tây (4), Cà ri chay (4), Cơm thịt nướng trứng (4) | 5:30 |
| 5-5 | Trên Tầng Mây (Above the Clouds) | Three balloons in a triangle, 5 s | Mì ramen đặc biệt (4), Mì tôm trứng (4), Phở bò đặc biệt (4), Phở gà đặc biệt (4), Cuốn tôm xà lách (3) | 5:30 |

## Chapter 6: Miệng Núi Lửa (Volcano Rim)

- **Lava** is like water: you cannot walk there, and what falls in is lost.
- **The volcano erupts on a timetable.** The ground rumbles and a sign shows for 3 seconds. Then embers fall one after another. A growing shadow marks each place for 1.5 seconds.
- **Where an ember lands, the floor burns.** Nobody can walk there. An ingredient lying there is destroyed; plates, pots and the extinguisher stay and can be picked up after the fire. A chef standing there is moved to the nearest free place.
- A floor fire can set a counter, board, stove or grill beside it on fire, like the fires of today.
- **The extinguisher puts it out,** in the same 1.5 seconds as any fire. A floor fire also burns out alone after 30 seconds.
- Embers never land on a starting place or in front of the extinguisher's counter.

(changed in the build: "a chef is never trapped by a fire" now holds for station fires only. A chef whom an ember moves can land up to 2.4 tiles away, across a counter or a corner of lava when every nearer tile burns, and an extinguisher lying in a burning tile cannot be picked up until that fire is out.)

| Stage | Name | What is new | Dishes (ingredients) | Time |
|---|---|---|---|---|
| 6-1 | Đất Ấm (Warm Ground) | The first eruptions, few embers | Cơm thịt nướng dưa chuột (3), Bánh mì thịt dưa chuột (3), Bánh mì thịt xà lách (3), Cơm thịt nướng trứng (4) | 4:30 |
| 6-2 | Mưa Tro (Ash Rain) | More embers, a lava pool in the middle | Mì gà (3), Mì tôm tươi (3), Cuốn tôm xà lách (3), Mì ramen đặc biệt (4) | 4:30 |
| 6-3 | Đá Nóng (Hot Stones) | Only dishes with 4, two lava pools | Phở bò đặc biệt (4), Phở gà đặc biệt (4), Gỏi cuốn (4), Cuốn thịt nướng bún (4) | 5:00 |
| 6-4 | Sông Dung Nham (Lava River) | A lava river with two bridges | Cà ri gà khoai tây (4), Cà ri khoai tây (3), Cơm thịt nướng trứng (4), Cuốn thịt nướng bún (4) | 5:00 |
| 6-5 | Bếp Miệng Núi Lửa (Crater Kitchen) | The most eruptions, all families | Bánh mì thịt trứng (4), Cơm thịt nướng trứng (4), Cơm chiên thập cẩm (4), Cà ri gà khoai tây (4), Bánh mì đặc biệt (4) | 5:30 |

## Screens

- **Lobby:** six chapters in the picker. The small map shows roads, gates and planks.
- **Main menu and profile:** stars out of 90.
- **In the match:** a blinking sign before a car, a banner when the volcano rumbles, and a short message while you are knocked out.
- **How to play:** four short new tips, for people, cars, turning planks and eruptions.
- Three new backgrounds behind the menus. All texts in English and Vietnamese.

## Not included

New dishes, a story, new chefs, changes to old stages, other disasters (floods, earthquakes), cars or walkers that react to players, and mixing the new mechanics between chapters.

## Done when

All 15 new stages can be won alone and in a group; a stage opens only after the one before it; people, cars, planks and eruptions look the same on every screen of a match and after a reload; the old stages play as before; and the full gate passes.

# Part B: for the builders

Read this first in every task: `.orchestrator/orchestrator/core-context.md` (rules of the simulation), then the sections of this part that your task names. The rules of `contracts.md` stay in force; this document adds to them. The simulation stays pure: only `+ - * /`, `Math.sqrt/abs/min/max/floor/round/trunc`, no trigonometry, `Math.random` or `Date`; numbers of the game come from `tuning()`; seconds become ticks with `ticks()`.

How far the drafts were checked: all 15 layouts below passed the present level checks and the spawn check for 1 to 4 players (with a road and a plank counted as floor, a gate as wall), and the starting numbers passed the balance checks with the changes of B8. The scripted solo chef won every stage in seeds 1 to 3 with at least 2 stars on a still copy (no walkers, no cars, no fire, and all planks of a stage in step like one gangplank). The walkers' and cars' timetables were simulated for the whole match. **Not checked:** the solo chef with the real mechanics. That is task 12.13. (changed in the build: checked; the results are in `docs/known-limitations.md`.)

## B1. Shared shapes

### Content (`packages/game-content/src/schema.ts`)

```ts
export type TileType = "floor" | "wall" | "water" | "gangplank" | "road" | "gate" | "plank";
export type ThemeId = "starter-kitchen" | "night-market" | "floating-restaurant" | "busy-street" | "sky-balloons" | "volcano-rim";
export type EnvMechanicId = "gangplank" | "walkers" | "cars" | "turning-planks" | "eruption";

export type WalkerLook = "shopper" | "porter" | "tourist";
export interface WalkerRoute {
  path: { x: number; y: number }[]; // the tiles where the route starts, turns and ends, at least 2; each leg is straight along x or y
  speed: number;                    // tiles per second, more than 0, at most 3
  everySeconds: number;             // a new walker starts this often
  offsetSeconds: number;            // the first one starts this long after play begins; 0 or more
  looks: WalkerLook[];              // walker n looks like looks[n % looks.length]
}
export interface WalkersDef { id: "walkers"; routes: WalkerRoute[] }

export type VehicleId = "van" | "scooter";
export interface CarLane {
  axis: "x" | "y";                  // the direction the lane runs in
  at: number;                       // its row (axis x) or column (axis y)
  direction: 1 | -1;                // 1 = towards larger x or y
  everySeconds: number;
  offsetSeconds: number;            // at least carWarnSeconds + 3
  vehicle: VehicleId;
}
export interface CarsDef { id: "cars"; lanes: CarLane[] }

export type Direction = "N" | "E" | "S" | "W"; // N = y - 1
export interface TurningPlank {
  pivot: { x: number; y: number };  // a plank tile next to a basket floor tile
  length: 2 | 3;                    // tiles, the pivot tile included
  directions: Direction[];          // 2 to 4; neighbours in the list, and last to first, differ by a quarter turn
}
export interface TurningPlanksDef { id: "turning-planks"; restSeconds: number; planks: TurningPlank[] }

export interface EruptionDef {
  id: "eruption";
  firstSeconds: number;             // at least 15
  everySeconds: number;             // at least 36: longer than a floor fire and the fall of the embers
  embers: [number, number, number, number]; // per eruption for 1, 2, 3, 4 players; 1 to 10 each
}
export type EnvMechanicDef = GangplankDef | WalkersDef | CarsDef | TurningPlanksDef | EruptionDef;
```

`EnvMechanicDefSchema` becomes a `z.discriminatedUnion("id", …)` of strict objects. A level still has at most one entry per id.

New exported constant in `packages/game-content/src/vehicles.ts`: `VEHICLES: Record<VehicleId, { length: number; width: number }>` = van 1.9 × 0.9, scooter 1.3 × 0.7 (tiles).

New tuning values (in `Tuning`, `TuningSchema`, `tuning.ts` and `tuning.test.ts`):

| Name | Value | Meaning |
|---|---|---|
| `walkerRadius` | 0.3 | A walker is a circle of this radius. |
| `walkerPushMax` | 0.12 | The most a walker moves a chef in one tick, in tiles. |
| `carSpeed` | 7 | Tiles per second, every vehicle. |
| `carWarnSeconds` | 2 | The sign blinks this long before a car. |
| `carHitMargin` | 0.2 | A chef is hit when their centre is inside the car's box grown by this. |
| `knockoutSeconds` | 2 | From the hit to standing at the spawn. |
| `plankTurnSeconds` | 0.8 | One quarter turn. |
| `rumbleSeconds` | 3 | Rumble before an eruption. |
| `emberFallSeconds` | 1.5 | From the shadow to the landing. |
| `emberStaggerSeconds` | 0.4 | Between two embers of one eruption. |
| `floorFireSeconds` | 30 | A floor fire burns out alone. |

New map symbols (`stations.ts`, kind `tile`):

| Symbol | Tile | Rule |
|---|---|---|
| `:` | `road` | Walkable like floor. Items can lie on it. Never the place where a knocked-out chef's item falls. |
| `H` | `gate` | Solid for chefs, items and throws, exactly like a wall. Walkers and cars pass through it. Only on the border. |
| `+` | `plank` | Sky that a turning plank covers in one of its joining directions. Solid unless the plank rests there. |

**Sky and lava are the tile `water` (`~`).** The theme draws them. All rules for water, and the checks, stay as they are.

### Protocol (`packages/shared/src/protocol/match.ts`)

```ts
export interface EnvSnap {
  id: string; phase: number; since: number; // as today
  /** Eruption only: embers in the air, [x, y, tick at which it lands], in landing order. */
  embers?: [number, number, number][];
  /** Eruption only: burning floor tiles, [x, y, extinguishing progress 0-100], row by row. */
  fires?: [number, number, number][];
}
PLAYER_FLAG.out = 1 << 6; // knocked out: not on the field; x and y are the chef's spawn
// new events
| { e: "knockedOut"; slot: number; x: number; y: number }      // centi-tiles: where the car hit
| { e: "chefBack"; slot: number }
| { e: "rumble" }
| { e: "emberLanded"; x: number; y: number }                   // tile
| { e: "floorFireOut"; x: number; y: number; sprayed: boolean } // tile
```

Both new `EnvSnap` fields are optional, integers ≥ 0, at most 40 entries. A gangplank snapshot stays byte for byte as today. Everything old keeps its meaning.

| Mechanic | `phase` | `since` | Extra |
|---|---|---|---|
| `gangplank` | as today | as today | |
| `walkers`, `cars`, `turning-planks` | always 0 | `startsAtTick`, always | None: everything follows from the tick. So they are sent only in keyframes. |
| `eruption` | 0 calm, 1 rumble, 2 embers falling | tick the phase began | `embers` and `fires`, left out when empty |

### Core: the seams (`packages/game-core/src/environment`)

`EnvRuntime` becomes a union by `id`. The common part keeps today's fields (`id`, `def`, `phase`, `sinceTick`, `tiles`). The eruption's runtime adds `embers: { x; y; landTick }[]` and `fires: { x; y; sinceTick; spreadTicks; sprayTicks }[]` (sorted by y, then x).

`EnvMechanic` gets one optional method, and `mechanics.ts` two functions:

```ts
/** After a chef moved in tick atTick: may move this one body. Pure apart from the body. Used by the server and the prediction. */
afterMove?(env: EnvRuntime, level: LevelRuntime, atTick: number, before: { x: number; y: number }, body: ChefBody): void;

export function afterMoveStep(level: LevelRuntime, envs: readonly EnvRuntime[], atTick: number, before: { x: number; y: number }, body: ChefBody): void;
export function predictAfterMove(level: LevelRuntime, snaps: readonly EnvSnap[], atTick: number, before: { x: number; y: number }, body: ChefBody): void;
```

- `envSnaps(state)` must call each mechanic's `toSnap`; today it writes three fields itself.
- `LevelRuntime.dynamicTiles` holds gangplank and plank tiles. The eruption's tiles are **not** in it: it means "never settle a chef here", and that would forbid the whole floor.
- `PlayerState` gets `outUntilTick: number | null`. A chef with a value is **out**.

### Order of one tick (`match/tick.ts`)

Steps 1 to 3 as today. Then:

1. Step 4: `tickEnvironment` (planks turn, embers land, fires burn out).
2. Step 4b, new: every present chef with `outUntilTick === t` comes back: `outUntilTick = null`, event `chefBack`. The body already stands at the spawn.
3. Step 5: players in slot order. For a chef who is not out: for each input remember the position before it, step it, resolve E and Q, then call `afterMoveStep`; without an input call it once; all of it **before** `resolvePrep`. (changed in the build: the push was once per tick; it is now applied after each input, as the client's prediction does it.) For a chef who is out: take and acknowledge the inputs, but apply none of them (no move, no E, no throw, no Space), and set `lastPrep = false`.
4. Step 6: chef pushes, without the chefs who are out.
5. Step 6b, new: `hitByCars(state, events)`.
6. Steps 7 to 13 as today. `tickFire` also handles floor fires (B5).

Nothing of this runs in the countdown or after the finish, because the tick returns earlier. So during the countdown there are no walkers, cars or embers, and every plank rests in its first direction.

## B2. Walkers

**Where they are.** Let `s = (atTick − since)/60 − offsetSeconds`. Walker `n` (0, 1, …) of a route exists when `d = (s − n · everySeconds) · speed` is between 0 and the route's length. It is then `d` tiles along the path of tile centres, and its heading is the direction of the leg. Export `walkersAt(level, def, ticksSinceStart): { route; n; x; y; hx; hy; look; walked }[]`, ordered by route, then `n`. The renderer uses the same function.

**The push** (`afterMove`), for one body and each walker in that order. `R = chefRadius + walkerRadius` (0.65). `h` is the heading, `side = (−hy, hx)`. With `d` the vector from the walker to the chef: if its length is `R` or more, nothing happens. Otherwise:

1. `a = d · h` (how far the chef is ahead), `l = d · side`.
2. **Chef beside or behind** (`a ≤ 0`): the goal is the point at distance `R` from the walker in the direction of `d` (straight behind the walker when `d` is shorter than 1e-9).
3. **Chef ahead** (`a > 0`): choose a side: the sign of `l`, `+1` when `l` is 0. A side is free when the tile next to the chef's own tile on that side is walkable, and is not road unless the chef's own tile is road. If it is not free, take the other side. If neither is free, there is no goal: the walker **squeezes past**. Otherwise the goal is `walker + h · a + side · sign · sqrt(R² − a²)`.
   (changed in the build: in steps 2 and 3 alike, a goal that lies on a road tile is dropped when the chef's own tile is not road.)
4. With a goal: move the body towards it by at most `walkerPushMax`, then `resolveTileCollision`.
5. Then, or with no goal: if the chef is still closer than `R − 1e-9` to this walker, closer than `before` was, **and** the chef's own movement (or an earlier walker's push) brought it closer, put the body back to `before` with speed 0. So nobody can walk through a walker, but the walker always gets past. (changed in the build: the third condition is new; a chef already deep inside a walker that is squeezing past can step out on the other side.)

Speed, facing and dash are otherwise untouched. A chef who chops or washes keeps doing so if they can still reach the station.

**Edge cases.** Two walkers meeting: the content must not allow it (B7, check 4); if it happened they would pass through each other. A disconnected chef is pushed like any other. A chef who is out is not. Items on the floor and flying food ignore walkers. Two walkers on one chef: both are applied, in order. A chef on the gate's neighbour tile when a walker enters: pushed aside, as anywhere. The server and the client both apply the push after each input, and once in a tick without one. (changed in the build: the server applied it once a tick.)

## B3. Cars and the knock-out

**Where they are.** Let `N` be the grid's length along the lane. Pass `n` starts at `T = offsetSeconds + n · everySeconds` after play begins. The car's centre runs at `carSpeed` from 2 tiles outside one end to 2 tiles outside the other: `u = −2 + carSpeed · (time − T)` for direction 1, and `N + 2 − carSpeed · (time − T)` for −1. It exists while `u` is between −2 and `N + 2`. The other coordinate is `at + 0.5`. Export `carsAt(level, def, ticksSinceStart): { lane; n; x; y; direction; vehicle }[]` and `carWarnings(level, def, ticksSinceStart): boolean[]` (per lane: true in the `carWarnSeconds` before each `T`).

**The hit** (step 6b): for each present chef who is not out, in slot order: if the chef's centre is on a `road` tile and inside any car's box (its length along the lane, its width across) grown by `carHitMargin` on every side, the chef is knocked out (changed in the build: the road tile is new, so the pavement is always safe; on a two-lane road a van reaches 0.15 tiles, a scooter 0.05, into the next lane):

1. Event `knockedOut` with the slot and the place.
2. A held item goes to the nearest free floor tile that is **not road**: `dropHeldNearChef` with a new option `avoidRoad`. The search still walks over road tiles. If there is no such tile, the present rule holds (it is lost and equipment comes back at its home), so equipment is never lost.
3. The body moves to the chef's own spawn, speed 0, facing 64, dash fields 0. `outUntilTick = t + ticks(knockoutSeconds)`.

A chef who is **out** cannot be pushed, hit, moved by a plank or an ember, catch a throw, or be seen by the working and spraying rules. Their snapshot has the flag `out` and the spawn's position.

**Edge cases.** Items on the road: untouched, and can be picked up. Food thrown over a road or a car flies on. A disconnected chef on a road: hit like any other, returns to the spawn and stays there; the item is dropped at once instead of after 3 s. A player who leaves the match while out: removed as today. Another chef on the spawn at the return: the chef push separates them. The match ends while a chef is out: nothing special. A rejoin while out: the flag tells the client. A car and a walker: the content keeps them 0.5 tiles apart (B7).

**Prediction.** Cars are drawn from the tick, but the client does **not** predict the hit. When its own snapshot has the flag `out`, it stops predicting, puts its body on the snapshot's position without smoothing, and goes on sending inputs so that they are acknowledged. With the first snapshot without the flag it takes that position, again without smoothing, and predicts as usual.

## B4. Turning planks

**Where they are.** `rest = ticks(restSeconds)`, `turn = ticks(plankTurnSeconds)`, `k = floor(e / (rest + turn))` with `e = max(0, atTick − since)`. The plank's direction is `directions[k mod count]`. It rests while `e mod (rest + turn) < rest`; after that it turns towards `directions[(k + 1) mod count]`. All planks of a level turn together.

**When it joins.** Worked out once per level by the loader: with `D` the direction's unit step, the plank's tiles are `pivot + i · D` for `i < length`. The direction joins when all of them are `+` tiles and `pivot + length · D` is a basket tile (floor). A `+` tile is walkable at `atTick` exactly when its plank rests in a joining direction that covers it. `phase` is always 0; `fromSnap` throws on anything else.

**When it starts to turn** (server step 4, and `predictEnvStep` on the client, in one tick for all planks): the tiles become solid; chefs on them go to the nearest basket tile by `settleChefsOffTiles`; items lying on them get `loseToWater`. When the turn ends, the new direction's tiles become walkable. `settleChefsOffTiles` never puts a chef on a plank tile, because all plank tiles are dynamic tiles.

**Edge cases.** A chef in the middle of a 3-tile plank is moved up to 2 tiles, to the nearer end (tie: the present rule, lower y, then lower x). A throw that ends over a plank tile lands on it while it can be walked, and is lost otherwise. A direction that does not join is only a picture: its tiles stay solid. Export `planksAt(level, def, ticksSinceStart): { index; from: Direction; to: Direction; turned: number; joined: boolean; warning: boolean }[]` (`turned` 0 to 1; `warning` in the last 90 ticks of a rest in a joining direction). (changed in the build: on screen every plank's lamp blinks in the last 90 ticks of a rest, joined or not.)

## B5. Eruptions and floor fires

**Timetable**, from play begins: eruption `j` has its start `S = firstSeconds + j · everySeconds`. An eruption is left out when `S + 10 s` is past the end of the match.

1. At `S − rumbleSeconds`: `phase = 1`, event `rumble`.
2. At `S`: `phase = 2`. Take the list of **candidate tiles** row by row, and draw `embers[playerCount − 1]` of them without putting back: `list.splice(state.rng.int(list.length), 1)`. With fewer candidates, take all. Ember `i` gets `landTick = S + i · ticks(emberStaggerSeconds) + ticks(emberFallSeconds)`; its shadow shows for the last `emberFallSeconds` before that.
3. At each `landTick`: the ember lands (below). After the last one, `phase = 0`.

`playerCount` is the number of players the match started with. **Candidates:** tiles of type `floor` that are not a spawn (all four count, whatever the number of players), not next to a counter that starts with the extinguisher (symbol `X`), and not burning.

**Landing on tile (x, y):** a floor fire begins: the tile turns solid; chefs on it go to the nearest free tile by `settleChefsOffTiles`; a loose ingredient there (bread with fillings too) is destroyed; of a plate, bowl, pot, pan or steamer the thing stays and the food in it burns, exactly as `burnEverythingOn` does on a station; a dirty stack and the extinguisher stay. Event `emberLanded`.

**While it burns:** nobody can walk or drop there, and the item under it is no target for E (server view and client prompt). A throw that ends there is lost, by the present rule for a tile that cannot be walked. In `tickFire`, after the burning stations, each floor fire (row by row) counts `spreadTicks` and at `ticks(fireSpreadSeconds)` lights one flammable, not burning neighbour station, with one `rng.int` when there is a candidate, exactly as a station does. A floor fire never lights another floor tile, and a station fire never lights the floor.

**Putting it out:** `findFireTarget` takes stations and tiles and returns `{ kind: "station"; id } | { kind: "tile"; x; y } | null`: the present geometry and order, a station before a tile, then row by row. 90 ticks of spraying (`extinguishSeconds`) put out a tile; the count stays when the chef stops, as on a station; two chefs on one tile count once per tick. Event `floorFireOut` with `sprayed: true`. After `ticks(floorFireSeconds)` the fire goes out alone in step 4, `sprayed: false`. The tile is then walkable, and what lies there can be picked up.

**Prediction.** `fromSnap` gives as `tiles` **all** tiles of type `floor` of the level, so that a tile whose fire has gone out is set walkable again. `isWalkableAt(x, y, t)`: false when the tile is in `fires`, false when an ember has `landTick ≤ t`, else true. `predictEnvStep` then moves the chef away on the right tick by itself. The end of a fire is learned from the snapshot.

**Edge cases.** A rejoin during an eruption: the keyframe has the phase, the embers and the fires. Two embers never have one tile. A chef closed in by fire waits 30 s at the very most. The match's random numbers: only this mechanic draws more of them, so matches of the old stages stay the same for the same seed. A chef who is moved keeps what they hold.

## B6. What the client shows

### Renderer: new parts of `LevelView` (`packages/game-renderer/src/environments/level-builder.ts`)

The renderer must not import `@kc/game-core`; the web app turns the core's functions into these plain looks. Angles are radians round the vertical axis, 0 = east, growing clockwise seen from above (towards larger y). Every method can be called every frame, allocates nothing after the first call, and does nothing in a level without the thing.

```ts
export interface WalkerPose { look: "shopper" | "porter" | "tourist"; x: number; y: number; angle: number; walked: number }
export interface CarPose { vehicle: "van" | "scooter"; x: number; y: number; angle: number }
export interface PlankPose { angle: number; joined: boolean; warning: boolean }
export interface EruptionPose {
  rumble: number; // 0 to 1
  shadows: readonly { x: number; y: number; grown: number }[]; // tile, 0 to 1; the ember falls in the last 0.4 of the fall (changed in the build: 0.6 s of 1.5 s, not 0.4 s)
  fires: readonly { x: number; y: number }[]; // tiles
}
setWalkers(poses: readonly WalkerPose[]): void;
setCars(poses: readonly CarPose[]): void;
setCarWarnings(lit: readonly boolean[]): void; // per lane
setPlanks(poses: readonly PlankPose[]): void;  // in the order of layout.planks
setEruption(pose: EruptionPose): void;
```

`LevelLayout` gets two optional fields, filled by `apps/web/src/scene/levelLayout.ts`: `lanes?: { axis; at; direction; vehicle }[]` and `planks?: { pivot: { x; y }; length: 2 | 3 }[]`. x and y of a pose are tiles, as in the grid (a tile's centre is `+ 0.5`); shadows and fires name the tile.

New model keys: `walker:shopper`, `walker:porter`, `walker:tourist`, `vehicle:van`, `vehicle:scooter`, `hazard:ember`, `hazard:shadow`, `hazard:floor-fire`, `prop:car-sign`, `prop:turning-plank`, `tile:road`, `tile:gate`, `tile:plank`, `env:busy-street`, `env:sky-balloons`, `env:volcano-rim`. Budgets: walker 1,500 triangles and 3 draw calls; vehicle 2,500 and 3; hazard 600 and 2; `prop` 1,500 and 4. The budgets of an environment, a level and a frame stay. Two flames of the same kind are drawn by the present effect loop `flames`.

### Web

- **Prediction:** `applyEnvToWorld` before each step as today, `predictAfterMove` after it (live step and every replayed step), and the knocked-out rule of B3.
- **Entity view:** an `EnvSnap` counts as changed when its `phase`, `since`, `embers` or `fires` differ. Export `burning tiles` as `view.floorFires: ReadonlyMap<string, { x; y; progress }>` with the key `"x,y"`.
- **Time for looks:** walkers, cars, planks and embers are drawn at the tick of the local prediction (as the gangplank is), not the tick of the last snapshot. (changed in the build: at a smoothed time from 1 tick behind to 4 ticks ahead of it; a larger lead is set back in one step, and nothing moves after the match has ended. An ember's landing ring shows only in the last `emberFallSeconds`; `rumble` rises to 1 in 0.5 s, holds through the rumble and falls in 0.5 s.)
- **A knocked-out chef** is not drawn, has no name label, shadow, prompt or target. At the event: a burst `dashPuff` and four stars (`sparkle`) at the place. At `chefBack`: `sparkle` at the spawn.
- **HUD:** the own chef's knock-out shows the message `hud.knockedOut` until the return. The rumble shows the banner `hud.eruption` with a warning icon for the 3 s of phase 1 (also after a rejoin). A burning tile that is being sprayed shows the same green ring as a burning station; the prompt is the present `prompt.spray`. (changed in the build: a burning tile shows the ring while its extinguishing progress is above 0, also after the spraying stops, and a burning station, which had no such ring, now shows it too, in every chapter. At most 8 fires burn at full strength; above that each gets 8/n of it. At most 2 floor-fire sound loops play, for the two fires nearest the own chef.)
- **Reduced motion:** no camera shake at all, for anybody; the rumble is shown by the banner, the sound and stones that hop. With reduced motion the stones do not hop.
- **Sounds** (`apps/web/src/audio`): one-shots `carHorn`, `carPass`, `knockout`, `chefBack`, `plankCreak`, `plankLock`, `rumble`, `emberLand`, `walkerStep`; loop `wind` (sky, level 0.12, quiet under the music). Events map: `knockedOut` → `knockout`, `chefBack` → `chefBack`, `rumble` → `rumble`, `emberLanded` → `emberLand`, `floorFireOut` → `fireOut`. The timed ones come from the look functions: horn when a warning begins, `carPass` when a car enters, `plankCreak` when a turn begins, `plankLock` when it ends, `walkerStep` every 0.45 s for the walker nearest to the own chef within 4 tiles. A floor fire uses the present `fire` loop with the key `floorfire:x,y`.
- **Mini map:** colours for `road`, `gate`, `plank`; per theme, water is blue-green (floating), pale sky blue (sky) or orange (lava).

### Look of the three themes

All models are our own low-poly designs. No picture, model, level or name of another game may be copied.

- **Busy street:** late afternoon, warm low sun. Ground: grey paving with small coloured tiles; road: dark asphalt with a dashed line between two lanes and white bars where a walker's route crosses it. (changed in the build: every stage with a road shows at least one painted crossing; where no walker route crosses, one is painted at the middle of each lane, on 4-3 and 4-4. A crossing does not protect from cars.) Walls are low planters and market barriers; a gate is an opening with two bollards and a rope. Round it: narrow house fronts with shutters, balconies with plants, power poles with cables, parked bicycles, sign boards without real brands. The car sign is a yellow lamp on a post at the lane's entry gate, with two lights that blink in turn.
- **Sky balloons:** bright morning. The sky is one large plane far below with soft clouds that drift slowly (still at Low). Each basket is a floor of woven wicker with a wooden rim; above each group of baskets, outside the play field and never between the camera and a chef, ropes lead up to a striped balloon with a burner. The turning plank is a wooden board with rope rails on an iron pivot, with a lamp on the pivot that blinks as the warning (changed in the build: the lamp stands on a post beside the pivot tile, over the sky, and does not turn with the board).
- **Volcano rim:** dusk, red light from below. Ground: dark basalt with glowing cracks; walls: rough rock. Lava uses the water plane's way of work with its own moving shader (bright crust plates that drift; flat colour at Low). Behind the kitchen stands the cone, with a glow that swells with `rumble`. Ember: a small glowing rock with a short trail. Shadow: a dark ring that fills. Floor fire: scorched tile with flames of the present effect.

### Texts

Stage names and chapter names are in B7. Other keys:

| Key | English | Vietnamese |
|---|---|---|
| `chapter.busy-street` | Busy Street | Phố Đông Người |
| `chapter.sky-balloons` | Sky Balloons | Khinh Khí Cầu |
| `chapter.volcano-rim` | Volcano Rim | Miệng Núi Lửa |
| `hud.knockedOut` | Ouch! Back in a moment… | Ối! Quay lại ngay đây… |
| `hud.eruption` | Eruption! Watch the shadows! | Núi lửa phun! Coi chừng bóng đổ! |
| `howto.tips.walkers` | On the Busy Street people walk through the kitchen and push you aside. Walk around them or behind them. | Ở Phố Đông Người, người qua đường đi xuyên qua bếp và đẩy bạn sang bên. Hãy đi vòng hoặc đi phía sau họ. |
| `howto.tips.cars` | A blinking sign means a car is coming. If it hits you, you drop what you hold and come back after 2 seconds. | Biển báo nhấp nháy là sắp có xe. Bị xe tông, bạn làm rơi đồ đang cầm và quay lại sau 2 giây. |
| `howto.tips.turningPlank` | On the Sky Balloons the planks keep turning. Cross only while a plank rests between two balloons: food left on it falls. | Trên Khinh Khí Cầu, các tấm ván luôn xoay. Chỉ qua được khi ván nằm yên giữa hai khinh khí cầu: đồ ăn để trên ván sẽ rơi mất. |
| `howto.tips.eruption` | On the Volcano Rim embers fall where shadows grow. The floor then burns for 30 seconds, or until you put it out with the extinguisher (hold {prepare}). | Ở Miệng Núi Lửa, tàn lửa rơi vào chỗ có bóng đen lớn dần. Sàn sẽ cháy 30 giây, hoặc đến khi bạn dập bằng bình chữa cháy (giữ {prepare}). |

| Stage | English blurb | Vietnamese blurb |
|---|---|---|
| 4-1 `street-corner` | People walk right through your kitchen. Mind the crowd! | Người qua đường đi ngang bếp. Coi chừng va phải nhau! |
| 4-2 `crowded-pavement` | Two crowds cross in the middle. Find your way around! | Hai dòng người cắt nhau giữa bếp. Tìm đường vòng nhé! |
| 4-3 `zebra-crossing` | A road splits the kitchen. Look at the sign before you cross! | Con đường chia đôi căn bếp. Nhìn biển báo rồi hãy qua! |
| 4-4 `two-way-street` | Cars from both sides. Carry more, cross less! | Xe chạy hai chiều. Mang nhiều hơn, qua đường ít hơn! |
| 4-5 `rush-hour` | People, cars and hungry customers, all at once! | Người, xe và khách đói, tất cả cùng một lúc! |
| 5-1 `first-flight` | Two balloons and one turning plank. Wait for it, or throw! | Hai khinh khí cầu, một tấm ván xoay. Chờ ván hoặc ném! |
| 5-2 `two-planks` | When one plank leaves, the other arrives. Pick your side! | Ván này rời đi thì ván kia tới. Chọn đúng bên nhé! |
| 5-3 `three-baskets` | Three balloons, three jobs. Plan your round trip! | Ba khinh khí cầu, ba công việc. Tính đường đi một vòng! |
| 5-4 `paper-windmill` | Four planks spin round the stoves like a windmill. | Bốn tấm ván quay quanh bếp như chong chóng. |
| 5-5 `above-the-clouds` | Three planks, five seconds, a very long way down. | Ba tấm ván, năm giây, và phía dưới là mây trời. |
| 6-1 `warm-ground` | The ground is warm and it rumbles. Keep the extinguisher close! | Đất ấm và đang rung. Để bình chữa cháy gần tay nhé! |
| 6-2 `ash-rain` | Embers rain down around a lava pool. Put out, or go around? | Tàn lửa rơi quanh hồ dung nham. Dập lửa hay đi vòng? |
| 6-3 `hot-stones` | Two lava pools, three ways through. Keep yours clear! | Hai hồ dung nham, ba lối đi. Giữ lối của bạn thông thoáng! |
| 6-4 `lava-river` | Two stone bridges over the lava. Do not let them burn! | Hai cầu đá bắc qua dung nham. Đừng để cầu cháy! |
| 6-5 `crater-kitchen` | The crater itself. Cook fast, spray faster! | Ngay giữa miệng núi lửa. Nấu nhanh, dập lửa còn nhanh hơn! |

## B7. The 15 stages

Coordinates are (column, row) from 0. New symbols: `:` road, `H` gate, `+` plank; `~` is sky in Chapter 5 and lava in Chapter 6. The numbers are **starting values** that pass the checks of B8; task 12.14 may change every number, but not the layouts, unless a stage cannot be won.

A builder may change a layout when a check fails. Keep the idea, the size limits (17 × 11) and the jobs of the balloons.

(changed in the build: task 12.14 retuned many of the numbers in the tables below. The level files in `packages/game-content/src/levels/` hold the final ones, and `docs/balance.md` lists the order interval, the orders at once, the mean deadline and the stars. The one change of rule is the deadline of a lone chef on 6-5, which is allowed to break two balance rules, see there and B8.)

### Checks for the new levels

The present checks of `levels.test.ts` and `spawnAccess.test.ts` hold, with these additions:

1. The border may also have `H`. `:` and `+` count as walkable for reaching things, at every number of players: a plank joins again within seconds, so no hand-over is needed. The deck model therefore also counts `+` as floor.
2. A spawn is on a `floor` tile: never on a road, a walker's route or a plank tile. Every station except a plain counter can be used from a tile that is neither road nor plank.
3. `:` appears exactly where a car lane runs, and each lane runs from a gate to a gate over road only. An `H` appears exactly at the ends of routes and lanes. A route's first and last tile are gates; the tiles between are floor or road, never a spawn, and a route does not enter one tile twice.
4. Simulated tick by tick for the whole match: two walkers are never closer than 0.7 tiles (centres), and a walker is never closer than 0.5 tiles to a car's box.
5. `+` tiles are exactly the tiles of all joining directions. Every plank joins in at least one direction, and never waits longer than 20 s between two joins. Its pivot is next to a basket floor tile. In every listed direction its tiles are sky. All tiles it sweeps over (offsets `i`, `j` between two neighbouring directions with `i² + j² ≤ (length − 0.8)²`) are sky. No tile belongs to two planks. With all joining directions counted as floor, all baskets are connected; without them they are 2 or 3 separate baskets.
6. Eruption levels have no road, gangplank or plank. With any one candidate tile (B5) taken away, all other floor tiles stay connected. There are at least 4 times as many candidate tiles as the most embers.

### Chapter 4

#### 4-1 `street-corner`: Street Corner / Góc Phố

15×9, 240 s. One stream of people crosses the kitchen between the crates and the plates. Teaches: look before you cross, or walk behind somebody.

```text
###############
#CukCGGCBBlbcC#
#.............#
#e.1.......2.X#
H.............H
#F.3.......4.T#
#.............#
#CDKCPCCOCCCCC#
###############
```

- Crates: `b` bread, `k` pork, `l` lettuce, `u` cucumber, `e` egg, `c` carrot.
- Menu, in this order: `banh-mi-pork-lettuce`, `banh-mi-pork-cucumber`, `banh-mi-egg-cucumber`, `banh-mi`.
- Extra stations: 3 players `G` at (7, 1); 4 players also `B` at (4, 1).

```ts
environment: [{
  id: "walkers",
  routes: [
    { path: [{ x: 0, y: 4 }, { x: 14, y: 4 }], speed: 1.4, everySeconds: 7, offsetSeconds: 2, looks: ["shopper", "porter", "tourist"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 47.5 s | 2 | 2.57 | 25 / 25 / 25 / 25 | 50 / 130 / 235 | 3 | 0 |
| 2 | 26.5 s | 3 | 1.98 | 25 / 25 / 25 / 25 | 120 / 295 / 490 | 4 | 0 |
| 3 | 16 s | 4 | 1.77 | 25 / 25 / 25 / 25 | 155 / 460 / 740 | 5 | 0 |
| 4 | 12 s | 5 | 1.65 | 21 / 22 / 23 / 34 | 150 / 670 / 1025 | 6 | 0 |

#### 4-2 `crowded-pavement`: Crowded Pavement / Vỉa Hè Đông

15×11, 270 s. Two streams cross in the middle, between the tables. Teaches: plan a way round the middle.

```text
#######H#######
#CnvhUU.CpkluC#
#.............#
#..1.......2..#
#f..CB...BC..G#
H.............H
#X..CC...CC..T#
#..3.......4..#
#.............#
#CDKCCW.PCCOCC#
#######H#######
```

- Crates: `n` soup-bones, `v` rice-noodles, `h` chicken, `p` rice-paper, `k` pork, `l` lettuce, `u` cucumber, `f` beef.
- Menu, in this order: `pho-beef`, `pho-chicken`, `rolls-pork`, `rolls-veggie`.
- Extra stations: 3 players `U` at (4, 6); 4 players also `B` at (10, 4).

```ts
environment: [{
  id: "walkers",
  routes: [
    { path: [{ x: 0, y: 5 }, { x: 14, y: 5 }], speed: 1.4, everySeconds: 8, offsetSeconds: 2, looks: ["shopper", "porter", "tourist"] },
    { path: [{ x: 7, y: 10 }, { x: 7, y: 0 }], speed: 1.4, everySeconds: 8, offsetSeconds: 7.4, looks: ["porter", "tourist", "shopper"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 44.5 s | 2 | 2.89 | 25 / 25 / 25 / 25 | 55 / 145 / 255 | 3 | 2 |
| 2 | 22 s | 3 | 2.2 | 25 / 25 / 25 / 25 | 115 / 285 / 510 | 3 | 3 |
| 3 | 15.5 s | 4 | 1.94 | 29 / 27 / 23 / 21 | 180 / 455 / 780 | 4 | 3 |
| 4 | 11.5 s | 5 | 1.84 | 33 / 31 / 19 / 17 | 145 / 600 / 1010 | 5 | 4 |

#### 4-3 `zebra-crossing`: Crossing the Road / Qua Đường

15×11, 270 s. Crates and boards above the road, stoves and plates below. No walkers. Teaches: the warning sign, the 2 s penalty, and throwing over the road.

```text
###############
#CrkeCBBCcouCC#
#.............#
#X...CC.CC...C#
#..1.......2..#
H:::::::::::::H
#..3.......4..#
#...CC.C.CC...#
#.............#
#CUFGCPCOCDKTC#
###############
```

- Crates: `r` rice, `k` pork, `e` egg, `c` carrot, `o` onion, `u` cucumber.
- Menu, in this order: `rice-pork-cucumber`, `fried-rice-carrot`, `fried-rice-onion`, `rice-pork-egg`.
- Extra stations: 3 players `F` at (5, 9); 4 players also `B` at (5, 3).

```ts
environment: [{
  id: "cars",
  lanes: [
    { axis: "x", at: 5, direction: 1, everySeconds: 12, offsetSeconds: 6, vehicle: "van" },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 44.5 s | 2 | 2.48 | 25 / 25 / 25 / 25 | 50 / 130 / 235 | 3 | 0 |
| 2 | 22 s | 3 | 1.82 | 25 / 25 / 25 / 25 | 105 / 260 / 470 | 4 | 0 |
| 3 | 15 s | 4 | 1.65 | 25 / 25 / 25 / 25 | 170 / 425 / 750 | 5 | 0 |
| 4 | 11 s | 5 | 1.53 | 25 / 25 / 25 / 25 | 165 / 585 / 1000 | 6 | 0 |

#### 4-4 `two-way-street`: Two-Way Street / Đường Hai Chiều

17×11, 300 s. Two lanes with cars from both ends, one after the other. Teaches: two signs to watch, and carrying more on each trip.

```text
########HH#######
#CnvfjhC::CUUUMC#
#C......::.....G#
#b.1....::...2.G#
#k...B..::..C..X#
#u...B..::..C..O#
#c...C..::..C..K#
#p.3....::...4.D#
#s......::.....T#
#ClCCCCC::CWCPCC#
########HH#######
```

- Crates: `n` soup-bones, `v` rice-noodles, `f` beef, `j` herbs, `h` chicken, `b` bread, `k` pork, `u` cucumber, `c` carrot, `p` rice-paper, `s` shrimp, `l` lettuce.
- Menu, in this order: `pho-bo`, `pho-chicken-herbs`, `banh-mi`, `rolls-shrimp-lettuce`.
- Extra stations: 3 players `B` at (5, 6); 4 players also `U` at (12, 4).

```ts
environment: [{
  id: "cars",
  lanes: [
    { axis: "y", at: 8, direction: 1, everySeconds: 10, offsetSeconds: 6, vehicle: "van" },
    { axis: "y", at: 9, direction: -1, everySeconds: 10, offsetSeconds: 11, vehicle: "scooter" },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 49.5 s | 2 | 2.24 | 25 / 25 / 25 / 25 | 60 / 145 / 250 | 3 | 2 |
| 2 | 21 s | 3 | 1.55 | 25 / 25 / 25 / 25 | 130 / 325 / 550 | 3 | 3 |
| 3 | 14.5 s | 4 | 1.43 | 25 / 25 / 25 / 25 | 185 / 470 / 835 | 4 | 3 |
| 4 | 10.5 s | 5 | 1.3 | 25 / 25 / 25 / 25 | 200 / 685 / 1150 | 5 | 4 |

#### 4-5 `rush-hour`: Rush Hour / Giờ Tan Tầm

17×11, 300 s. Two lanes, a stream of people over the crossing and another along the pavement. The chapter's hardest stage: everything at once, five dishes with four ingredients.

```text
########H########
#CbkuCBB.BBCceoC#
#l.............r#
#C.1.CC...CC.2.p#
#X.3.........4.v#
H:::::::::::::::H
H:::::::::::::::H
H...............H
#T.............G#
#CUUFFCP.COCKDGC#
########H########
```

- Crates: `b` bread, `k` pork, `u` cucumber, `c` carrot, `e` egg, `o` onion, `l` lettuce, `r` rice, `p` rice-paper, `v` rice-noodles.
- Menu, in this order: `banh-mi`, `banh-mi-pork-egg`, `rice-pork-egg`, `fried-rice`, `rolls-pork-noodles`.
- Extra stations: 3 players `U` at (6, 9); 4 players also `B` at (5, 3).

```ts
environment: [
{
  id: "walkers",
  routes: [
    { path: [{ x: 8, y: 0 }, { x: 8, y: 10 }], speed: 1.4, everySeconds: 12, offsetSeconds: 9, looks: ["shopper", "porter", "tourist"] },
    { path: [{ x: 0, y: 7 }, { x: 16, y: 7 }], speed: 1.4, everySeconds: 6, offsetSeconds: 5.3, looks: ["porter", "tourist", "shopper"] },
  ],
},
{
  id: "cars",
  lanes: [
    { axis: "x", at: 5, direction: 1, everySeconds: 12, offsetSeconds: 6, vehicle: "van" },
    { axis: "x", at: 6, direction: -1, everySeconds: 12, offsetSeconds: 9, vehicle: "scooter" },
  ],
},
]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 49.5 s | 2 | 2.28 | 20 / 20 / 20 / 20 / 20 | 65 / 115 / 185 | 3 | 0 |
| 2 | 24.5 s | 3 | 1.59 | 20 / 20 / 20 / 20 / 20 | 90 / 225 / 425 | 4 | 0 |
| 3 | 14 s | 4 | 1.4 | 20 / 20 / 20 / 20 / 20 | 165 / 405 / 705 | 5 | 0 |
| 4 | 10 s | 5 | 1.26 | 20 / 20 / 20 / 20 / 20 | 215 / 540 / 960 | 6 | 0 |

### Chapter 5

#### 5-1 `first-flight`: First Flight / Chuyến Bay Đầu

16×10, 270 s. Left: crates and boards. Right: stoves, plates and serving. Teaches: wait for the plank, or throw.

```text
~~~~~~~~~~~~~~~~
~Cneg#~~~#UUMC#~
~h...C~~~C....W~
~s.1..+++..2..P~
~p...C~~~C....O~
~l...C~~~C....K~
~u.3.B~~~C..4.D~
~C...B~~~#....T~
~#CCC#~~~#CXCC#~
~~~~~~~~~~~~~~~~
```

- Crates: `n` soup-bones, `e` egg, `g` wheat-noodles, `h` chicken, `s` shrimp, `p` rice-paper, `l` lettuce, `u` cucumber.
- Menu, in this order: `ramen-egg`, `ramen-chicken`, `ramen-shrimp`, `rolls-veggie`.
- Extra stations: 3 players `U` at (10, 8); 4 players also `B` at (5, 5).

```ts
environment: [{
  id: "turning-planks",
  restSeconds: 8,
  planks: [
    { pivot: { x: 6, y: 3 }, length: 3, directions: ["E", "S"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 53.5 s | 2 | 3.64 | 25 / 25 / 25 / 25 | 45 / 110 / 210 | 3 | 2 |
| 2 | 29.5 s | 3 | 2.79 | 25 / 25 / 25 / 25 | 90 / 225 / 425 | 3 | 3 |
| 3 | 19 s | 4 | 2.59 | 25 / 25 / 25 / 25 | 145 / 365 / 625 | 4 | 3 |
| 4 | 14.5 s | 5 | 2.49 | 25 / 25 / 25 / 25 | 200 / 505 / 825 | 5 | 4 |

#### 5-2 `two-planks`: Two Planks / Hai Tấm Ván

17×11, 270 s. The top plank joins the balloons while the bottom one points away, and the other way round. Teaches: go to the plank that comes next.

```text
~~~~~~~~~~~~~~~~~
~Crkc#~~~#UUUFC#~
~h....+++......F~
~t.1.C~~~C..2..G~
~y...C~~~C.....X~
~e...B~~~C.CC..O~
~u...B~~~C.CC..P~
~C.3.C~~~C..4..K~
~C....+++......D~
~#CCC#~~~#CCCTC#~
~~~~~~~~~~~~~~~~~
```

- Crates: `r` rice, `k` pork, `c` carrot, `h` chicken, `t` potato, `y` curry-block, `e` egg, `u` cucumber.
- Menu, in this order: `curry-chicken`, `curry-potato`, `rice-pork-cucumber`, `fried-rice-carrot`.
- Extra stations: 3 players `U` at (11, 5); 4 players also `B` at (5, 7).

```ts
environment: [{
  id: "turning-planks",
  restSeconds: 7,
  planks: [
    { pivot: { x: 6, y: 2 }, length: 3, directions: ["E", "S"] },
    { pivot: { x: 8, y: 8 }, length: 3, directions: ["N", "W"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 53.5 s | 2 | 3.2 | 25 / 25 / 25 / 25 | 45 / 90 / 180 | 3 | 0 |
| 2 | 26.5 s | 3 | 2.44 | 25 / 25 / 25 / 25 | 85 / 210 / 400 | 4 | 0 |
| 3 | 18.75 s | 4 | 2.23 | 25 / 25 / 25 / 25 | 145 / 355 / 610 | 5 | 0 |
| 4 | 14.25 s | 5 | 2.12 | 25 / 25 / 25 / 25 | 190 / 475 / 800 | 6 | 0 |

#### 5-3 `three-baskets`: Three Baskets / Ba Chiếc Giỏ

17×11, 300 s. Left: crates and boards. Top right: soup, stoves and grills. Bottom: plates, washing and serving. The left plank points to the top right, then to the bottom. Teaches: plan a round trip.

```text
~~~~~~~~~~~~~~~~~
~Cfhj#~~~#UUnvM#~
~p...B~~~C.....X~
~l.1.B~~~C.2...G~
~C....+++......G~
~CksC#+~~~~~~+~~~
~~~~~~+~~~~~~+~~~
~~~K....3.4....O~
~~~D...........T~
~~~#CCWCCCCPCCC#~
~~~~~~~~~~~~~~~~~
```

- Crates: `n` soup-bones, `v` rice-noodles, `f` beef, `h` chicken, `j` herbs, `p` rice-paper, `k` pork, `s` shrimp, `l` lettuce.
- Menu, in this order: `pho-bo`, `pho-chicken`, `rolls-shrimp-lettuce`, `rolls-pork`.
- Extra stations: 3 players `U` at (9, 2); 4 players also `B` at (4, 5).

```ts
environment: [{
  id: "turning-planks",
  restSeconds: 6,
  planks: [
    { pivot: { x: 6, y: 4 }, length: 3, directions: ["E", "S"] },
    { pivot: { x: 13, y: 5 }, length: 2, directions: ["E", "S"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 74.5 s | 2 | 3.93 | 25 / 25 / 25 / 25 | 50 / 95 / 155 | 3 | 2 |
| 2 | 33 s | 3 | 2.98 | 25 / 25 / 25 / 25 | 75 / 190 / 340 | 3 | 3 |
| 3 | 18.5 s | 4 | 2.76 | 25 / 25 / 25 / 25 | 115 / 280 / 525 | 4 | 3 |
| 4 | 14 s | 5 | 2.64 | 25 / 25 / 25 / 25 | 165 / 405 / 730 | 5 | 4 |

#### 5-4 `paper-windmill`: Paper Windmill / Chong Chóng

15×11, 330 s. Left: crates and boards. Middle: only stoves and the grill. Right: plates and serving. The planks change every 5 s. Teaches: read the pattern of a whole mill.

```text
~~~~~~~~~~~~~~~
~#rt~~UUC~~CC#~
~y..~~...~~..P~
~h..++.2.++..C~
~c..~~...~~..O~
~B.1~~...~~4.C~
~B..~~.3.~~..K~
~e..++...++..D~
~C..~~...~~..T~
~#ku~~FGX~~CC#~
~~~~~~~~~~~~~~~
```

- Crates: `r` rice, `t` potato, `y` curry-block, `h` chicken, `c` carrot, `e` egg, `k` pork, `u` cucumber.
- Menu, in this order: `curry-chicken`, `curry-rice`, `curry-veggie`, `rice-pork-egg`.
- Extra stations: 3 players `U` at (8, 1); 4 players also `B` at (1, 8).

```ts
environment: [{
  id: "turning-planks",
  restSeconds: 5,
  planks: [
    { pivot: { x: 5, y: 3 }, length: 2, directions: ["W", "S"] },
    { pivot: { x: 5, y: 7 }, length: 2, directions: ["N", "W"] },
    { pivot: { x: 9, y: 3 }, length: 2, directions: ["S", "E"] },
    { pivot: { x: 9, y: 7 }, length: 2, directions: ["E", "N"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 80 s | 2 | 3.44 | 25 / 25 / 25 / 25 | 60 / 110 / 180 | 3 | 0 |
| 2 | 32.5 s | 3 | 2.6 | 25 / 25 / 25 / 25 | 90 / 225 / 385 | 4 | 0 |
| 3 | 18.25 s | 4 | 2.38 | 25 / 25 / 25 / 25 | 135 / 335 / 565 | 5 | 0 |
| 4 | 13.75 s | 5 | 2.24 | 25 / 25 / 25 / 25 | 180 / 445 / 775 | 6 | 0 |

#### 5-5 `above-the-clouds`: Above the Clouds / Trên Tầng Mây

17×11, 330 s. Top: crates and boards. Bottom left: stoves. Bottom right: plates and serving. Three planks, one on each side of the triangle. The chapter's hardest stage.

```text
~~~~~~~~~~~~~~~~~
~~~#hesCBBfjl#~~~
~~~p.........v~~~
~~~C...1.4...C~~~
~~~~~~+~~~+~~~~~~
~~~~~~+~~~+~~~~~~
~#UUU#+~~~+#PWC#~
~M...2.~~~.3...O~
~M.....+++.....K~
~#ngXC#~~~#CDTC#~
~~~~~~~~~~~~~~~~~
```

- Crates: `n` soup-bones, `e` egg, `g` wheat-noodles, `v` rice-noodles, `h` chicken, `s` shrimp, `f` beef, `j` herbs, `l` lettuce, `p` rice-paper.
- Menu, in this order: `ramen`, `ramen-shrimp-egg`, `pho-bo`, `pho-chicken-herbs`, `rolls-shrimp-lettuce`.
- Extra stations: 3 players `U` at (5, 9); 4 players also `B` at (7, 1).

```ts
environment: [{
  id: "turning-planks",
  restSeconds: 5,
  planks: [
    { pivot: { x: 6, y: 4 }, length: 3, directions: ["S", "E"] },
    { pivot: { x: 10, y: 4 }, length: 3, directions: ["E", "S"] },
    { pivot: { x: 7, y: 8 }, length: 3, directions: ["E", "N"] },
  ],
}]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 54.5 s | 2 | 3.27 | 20 / 20 / 20 / 20 / 20 | 55 / 105 / 170 | 3 | 2 |
| 2 | 29.5 s | 3 | 2.45 | 20 / 20 / 20 / 20 / 20 | 85 / 205 / 335 | 3 | 3 |
| 3 | 18 s | 4 | 2.21 | 19 / 28 / 17 / 22 / 14 | 125 / 310 / 540 | 4 | 3 |
| 4 | 13.5 s | 5 | 2.05 | 19 / 28 / 18 / 21 / 14 | 165 / 415 / 735 | 5 | 4 |

### Chapter 6

#### 6-1 `warm-ground`: Warm Ground / Đất Ấm

15×10, 270 s. An open kitchen with the extinguisher in the middle and wide ways everywhere. Teaches: the rumble, the shadows, and putting out a floor fire.

```text
###############
#CrkbCGGCBBulC#
#.............#
#.1..CCXCC..2.#
#.............#
#~~.........~~#
#.3.........4.#
#.............#
#CUUCPCOCDKTFe#
###############
```

- Crates: `r` rice, `k` pork, `b` bread, `u` cucumber, `l` lettuce, `e` egg.
- Menu, in this order: `rice-pork-cucumber`, `banh-mi-pork-cucumber`, `banh-mi-pork-lettuce`, `rice-pork-egg`.
- Extra stations: 3 players `G` at (8, 1); 4 players also `U` at (4, 8).

```ts
environment: [{ id: "eruption", firstSeconds: 30, everySeconds: 50, embers: [2, 2, 3, 4] }]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 53.5 s | 2 | 3 | 25 / 25 / 25 / 25 | 55 / 135 / 240 | 3 | 0 |
| 2 | 26.5 s | 3 | 2.16 | 24 / 22 / 22 / 32 | 110 / 275 / 490 | 4 | 0 |
| 3 | 16.25 s | 4 | 1.98 | 22 / 19 / 19 / 40 | 185 / 460 / 760 | 5 | 0 |
| 4 | 12.75 s | 5 | 1.9 | 18 / 15 / 16 / 51 | 225 / 615 / 1000 | 6 | 0 |

#### 6-2 `ash-rain`: Ash Rain / Mưa Tro

15×11, 270 s. A ring round a lava pool: a fire on one side sends you round the other. Teaches: choose between putting out and walking round.

```text
###############
#CngeUUhCMMCXC#
#.............#
#.1.........2.#
#s..CC~~~CC..C#
#p..BC~~~CB..C#
#l..CC~~~CC..T#
#.3.........4.#
#.............#
#CCPCWCOCCDKCC#
###############
```

- Crates: `n` soup-bones, `g` wheat-noodles, `e` egg, `h` chicken, `s` shrimp, `p` rice-paper, `l` lettuce.
- Menu, in this order: `ramen-chicken`, `ramen-shrimp`, `rolls-shrimp-lettuce`, `ramen`.
- Extra stations: 3 players `U` at (8, 1); 4 players also `B` at (4, 4).

```ts
environment: [{ id: "eruption", firstSeconds: 26, everySeconds: 47, embers: [2, 3, 4, 5] }]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 67 s | 2 | 3.71 | 27 / 18 / 36 / 19 | 45 / 90 / 150 | 3 | 2 |
| 2 | 29.5 s | 3 | 2.61 | 27 / 18 / 36 / 19 | 80 / 205 / 370 | 3 | 3 |
| 3 | 15.75 s | 4 | 2.32 | 27 / 18 / 36 / 19 | 130 / 320 / 585 | 4 | 3 |
| 4 | 12.25 s | 5 | 2.18 | 29 / 17 / 34 / 20 | 175 / 440 / 805 | 5 | 4 |

#### 6-3 `hot-stones`: Hot Stones / Đá Nóng

17×11, 300 s. Two pools make three ways between the crates and the stoves. Teaches: keep the ways you need free, and let the others burn.

```text
#################
#CnvfjhCBBCpslkC#
#...............#
#.1...........2.#
#..~~..CXC..~~..#
#..~~.......~~..#
#..~~..CCC..~~..#
#.3...........4.#
#...............#
#CUUUMCGCWPCOKDT#
#################
```

- Crates: `n` soup-bones, `v` rice-noodles, `f` beef, `j` herbs, `h` chicken, `p` rice-paper, `s` shrimp, `l` lettuce, `k` pork.
- Menu, in this order: `pho-bo`, `pho-chicken-herbs`, `spring-rolls`, `rolls-pork-noodles`.
- Extra stations: 3 players `U` at (6, 9); 4 players also `B` at (7, 6).

```ts
environment: [{ id: "eruption", firstSeconds: 24, everySeconds: 44, embers: [3, 4, 5, 6] }]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 59.5 s | 2 | 3.06 | 25 / 25 / 25 / 25 | 60 / 110 / 210 | 3 | 2 |
| 2 | 27 s | 3 | 2.12 | 25 / 25 / 25 / 25 | 105 / 260 / 465 | 3 | 3 |
| 3 | 15.25 s | 4 | 1.78 | 25 / 25 / 25 / 25 | 180 / 445 / 770 | 4 | 3 |
| 4 | 11.75 s | 5 | 1.66 | 25 / 25 / 25 / 25 | 250 / 630 / 1075 | 5 | 4 |

#### 6-4 `lava-river`: Lava River / Sông Dung Nham

17×11, 300 s. Crates and boards left, stoves and serving right, two stone bridges between them, each two tiles wide. Teaches: guard the bridges, or throw over the lava.

```text
#################
#CrkeuC~~CUUUFCC#
#p.....~~......G#
#l.1.........2.G#
#v.............C#
#y...B.~~.C....X#
#h...B.~~.C....O#
#t..3.......4..C#
#C.............C#
#CCCCTC~~CPCCKDC#
#################
```

- Crates: `r` rice, `k` pork, `e` egg, `u` cucumber, `p` rice-paper, `l` lettuce, `v` rice-noodles, `y` curry-block, `h` chicken, `t` potato.
- Menu, in this order: `curry-rice`, `curry-potato`, `rice-pork-egg`, `rolls-pork-noodles`.
- Extra stations: 3 players `F` at (14, 1); 4 players also `U` at (10, 5).

```ts
environment: [{ id: "eruption", firstSeconds: 22, everySeconds: 41, embers: [3, 5, 6, 7] }]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 59.5 s | 2 | 2.94 | 25 / 25 / 25 / 25 | 60 / 110 / 175 | 3 | 0 |
| 2 | 27 s | 3 | 2.06 | 25 / 25 / 25 / 25 | 90 / 220 / 380 | 4 | 0 |
| 3 | 14.75 s | 4 | 1.81 | 25 / 25 / 25 / 25 | 145 / 365 / 635 | 5 | 0 |
| 4 | 11.25 s | 5 | 1.55 | 25 / 25 / 25 / 25 | 220 / 550 / 970 | 6 | 0 |

#### 6-5 `crater-kitchen`: Crater Kitchen / Bếp Miệng Núi Lửa

17×11, 330 s. A ring round the crater with a path across it. Five dishes with four ingredients and the shortest breaks. The hardest stage of the game.

```text
#################
#CbkelCBBCrucoCC#
#...............#
#.1...~~~~~...2.#
#y..~~.....~~..G#
#h.....CXC.....G#
#t..~~.....~~..C#
#.3...~~~~~...4.#
#...............#
#CUUFFCPCOCKDTCC#
#################
```

- Crates: `b` bread, `k` pork, `e` egg, `l` lettuce, `r` rice, `u` cucumber, `c` carrot, `o` onion, `y` curry-block, `h` chicken, `t` potato.
- Menu, in this order: `banh-mi-pork-egg`, `rice-pork-egg`, `fried-rice`, `curry-rice`, `banh-mi`.
- Extra stations: 3 players `U` at (6, 9); 4 players also `G` at (15, 6).

```ts
environment: [{ id: "eruption", firstSeconds: 20, everySeconds: 38, embers: [4, 6, 7, 8] }]
```

| Players | Order every | Orders at once | Deadline × | Weights, in menu order | Stars | Plates | Bowls |
|---|---|---|---|---|---|---|---|
| 1 | 47 s | 2 | 2.37 | 20 / 20 / 20 / 20 / 20 | 65 / 120 / 185 | 3 | 0 |
| 2 | 25 s | 3 | 1.65 | 20 / 20 / 20 / 20 / 20 | 110 / 275 / 455 | 4 | 0 |
| 3 | 14.25 s | 4 | 1.4 | 20 / 20 / 20 / 20 / 20 | 160 / 405 / 710 | 5 | 0 |
| 4 | 10.75 s | 5 | 1.33 | 20 / 20 / 20 / 20 / 20 | 220 / 550 / 975 | 6 | 0 |

(changed in the build: profile "1" keeps the five weights of 20, but has deadline × 3.4 and the stars 65 / 120 / 220. The multiplier is the named exception of B8.)

## B8. Balance

The model (`packages/game-core/scripts/balance/model.ts`) learns these costs. They are assumptions, listed in `MODEL` and in the report like the others.

| Mechanic | Cost |
|---|---|
| Walkers | 2 % of every chef's time in the match. |
| Crossing a road | Per lane 0.3 s to look, plus `1.2² / (2 · everySeconds)` of waiting. |
| Knock-outs | 1 in 10 passes hits somebody and costs 5 s (2 s out and the way back). |
| Crossing a plank | For each way between two baskets: the sum over its closed times `g² / (2 · cycle)`, with `cycle = directions · (rest + turn)`. |
| Eruption | `4 + 1.2 · embers` seconds of one chef's time each. |

The first and third are losses per match: divide them, and the eruptions, by the scheduled orders and add them to the work of an order (`labourSeconds`). `FIRST_STAR` for the three themes: share 0.4 and 35 s, as in Chapter 3.

Two rules of `chapter.test.ts` change **for chapters 4 to 6 only**, because an order's work grows much more inside these chapters than in the old ones:

- Inside a chapter, not the deadline in seconds but the **deadline per second of work** falls from stage to stage. (Alone, the work of an order grows from 27 to 48 s in Chapter 4 and from 32 to 57 s in Chapter 5. With a deadline that shrinks in seconds, the first stage would be far too generous or orders would run out in the last.)
- The last stage's deadline per second of work need not be shorter than that of the chapter before. It must be at most 1.2 times that of 3-7. (In the last stages the starting deadlines are at most 8 % above the shortest at which the model's average team loses no order, and in 5-5 only 2 %. So they cannot get much shorter.)

(changed in the build: one named exception to these two rules, 6-5 `crater-kitchen` for one player only, with a deadline × of 3.4 at most. The model does not count the time that fires keep a lone chef off the stations; see the Chapter 6 note in `docs/balance.md`.)

All other rules stay: work and load rise inside a chapter, and for 3 and 4 players orders come faster; each chapter starts harder than the chapter before started, with a step back, and its end has a higher load; no order runs out for the average team; a slow team wins every stage.

A weak place to look at first: alone, the model's average player finishes only 3 dishes in most stages from 4-5 on, so 1 and 2 stars lie close together there.

## B9. Changes to the rulings

1. **A walker never waits.** The ruling said two things that exclude each other: a walker's place depends only on the tick, and a walker waits when it cannot push a chef aside. We kept the first, because the client must predict it. When there is no room, the walker squeezes past and the chef holds their place (B2).
2. **Walkers do not push a chef onto a road,** so nobody is run over without their own fault. (changed in the build: narrowed to a chef who walks or stands. A dashing chef can glance off a station's corner onto the road without steering there, by the movement rule of contracts §3.4, and a walker's push that presses a dashing chef into a corner can do the same on the next step: 0 to 4 of about 150 road crossings a match.)
3. **The food in a plate or pot under an ember burns;** the plate or pot stays. That is what a station fire does today.
4. **An ember also spares the free tiles beside the extinguisher's counter on all sides,** not only in front: the counter often stands in the middle.
5. **Times:** 5-4, 5-5 and 6-5 last 5:30, longer than any stage of today, because each dish takes longer there.
6. **The client does not predict a knock-out,** only the cars. Until the server's word arrives (about one round trip) the car seems to pass through the own chef.
7. **Balance:** two rules of the balance test are looser for the new chapters (B8).

## B10. Tasks

Every task: test first; `pnpm exec prettier --check` and `pnpm exec eslint` on the changed files; `pnpm typecheck` clean; commit only the named paths. Run single test files, not the whole suite: the PC has little free memory. No task adds a dependency. "Owns" lists the only paths a task may change; `X.test.ts` next to an owned file belongs to it too.

**Order and what may run at the same time**

| Wave | Tasks | Needs |
|---|---|---|
| 1 | 12.1 alone | |
| 2 | 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8 | 12.1 |
| 3 | 12.9, 12.10, 12.11 | 12.6 |
| 3 | 12.12 | 12.2, 12.3, 12.4 |
| 3 | 12.13 | 12.2, 12.3, 12.4, 12.5 |
| 3 | 12.14 | 12.5 |
| 4 | 12.15 | 12.6, 12.7, 12.8, 12.12 |
| 5 | 12.16 alone | 12.2 to 12.15 |
| 6 | 12.17 | 12.16 |
| 7 | 12.18 alone | everything |

Tasks of one wave own different paths. Run at most three or four at once. Start with 12.2, 12.4, 12.5 and 12.6: the rest waits for them.

- [x] **12.1 Contract, schema and seams** (hard)
  - Owns: everything in `packages/shared/src/protocol`; in game-content `schema.ts`, `stations.ts`, `tuning.ts`, `vehicles.ts` (new), `modelKeys.ts`, `index.ts`, `test-support/grid.ts`, `levels/upcoming.ts` (new); in game-core `environment/types.ts`, `mechanics.ts`, `snaps.ts`, `index.ts` and one new stub file per mechanic (`walkers.ts`, `cars.ts`, `turningPlanks.ts`, `eruption.ts`), `level/load.ts`, `level/types.ts`, `match/types.ts`, `match/tick.ts`, `match/create.ts`, `snapshot/*`; and, only so that all packages compile, the lists that name every theme, tile, mechanic or event: renderer `keys.ts`, `blockout.ts`, `style/palette.ts`, `scene/lighting.ts`, `environments/fixtures.ts`, `environments/ascii-layout.ts`, `builtins.ts`, `stations/tiles.ts`, web `ui/theme.ts`, `ui/Backdrop.tsx`, `scene/blockout.ts`, `audio/events.ts`, `scene/effectsForEvents.ts`, `pictures/settings.ts`, and `scripts/balance/model.ts` (`FIRST_STAR` only).
  - Build: all shapes of B1. The loader reads the three new tiles (gate solid; road walkable; plank solid except in the first direction), works out each plank's joining directions, and reports `+` without `turning-planks`, `:` without `cars`, and `H` without either `walkers` or `cars`, as it does for `=`. The tick order of B1 with the calls in place; `hitByCars` and the four mechanics are stubs that do nothing and are typed fully. `envSnaps` uses `toSnap`. In the renderer and the web app the new themes look like the test kitchen (pictures: like the floating restaurant) until later tasks. New events make no sound and no effect yet. `upcoming.ts` exports `UPCOMING_LEVELS: readonly LevelDef[] = []` and `UPCOMING_CHAPTERS: readonly ChapterDef[] = []`; both leave the package through `index.ts`. `CHAPTERS` and `ALL_LEVELS` do not change.
  - Tests: every new shape accepted and each wrong field refused (diagonal route, speed 0, directions that jump half a turn, `everySeconds` 35 for an eruption, four ember numbers); a gangplank snapshot is unchanged; a small fixture level per mechanic loads with the right solid tiles; a joining and a non-joining direction; a full snapshot with embers and fires through the zod schema and back; the state digest of an old stage over 2,000 ticks is the same as before the change.
  - Check: `pnpm typecheck` for all packages; all test files of shared and game-content; `environment`, `level`, `match` and `snapshot` tests of game-core; renderer `keys`, `audit` tests; web tests of `game` and `ui`.

- [x] **12.2 Walkers, cars and the knock-out** (hard)
  - Owns: game-core `environment/walkers.ts`, `environment/cars.ts`, `match/knockout.ts` (new) (changed in the build: there is no such file; the knock-out is a private function of `environment/cars.ts`, and the shared road test is `isOnRoad` in `items/floor.ts`), `match/tick.ts`, `match/players.ts`, `items/floor.ts`, `interaction/throw.ts`, `physics/push.ts`, `testing/street.ts` (new fixture level).
  - Build: B2 and B3 completely, with the exported functions `walkersAt`, `carsAt`, `carWarnings`.
  - Tests: positions at the start, on a corner and at the end; the push from the front, the side and behind; the other side is taken when the first is blocked, and when it is road; a one-tile lane: the chef holds and the walker gets past within 1.5 s; no push ever puts a chef into a solid tile (10,000 random cases); nobody gets through a walker by walking or dashing; warnings start 120 ticks before the car; a hit on each side of the box and a miss just outside; the item of a chef in the middle of a two-lane road falls beside it; a pot is never lost; back after exactly 120 ticks at the own spawn; inputs while out are acknowledged and do nothing; a disconnected chef is hit once; an item on the road and a throw over a car are untouched; a chef who is out catches nothing. Fuzz: 8,000 ticks with four random chefs on the fixture level, all invariants hold.
  - Check: these files, `match/world.test.ts`, `match/determinism` tests, `fuzz-real.test.ts`.

- [x] **12.3 Turning planks** (medium)
  - Owns: game-core `environment/turningPlanks.ts`, `environment/settle.ts`, `testing/balloons.ts` (new fixture level).
  - Build: B4 completely, with `planksAt`.
  - Tests: the directions over three full cycles; walkable tiles in each phase, with `isWalkableAt` equal to the server's tiles on every tick of 60 s; before play begins the first direction rests; a chef on each of the three tiles when it turns; an ingredient on the plank is destroyed, a pot comes back at its home after 3 s; a throw onto the plank resting and turning; two planks that change in the same tick; `predictEnvStep` moves the chef on the same tick to the same place as the server.
  - Check: `environment` tests, including the gangplank's.

- [x] **12.4 Eruptions and floor fire** (hard)
  - Owns: game-core `environment/eruption.ts`, `processing/*`, `interaction/targeting.ts`, `interaction/prep.ts`, `interaction/view.ts`, `interaction/prompt.ts`, `interaction/types.ts`, `testing/volcano.ts` (new fixture level).
  - Build: B5 completely.
  - Tests: the phases on the right ticks; the same seed gives the same tiles and another seed others; 2,000 eruptions never choose a spawn, a tile beside the extinguisher or a burning tile; an ember on a chef, a loose ingredient, bread with fillings, a plate of food, a pot with food, a dirty stack and the extinguisher; no walking, dropping or picking up on a burning tile; a throw onto it is lost; it lights a neighbour counter after 600 ticks; two chefs spraying one tile take 90 ticks; a stopped spray keeps its count; it goes out alone after 1,800 ticks and the item can be picked up; station before tile in the aim; the last eruption is left out near the end of the match; the prompt offers spraying a tile and never offers E on a burning tile.
  - Check: these files, the fire and prompt tests of today, `fuzz-real.test.ts`.

- [x] **12.5 The 15 layouts** (medium)
  - Owns: game-content: 15 new level files in `levels/`, `levels/upcoming.ts`, `levels/chapter4.test.ts`, `chapter5.test.ts`, `chapter6.test.ts` (new), `levels.test.ts`, `levels/spawnAccess.test.ts`, `recipeReachability.test.ts`, `test-support/levelChecks.ts` (new).
  - Build: the levels of B7 exactly, each in its own file named after its id and written like `dinner-rush.ts`; the three chapters in `UPCOMING_CHAPTERS` and the levels in `UPCOMING_LEVELS`. The existing checks run over the old and the upcoming levels. The new checks of B7 are functions in `levelChecks.ts`.
  - Tests: each new check also has a test in which it fails on a broken copy of a level. The test "gives no other level an = tile or an environment mechanic" becomes: the levels of chapters 1 to 3 have only the mechanics they have today.
  - Check: the named test files.

- [x] **12.6 Renderer groundwork** (medium)
  - Owns: renderer `keys.ts`, `types.ts`, `builtins.ts`, `style/*`, `stations/tiles.ts`, `scene/*`, `environments/level-builder.ts`, `environments/fixtures.ts`, `environments/ascii-layout.ts`, `environments/index.ts`, `environments/facing.ts`, `environments/water-plane.ts`, `environments/floating-restaurant/*`, `audit/*`, `gallery/*`, `index.ts`, and three new folders `environments/busy-street`, `environments/sky-balloons`, `environments/volcano-rim` with placeholders.
  - Build: the API, model keys and budgets of B6. The special cases "is it the floating restaurant" become properties of a theme (`surroundings: "ground" | "water" | "sky" | "lava"`, wall heights, floor kind), so that each new theme only fills in its own folder: `palette.ts`, `lighting.ts`, `floor.ts`, `env.ts`, `register.ts`, `movers.ts`. The five `LevelView` methods work with plain block models in the placeholder files. A gallery view per theme moves the things on a timer.
  - Tests: each setter shows, moves and hides the right number of things and allocates nothing after the first call; `dispose` releases everything; the old three kitchens give the same static statistics as before; key, budget and coverage audits include the new keys.
  - Check: all renderer tests (they are fast), and `pnpm exec vitest run --project @kc/web apps/web/pictures` (old pictures unchanged).

- [x] **12.7 Sounds** (medium)
  - Owns: `apps/web/src/audio/**`.
  - Build: the sounds of B6 in new files `synth/street.ts`, `synth/sky.ts`, `synth/volcano.ts`, their levels, and the event map. All made from oscillators and noise like the others; the horn is two short notes, friendly and not loud; the walker's step is quieter than a chef's (level 0.12).
  - Tests: as for every present sound (peak within its level, ends, cleans up), the event map, the sound board lists them.
  - Check: audio tests.

- [x] **12.8 Texts and menu screens** (medium)
  - Owns: `apps/web/src/i18n/*`, `screens/howto/*`, `screens/lobby/*`, `screens/profile/*`, `screens/menu/*`, `campaign/*`, `ui/theme.ts`.
  - Build: all texts of B6 and the stage names and blurbs of B7, in both languages. How to play shows the four tips after `plank`. The picker with six chapter tabs, at 1280 × 720, 1920 × 1080 and 640 × 360, in both languages: no cut names; when they do not fit in one row, two rows of three. The mini map draws roads, gates and planks. `campaign/testing/fullCampaign.ts` (made-up stage ids) gets the three new chapters with five stages each, and the tests that use it count 90 stars. Tests that count the real campaign (3 chapters, 45 stars) stay as they are until 12.16.
  - Tests: catalogue and length tests; the picker with six chapters, 4-1 locked with "Win 3-7 first"; the mini map of an upcoming level of each new chapter (pass the level in, do not look it up).
  - Check: the tests of these folders.

- [x] **12.9 Look: Busy Street** (hard)
  - Owns: renderer `environments/busy-street/**`, `gallery/views/busy-street.view.ts`.
  - Build: the theme of B6: three walkers with a walk driven by `walked`, van, scooter with sidecar, car sign, road, crossing bars, gate, house fronts, light.
  - Tests: budgets; the environment leaves the play field free (`expectEnvRespectsGrid`); a walker's feet move with `walked` and stand still when it does not change; wheels turn; nothing hides a chef from the game camera.
  - Check: renderer tests of the folder and the audits; screenshots of the gallery at Low and High, looked at by the builder.

- [x] **12.10 Look: Sky Balloons** (hard)
  - Owns: renderer `environments/sky-balloons/**`, `gallery/views/sky-balloons.view.ts`.
  - Build: the theme of B6. Baskets are found from the grid (connected floor with its stations), each gets a rim, ropes and a balloon outside the camera's view of the play field. The plank turns by its `angle`, its rails are open only when `joined`, the lamp blinks by `warning`.
  - Tests and check: as 12.9; the plank covers exactly its tiles at each quarter; clouds do not move at Low.

- [x] **12.11 Look: Volcano Rim** (hard)
  - Owns: renderer `environments/volcano-rim/**`, `gallery/views/volcano-rim.view.ts`.
  - Build: the theme of B6: lava shader, cone with glow, stones, embers with trail, growing shadow, scorched tile. Colours of fire, shadow and lava must stay apart for a colour-blind player: the shadow is a ring that fills, not only a colour.
  - Tests and check: as 12.9; lava is flat at Low with 2 triangles; ten embers and forty fires stay inside the frame budget.

- [x] **12.12 Prediction and match view in the client** (hard)
  - Owns: web `game/coreAdapter.ts`, `game/prediction.ts`, `game/runtime.ts`, `game/entityView.ts`, `game/interpolation.ts`, `game/debugHook.ts`, `game/testing/*`, and new `game/streetAgreement.test.ts`, `plankAgreement.test.ts`, `eruptionAgreement.test.ts`.
  - Build: B6 "Web", first four points. The debug hook's `env` keeps `gangplank` and gets `walkers` (list of x, y), `cars` (list), `planks` (list of joined), `floorFires` (keys) and `out` (own chef).
  - Tests, in the pattern of `gangplankAgreement.test.ts` on the fixture levels with 0, 100 and 250 ms of delay: standing before, walking into and dashing at a walker: no correction above 0.2 tiles; crossing a plank and being on it when it turns: the same tile as the server; an ember landing on the own chef; a floor fire that is put out frees the tile; a knock-out and the return: exactly two jumps, inputs keep being acknowledged; a rejoin while out and in the middle of an eruption; a remote chef does not slide from the road to the spawn. Bad extra data in a snapshot gives one warning and no crash.
  - Check: all tests in `apps/web/src/game`.

- [x] **12.13 Bots and the solo check** (hard)
  - Owns: game-core `src/testing/*` (but not the three fixture levels), `match/solo.content.test.ts`, `match/fuzz-real.test.ts`, `match/recipes.content.test.ts`, `environment/settle.content.test.ts`, `level/load.content.test.ts`.
  - Build: the checks run over `[...listLevels(), ...UPCOMING_LEVELS]`. The map for planning counts road and planks as walkable; road and plank tiles are never a place to stand and work. The walker of the driver: before it enters a road it waits until `carsAt` shows no car within reach of the whole crossing for the time it needs plus 0.5 s; before it enters a plank it waits until the plank rests in the right direction for the time it needs plus 0.3 s, and it plans over the plank that comes first; a walker that blocks it is waited out, then planned round; a burning tile is walked round, and when there is no other way, or the station it needs burns, it puts its item down, fetches the extinguisher, sprays, brings the extinguisher back to its counter and goes on. The bot does not read the future of the random numbers: only embers that are already in the state. The wait limit comes from a new function `longestWait(level)` in place of `retractedSeconds`.
  - Tests: every dish of every new stage inside its deadline, with at most 60 % of it used; whole matches with seeds 1 to 3 on each of the 30 stages: no order runs out and at least 1 star; no knock-out of the bot in any match; the limit for the push off a plank becomes 2.2 tiles; four random chefs for 8,000 ticks on 4-5, 5-5 and 6-5: knock-outs, lost items, embers on chefs and sprayed tiles all occur, and all invariants hold. If a stage cannot be won, report which and why; do not lower the bar.
  - Check: the named tests, one file at a time.

- [x] **12.14 Balance** (hard)
  - Owns: game-core `scripts/balance/**`, `scripts/balance.ts`, `docs/balance.md`, and the `profiles` in the 15 level files of 12.5.
  - Build: the costs and changed rules of B8. The model reads planks, lanes, routes and eruptions from the level. Then the numbers of all 15 stages for 1 to 4 players, the generated tables, and a short text for each new chapter. The tests run over `[...CHAPTERS, ...UPCOMING_CHAPTERS]` (levels by a small lookup over both lists).
  - Tests: each cost by hand on a small level; `chapter.test.ts` green for all six chapters; the numbers of the old 15 stages do not change.
  - Check: the balance tests; then 12.13's solo test once more. If 12.13 is still running, do that part after it.

- [x] **12.15 The match on screen** (hard)
  - Owns: web `scene/*`, `screens/hud/*`, `screens/game/*`, `game/audioBridge.ts`, `game/soundDeriver.ts`, `game/view/*`.
  - Build: one file `scene/environmentLooks.ts` that turns the core's functions into the renderer's poses each frame, `levelLayout.ts` with lanes and planks, everything else of B6 "Web". The shader warm-up includes the new materials, so that the first eruption or car does not stutter.
  - Tests: looks at chosen ticks for each mechanic; the banner and the message appear and go, also after a rejoin; no prompt while out; the sounds start once per car, turn and rumble; reduced motion.
  - Check: tests of these folders. Because the levels are not open yet, the tests pass a level in by hand.

- [x] **12.16 Opening the chapters** (medium)
  - Owns: game-content `chapters.ts`, `levels/index.ts`, `levels/upcoming.ts` (deleted), `index.ts` and every test there that counts; the imports of `UPCOMING_*` in game-core; renderer `audit/content-consistency.test.ts`; web `campaign/*`, `i18n/catalogue.test.ts`, the tests in `screens/lobby`, `screens/profile` and `screens/menu`, `ui/Backdrop.tsx`, `scene/GameCanvas.module.css`, `apps/web/pictures/*`, `src/assets/pictures/*`; server tests that count stages.
  - Build: the 15 levels in `ALL_LEVELS` and the three chapters in `CHAPTERS`, in campaign order. Then `pnpm pictures:build` for the three backdrops, with settings that suit each kitchen; look at the pictures.
  - Tests: the campaign has 3, 5, 7, 5, 5, 5 stages; 4-1 opens after 3-7 and not before; `campaign.complete.test.ts`; server `stages.test.ts` and `catalog.test.ts`; totals of 90.
  - Check: `pnpm typecheck`, all tests of game-content, server unit tests, web `campaign`, `screens/lobby`, `ui`, `pictures`.

- [x] **12.17 Server and end-to-end tests** (medium)
  - Owns: `tests/integration/*`, `tests/e2e/*`, `apps/server/src/**/*.test.ts`.
  - Build: no server code should be needed; if a test shows otherwise, report it. Integration: an account that has won 3-7 can start 4-1 and an account that has not cannot; a rejoin in 6-1 during an eruption gets embers and fires in its first snapshot. End to end: `levels-smoke.spec.ts` gets one stage of each new chapter with two players (4-3: a chef on the road is knocked out and back within 3 s on both screens; 5-1: both screens show the same resting direction and a chef crosses; 6-1: a floor fire shows on both screens and is sprayed out), and the medium-quality render check for the three themes.
  - Check: these specs alone. Browser windows of agents open only on the third Windows desktop: start `.orchestrator/orchestrator/desktop3.ps1` first and never call `bringToFront()`. Port 3000 belongs to another program.

- [ ] **12.18 Documents and gate** (medium)
  - Owns: `docs/**`, `README.md`.
  - Build: `game-design.md` (§4 fire, §9 stages and layouts, the new mechanics), `contracts.md` (§2 symbols, §3.11, §3.15 tick order, §5.9 and new rules, events), `network-protocol.md`, `id-registry.md`, `known-limitations.md`, `implementation-plan.md`, README numbers, the ticks in this file. Then the gate: the full gate script; a real-browser pass with one stage of each new chapter alone and with 2 and 4 players, one reload in each; frame times at Medium and High in 4-5, 5-5 and 6-5 against 3-7.
  - Check: the gate passes. The orchestrator pushes.

## B11. Risks and what could not be decided

- **Winning alone with the real mechanics** is not proven, only on still copies (see the start of Part B). (changed in the build: proven for a scripted chef, with the limits listed in `docs/known-limitations.md`.) The stages to watch are 5-3 and 5-5, where the still copies scored lowest: 110 to 127 points with 1 star at 50 and 55. If one fails: first a longer rest of the planks, then a shorter menu.
- **The bots of 12.13 are the largest single piece of work,** above all the fire-fighting. If it takes too long, split it: movement (road, planks, walkers) first, fire second.
- **How it feels** cannot be read from code: the push of the walkers, the size of a car's hit box, the number of embers. All of these are single numbers in `tuning.ts` or in a level.
- **The knock-out looks late on a slow connection** (change 6). If players complain, the client could freeze its own chef at the predicted hit; that needs a way back when the server disagrees.
- **Frame rate:** a sky, a crowd and ten flames are new load. The budgets hold in tests, but slow PCs must be measured in the gate.
- **Vietnamese texts** were not checked by the owner; they can change them at any time in `vi.ts`.
- **Memory of the build PC:** about 5 GB are free, so run few agents at once and no whole test suite before the gate.
