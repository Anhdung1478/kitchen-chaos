# Milestone 11: chapters and stages

**Status:** approved by the owner on 2026-12-22. Needs [Milestone 10](milestone-10.md).

**Goal:** the game is played stage by stage. There are three chapters with the themes of today's three kitchens and 3, 5 and 7 stages. A stage opens only after the one before it is won.

## The owner's request

- Win an easy stage to reach a harder one; no free choice of any kitchen at the start.
- Three chapters in the themes of today, each with 3 to 10 stages; for now 3, 5 and 7.
- Early stages use dishes of 2 or 3 ingredients; dishes of 4 come later.

- Added on 2026-12-22: grilled bread can be filled without a plate, with at most 3 different, ready ingredients. Serving still needs a plate.
- Added on 2026-12-22: one account can have all stages open, for testing.

## Filling the bread

- Grilled bread holds up to 3 different fillings in the hand, on a counter or on the floor. Only bread can do this, and not while it lies on a grill.
- A filling must be ready (grilled pork, fried egg, chopped vegetables) and fit a bánh mì on the kitchen's menu: the same check as on a plate.
- It works in both directions, also with the pan. Filled bread moves onto a plate as a whole, and only a plate can be served. Points and washing do not change.
- Filled bread cannot be thrown, grilled or chopped. The trash destroys all of it.

## Winning and unlocking

- **A stage is won with at least 1 star.** Two and three stars are for pride and for replaying.
- **Open stages run from 1-1 to the first stage the player has not won yet.** Stage 2-1 opens after 1-3. Won stages inside that range can always be played again.
- **Progress belongs to the account** and is the same for solo and group play. Star scores already differ per number of players.
- **In a room, the host's progress counts:** the system opens the stages from the host's own progress, and friends can join whatever theirs is.
- **Everyone in the team gets the match in their history and the stars in their own progress,** even on a stage that is not open for them yet. Someone who helps win 2-4 before winning 1-1 keeps those stars, but as host they still start at 1-1. Once they have won everything before 2-4, that stage already counts as won, and 2-5 opens too.
- **If the host leaves,** the new host's progress counts. A stage that is not open for them changes to their furthest open one, with a message.
- **The server decides.** It refuses a locked stage, whatever the browser sends.
- **For testing:** a server setting `UNLOCK_ALL_STAGES=true` opens everything. Off by default.

- **All stages open for one account:** a flag in the database, set by a local command. That player's stars and history stay true to what they played, and everyone else unlocks normally.

The game already saves the best stars per account and stage, so the flag is the only database change. No account has a finished match yet, so there is no old progress to convert.

## Stages

Each stage has its own kitchen layout in its chapter's look. Today's three kitchens become the last stage of each chapter. The first stages are small and slow, and every stage adds one thing.

### Chapter 1: Bếp Tập Sự (Starter Kitchen), 2–3 ingredients

