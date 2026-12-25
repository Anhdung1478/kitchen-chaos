# Kitchen Chaos — Game Design

An online 3D co-op cooking game for 1–4 players: made for friends, and playable alone. Everyone shares one kitchen, one order queue and one score. Orders keep arriving, food keeps cooking while you're away, and burnt pans catch fire. Teamwork and talking are the whole game.

Everything here is original: recipes, ingredients, chefs, kitchens, models, sounds and names. The genre's core loop (prep → cook → plate → serve → wash) is shared with games like Overcooked 2, but no code, assets or level layouts are taken from them.

All numbers below are starting values. They live in data files (`packages/game-content`) and will be tuned by playtesting and the headless balance test.

---

## 1. Core loop

1. An **order** appears: a dish, its ingredients and a timer.
2. Players take **raw ingredients** from crates.
3. They **prepare** them: chop on a board, then boil, fry, grill or steam.
4. They **assemble** the dish on a clean plate or bowl.
5. They **serve** it at the serving window before the order runs out.
6. Plates come back **dirty**, get **washed** at the sink, and stand on the **dish rack** beside it, ready to be used again.

A match lasts 4–5 minutes. Score enough points for 1, 2 or 3 stars.

All chefs have exactly the same abilities. There are no roles; the team decides who does what.

## 2. Controls

| Action | Default key | Notes |
|---|---|---|
| Move | WASD / arrow keys | 8 directions. The chef faces the way it moves. |
| Interact | E | Pick up, put down, take from a crate, combine, serve. With something in hand and nothing in front, it does nothing. |
| Prepare | Space (hold) | Chop at a board, wash at the sink, spray the extinguisher. |
| Dash | Shift | A short burst of speed with a cooldown. |
| Throw | Q | Throws a single ingredient forward. |
| Settings | Escape | Opens the settings overlay. **The online match keeps running.** |

All keys can be rebound in Settings, with up to two keys per action (moving uses WASD and the arrows by default). Bindings are saved per account. While a match is on, the game blocks browser defaults for these keys (scrolling with Space and the arrows, for example).

### Movement numbers
- Tile size is 1 world unit. A chef is a circle with radius 0.35.
- Walk speed is 4.2 units/s, reached with acceleration of 40 units/s².
- A dash lasts 0.15 s at 11 units/s, with a 0.6 s cooldown. A dash ends at walking speed (no long slide).
- Chefs collide with walls, stations, water and the gates of a street. Chefs push each other gently instead of blocking.

### Targeting
A chef interacts with the **tile in front of it**: the station closest to the facing direction, within 1.1 units and 60°. The target gets a highlight outline, and a small prompt above it shows what E and Space would do (for example "E: Take Pork", "Space: Chop").

## 3. Ingredients and states

Each ingredient has a **state** — `raw`, `chopped`, `cooked` or `burnt` — and, while it is being worked on, a **progress** value. "Cooking" is shown whenever an ingredient sits on heat and is getting closer to the next state. Each ingredient lists its allowed transitions in data:

| Ingredient | Crate gives | Transitions |
|---|---|---|
| Bread (baguette) | raw | raw →grill (7 s)→ cooked |
| Pork | raw | raw →chop (2 s)→ chopped →grill (10 s)→ cooked |
| Cucumber | raw | raw →chop (1.5 s)→ chopped |
| Carrot | raw | raw →chop (1.5 s)→ chopped →boil (8 s)→ cooked |
| Onion | raw | raw →chop (1.5 s)→ chopped |
| Rice | raw | raw →boil (12 s)→ cooked |
| Egg | raw | raw →fry (8 s)→ cooked (fried egg); raw →boil (9 s)→ cooked (boiled egg) |
| Soup bones | raw | raw →boil (14 s)→ cooked, shown as **Broth** |
| Rice noodles | raw | raw →boil (8 s)→ cooked |
| Beef | raw | raw →chop (2.5 s)→ chopped |
| Herbs | raw | raw →chop (1 s)→ chopped |
| Rice paper | raw | used as is |
| Shrimp | raw | raw →steam (10 s)→ cooked |
| Lettuce | raw | raw →chop (1.5 s)→ chopped |
| Wheat noodles | raw | raw →boil (10 s)→ cooked |
| Chicken | raw | raw →chop (2.5 s)→ chopped →boil (11 s)→ cooked |
| Potato | raw | raw →chop (2 s)→ chopped →boil (11 s)→ cooked |
| Curry block | raw | raw →boil (8 s)→ cooked, shown as **Curry sauce** |

- A cooked item remembers **how** it was cooked (`fry`, `boil` and so on). Recipes can require a specific method, and models use it (a fried egg looks different from a boiled egg).
- **Burning:** once everything on the heat is cooked, a burn timer starts. After **4 s** the warning starts: the progress ring flashes red, a "!" icon pops up and a warning beep plays. After **8 s** the contents become `burnt`. Burnt food can't go on a plate or bowl; it must go in the trash.
- **Several ingredients in one pot or steamer:** each one cooks on its own clock. The burn timer runs only while **everything** inside is cooked, and adding a raw ingredient stops and resets it. Cooked ingredients waiting for the others don't overcook.
- Cookware can be poured out only when everything in it is cooked. If anything in it is burnt, the whole lot is burnt and must be emptied into the trash.
- Every state has a distinct look: raw is whole, chopped is in pieces, cooked is browned or softened, and burnt is charred black with smoke. **Every** ingredient has a burnt look, even one that is never cooked (cucumber, rice paper), because fire burns anything on a burning station.

## 4. Stations

| Station | Map symbol | What it does |
|---|---|---|
| Wall | `#` | Blocks movement. |
| Floor | `.` | Walkable. No item ever lies on it. |
| Counter | `C` | Holds one item. |
| Ingredient crate | lowercase letter | E with empty hands gives a fresh raw ingredient. Holds one item on top like a counter. Never runs out. |
| Chopping board | `B` | Holds one ingredient. Hold Space to chop it, if it can be chopped. Progress stays if you leave. |
| Stove + pot | `U` | Heat source with a pot (boil, holds up to 4 ingredients). |
| Stove + pan | `F` | Heat source with a pan (fry, holds 1 ingredient). |
| Stove + steamer | `M` | Heat source with a steamer basket (steam, holds 2 ingredients). |
| Empty stove | `S` | Heat source. Any cookware placed on it starts cooking. |
| Grill | `G` | Cooks 1 ingredient placed directly on it. Only takes ingredients that can be grilled in their current state. |
| Sink | `K` | Put a dirty stack in. Hold Space to wash one dish every 2.5 s. Each washed dish goes straight onto the dish rack beside this sink. |
| Dish rack | `R` | Beside every sink stands exactly one. It holds the dishes washed there, plates and bowls. E with empty hands takes one. With both kinds on it, it gives the kind that the oldest order without a dish is served on: each order, the oldest first, counts on one dish of its kind that is already about (on a stack, in hands or on a station, with food or without). When every order has one, it gives the kind of the oldest order; without an order, a plate. E with a clean, empty plate or bowl in the hands puts it on the rack, and nothing else goes there. It never burns. |
| Plate stack | `P` | The clean plates of the start. E takes one, and puts a clean, empty one back. Shows how many are left. The **last plate** takes food where it stands, like a plate on a counter: it then stays there with the food on it until someone picks it up, and nothing else goes there until then. |
| Bowl stack | `W` | Clean bowls. Same as the plate stack. |
| Dirty return | `D` | Each served plate or bowl appears here dirty 7 s later. They pile into one **dirty stack** (plates and bowls together). |
| Serving window | `O` | Put a finished dish here to serve it. |
| Trash | `T` | Destroys an ingredient, or empties a plate, bowl or pot (you keep the container). The extinguisher put in it is back at its counter after 3 s, or as soon as that is free. |
| Extinguisher | `X` | A counter that starts with the extinguisher on it. |
| Water | `~` | Not walkable. Ingredients that land in it are lost. It is drawn as open sky in the Sky Balloons and as lava at the Volcano Rim, and works the same. |
| Gangplank | `=` | Walkable only while extended (see Floating Restaurant). |
| Road | `:` | Walkable. Cars drive on it (see Busy Street). |
| Gate | `H` | Where walkers and cars come in and leave, on the border. Solid; a thrown ingredient stops at it as at a wall. |
| Plank | `+` | Sky that a turning plank can lie on. Walkable only while a plank rests there between two balloons (see Sky Balloons). |
| Spawn | `1`–`4` | Floor tile where chef 1–4 starts. |

Cookware (pot, pan, steamer) is an item. It can be picked up, carried to a plate, and put on any stove. It keeps cooking only while it is on a stove. Food on a heat source keeps cooking when nobody is nearby, and can burn.

