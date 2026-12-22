# Milestone 10: more dishes

**Status:** approved by the owner on 2026-12-22; done. The gate passed on 2026-12-22 at bd57a48 (results in [implementation-plan.md](../implementation-plan.md)).

**Goal:** every kind of dish gets variants of 2 to 4 ingredients, so that orders differ from each other and an easy kitchen can really be easy. The three kitchens of today stay and get new menus. Stages and chapters follow in [Milestone 11](milestone-11.md).

## The owner's request

- Each dish has its own variants (bread + pork, bread + egg, bread + lettuce + pork, bread + cucumber + lettuce, bread + cucumber + pork, and so on for the other dishes).
- A dish has 2 to 4 ingredients. The early kitchens use 2 or 3, and 4 come later.

## Dishes

Six families, 37 dishes: 8 with two ingredients, 17 with three, 12 with four. All use the 18 ingredients and the cooking methods the game already has.

### Bánh mì (plate, starts with grilled bread)

| Vietnamese | English | On top of the bread | Total |
|---|---|---|---|
| Bánh mì thịt | Pork bánh mì | grilled pork | 2 |
| Bánh mì trứng | Egg bánh mì | fried egg | 2 |
| Bánh mì thịt xà lách | Pork & lettuce bánh mì | grilled pork, lettuce | 3 |
| Bánh mì thịt dưa chuột | Pork & cucumber bánh mì | grilled pork, cucumber | 3 |
| Bánh mì trứng dưa chuột | Egg & cucumber bánh mì | fried egg, cucumber | 3 |
| Bánh mì rau | Veggie bánh mì | cucumber, lettuce | 3 |
| Bánh mì đặc biệt (today's bánh mì) | Special bánh mì | grilled pork, cucumber, carrot | 4 |
| Bánh mì thịt trứng | Pork & egg bánh mì | grilled pork, fried egg, lettuce | 4 |

### Rice (plate, starts with boiled rice)

| Vietnamese | English | With the rice | Total |
|---|---|---|---|
| Cơm trứng | Egg rice | fried egg | 2 |
| Cơm thịt nướng | Grilled pork rice | grilled pork | 2 |
| Cơm chiên cà rốt | Carrot fried rice | fried egg, carrot | 3 |
| Cơm chiên hành | Onion fried rice | fried egg, onion | 3 |
| Cơm thịt nướng dưa chuột | Pork & cucumber rice | grilled pork, cucumber | 3 |
| Cơm chiên thập cẩm (today's fried rice) | Special fried rice | fried egg, carrot, onion | 4 |
| Cơm thịt nướng trứng | Pork & egg rice | grilled pork, fried egg, cucumber | 4 |

### Phở (bowl, starts with broth and rice noodles)

| Vietnamese | English | In the bowl besides | Total |
|---|---|---|---|
| Phở không người lái | Plain phở | nothing | 2 |
| Phở bò | Beef phở | beef | 3 |
| Phở gà | Chicken phở | boiled chicken | 3 |
| Phở bò đặc biệt (today's phở bò) | Special beef phở | beef, herbs | 4 |
| Phở gà đặc biệt | Special chicken phở | boiled chicken, herbs | 4 |

### Rolls (plate, starts with rice paper)

| Vietnamese | English | Inside | Total |
|---|---|---|---|
| Cuốn tôm | Shrimp rolls | steamed shrimp | 2 |
| Cuốn tôm xà lách | Shrimp & lettuce rolls | steamed shrimp, lettuce | 3 |
| Cuốn chay | Veggie rolls | lettuce, cucumber | 3 |
| Cuốn thịt nướng | Grilled pork rolls | grilled pork, lettuce | 3 |
| Gỏi cuốn (as today) | Fresh spring rolls | steamed shrimp, lettuce, rice noodles | 4 |
| Cuốn thịt nướng bún | Pork & noodle rolls | grilled pork, lettuce, rice noodles | 4 |

### Ramen (bowl, starts with broth and wheat noodles)

| Vietnamese | English | In the bowl besides | Total |
|---|---|---|---|
| Mì nước | Plain ramen | nothing | 2 |
| Mì trứng | Egg ramen | boiled egg | 3 |
| Mì gà | Chicken ramen | boiled chicken | 3 |
| Mì tôm tươi | Shrimp ramen | steamed shrimp | 3 |
| Mì ramen đặc biệt (today's ramen) | Special ramen | boiled egg, boiled chicken | 4 |
| Mì tôm trứng | Shrimp & egg ramen | steamed shrimp, boiled egg | 4 |

### Curry (plate, starts with boiled rice and curry sauce)

| Vietnamese | English | With them | Total |
|---|---|---|---|
| Cơm cà ri | Curry rice | nothing | 2 |
| Cà ri gà | Chicken curry | boiled chicken | 3 |
| Cà ri khoai tây | Potato curry | boiled potato | 3 |
| Cà ri gà khoai tây | Chicken & potato curry | boiled chicken, boiled potato | 4 |
| Cà ri chay | Veggie curry | boiled potato, boiled carrot | 4 |

Today's curry rice has 5 ingredients. It is replaced by the two of 4.

## Rules

- **Serving stays exact.** A plate must match an open order. Bread with pork does not fill an order for bread, pork and cucumber, and the other way round. A chef may stop early or add one more ingredient, which makes reading the order card part of the game.
- **A finished smaller dish can still grow.** Bread with pork on a plate already looks like Bánh mì thịt; with cucumber it becomes Bánh mì thịt dưa chuột, as long as that dish is on the kitchen's menu.
- **Points and time follow the work.** As built: two ingredients give 10 or 12 points; three give 15, 17 or 20; four give 22, 25 or 28. Both ramens of four and fresh spring rolls give 22; before, the special ramen gave 30 and the spring rolls 25. The numbers come from the balance model, which counts chopping, cooking and walking (`docs/balance.md` lists them per dish).
- **Menus are short.** One kitchen offers 4 to 6 dishes, not all 37, so that players can learn them and the counters keep enough crates.
- **No two dishes have the same contents** in the same container. A new content check enforces this.

## Menus of today's kitchens (until Milestone 11)

| Kitchen | Dishes | Ingredients |
|---|---|---|
| Starter Kitchen | Bánh mì thịt, Bánh mì trứng, Bánh mì thịt dưa chuột, Cơm trứng, Cơm chiên cà rốt, Cơm thịt nướng dưa chuột | 2–3 |
| Night Market | Phở bò, Phở bò đặc biệt, Bánh mì thịt xà lách, Bánh mì đặc biệt, Cuốn tôm xà lách, Gỏi cuốn | 3–4 |
| Floating Restaurant | Mì gà, Mì ramen đặc biệt, Cà ri gà, Cà ri gà khoai tây, Cuốn tôm xà lách, Gỏi cuốn | 3–4 |

The Starter Kitchen also becomes easier for every player count: slower orders, longer deadlines and lower star scores (1 star is 40% of an average team's score there, 60% elsewhere). At 4 players the model's average team runs slightly short of orders. The Starter Kitchen lost its onion crate and the Floating Restaurant its carrot crate, which no dish on their menus needs.

## How it is built

- `RecipeDef` gets a `family`. The content check refuses fewer than 2 or more than 4 ingredients, and duplicates.
- **Models:** today each dish has one hand-made model. Each family gets one builder that shows exactly what is in the dish: no pork, no pork in the bread. Order icons are pictures of these models, so they follow by themselves. As built, some of the six old dishes look different: the bánh mì is opened towards the camera, spring rolls show a cut roll, and no dish shows something it does not contain.
- **Order card:** the ingredient icons stay the main way to tell variants apart. Names get longer, so the card must hold the longest Vietnamese name.
- **Engine, network and database:** no change expected. Rules for plates, serving and orders already work from the recipe data.

## Tasks

- [x] **10.1 Dishes as data:** families, 37 recipes, checks, names in English and Vietnamese.
- [x] **10.2 Dish models:** six family builders, icons, size limits per model; a sheet with pictures of all 37 for the owner.
- [x] **10.3 Order cards and menus on screen:** card, lobby menu list, How to play.
- [x] **10.4 Balance:** menus, points, deadlines and star scores for 1 to 4 players; the scripted solo chef serves every dish of every kitchen in time.
- [x] **10.5 Documents and gate:** full test run, real-browser pass with 1, 2 and 4 players, push.

**Done when:** all 37 dishes can be cooked and told apart on the order card at 640x360 and larger, every kitchen offers at least 4 dishes, the Starter Kitchen has none with 4 ingredients, and the full gate passes.

## Not included

New ingredients, new cooking methods, and choosing the menu in the lobby.