| Stage | What is new | Dishes (ingredients) | Time |
|---|---|---|---|
| 1-1 | Chop, grill, serve | Bánh mì thịt (2), Bánh mì thịt dưa chuột (3) | 3:00 |
| 1-2 | Frying pan | Bánh mì trứng (2), Bánh mì thịt xà lách (3), Bánh mì rau (3), Bánh mì trứng dưa chuột (3) | 3:30 |
| 1-3 | Pot; two families at once (today's kitchen) | Cơm trứng (2), Cơm thịt nướng (2), Cơm chiên cà rốt (3), Bánh mì trứng (2), Bánh mì thịt dưa chuột (3) | 4:00 |

### Chapter 2: Chợ Đêm (Night Market), 4 ingredients from stage 2-4

| Stage | What is new | Dishes (ingredients) | Time |
|---|---|---|---|
| 2-1 | Bowls and broth | Phở không người lái (2), Phở bò (3), Phở gà (3) | 4:00 |
| 2-2 | Steamer | Cuốn tôm (2), Cuốn tôm xà lách (3), Cuốn chay (3), Bánh mì thịt xà lách (3) | 4:00 |
| 2-3 | Narrow aisles | Phở bò (3), Phở gà (3), Cuốn chay (3), Cuốn thịt nướng (3) | 4:00 |
| 2-4 | First dishes with 4 | Phở bò (3), Phở bò đặc biệt (4), Cuốn tôm xà lách (3), Bánh mì đặc biệt (4) | 4:30 |
| 2-5 | Everything together (today's kitchen) | Phở bò đặc biệt (4), Phở gà đặc biệt (4), Bánh mì đặc biệt (4), Cuốn thịt nướng (3), Gỏi cuốn (4) | 4:30 |

### Chapter 3: Nhà Hàng Nổi (Floating Restaurant), from 2–3 up to 4

| Stage | What is new | Dishes (ingredients) | Time |
|---|---|---|---|
| 3-1 | Two decks, fixed bridge | Mì nước (2), Mì trứng (3), Mì gà (3), Cuốn tôm xà lách (3) | 4:00 |
| 3-2 | The moving gangplank, slow | Cơm cà ri (2), Cà ri gà (3), Cà ri khoai tây (3), Cuốn thịt nướng (3) | 4:30 |
| 3-3 | More pots to watch | Mì tôm tươi (3), Mì gà (3), Mì ramen đặc biệt (4), Cơm chiên hành (3) | 4:30 |
| 3-4 | Long cooking, few stoves | Cà ri gà khoai tây (4), Cà ri chay (4), Cơm thịt nướng dưa chuột (3), Cơm chiên thập cẩm (4) | 4:30 |
| 3-5 | Wide water: throw and pass | Mì tôm trứng (4), Mì ramen đặc biệt (4), Gỏi cuốn (4), Cuốn chay (3) | 5:00 |
| 3-6 | Rush: orders come faster | Bánh mì thịt trứng (4), Cơm thịt nướng trứng (4), Cơm chiên thập cẩm (4), Cuốn thịt nướng bún (4), Cuốn tôm xà lách (3) | 5:00 |
| 3-7 | Final stage (today's kitchen, today's gangplank) | Mì ramen đặc biệt (4), Mì tôm trứng (4), Cà ri gà khoai tây (4), Gỏi cuốn (4), Cuốn thịt nướng bún (4) | 5:00 |

Every one of the 37 dishes appears in at least one stage; a check enforces this.

## Difficulty

- Every stage has its own numbers for 1, 2, 3 and 4 players: time between orders, orders at once, deadlines, plates and star scores.
- **One star is easy on purpose,** because it opens the next stage. It is set on its own, not as a share of the 2 and 3 star scores. It is the smaller of two scores: a share of what an average team of that size scores (25% in Chapter 1, 33% in Chapter 2, 40% in Chapter 3), and what a slow team scores that serves one dish every 40 s in Chapters 1 and 2 and every 35 s in Chapter 3. It is never less than two served dishes.
- **Two and three stars are the challenge for teams.** They are tuned for 2 to 4 players and may be far above the first star.
- **Three stars alone are not promised.** Some stages have obstacles (split decks, a moving gangplank, long walks) that suit a team. There, even an expert may reach only 1 star alone and 3 stars with friends. Every stage can still be won alone with 1 star, so nobody gets stuck.
- The balance model estimates every number and must show the stages of a chapter getting harder. A scripted solo chef must win each stage with at least 1 star. Real tuning comes from the owner's play.

## Screens

- **Lobby:** the kitchen picker becomes three chapters with their stages, each showing its number, name, stars and a lock when closed. A locked stage says what opens it ("Win 1-2 first"). A new room starts at the host's next unwon stage.
- **Results:** "Stage won" or "Not yet: 1 star needs X points". After a win the host gets a **Next stage** button beside Play again, and new stages are announced to each player.
- **Main menu and profile:** progress such as "Stage 2-3" and total stars out of 45.
- **Match history:** stage number and name.
- All texts in English and Vietnamese.

## How it is built

- **Content:** a list of chapters with ordered stages. A kitchen gets a `theme`, because the renderer now takes its look, light and decoration from the kitchen's name. The three kitchens of today keep their ids, so the look and the tests stay.
- **Layouts:** 12 new ones. The existing checks run on each: every dish can be made, every station can be reached, for 1 to 4 players and with the gangplank in or out.
- **Server:** loads each player's progress when they enter a room, checks it when a stage is chosen and again at the start, and refreshes it after a saved match. New error `level_locked`.
- **If a result cannot be saved,** nothing opens, and the results screen says so, as it does today.

## Tasks

- [x] **11.1 Filling the bread** without a plate.
- [x] **11.2 Chapters and themes as data;** the renderer uses the theme instead of the kitchen's name.
- [x] **11.3 Chapter 1 layouts** (1-1, 1-2) and their numbers. **The owner tries Chapter 1 here,** before the other ten are built. (The owner's own try of Chapter 1 is still open.)
- [x] **11.4 Unlocking on the server,** with the flag for one account and tests for host change, rematch and a locked stage.
- [x] **11.5 Screens:** picker, results, menu, profile, history.
- [x] **11.6 Chapter 2 layouts** (2-1 to 2-4).
- [x] **11.7 Chapter 3 layouts** (3-1 to 3-6).
- [x] **11.8 Balance** of all 15 stages for 1 to 4 players, with the solo check.
- [x] **11.9 Documents and gate:** full test run; in a real browser, Chapter 1 won in order from a new account, one stage of each other chapter, host change, 1, 2 and 4 players; push. (Gate passed on 2026-12-22 at 3bf85b2; the real-browser pass was scripted, not human play. Results and gaps: [implementation-plan.md](../implementation-plan.md).)

**Done when:** bread can be filled without a plate, a new account starts with only 1-1 open and opens stages by winning them, all 15 stages can be won alone and in a group, a locked stage cannot be started by any means, and the full gate passes.

## Not included

A story, a walkable world map, new mechanics, boss stages, buying or skipping stages, and rankings between players.