**No item ever lies on the floor.** Things are put down on stations only. Where something has to leave a chef's hands without one (a throw nobody takes, a chef who left or lost the connection), it goes to a free **counter** that a chef can stand beside, or is lost if no counter in the kitchen is free: an ingredient for good, equipment back to its home. The home of the extinguisher or of cookware takes nothing but its own item this way, so that this can always come back.

**Equipment is never lost.** The number of plates, bowls, pots, pans and steamers in a match never changes, so a kitchen can't become unwinnable. Even when every counter is full, a chef can always free their hands: an ingredient goes in the trash, a clean, empty plate or bowl on the dish rack, which always takes it (its own stack does too, unless a dish with food stands there), a dish with food in the trash first, a dirty stack in the sink, empty cookware on a stove (there is a stove for each piece, and it may be burning), and the extinguisher in the trash, from where it goes back to its own counter. Plates and bowls only cycle: clean stack → dish → dirty return → sink → dish rack → dish. If a plate, bowl, piece of cookware or the extinguisher would fall into water, it reappears at its home station 3 s later (and any food in it is lost). The home of a plate or bowl is its stack, wherever it was taken from; it waits while the last dish of that stack still stands there with food. Only ingredients can be destroyed, and crates never run out.

### Fire
- Burnt cookware left on a stove for another 6 s, or a burnt item left on a grill for 6 s, sets the station on **fire**. The test is "at or past" that time: a burnt pot carried off a burning stove sets the next stove it is put on alight on its first heated tick.
- Fire spreads to one random neighbouring counter-type station every 10 s (counted from the moment the station caught fire).
- Fire spreads only to counters, chopping boards, stoves and grills. Crates, stacks, the sink, the dish rack, the dirty return, the trash and the serving window never burn.
- Everything in this list up to the extinguisher is about burning **stations**. The floor burns only on the Volcano Rim (below).
- A burning station can't be used and nothing can be put on it, except empty cookware on an empty stove. Any ingredient on it is burnt, and once the fire is out that food gives no burn warning again: left on the heat, it catches fire after another 6 s. **Items can still be taken off it**, so the extinguisher, a pot or a plate is never trapped by a fire. If the extinguisher falls in the water while its home counter is burning, it still reappears there when the counter is empty, so the extinguisher is never lost for good; other equipment waits for the fire to go out, and any occupied home waits.
- The **extinguisher** is an item. Hold Space while facing a fire within 2 tiles: 1.5 s of spraying puts out one tile. While it is being sprayed, a burning station or floor tile shows a green ring that fills (in every chapter); if the spraying stops, the ring stays as far as it got until the fire is out. A pot or pan whose food burnt keeps its "!" ring on the stove after the fire is out, until it is emptied (off the stove it shows no ring).

**Burning floor** (only where embers fall, see Volcano Rim):
- A burning floor tile is solid. It burns for **30 s** and then goes out by itself, or 1.5 s of spraying ends it sooner.
- It spreads like a station fire, every 10 s, but only to the counters, boards, stoves and grills beside it, never to another floor tile. So it can light a neighbour about 10, 20 and 30 s after it began (the third time just before it goes out), each time only if a flammable station beside it is not burning yet, and only if nobody stops it.
- A loose ingredient lying on the tile is destroyed; food in a container or cookware burns, and the container or pot stays where it is.
- A chef standing there is moved to the nearest free tile. That is at most 2.4 tiles, and it can be across a counter or a corner of lava only when every nearer tile is burning.
- The extinguisher or a pot lying in a burning tile can't be picked up until the fire there is out (30 s at most). "Never trapped by a fire" above holds for station fires only.

## 5. Interactions (E)

The server resolves every interaction. The rules, in order of precedence (the exact table, with every reject reason, is `docs/plans/contracts.md` §5.4):

| Holding | Target | Result |
|---|---|---|
| nothing | station with an item (including an item lying on top of a crate) | Pick the item up. An item on a crate is picked up before the crate gives anything. |
| nothing | empty crate | Get a raw ingredient. |
| nothing | plate or bowl stack, or dish rack | Take one clean container. |
| ingredient, or cookware with cooked food | plate or bowl stack with exactly one dish | Put it into that dish, with the same check as for a plate or bowl. With two or more, take one first. |
| clean, empty plate or bowl | its own stack | Put it back, but not while a dish with food stands there. Refused in the first 0.5 s after taking something, so that a double press keeps the plate. |
| clean, empty plate or bowl | dish rack | Put it there, whatever stands on it. Refused in the first 0.5 s after taking something, as above. |
| nothing | dirty return | Pick up the whole dirty stack. |
| dirty stack | sink | Put all of it in the sink. |
| dirty stack | dirty return with dishes | Add those dishes to the held stack. |
| any item | empty counter | Put it down. |
| ingredient | empty board or grill | Put it down, if that station can process it. |
| cookware | empty stove | Put it on the heat. Empty cookware also goes on a burning stove (not in the first 0.5 s after taking something). |
| ingredient | cookware that accepts it | Add it, if the method has a transition and there is room. |
| ingredient that is ready for a bánh mì, or a pan with one | grilled bread (not on a grill) | Put it into the bread (see "Filling bread"). The pan stays in the hands, empty. |
| grilled bread | ingredient that is ready for a bánh mì, or a pan with one | Same, in the other direction. |
| ingredient | plate or bowl | Add it, if the result is still part of a recipe this level can serve. |
| cookware with cooked food | plate or bowl | Move all the contents in, if the result is still a valid partial recipe. |
| plate or bowl | cookware with cooked food | Same, in the other direction. |
| plate or bowl | ingredient on any station that holds items (counter, board, grill, crate top; a stove top holds cookware, so it does not apply) | Scoop the ingredient onto it, with the same check as adding it. |
| plate or bowl with a dish | serving window | Serve (see §7). |
| anything | trash | Ingredient is destroyed, bread with what is in it; containers and cookware are emptied; the extinguisher goes back to its counter. |
| anything | nothing in front | Nothing happens: the chef keeps it. |

**Space** (hold) chops at a board and washes at the sink only with **empty hands**, and only one chef works a station in a given tick. Holding the extinguisher, Space sprays.

"Still part of a recipe" means the plate's contents, as a multiset of (ingredient, state, method), fit inside some recipe that is on this level's menu and uses that container. This stops pointless combinations and tells players what fits.

### Filling bread
- **Grilled bread holds fillings without a plate**, in the hands, on a counter or on a crate. No other ingredient does, and neither does raw or burnt bread.
- What fits is what would fit on a plate: the bread with everything in it must be part of a dish on this kitchen's menu. So only grilled, fried or chopped food that a bánh mì there needs, never raw or burnt food, each filling once and at most **3**.
- Bread with fillings is one thing: it is picked up and put down as a whole. It can't go on a board, a grill or into cookware, and it can't be thrown. Bread takes no filling while it lies on a grill, and two breads never combine. The trash and a fire take the bread and everything in it.
- It goes onto a plate, or a plate scoops it up, with all its fillings at once if they fit with what is on the plate; if not, nothing moves. From then on it is an ordinary plate of food.
- **Serving still needs a plate.** Bread without one is refused at the serving window, and it earns nothing extra.
- It looks like the open bánh mì of the finished dish with exactly its fillings, on a plate too, finished or not.

### Throwing (Q)
- Only a single uncontained ingredient can be thrown, not bread with fillings, containers, cookware or the extinguisher.
- It flies straight ahead at 8 tiles/s for up to 5 tiles.
- It lands at the first thing in its path:
  - A chef with empty hands, facing it, **catches** it, as long as it is still flying towards them (an item that has already passed a chef is not caught by that chef).
  - A station that can take it (empty counter, board, grill, or cookware that accepts it) **receives** it.
  - A station that can't take it, a wall or the gate of a street stops it.
- A throw that nothing takes, stopped or at the end of its range, over floor, water or sky, **hops on to a free counter on the side where it ended**, and is seen to do so: the one with the shortest walk from the last floor it flew over. It never crosses water, sky, a road, the gangplank or a plank while a counter on that side is free. Only then does it go to one that can be walked to over a road or a plank, then to the nearest one anywhere; and only when no counter in the kitchen is free is the ingredient lost. (At 3 and 4 players a basket or two of stages 5-4 and 5-5 have no counter of their own.)
- **Before the throw:** while a chef holds something to throw, a small label with the throw key hangs over the teammate who would catch it, over the board, grill or cookware that would take it, or over a free counter across water, sky, a road or a plank. A crate, a counter on the same side and a station within reach of E get none, though they may take the throw as well.

## 6. Recipes

Each recipe lives in data: id, family, display name (i18n key), icon, container, components (ingredient + state + optional method), base score, order deadline, difficulty 1–3, and the stations it needs. The recipe steps below are simplified for fun and clarity rather than accuracy.

There are 37 dishes in six families (bánh mì, rice, phở, rolls, ramen, curry). Rules:

- A dish has 2 to 4 ingredients: 8 dishes have two, 17 have three, 12 have four.
- All dishes of a family are served in the same container.
- No two dishes have the same contents in the same container.
- Serving stays exact: the contents must match an open order. A finished smaller dish may still grow into a larger one that is on the kitchen's menu.

A kitchen's menu holds a few of them (§9).

Points, deadline and difficulty follow the **work** of a dish: the balance model's labour (chop, walk, every press) plus half the longest cook without its last 2 s, measured in a kitchen that has everything (`docs/balance.md` lists it per dish). Points are 10 or 12 for two ingredients, 15, 17 or 20 for three and 22, 25 or 28 for four; the deadline is 1.05 s per second of work, to the nearest 2.5 s; difficulty is 1 below 32 s of work, 2 below 40 s and 3 above. Within a family more work is never worth less.

| Family | Dish | Vietnamese | Container | Components | Base | Deadline | Difficulty |
|---|---|---|---|---|---|---|---|
| Bánh mì | **Bánh mì pork** | Bánh mì thịt | plate | bread cooked (grill), pork cooked (grill) | 12 | 32.5 s | 1 |
| Bánh mì | **Bánh mì egg** | Bánh mì trứng | plate | bread cooked (grill), egg cooked (fry) | 10 | 25 s | 1 |
| Bánh mì | **Bánh mì pork & lettuce** | Bánh mì thịt xà lách | plate | bread cooked (grill), pork cooked (grill), lettuce chopped | 20 | 40 s | 2 |
| Bánh mì | **Bánh mì pork & cucumber** | Bánh mì thịt dưa chuột | plate | bread cooked (grill), pork cooked (grill), cucumber chopped | 20 | 40 s | 2 |
| Bánh mì | **Bánh mì egg & cucumber** | Bánh mì trứng dưa chuột | plate | bread cooked (grill), egg cooked (fry), cucumber chopped | 15 | 35 s | 2 |
| Bánh mì | **Bánh mì veggie** | Bánh mì rau | plate | bread cooked (grill), cucumber chopped, lettuce chopped | 17 | 35 s | 2 |
| Bánh mì | **Bánh mì special** | Bánh mì đặc biệt | plate | bread cooked (grill), pork cooked (grill), cucumber chopped, carrot chopped | 28 | 50 s | 3 |
| Bánh mì | **Bánh mì pork & egg** | Bánh mì thịt trứng | plate | bread cooked (grill), pork cooked (grill), egg cooked (fry), lettuce chopped | 28 | 47.5 s | 3 |
| Rice | **Egg rice** | Cơm trứng | plate | rice cooked (boil), egg cooked (fry) | 10 | 27.5 s | 1 |
| Rice | **Grilled pork rice** | Cơm thịt nướng | plate | rice cooked (boil), pork cooked (grill) | 12 | 32.5 s | 1 |
| Rice | **Carrot fried rice** | Cơm chiên cà rốt | plate | rice cooked (boil), egg cooked (fry), carrot chopped | 17 | 37.5 s | 2 |
| Rice | **Onion fried rice** | Cơm chiên hành | plate | rice cooked (boil), egg cooked (fry), onion chopped | 17 | 37.5 s | 2 |
| Rice | **Pork & cucumber rice** | Cơm thịt nướng dưa chuột | plate | rice cooked (boil), pork cooked (grill), cucumber chopped | 20 | 42.5 s | 2 |
| Rice | **Special fried rice** | Cơm chiên thập cẩm | plate | rice cooked (boil), egg cooked (fry), carrot chopped, onion chopped | 25 | 45 s | 3 |
| Rice | **Pork & egg rice** | Cơm thịt nướng trứng | plate | rice cooked (boil), pork cooked (grill), egg cooked (fry), cucumber chopped | 28 | 47.5 s | 3 |
| Phở | **Phở plain** | Phở không người lái | bowl | broth (soup bones cooked, boil), rice noodles cooked (boil) | 10 | 25 s | 1 |
| Phở | **Phở beef** | Phở bò | bowl | broth (soup bones cooked, boil), rice noodles cooked (boil), beef chopped | 17 | 35 s | 2 |
| Phở | **Phở chicken** | Phở gà | bowl | broth (soup bones cooked, boil), rice noodles cooked (boil), chicken cooked (boil) | 17 | 35 s | 2 |
| Phở | **Phở beef special** | Phở bò đặc biệt | bowl | broth (soup bones cooked, boil), rice noodles cooked (boil), beef chopped, herbs chopped | 28 | 47.5 s | 3 |
| Phở | **Phở chicken special** | Phở gà đặc biệt | bowl | broth (soup bones cooked, boil), rice noodles cooked (boil), chicken cooked (boil), herbs chopped | 25 | 45 s | 3 |
| Rolls | **Shrimp rolls** | Cuốn tôm | plate | rice paper raw, shrimp cooked (steam) | 10 | 25 s | 1 |
| Rolls | **Shrimp & lettuce rolls** | Cuốn tôm xà lách | plate | rice paper raw, shrimp cooked (steam), lettuce chopped | 15 | 35 s | 2 |
| Rolls | **Veggie rolls** | Cuốn chay | plate | rice paper raw, lettuce chopped, cucumber chopped | 15 | 30 s | 1 |
| Rolls | **Grilled pork rolls** | Cuốn thịt nướng | plate | rice paper raw, pork cooked (grill), lettuce chopped | 17 | 35 s | 2 |
| Rolls | **Fresh spring rolls** | Gỏi cuốn | plate | rice paper raw, shrimp cooked (steam), lettuce chopped, rice noodles cooked (boil) | 22 | 40 s | 2 |
| Rolls | **Pork & noodle rolls** | Cuốn thịt nướng bún | plate | rice paper raw, pork cooked (grill), lettuce chopped, rice noodles cooked (boil) | 25 | 42.5 s | 3 |
| Ramen | **Plain ramen** | Mì nước | bowl | broth (soup bones cooked, boil), wheat noodles cooked (boil) | 10 | 27.5 s | 1 |
| Ramen | **Egg ramen** | Mì trứng | bowl | broth (soup bones cooked, boil), wheat noodles cooked (boil), egg cooked (boil) | 15 | 30 s | 1 |
| Ramen | **Chicken ramen** | Mì gà | bowl | broth (soup bones cooked, boil), wheat noodles cooked (boil), chicken cooked (boil) | 17 | 37.5 s | 2 |
| Ramen | **Shrimp ramen** | Mì tôm tươi | bowl | broth (soup bones cooked, boil), wheat noodles cooked (boil), shrimp cooked (steam) | 17 | 37.5 s | 2 |
| Ramen | **Special ramen** | Mì ramen đặc biệt | bowl | broth (soup bones cooked, boil), wheat noodles cooked (boil), egg cooked (boil), chicken cooked (boil) | 22 | 42.5 s | 2 |
| Ramen | **Shrimp & egg ramen** | Mì tôm trứng | bowl | broth (soup bones cooked, boil), wheat noodles cooked (boil), shrimp cooked (steam), egg cooked (boil) | 22 | 40 s | 2 |
| Curry | **Curry rice** | Cơm cà ri | plate | rice cooked (boil), curry sauce (curry block cooked, boil) | 10 | 27.5 s | 1 |
| Curry | **Chicken curry** | Cà ri gà | plate | rice cooked (boil), curry sauce (curry block cooked, boil), chicken cooked (boil) | 17 | 37.5 s | 2 |
| Curry | **Potato curry** | Cà ri khoai tây | plate | rice cooked (boil), curry sauce (curry block cooked, boil), potato cooked (boil) | 17 | 37.5 s | 2 |
| Curry | **Chicken & potato curry** | Cà ri gà khoai tây | plate | rice cooked (boil), curry sauce (curry block cooked, boil), chicken cooked (boil), potato cooked (boil) | 28 | 47.5 s | 3 |
| Curry | **Veggie curry** | Cà ri chay | plate | rice cooked (boil), curry sauce (curry block cooked, boil), potato cooked (boil), carrot cooked (boil) | 28 | 47.5 s | 3 |

Example sequences:
- **Bánh mì special:** grill the bread · chop the pork, then grill it · chop the cucumber · chop the carrot · put all four on a plate · serve.
- **Chicken & potato curry:** boil rice in one pot · chop the chicken and potato, then boil them with a curry block in a second pot · empty both pots onto a plate · serve.

Dish names on screen are the English and Vietnamese names of the table, per UI language. There are no subtitles.

A dish's icon is its finished 3D model rendered to a small image, plus 2D ingredient icons in the order card.

Adding a recipe later only needs new data and, for new ingredients, a model generator. No engine changes.

## 7. Orders and scoring

- **Order card:** dish name and icon, component icons with state badges (knife = chopped, flame = cooked, plus a method icon), and a timer bar that turns yellow, then red.
- **Spawning:** the first order appears at the start of the match, a second one 3 s later, then one every `orderInterval` seconds while fewer than `maxActiveOrders` are open. If no orders are open, a new one appears right away. Recipes are drawn by the profile's weights, and the same dish is less likely to appear twice in a row.
- **Serving:** the dish must exactly match an open order (same container and component multiset). If several orders match, it fills the **oldest** one.
  - **Wrong dish:** it's rejected with a "Nobody ordered that!" bubble. The chef keeps it, and there's no penalty.
- **Points for a served order:** `base + tip × combo`.
  - **Tip** depends on how much time was left: more than ⅔ left gives 12, more than ⅓ gives 8, otherwise 4.
  - **Combo:** serving the **oldest** open order raises the combo by 1, to at most ×4. Serving out of order resets it to ×1. Any expired order also resets it to ×1.
- **Expired order:** −10 points (the score never drops below 0), a red flash and a buzzer.
- **Stars:** the final score is compared with the level's three thresholds for this player count. The thresholds come from the balance model (`docs/balance.md`): an estimate, to be retuned by playtest. 1 star is set low and on its own: 25% of an average team's score in Chapter 1, rising to 40% from Chapter 3 on, but no more than a slow team of any size scores (its first dish by 40 s and then one every 40 s in Chapters 1 and 2, 35 s from Chapter 3 on, oldest order first), and never less than two served dishes. So it can be lower for a larger team. Where orders come so fast that such a slow team of 2 to 4 cannot reach two dishes' worth, the team has to be a little faster (`docs/balance.md`). 2 stars is what an average team scores in half of its matches, with the orders it loses and the tips it really earns, and 3 stars is halfway from there to what a fast team scores. The average team's combo counts for at most ×1.5 there and the fast team's for at most ×3, the same in every kitchen, because people do not always serve the oldest order. So on some early stages (1-1, 1-2 and 2-2 with 3 or 4 players, 2-1 and 3-1 with 4) 3 stars is easier than that: an average team that does serve oldest first gets them in at least half of its matches. A playtest has to settle it.

## 8. Difficulty by player count

The **level** defines one profile per player count (1, 2, 3 and 4), and the match locks it in when it starts. Values are tuned individually per count, not multiplied:

| Field | Meaning |
|---|---|
| `orderInterval` | Seconds between new orders. |
| `maxActiveOrders` | Most orders open at once. |
| `recipeWeights` | Chance of each dish on the menu. More players shift weight to harder dishes. |
| `deadlineMultiplier` | Scales every order's deadline. |
| `starThresholds` | Scores for 1, 2 and 3 stars: whole numbers, strictly rising. |
| `plateCount` / `bowlCount` | Clean containers at the start. |
| `extraStations` | Tile overrides for this player count: a listed tile becomes a different station (for example an island counter becomes a third chopping board at 3+ players). Overrides only ever replace a plain counter, so every other station keeps its place and id at every player count. |

Full Kitchen (`starter-kitchen`) example:

| | 1 player | 2 players | 3 players | 4 players |
|---|---|---|---|---|
| orderInterval | 50 s | 20 s | 13 s | 10 s |
| maxActiveOrders | 2 | 3 | 4 | 5 |
| deadlineMultiplier | 2.8 | 1.9 | 1.8 | 1.7 |
| plates | 3 | 4 | 5 | 6 |
| stars (from the balance model, `docs/balance.md`; an estimate, to be retuned by playtest) | 35 / 40 / 80 | 35 / 115 / 195 | 40 / 195 / 330 | 40 / 290 / 525 |
| extra stations | — | — | board at island | board + grill at island |

**One player.** A lone chef does every step of a dish, so the profiles for one player send about one order per dish of work, never more than two at once, with longer deadlines than a team (×1.83 to ×6.8). A test plays every dish of every level with one scripted chef, using only walking and the two action keys, and requires each to be served with at least 15% of its deadline to spare (`packages/game-core/src/match/solo.content.test.ts`).

## 9. Levels

A level is data: an ASCII grid (legend in §4, with crate letters mapped per level), the menu, match duration, profiles, extra stations and environment mechanics. A content test checks that every dish on a level's menu can actually be made with that level's crates and stations, and that every station other than a plain counter can be reached by a chef. The plain counters in the grid corners that no chef can face are decorative: they start empty and are never the target of an override.

**Spawns** follow player order, not room slot: the players, sorted by slot, take spawns `1`, `2`, `3`, `4` in that order. So with two players in slots 0 and 2 they still start on spawns 1 and 2.

### Campaign: chapters and stages
The game is played stage by stage ([Milestone 11](plans/milestone-11.md); no story). Six chapters, each with its own look, played in order (30 stages, 90 stars). Chapters 4 to 6 came with [Milestone 12](plans/milestone-12.md):

| Chapter | Theme | Stages | Dishes |
|---|---|---|---|
| 1. Starter Kitchen (Bếp Tập Sự) | starter kitchen | 3 | 2 to 3 ingredients |
| 2. Night Market (Chợ Đêm) | night market | 5 | 4 ingredients from stage 2-4 |
| 3. Floating Restaurant (Nhà Hàng Nổi) | floating restaurant | 7 | 2 to 3, up to 4; only 4 in stage 3-7 |
| 4. Busy Street (Phố Đông Người) | busy street: walkers and cars | 5 | 3 to 4 ingredients |
| 5. Sky Balloons (Khinh Khí Cầu) | sky balloons: turning planks | 5 | 3 to 4 ingredients |
| 6. Volcano Rim (Miệng Núi Lửa) | volcano rim: eruptions | 5 | 3 to 4 ingredients |

A stage has a number, "2-3" being the third stage of chapter 2.

- **A stage is won with at least 1 star.** Two and three stars are for pride and for replaying.
- **Open stages run from 1-1 to the first stage the player has not won yet.** Stage 2-1 opens after 1-3. Won stages inside that range can be played again. Stars earned on a later stage (with a friend who had it open) are kept, and that stage counts as won once everything before it is.
- **Stars:** the first star is low on purpose, so that every stage can be won alone. It is not easy everywhere: by the balance model an average player alone mostly loses 5-5 and 6-4. Two and three stars are the challenge for teams of 2 to 4; alone they are not promised in every stage.
- **Progress belongs to the account** and is the same for solo and group play. In a room the host's progress decides which stages can be chosen; everyone who plays gets the match in their history and the stars in their progress.
- The test kitchen belongs to no chapter and is never locked.

The stages are described below in the order they are played.

### Stage 1-1 — First Grill (12 × 9, 3 min)
A small kitchen that teaches chop, grill, serve. Menu (two or three ingredients): **Bánh mì pork**, **Bánh mì pork & cucumber**.
Crates: `b` bread, `k` pork, `u` cucumber.
```
############
#CbkuCOOCPC#
#C........R#
#B.1....2.K#
#B..GCCG..D#
#C.3....4.C#
#C........T#
#CCCCXCCCCC#
############
```
Everything is a few steps apart: crates and boards on the left, two grills on the island below the serving window, plates and washing on the right. Every way is two tiles wide, so nobody blocks anybody. A third grill joins below the boards for 3 players, and a fourth at the front for 4.

### Stage 1-2 — Frying Corner (12 × 9, 3.5 min)
The frying pan joins the grill. Menu (two or three ingredients): **Bánh mì egg**, **Bánh mì pork & lettuce**, **Bánh mì veggie**, **Bánh mì egg & cucumber**.
Crates: `b` bread, `k` pork, `l` lettuce, `u` cucumber, `e` egg.
```
############
#CbkCOOCPCC#
#l........e#
#u.1....2.F#
#B...GC...C#
#B.3.CG.4.C#
#C........T#
#CCXCCCDKRC#
############
```
Vegetables and boards on the left, eggs and the pan in the right corner, and between them an island with two grills and two counters where both sides put their part on the plate. There is always a second way round the island. A second pan joins for 3 players, and a third grill below the boards for 4.

### Stage 1-3 — Full Kitchen (14 × 10, 4 min)
The pot joins, and two families of dishes are cooked at once. Menu (two or three ingredients): **Egg rice**, **Grilled pork rice**, **Carrot fried rice**, **Bánh mì egg**, **Bánh mì pork & cucumber**.
Crates: `b` bread, `k` pork, `u` cucumber, `c` carrot, `r` rice, `e` egg.
```
##############
#CbkuCOOCreCC#
#C..........C#
#c.1......2.U#
#B...CCCC...F#
#B...CCCC...G#
#C.3......4.G#
#T..........C#
#CPRKCDCXCCCC#
##############
```
A walking loop around a central counter island. Prep is on the left, cooking on the right, and the serving window is at the top.

### Stage 2-1 — Phở Stall (13 × 9, 4 min)
Bowls and broth. A counter of pots juts into the room and splits it into two bays. Menu (two or three ingredients): **Phở plain**, **Phở beef**, **Phở chicken**.
Crates: `f` beef, `n` soup bones, `v` rice noodles, `g` chicken.
```
#############
#Cnvgf#CCOOC#
#C....U....C#
#B.1..U..2.W#
#B....C....R#
#C.3.....4.K#
#C.........D#
#CCTCCXCCCCC#
#############
```
The pots can be used from both sides: crates and boards are in the left bay, bowls, washing and the serving window in the right one. A team fills on the left and ladles on the right; one chef walks round the tip of the counter. A third board joins for 3 players, and a third pot at the tip for 4.

### Stage 2-2 — Steam Corner (14 × 10, 4 min)
The steamer joins in an L-shaped kitchen. Menu (two or three ingredients): **Shrimp rolls**, **Shrimp & lettuce rolls**, **Veggie rolls**, **Bánh mì pork & lettuce**.
Crates: `b` bread, `k` pork, `u` cucumber, `p` rice paper, `s` shrimp, `l` lettuce.
```
##############
#CMMCOOCCbkGC#
#C..........G#
#p.1...4..2.B#
#s....CCCCCXC#
#l....R#######
#u.3..K#######
#B....C#######
#CBTDP########
##############
```
Rolls are made in the wing going down, bánh mì in the wing going right, and the steamers and the serving window are where the wings meet. Lettuce, plates and washing are in the lower wing, so bánh mì is a long walk for one chef and a hand-over for two. A third steamer joins for 3 players, and a grill nearer the corner for 4.

### Stage 2-3 — Narrow Alley (17 × 7, 4 min)
Two long lanes, one tile wide, with stalls between them. Menu (three ingredients): **Phở beef**, **Phở chicken**, **Veggie rolls**, **Grilled pork rolls**.
Crates: `k` pork, `u` cucumber, `f` beef, `n` soup bones, `v` rice noodles, `p` rice paper, `l` lettuce, `g` chicken.
```
#################
#CnvfgCCOOCplkuC#
#1.............2#
#.GGCCBC.CBCCUU.#
#3.............4#
#CTRKDCWPCCXCCCC#
#################
```
The phở crates are on the left and the pots on the right; the pork is on the right and the grills on the left. Every station between the lanes can be used from both, so food is handed across instead of carried round. The lanes meet at both ends and in the middle: two chefs face to face always have another way. A third pot joins for 3 players, and a third grill for 4.

### Stage 2-4 — Busy Stalls (17 × 11, 4.5 min)
The first dishes with four ingredients. The kitchen is a crossing with a stall in each arm. Menu (three or four ingredients): **Phở beef**, **Phở beef special**, **Shrimp & lettuce rolls**, **Bánh mì special**.
Crates: `b` bread, `k` pork, `u` cucumber, `c` carrot, `f` beef, `h` herbs, `n` soup bones, `v` rice noodles, `p` rice paper, `s` shrimp, `l` lettuce.
```
#################
######PWOOC######
#####D.....T#####
#CbkRK.1.2.XpsCC#
#G.............M#
#G.....CCC.....M#
#u.............l#
#CcBCU.3.4.UCBBC#
#####C.....B#####
######nvCfh######
#################
```
Bánh mì is made on the left, rolls on the right, phở at the bottom; dishes, washing and the serving window are at the top. The table in the middle is where the parts come together. One chef crosses the square again and again; a team gives each arm a cook. A board on the left joins for 3 players, and a third pot for 4.

### Stage 2-5 — Market Night (16 × 11, 4.5 min)
Street-food stalls with one-tile aisles. Players get in each other's way, share stations and fight for counter space. Menu (three or four ingredients): **Phở beef special**, **Phở chicken special**, **Bánh mì special**, **Grilled pork rolls**, **Fresh spring rolls**.
Crates: `b` bread, `k` pork, `u` cucumber, `c` carrot, `f` beef, `h` herbs, `n` soup bones, `v` rice noodles, `p` rice paper, `s` shrimp, `l` lettuce, `g` chicken.
```
################
#CbkucCOOCfhnvC#
#1............2#
#..BBGG..UUMM..#
#p............l#
#s.CCCC..CCCC.g#
#R.3........4.C#
#K.CC..CC..BB.T#
#D............W#
#CPCCXCCCCCCCCC#
################
```
Three stall rows split by narrow aisles, with two crossing gaps in the middle. Stoves and grills sit on one shared stall row. Steam rises from the stall pot behind the back wall (not at Low quality).

### Stage 3-1 — Twin Decks (17 × 11, 4 min)
Two decks, one set back from the other, joined by a fixed bridge two tiles wide. The dishes are small again (two or three ingredients), but the raw food is on one deck and the pots are on the other. Menu: **Plain ramen**, **Egg ramen**, **Chicken ramen**, **Shrimp & lettuce rolls**.
Crates: `n` soup bones, `g` wheat noodles, `e` egg, `h` chicken, `p` rice paper, `s` shrimp, `l` lettuce.
```
########~~~~~~~~~
#CngehC#~~~~~~~~~
#C.....#~########
#p.1..C#~#UUMCOC#
#s....C#~#......#
#l...........2.D#
#B..3..........K#
#B.....#~#..4..R#
#CCXCCC#~#C....P#
########~#CCTWCC#
~~~~~~~~~########
```
The **left deck** has the crates and boards, the **right deck** the stoves, the bowls and plates, washing and the serving window. Everything goes over the bridge, so a chef on each side who meets the other on it saves the walk. A third board joins on the left for 3 players, and a third pot at the front of the right deck for 4.

### Stage 3-2 — Moving Gangplank (13 × 11, 4.5 min)
The gangplank comes in, slowly: out for 16 s, in for 8 s. A pier in the shape of a C goes round a small kitchen boat. Menu: **Curry rice**, **Chicken curry**, **Potato curry**, **Grilled pork rolls**.
Crates: `r` rice, `y` curry block, `t` potato, `h` chicken, `p` rice paper, `l` lettuce, `k` pork.
```
#############
#CCBCCCrythC#
#C.........C#
#C..~~C~~C~~~
#X.1~U..2.G~~
#C..=.....O~~
#T.3~U.4..P~~
#C..~~C~~C~~~
#D.........C#
#CCKRBCCplkC#
#############
```
The **pier** has the crates (curry on the upper arm, rolls on the lower one), the boards, washing and the trash. The **boat** has two pots, a grill, the plates and the serving window. The crates are far out on the arms: a lone chef carries them back to the gangplank in the middle of the pier, while two chefs throw over the one-tile gaps or use the four counters between pier and boat. A throw from an arm of the pier that nobody on the boat catches flies over the boat and lands on a counter at the boat's far side. With the plank in, both decks can always work this way. A third board joins on the upper arm for 3 players; for 4, a counter on the lower side becomes a grill that both decks can use. Spawns 1 and 3 are on the pier, 2 and 4 on the boat.

### Stage 3-3 — Boiling Deck (16 × 10, 4.5 min)
One broad hull with cut corners, and more pots than before: four pots, a steamer and a pan, scattered over a block in the middle. Menu: **Shrimp ramen**, **Chicken ramen**, **Special ramen**, **Onion fried rice**.
Crates: `n` soup bones, `g` wheat noodles, `e` egg, `h` chicken, `r` rice, `o` onion, `s` shrimp.
```
~~############~~
~#CngeCBBCCCCC#~
#C............C#
#h.1........2.O#
#r...UCUCUC...O#
#s...CUCMCF...W#
#o.3........4.P#
#T............C#
~#CRKDCCXCCCCC#~
~~############~~
```
Half of the stoves are used from the upper aisle and half from the lower one, so no single chef sees to all of them: someone has to go round, or friends take a side each. Crates and boards are at the left end, bowls, plates and the serving window at the right end. A fifth pot joins for 3 players and a second steamer for 4.

### Stage 3-4 — Slow Simmer (13 × 10, 4.5 min)
The smallest boat of the chapter, with a pointed bow. Three of the four dishes have four ingredients, and there are only two pots, one pan and one grill, all side by side in the bow. Menu: **Chicken & potato curry**, **Veggie curry**, **Pork & cucumber rice**, **Special fried rice**.
Crates: `r` rice, `y` curry block, `t` potato, `h` chicken, `k` pork, `u` cucumber, `e` egg, `c` carrot, `o` onion.
```
###########~~
#CrythCOCC#~~
#B.......CP##
#B.1.....2.U#
#k..CCCC...F#
#u..CCCC...U#
#e.3.....4.G#
#c.......RK##
#CoCXCDCTC#~~
###########~~
```
The walks are short; the stoves are what the team waits for. One pot holds a whole curry with its rice, so what matters is what goes in together and when. The table in the middle holds prepared food until a stove is free. A third board joins on the table for 3 players and a fourth for 4; there is never another stove.

### Stage 3-5 — Wide Water (14 × 11, 5 min)
Two piers joined only at the top, with four tiles of open water between them: exactly as far as a throw carries. Menu: **Shrimp & egg ramen**, **Special ramen**, **Fresh spring rolls**, **Veggie rolls**.
Crates: `n` soup bones, `g` wheat noodles, `e` egg, `h` chicken, `s` shrimp, `v` rice noodles, `u` cucumber, `p` rice paper, `l` lettuce.
```
##############
#CCPWCOORKCDC#
#v..........X#
#u..........T#
#n..B~~~~C..U#
#g.1.~~~~.2.U#
#e...~~~~C..M#
#h.3.~~~~.4.U#
#s..B~~~~C..C#
#Cpl#~~~~#CCC#
#####~~~~#####
```
The crates and boards are on the left pier, the stoves on the right one, and dishes and serving on the walkway that joins them. Only a throw from the last tile before the water gets across: in the middle row it lands on a counter of the right pier, in the rows above and below it in the hands of a chef, or else on a free counter of the right pier. From one step further back it ends over the river, and goes back to a free counter of the left pier. Alone it is a long walk round, over and over. Pots can't be thrown, so cooked food is carried up the right pier. A fourth pot joins for 3 players and a board at the water's edge of the right pier for 4.

### Stage 3-6 — Dinner Rush (17 × 11, 5 min)
Orders come faster than in the stages before it on the river, for five dishes from three families. The kitchen is a ring around a pool. Menu: **Bánh mì pork & egg**, **Pork & egg rice**, **Special fried rice**, **Pork & noodle rolls**, **Shrimp & lettuce rolls**.
Crates: `b` bread, `k` pork, `e` egg, `r` rice, `u` cucumber, `c` carrot, `o` onion, `p` rice paper, `l` lettuce, `s` shrimp, `v` rice noodles.
```
#################
#CbkeCCOOCPCrucC#
#X.............C#
#G.1.........2.U#
#G..CB~~~~~BC..F#
#C..C~~~~~~~C..M#
#R..CB~~~~~BC..U#
#K.3.........4.C#
#D.............C#
#CTCplsvCCCoCCCC#
#################
```
Bread, pork and the grills are on the left, rice, vegetables and the stoves on the right, and boards on the four corners of the pool. The ring is two tiles wide, so a team can run round it one way and still pass. A second pan joins for 3 players and a third grill for 4.

### Stage 3-7 — Final Night (17 × 10, 5 min)
Two decks on the water. The **left deck** has the crates and chopping boards. The **right deck** has the stoves, a grill, dishes and serving window. Food crosses by pass-through counters, by throwing across the water, or over the gangplank. Menu (five dishes of four ingredients): **Special ramen**, **Shrimp & egg ramen**, **Chicken & potato curry**, **Fresh spring rolls**, **Pork & noodle rolls**.
Crates: `n` soup bones, `g` wheat noodles, `e` egg, `h` chicken, `r` rice, `t` potato, `y` curry block, `p` rice paper, `s` shrimp, `l` lettuce, `v` rice noodles, `k` pork.
```
#################
#CngehrC~CUUUMOC#
#t......C......C#
#C.BB.1.~.2....C#
#y......C..CC..D#
#p......=..RK..W#
#s.BB.3.~.4....P#
#l......C......T#
#CvkCCCC~CUMGXCC#
#################
```
**Mechanic — gangplank:** the `=` tile is walkable for 10 s, then retracts for 8 s, then repeats (and it starts extended). In stage 3-2 it is slower: 16 s and 8 s. A chef standing on it when it retracts is pushed to the deck tile nearest to where they stand, so a chef nearly across lands on the deck they were heading for. Nothing can lie on it: what a chef holds stays in the hands. Spawns put players on both decks: 1 and 3 on the left, 2 and 4 on the right, so with players assigned in player order (see above) both decks are manned with two or more players. A single player starts on the left deck and walks over the gangplank for everything on the right one. A board joins at the middle counters of the right deck for 3 players, and a stove with a pot beside it for 4.

**Crossing between decks.** The decks are the walkable areas with the gangplank counted as water. A counter with floor of two manned decks on either side passes any item. A throw along a row or column, over at most 5 tiles (the throw range) of water or gangplank, passes ingredients only. Cookware and containers (plates, bowls, the dirty stack) cross only on counters. The dirty return and the sink are on the same deck, or linked by such a counter, so plates can always come back to be washed.

With one player nothing has to be handed over: the chef carries everything, containers included, across the gangplank while it is out.

The level is designed for passing ingredients across the middle counters: one cook who tops up a hot pot one trip at a time across the plank waits lets the dish burn, while two chefs, or filling the pot off the heat, manage comfortably.

### Chapter 4 — Busy Street
A kitchen on the pavement of a town street. Two things move through it, and both follow fixed timetables, so a team can learn them.

- **Walkers** (shoppers, porters and tourists) walk fixed straight routes from gate to gate and push a chef aside. A chef cannot walk through one: walk round or behind. A walker never pushes a chef who walks or stands from the pavement onto a road (a dashing chef can be carried onto it), and it moves no items.
- **Cars** drive along their lanes at 7 tiles/s, vans and scooters. A blinking sign at the gate warns 2 s before each car. A chef whose centre is **on the road** and within the car's reach (its size and 0.2 tiles more) is knocked out and comes back at their spawn after 2 s. They keep what they hold, but can't use it while they are out. On the pavement a chef is always safe. A painted crossing shows where to cross; it does not protect.

### Stage 4-1 — Street Corner (15 × 9, 4 min)
One walker route straight across the middle of a small kitchen, a walker every 7 s. Menu: **Bánh mì special**, **Bánh mì pork & lettuce**, **Bánh mì pork & cucumber**, **Bánh mì egg & cucumber**.
Crates: `b` bread, `k` pork, `l` lettuce, `u` cucumber, `e` egg, `c` carrot.
```
###############
#CukCGGCBBlbcC#
#.............#
#e.1.......2.X#
H.............H
#F.3.......4.T#
#.............#
#CDKRPCCOCCCCC#
###############
```
A third grill joins at the top for 3 players, and a third board for 4.

### Stage 4-2 — Crowded Pavement (15 × 11, 4.5 min)
Two routes cross in the middle of the kitchen, a walker every 8 s on each. Menu: **Phở beef**, **Phở chicken**, **Grilled pork rolls**, **Veggie rolls**.
Crates: `n` soup bones, `v` rice noodles, `h` chicken, `p` rice paper, `k` pork, `l` lettuce, `u` cucumber, `f` beef.
```
#######H#######
#CnvhUU.CpkluC#
#.............#
#..1.......2..#
#f..CB...BC..G#
H.............H
#X..CC...CC..T#
#..3.......4..#
#.............#
#CDKRCW.PCCOCC#
#######H#######
```
A third pot joins for 3 players and a board for 4.

### Stage 4-3 — Crossing the Road (15 × 11, 4.5 min)
The first road: one lane splits the kitchen into two halves, with a van every 12 s. Menu: **Pork & cucumber rice**, **Carrot fried rice**, **Onion fried rice**, **Pork & egg rice**.
Crates: `r` rice, `k` pork, `e` egg, `c` carrot, `o` onion, `u` cucumber.
```
###############
#CrkeCBBCcouCC#
#.............#
#X...CC.CC...C#
#..1.......2..#
H:::::::::::::H
#..3.......4..#
#...CC.C.CC...#
#.............#
#CUFGCPCOCDKRT#
###############
```
A pan joins at the bottom for 3 players and a board for 4.

### Stage 4-4 — Two-Way Street (17 × 11, 5 min)
Two lanes from top to bottom, a van one way and a scooter the other, each every 10 s. Menu: **Phở beef special**, **Phở chicken special**, **Bánh mì special**, **Shrimp & lettuce rolls**.
Crates: `n` soup bones, `v` rice noodles, `f` beef, `j` herbs, `h` chicken, `b` bread, `k` pork, `u` cucumber, `c` carrot, `p` rice paper, `s` shrimp, `l` lettuce.
```
########HH#######
#CnvfjhC::CUUUMC#
#C......::.....G#
#b.1....::...2.G#
#k...B..::..C..X#
#u...B..::..C..O#
#c...C..::..D..K#
#p.3....::...4.R#
#s......::.....T#
#ClCCCCC::CWCPCC#
########HH#######
```
A board joins for 3 players and a pot for 4.

### Stage 4-5 — Rush Hour (17 × 11, 5 min)
A road with two lanes (a van one way, a scooter the other, each every 12 s), a walker route that crosses it from top to bottom every 12 s and another along the lower pavement every 6 s. Menu: **Bánh mì special**, **Bánh mì pork & egg**, **Pork & egg rice**, **Special fried rice**, **Pork & noodle rolls**.
Crates: `b` bread, `k` pork, `u` cucumber, `c` carrot, `e` egg, `o` onion, `l` lettuce, `r` rice, `p` rice paper, `v` rice noodles.
```
########H########
#CbkuCBB.BBCceoC#
#l.............r#
#C.1.CC...CC.2.p#
#X.3.........4.v#
H:::::::::::::::H
H:::::::::::::::H
H...............H
#T.............G#
#CUUFFCP.CORKDGC#
########H########
```
A pot joins for 3 players and a board for 4.

### Chapter 5 — Sky Balloons
The kitchen is split between baskets that hang under hot-air balloons, with open sky (`~`, `+`) between them.

- **Turning planks** turn a quarter turn round their pivot, all on one clock: they rest, then turn for 0.8 s. A plank can be walked on only while it rests with its far end at a basket. The lamp beside each plank blinks during the last 1.5 s of every rest.
- When a plank leaves, a chef on it is moved to the nearer basket floor, with what they hold. Throwing across the sky works as across water.

### Stage 5-1 — First Flight (16 × 10, 4.5 min)
Two baskets and one plank, which rests for 8 s; it joins them only at every other rest. Menu: **Egg ramen**, **Chicken ramen**, **Shrimp ramen**, **Veggie rolls**.
Crates: `n` soup bones, `e` egg, `g` wheat noodles, `h` chicken, `s` shrimp, `p` rice paper, `l` lettuce, `u` cucumber.
```
~~~~~~~~~~~~~~~~
~Cneg#~~~#UUMC#~
~h...C~~~C....W~
~s.1..+++..2..P~
~p...C~~~C....O~
~l...C~~~C....R~
~u.3.B~~~C..4.K~
~C...B~~~#....D~
~#CCC#~~~#CXTC#~
~~~~~~~~~~~~~~~~
```
A pot joins for 3 players and a board for 4.

### Stage 5-2 — Two Planks (17 × 11, 4.5 min)
Two baskets and two planks, resting 7 s. They take turns: one is there while the other is away. Menu: **Chicken curry**, **Potato curry**, **Pork & cucumber rice**, **Carrot fried rice**.
Crates: `r` rice, `k` pork, `c` carrot, `h` chicken, `t` potato, `y` curry block, `e` egg, `u` cucumber.
```
~~~~~~~~~~~~~~~~~
~Crkc#~~~#UUUFC#~
~h....+++......F~
~t.1.C~~~C..2..G~
~y...C~~~C.....X~
~e...B~~~C.CC..O~
~u...B~~~C.CC..P~
~C.3.C~~~C..4..K~
~C....+++......R~
~#CCC#~~~#CCCTD#~
~~~~~~~~~~~~~~~~~
```
A pot joins for 3 players and a board for 4.

### Stage 5-3 — Three Baskets (17 × 11, 5 min)
Three baskets and two planks, resting 6 s. Menu: **Phở beef special**, **Phở chicken**, **Shrimp & lettuce rolls**, **Grilled pork rolls**.
Crates: `n` soup bones, `v` rice noodles, `f` beef, `h` chicken, `j` herbs, `p` rice paper, `k` pork, `s` shrimp, `l` lettuce.
```
~~~~~~~~~~~~~~~~~
~Cfhj#~~~#UUnvM#~
~p...B~~~C.....X~
~l.1.B~~~C.2...G~
~C....+++......G~
~CksC#+~~~~~~+~~~
~~~~~~+~~~~~~+~~~
~~~K....3.4....O~
~~~R...........T~
~~~#DCWCCCCPCCC#~
~~~~~~~~~~~~~~~~~
```
A pot joins for 3 players and a board for 4.

### Stage 5-4 — Paper Windmill (15 × 11, 5.5 min)
Stoves in a middle basket, with four short planks round it, resting 5 s. At every rest one plank reaches each side basket. Menu: **Chicken curry**, **Chicken & potato curry**, **Veggie curry**, **Pork & egg rice**.
Crates: `r` rice, `t` potato, `y` curry block, `h` chicken, `c` carrot, `e` egg, `k` pork, `u` cucumber.
```
~~~~~~~~~~~~~~~
~#rt~~UUC~~CC#~
~y..~~...~~..P~
~h..++.2.++..C~
~c..~~...~~..O~
~B.1~~...~~4.R~
~B..~~.3.~~..K~
~e..++...++..D~
~C..~~...~~..T~
~#ku~~FGX~~CC#~
~~~~~~~~~~~~~~~
```
A pot joins for 3 players and a board for 4.

### Stage 5-5 — Above the Clouds (17 × 11, 5.5 min)
Three baskets and three long planks, resting 5 s. Menu: **Special ramen**, **Shrimp & egg ramen**, **Phở beef special**, **Phở chicken special**, **Shrimp & lettuce rolls**.
Crates: `n` soup bones, `e` egg, `g` wheat noodles, `v` rice noodles, `h` chicken, `s` shrimp, `f` beef, `j` herbs, `l` lettuce, `p` rice paper.
```
~~~~~~~~~~~~~~~~~
~~~#hesCBBfjl#~~~
~~~p.........v~~~
~~~C...1.4...C~~~
~~~~~~+~~~+~~~~~~
~~~~~~+~~~+~~~~~~
~#UUU#+~~~+#PWC#~
~M...2.~~~.3...O~
~M.....+++.....C~
~#ngXC#~~~#DTKR#~
~~~~~~~~~~~~~~~~~
```
A pot joins for 3 players and a board for 4.

### Chapter 6 — Volcano Rim
A stone kitchen on the edge of a volcano. Lava (`~`) works as water.

- **Eruptions** come on a fixed clock. Three seconds of rumble (trembling stones, a sound and the message "Eruption! Watch the shadows!") warn of each. Then embers fall: a shadow grows on each tile about to be hit, and 1.5 s later the ember lands there, 0.4 s after the one before. More players get more embers. Which tiles are hit is drawn at random for every match; never a spawn, and never a tile beside the counter that starts with the extinguisher. An eruption with less than 10 s of the match left after it starts does not happen.
- The tiles that are hit catch fire (see "Burning floor" in §4).

| Stage | First eruption | Then every | Embers for 1 / 2 / 3 / 4 players |
|---|---|---|---|
| 6-1 | 30 s | 50 s | 2 / 2 / 3 / 4 |
| 6-2 | 26 s | 47 s | 2 / 3 / 4 / 5 |
| 6-3 | 24 s | 44 s | 3 / 4 / 5 / 6 |
| 6-4 | 22 s | 41 s | 3 / 5 / 6 / 7 |
| 6-5 | 20 s | 38 s | 4 / 6 / 7 / 8 |

### Stage 6-1 — Warm Ground (15 × 10, 4.5 min)
An open kitchen, to meet the eruption in. Menu: **Pork & cucumber rice**, **Bánh mì pork & cucumber**, **Bánh mì pork & lettuce**, **Pork & egg rice**.
Crates: `r` rice, `k` pork, `b` bread, `u` cucumber, `l` lettuce, `e` egg.
```
###############
#CrkbCGGCBBulC#
#.............#
#.1..CCXCC..2.#
#.............#
#~~.........~~#
#.3.........4.#
#.............#
#TUUCPCOCDKRFe#
###############
```
A grill joins at the top for 3 players and a pot for 4.

### Stage 6-2 — Ash Rain (15 × 11, 4.5 min)
A ring round a pool of lava. Menu: **Chicken ramen**, **Shrimp ramen**, **Shrimp & lettuce rolls**, **Special ramen**.
Crates: `n` soup bones, `g` wheat noodles, `e` egg, `h` chicken, `s` shrimp, `p` rice paper, `l` lettuce.
```
###############
#CngeUUhCMMCXC#
#.............#
#.1.........2.#
#s..CC~~~CC..C#
#p..BC~~~CB..C#
#l..CC~~~CC..T#
#.3.........4.#
#.............#
#CCPCWCOCCDKRC#
###############
```
A pot joins for 3 players and a board for 4.

### Stage 6-3 — Hot Stones (17 × 11, 5 min)
Two pools and three ways between them. Menu: **Phở beef special**, **Phở chicken special**, **Fresh spring rolls**, **Pork & noodle rolls**.
Crates: `n` soup bones, `v` rice noodles, `f` beef, `j` herbs, `h` chicken, `p` rice paper, `s` shrimp, `l` lettuce, `k` pork.
```
#################
#CnvfjhCBBCpslkC#
#...............#
#.1...........2.#
#..~~..CXC..~~..#
#..~~.......~~..#
#..~~..CCC..~~..#
#.3...........4.#
#...............#
#CUUUMCGTWPCORKD#
#################
```
A pot joins for 3 players and a board for 4.

### Stage 6-4 — Lava River (17 × 11, 5 min)
A river of lava with two stone bridges. Menu: **Chicken & potato curry**, **Potato curry**, **Pork & egg rice**, **Pork & noodle rolls**.
Crates: `r` rice, `k` pork, `e` egg, `u` cucumber, `p` rice paper, `l` lettuce, `v` rice noodles, `y` curry block, `h` chicken, `t` potato.
```
#################
#CrkeuC~~CUUUFCC#
#p.....~~......G#
#l.1.........2.G#
#v.............C#
#y...B.~~.C....X#
#h...B.~~.C....O#
#t..3.......4..C#
#C.............C#
#CCCCTC~~CPCRKDC#
#################
```
A pan joins for 3 players and a pot for 4.

### Stage 6-5 — Crater Kitchen (17 × 11, 5.5 min)
A ring round the crater, with narrow ways in. Menu: **Bánh mì pork & egg**, **Pork & egg rice**, **Special fried rice**, **Chicken & potato curry**, **Bánh mì special**. A lone player is ordered all five dishes too, with much longer deadlines (× 6.8, more than the balance rules otherwise allow), because fires keep a single chef away from the stations.
Crates: `b` bread, `k` pork, `e` egg, `l` lettuce, `r` rice, `u` cucumber, `c` carrot, `o` onion, `y` curry block, `h` chicken, `t` potato.
```
#################
#CbkelCBBCrucoCC#
#...............#
#.1...~~~~~...2.#
#y..~~.....~~..G#
#h.....CXC.....G#
#t..~~.....~~..C#
#.3...~~~~~...4.#
#...............#
#CUUFFCPCORKDTCC#
#################
```
A pot joins for 3 players and a grill for 4.

## 10. Chefs

Six original chef presets, chosen in the lobby and the profile. They differ in body colour, hat and face.

| Id | Name | Look |
|---|---|---|
| `tomato` | Chef Tomato | Red uniform, tall classic hat, round eyes. |
| `basil` | Chef Basil | Green uniform, short puffy hat, sleepy eyes. |
| `blueberry` | Chef Blueberry | Blue uniform, bandana, big smile. |
| `mango` | Chef Mango | Yellow uniform, beret, freckles. |
| `taro` | Chef Taro | Purple uniform, tall hat with a leaf, glasses. |
| `peach` | Chef Peach | Orange uniform, headband, rosy cheeks. |

Two players may pick the same chef, but a player who joins a room wearing a look that another member already has is given the first unused look (in the table's order) for that room only; the saved profile is unchanged, and a pick made in the room is always honoured. Each **slot** also has its own colour (coral, sky, lime, sun), shown on the ground ring and the name tag, so players can always tell each other apart.

Chef build: a rounded capsule body with a short torso and a big head, stubby arms and legs, a white apron, a hat on top, and simple eyes and a mouth. A carried item floats in front, held by both hands.

## 11. Art direction

- **Camera:** orthographic, high above (about 55°) and in front of the kitchen. The whole level is always in view, and it is fitted to the screen size.
- **Look:** chunky, rounded, toy-like shapes with bevelled counters. The palette is warm and saturated, with soft shading and no outlines. Readable silhouettes come first.
- **Lighting:** a warm key light with soft shadows (PCF), a hemisphere fill, and AO (N8AO) at the High setting.
- **Readability:** stations have unique shapes and an icon decal. Ingredients are large and brightly coloured, and each state has a clearly different shape or colour. Progress rings float above stations.
- **Level themes:**
  - **Starter Kitchen:** a cottage kitchen in a garden: a cream and sand checker floor, blue worktops on cream cabinets, and a mown lawn with a flowering hedge, trees and a picket fence around it.
  - **Night Market:** dark-blue night with string lights and stall awnings.
  - **Floating Restaurant:** wooden decks, water with a moving shader, lanterns.
  - **Busy Street:** a paved town street in daylight, with a painted road, car signs and people passing through.
  - **Sky Balloons:** wicker baskets with rope rails under striped balloons, clouds far below.
  - **Volcano Rim:** dark stone, glowing lava and the cone of the volcano behind.
- **Animations:** idle bob, walk and run cycles (leg swing, body sway), a dash stretch, pick-up and put-down arm moves, carry pose, chop loop, stir/cook loop, throw swing, serve push.
- **Effects:** steam from pots and steamers, oil spatter on pans, chopping flecks, smoke and flames for burning and fire, an extinguisher spray, confetti and a "+points" pop for a served order, red flashes for expiry, and a big 3-2-1-COOK! countdown.
- **Quality settings:**
  - **Low:** no shadows, no AO, fewer particles.
  - **Medium:** shadows on.
  - **High:** shadows and AO.
  - Low also draws the Floating Restaurant's water flat. Edge smoothing changes from the next match; everything else applies at once. Looping decorative motion (twinkling lights, sway, water, steam, lava) holds still when the operating system asks for reduced motion.

## 12. Audio

All sound effects are made with the WebAudio API at runtime, with no audio files and so no licensing issues. Sounds:
- footsteps, dash whoosh
- chop thunk, bubbling boil, sizzling fry, steam hiss, grill crackle
- pick-up pop, put-down tap
- serve ding, success jingle, expired-order buzzer
- burn-warning beeps, fire crackle, extinguisher hiss
- countdown ticks and GO, and the "hurry" figure at 30 s left
- car horn and passing car, a knock-out and the chef's return, walkers' steps
- wind, plank creak and lock
- eruption rumble and ember impact
- results fanfare (1, 2 or 3 stars)

Background music is a light, generated loop. When the match reaches its last 30 s, a short rising "hurry" figure sounds (on the effects volume) and the music glides from 108 to 150 beats per minute, with a kick on every beat and a shaker. A player who joins or rejoins after that moment starts in the fast music and hears no figure, and neither does anyone in a match shorter than 30 s. Volumes (master, music and SFX) are saved per account. Audio starts after the first click or key press, because browsers block autoplay.

## 13. Screens

- **Authentication:** Login, Register and "Forgot password?" with errors shown inline. A forgotten password is reset on one screen: the player enters the account's email, and the page moves on only when an account uses it. Next it asks for the 6-digit code from the mail, and nothing else. After the right code the same box grows to take the new password. The player then logs in with it. If the server can't be reached, a "can't reach the server" screen with Retry is shown instead of the login form.
- **Main menu:** Play (create or join a room), Profile, Match history, How to play, Settings, Logout.
- **Lobby:** room code with a copy button, 4 slots (name, chef preview, ready, host crown), the map picker (host only) with that map's difficulty for the current player count, and the Start button (host; enabled when everyone who is in is ready; a host who is alone in the room can start at once, without the ready flag, but waits while a disconnected teammate still holds a slot).
- **HUD:** orders across the top, then score with combo, the timer, a connection badge, name tags over chefs and progress rings over stations. Messages in the middle of the screen say "Ouch! Back in a moment…" to a knocked-out chef and "Eruption! Watch the shadows!" when one starts.
- **Results:** team score, stars, completed and failed orders, tips, a per-player table (Served, Chopped, Cooked, Washed), a personal-best badge, and for the host Play again and Back to lobby. Other players see "Waiting for host" and a Leave room button.
- **Profile:** username, display name, chef, total matches, best score and stars per level, recent matches.
- **Settings:** volumes, graphics quality, key bindings, fullscreen, language (English or Tiếng Việt).

The visual style is game-like: chunky rounded panels, food colours, bouncy buttons and a display font.

## 14. Out of scope (this release)
**Platform: PC (desktop and laptop) browsers only.** The owner decided (2026-12-17) that everyone will play on a PC, so no phone, tablet or touch support is planned or tested (no touch controls, no layouts for narrow portrait screens). Small desktop windows, down to 640×360, remain supported as a PC case. Macs and the Safari browser are not supported and not tested for now (nobody in the owner's group plays on a Mac); the game is built and tested in Chromium only (the real-browser passes and the end-to-end suite run in Chromium), and Firefox and Edge were not tested. Support is deferred: it is to be added later, if it is needed (when someone in the group plays on a Mac).

Public matchmaking, voice chat, friends, global leaderboards, ranked play, monetisation, AI chefs, a story (the chapters of §9 have none), map editor, inventories.

Also not in this release: email verification. An account's email is stored and must be unique but is not checked; the only mail the game sends is the password-reset code, and only on a server with a mail account set up.
