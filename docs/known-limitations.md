# Known limitations of Kitchen Chaos

This is a game for friends, and everything below is known and accepted for the first release. It was last checked against the code on 2026-12-24; the fixed bugs are not listed.

## Hosting and scale

- One server process holds every room and running match in memory, so the game cannot be spread over several servers.
- The room cap is global: the server holds at most 200 rooms (`LIMITS.maxRooms`) and then refuses `room:create` with `too_many_rooms`. Someone holding about 200 accounts could keep every place taken and block room creation for everyone. A room whose players have all disconnected keeps its place until the slot hold or the idle close ends. The real limits are the registration rate limit (5 accounts per hour per address) and one room per account.
- Behind a reverse proxy or tunnel the server must be told how many proxies there are (`TRUST_PROXY`); otherwise all visitors share one address for the rate limits. The game port must then be reachable only through the proxy.
- The same-origin check follows the Host header (or the trusted forwarded host). A LAN-only server is open to DNS rebinding; there is no allow-list of host names.
- In production the login cookie is `Secure`, so the game cannot be played over a plain `http://` LAN address such as `http://192.168.x.x`: a login does not stick. It needs HTTPS (a reverse proxy or a tunnel); `http://localhost` on the host machine itself is the one exception, in Chromium.
- The server listens on all network interfaces; there is no setting to bind one.
- The production container (`docker-compose.prod.yml`) was run end to end on one Windows PC with Docker Desktop, and reached through a Cloudflare quick tunnel on 2026-12-22. It was not tested on a Linux server, behind Caddy or nginx, or with players on other machines and networks; `docs/deployment.md` ("What was verified") lists what was and was not checked.
- The Docker base images are pinned by tag (`node:24-bookworm-slim`, `postgres:17-alpine`), not by digest, so a rebuild can pick up a newer image with the same tag.
- The production runtime image also contains the repository's development tools (pnpm's filtered install still installs the workspace root's development dependencies), so it is about 1 GB, roughly 300 MB more than it needs to be. It works.
- All measurements were made on one PC with the server on the same machine. Play over a slow or unstable network was not measured, and there is no input buffer: a chef whose input is late waits for it, so the others see it pause and catch up. After a gap of more than about 200 ms the inputs beyond that are lost with their key presses, and the own chef is moved to its place on the server.
- A network link that dies silently is noticed after about 7–8 s on average (5 to 10 s: the server pings every 5 s and each side allows 5 s more). A clean disconnect is noticed at once.
- If the server meets an internal error during a match, the match ends without a result and the room goes back to the lobby. If a room cannot be recovered, everyone returns to the menu without an explanation.

## Accounts and security

- Email addresses are not verified at registration. An account registered with an invented address cannot be recovered when its password is forgotten.
- Password reset needs a mail account on the server (`docs/deployment.md`, "Mail"). Without one, a production server answers that mail is unavailable, although the register screen still says the email is used to reset the password.
- Anyone who knows an account's address can use up its reset requests (3 in 15 minutes, 10 in 24 hours), or the five tries of its open code. They can also cancel an open reset by asking for a new code, even after the code was accepted: saving then fails and the player needs the newest code.
- The "Forgot password?" page tells whether an email has an account (the owner's decision). The request limits slow down trying many addresses.
- The whole server sends at most 200 reset mails in 24 hours, because Gmail limits sending. The limit is shared, so someone who uses it up on purpose stops password resets for everyone until it clears or the server is restarted. Logins are not affected. The page then says that mail cannot be sent right now (`mail_busy`).
- During a flood of reset requests the extra ones get the same answer, and the player has to try again later.
- Reloading the page on the code step goes back to the email step, and a new code is needed (this counts towards the 3 requests in 15 minutes).
- The reset and login limits are held in memory and start again when the server restarts.
- Sending through a real Gmail account has not been tested yet.
- Login failures are limited per account (5 in 15 minutes), so a person can use up another person's attempts for up to 15 minutes. A session lasts 14 days.
- Some limits are per address: 20 failed logins in 15 minutes, 5 new accounts an hour, 30 registration attempts an hour and 60 socket connections a minute. Friends behind one shared address share them: for example the sixth friend to register within an hour from the same house or LAN party is refused (`registrationsPerIp`). A refused registration (a taken name, say) does not count as one of the 5, only as an attempt (`registrationAttemptsPerIp`); a form with mistakes counts as neither. Workaround: register earlier, or from another connection. Everyone shares them when `TRUST_PROXY` is set too low (see `docs/deployment.md`).
- The limits on messages and waiting requests are per connection. Many connections at once, from many addresses, can still slow the server and every match on it.
- Logging in on a second device ends the first device's game connection within about a minute (the server re-checks sessions every 60 s; no end-to-end test covers this periodic re-check).
- Display names may contain look-alike characters, invisible ones beside visible ones, or direction overrides, and two players may have the same name. Control characters, and names with nothing visible in them, are refused; a name that was saved before the "nothing visible" rule keeps working until its owner renames it.

## Saving and restarts

- A finished match is saved right after it ends. If the database is unreachable the server tries six times (waiting 1, 2, 4, 8 and 16 s, about 31 s plus the time each attempt takes), then gives up on that match: the result is logged by match id and never written, and the Results screen keeps showing that the match is not saved yet.
- A result is also lost if the server crashes or restarts between the match ending and the save completing. A normal shutdown waits at most 5 s for saves in flight.
- A restart during a match loses the match, and nothing is written for it. Rooms and running matches live in memory by design; after a restart the old room code answers "no room with that code".
- Everything that was saved (accounts, best scores, stars, history, settings) lives in PostgreSQL and survives a restart. Sessions survive too, so players stay signed in.
- A room reads the host's progress when they create or join it. If the database does not answer then, only stage 1-1 is open; the server tries three more times within about half a minute and then stops, without a message. To read it again, leave the room and create a new one (reloading the page is not enough).
- A personal-best flag follows the order in which results were saved, which differs from the order played only if an earlier match kept failing to save.

## Gameplay and balance

- Star thresholds are estimates from a model (`docs/balance.md`), not tuned by real play, and may be too hard or too easy. In the Milestone 7 browser check no match reached a star, so stars on Profile and History were seen only as 0; the total-stars rule is proven by the integration tests.
- Results has no Thrown column; thrown items are saved but not shown.
- Chefs push each other, and the server alone decides the pushes, so a chef can look overlapped with another for a moment.
- A thrown item can slip between two diagonally touching walls. Some plain corner counters have no walkable side, so an item thrown straight at one is wasted (a missed throw never goes there). A missed ingredient is lost when no counter can take it: all are full, or the only free ones are the home places of the extinguisher or of cookware.
- On stages 3-2 and 3-7 the retracting plank moves a chef standing on it to the nearer deck (the How to play screen says so). A chef standing on the plank's landing tile blocks the cook on the other side.
- One-tile aisles, as in the Night Market stages, let two chefs block each other.
- Burn timing is the same on every level, so new players will burn food. So are the fire timings, the car's speed and the planks' turn.

- Only a few pop-up notices are kept waiting. When the queue is full of more important ones, a new one of the lowest rank is dropped and never shown.
- Solo play: the difficulty and star scores for one player are estimates that no person has tuned.
- The 30 stages were balanced by calculation and scripted players, not by people. The model does not count throws, hand-offs or chefs in each other's way. It also does not know the dish rack: it takes every dish from the stack. If every dish came from the rack, the 2 and 3 star scores of a team would move by up to about a fifth (on 3-2 with two players, the longest carry, they would be that much lower), and a lone player 5% slower than average would get a star on 6-2 in 10.5% of matches instead of all of them.
- One star is low on purpose. 3 stars alone is nearly out of reach for an average player on every stage, also on purpose: the model gives them in at most 1% of the matches, and in at most 10% (on 2-1) to a player who always serves the oldest order first. It can be done: the scripted chef of the tests, who never hesitates, gets 3 stars on every stage, but in only 6 of 80 matches on 6-5.
- 3 stars is easy on some early stages with 3 or 4 players: an average team that always serves the oldest order first gets them in at least half of its matches on 1-1, 1-2 and 2-2, and with 4 players also on 2-1 and 3-1. Not tuned until people have played them (`docs/balance.md`).
- **Alone, a slightly slower pace can cost the star altogether.** In the model the chance of a star for an average player alone goes from 23% to 0% on 6-4 when the player is 1% slower, from 97% to 0% on 5-4 at 2% slower, and from 100% to 0% on 4-5 at 5% slower.
- 6-1 is harder alone than before the dish rack, because its bin now stands farther from the boards: over 80 matches the scripted chef's median score fell from 144 to 124. The sink of 3-7 was moved too, to keep the stages in order of difficulty.
- A guest does not see the host's stars: locks follow the host, the stars on the stage cards are the guest's own. So "Win 1-2 first" can name a stage the host has already won.
- A match that could not be saved opens no stage.
- While a guest is reloading, the lobby shows the difficulty figures for one chef, although the host cannot start until the guest is back or the slot hold ends.
- Some texts still speak of a team when you play alone (for example "Team score" and "Great teamwork!" on Results, and the How to play tips about teammates).
- When a player hides the tab right after a dash, or the connection stalls during one, the others see the chef stop in the middle of the dash and finish it about a quarter of a second later. A walking chef slides 0.13 tile after the same pause.

## Chapters 4 to 6: walkers, cars, planks and fire

Network figures are from measurements made while the chapters were built; "each way" is the one-way delay.

**Playing and balance**

- **Winning alone is proven only as far as a script goes, and the late stages are sometimes not won by it.** The scripted chef plays through a player's own inputs, never dashes, makes one dish at a time, knows the timetable of every walker, car and plank, and knows of an ember only once its shadow shows. Orders wait about as long as one chef needs for one dish or two, so it loses an order in many matches it wins. On 80 seeds that were not used to choose any number, it ends without a star in 16 matches on 4-5, 14 on 5-5, 13 on 6-3, 11 on 2-5, 10 on 3-6, 10 on 6-5, 9 on 3-7, 9 on 6-4, 4 on 3-4, 4 on 6-1, 2 on 6-2 and 1 on 1-3, and in none on the other 18 stages: 103 of 2400 matches. With the waits from before they were halved it was 6 (1 on 6-3 and 5 on 6-5). These are one-off measurements (`docs/balance.md` has all 30 stages): the tests in the repository keep only 3 matches a stage, 5 more of 6-5 and a few matches that are not won. Nothing is locked behind 6-5, the last stage. Left for a playtest: fewer embers on 6-5 (3 instead of 4 about halved the failures in one measurement, but changes the stage for every team size), the time between a lone chef's orders, and the deadlines of a lone chef (seven stages already give more than the rest, `docs/balance.md`). By the balance model a person of average speed alone loses 1 to 3 orders a match on most stages. They get a star on 6-4 in only about 1 match of 4 and on 5-5 in 1 of 3, and lose 1-3 about once in five matches. Someone 10% slower hardly ever wins 4-5, 5-3, 5-4, 6-2, 6-3 or 6-4 alone. A slow pair (one and a half times the average time for a dish) mostly loses 5-5. The waits are this short on purpose; the tests hold the chances of an average player alone so that they get no worse unnoticed. That the script is never knocked out in the tests says nothing about how hard the roads are for a person.
- **The 2 and 3 star scores of 5-2 and 5-4 may be too low,** by up to 16–52% and 56–95%: two planks take turns between the same baskets, which the balance model counts cautiously (`docs/balance.md`).
- Alone, an average player finishes only about 3 dishes in a match on most stages from 3-4 on (4 in 4-1 and 4-2, 2 in 5-5 and 6-4), so 1 and 2 stars lie close together: 5 to 40 points apart on most stages.
- A dashing chef can glance off the corner of a station onto a road without steering there, and a walker's push can do the same to a chef who is dashing into a corner. A chef who walks or stands is never pushed onto a road. In measurements this happened 0 to 4 times in about 150 road crossings a match.
- A crossing painted on the road shows where to cross; it gives no protection from cars.
- While you spray upwards, the key hint is drawn over your own chef.
- A floor fire may light a neighbouring station in the very tick before it goes out by itself; whether that feels fair is for a playtest; removing it is a one-line change of the spread count.
- A chef whom an ember moves away can land across a counter or a corner of lava (at most 2.4 tiles).

**Over the network** (`docs/network-protocol.md` §5)

- **The knock-out is not predicted:** until the server's word arrives, a car seems to pass through your own chef. Fixing it means stopping the chef at the predicted hit and giving it a way back when the server disagrees.
- **Beside walkers on an uneven connection** (messages late by 0 to 2 ticks of 1/60 s), a chef who is pushed, walks against walkers or goes into a walker's back is corrected by at most 0.12 tiles; one who dashes back and forth against them by up to 0.45 (above 0.2 in under 0.1% of snapshots at 100 ms each way and under 2% at 250 ms). With rare long stalls (2% of messages 6 ticks late) at 250 ms, a chef who walks or dashes against walkers or goes into a walker's back is corrected by up to 1.3 tiles walking and 2.2 dashing; above 1.5 tiles the correction is one visible jump.
- **A floor fire going out while you press against it** moves your chef forward once: 0.07–0.10, 0.23–0.37, 0.65–0.79 and 1.91–2.05 tiles at 0, 50, 100 and 250 ms each way. The last is a visible jump, and it needs no jitter.
- On a badly stalling connection (2% of messages 12 ticks late), cars and walkers are set back in 0.9% of frames, and a car visibly hops back by more than half a tile. Rarely, an ember's landing ring shows again for a few ticks.
- After a stall the client sends 15 queued inputs at once but the server takes 12, which gives a correction of about 0.21 tiles. This is older than these chapters.

**Graphics**

- The renderer draws at most 12 walkers of one look and 4 vehicles per lane and kind; more would be left out without a warning, although they would still push and hit. The stages need at most 2 and 1, and a test guards it.
- The 3-tile plank uses 1,498 of its 1,500 triangles and all 4 of its draw calls, and the busiest frames in the renderer's audit use 139 or 140 of 140 draw calls from chapter 3 on. There is almost no room to add to either.
- Not measured: the cost of the lava and the sky on a weak graphics card.
- At High the kitchen floor under lamps is cooler (greyer) than at Medium, most visibly on the volcano.
- The colours at High rest on an internal switch of three.js (`isXRRenderTarget`, `apps/web/src/scene/sceneToneMapping.ts`), checked at r187; three is pinned to 0.187.0. When three is updated, look at lava, flames and lamps at High.
- On 6-5, what happens on the front row is half hidden by the front counters.
- On 5-5, the rail and rope of one turning plank cut visibly through the top of a corner counter for about 0.45 s of its turn.

## Graphics and performance

- There are short stutters: the level build takes 230–530 ms at match entry, the first switch to High quality during a match leaves one frame gap of about 130–180 ms (one later run of Milestone 12 had about 0.24 s between opening Settings and the change), and a switch to Medium costs one task of about 120–135 ms. In a cold browser at High the last countdown digit can appear up to about 170 ms late.
- A single long frame can still happen, rarely, on a fresh browser profile: in 1 of 9 four-player matches of 4-5 at 1366×768 the picture stood for about 1 s (and again for 0.4 s), with every WebGL program of the scene linked again while the PC was short of memory. It is not explained. The case of four windows on one PC was not measured again after the freeze fix.
- In a new browser profile, the first opening of a dialog during a match (Settings, the reconnecting overlay) may pause the picture briefly: dialogs keep their gradients, and Chromium compiles a shader once per drawing variant of a gradient in a rounded box. This was not measured.
- Frame times at High on 4-5 were not measured again after the two fixes of Milestone 12 (the order card's freeze and the colours at High).
- Edge smoothing changes only from the next match (Settings says so). Everything else applies at once.
- **The frame budget is used up.** The budget of 300,000 triangles and 140 draw calls counts the scene's objects in a single pass, and the tests hold it that way, in a busy frame of each stage with four chefs, 40 loose items, every one of the stage's dishes on the stacks, in the dirty return, the sink and the dish rack, one washed dish on its way to the rack, and the outline of the station that costs most. The most draw calls in chapters 1 to 6 are 130, 137, 139, 140, 139 and 140, so chapters 4 and 6 have none to spare. With a fire on every place that can burn, 3-7 draws 299,784 triangles and 139 calls, 216 triangles under the limit (3-6 draws 296,653, and 3-7 without a fire 290,348; measured on 2027-01-01, with the painted food). The next thing added to a station, a new dish or more items in the Floating Restaurant will not fit without saving elsewhere. The crates are nearly as full: a crate may use 3,500 triangles, and the rice noodle crate uses 3,492, the rice crate 3,372 and the lettuce crate 3,339. The count leaves out running water in the sink, which the game does not show (with it, 4-5, 6-2 and 6-3 would draw 141 calls), and lit stoves and grills (with them as well, 23 of the 30 stages would pass 140, 148 at the most). On the other side, the busiest real four-chef match measured (5-5, before the dish rack) drew only 87 calls in that pass. A real frame draws more on top: the shadows, and at High ambient occlusion and bloom too. The figures measured in a browser, here and below, are for all passes, so they are not the numbers the budget limits.
- The Floating Restaurant look at High draws the most (about 259,000 in one frame at the start of its last stage, playing alone; measured again on 2026-12-25, before the dish rack, the taller piles and the food redesign).
- Measured with four players on that stage, 1280×720 at High, all passes, on 2026-12-25 (before the dish rack, the taller piles and the food redesign): 282,815 triangles and 142 draw calls at the start; with a fire on all 16 places that can burn there, 294,755 and 165. (33 places could take fire, but only a stove or a grill lights one by itself, and fire passes only between places side by side that can burn, so 17 are never reached.) Only 11 things were in the kitchen: each food, pot or plate that is carried or lies about costs up to a few thousand triangles more, so a busy kitchen there can draw over 300,000 in all passes, with or without a fire.
- A fire costs about 750 triangles while at most eight burn, and all of them are drawn with leaner flames once more do: about 300 each, and at most 64 are drawn. On the last stage of the Volcano Rim (6-5), four players and 29 fires were measured at 157,581 triangles and 131 draw calls; all 31 that are possible there would be about 158,000, and 64 fires about 168,000, by calculation (before the food redesign).
- At the smallest supported window (640×360) the layout is cramped: the dish names on the order tickets are very small (the dish and ingredient pictures carry the meaning), the ingredient pictures are small, the "(you)" mark on the player's own name tag can be cut, Login, the Main menu, the lobby and the results scroll as pages, the sign-in plate covers one of the four chefs of the title picture, the small map does not draw the painted crossing of a road, and a toast can cover the controls hint or the Results title for a few seconds.
- The ring of a carried pot sits over the face of a chef who faces the camera.
- The lobby shows one picture per chapter, of its last stage's kitchen (1-1 shows the same picture as 1-3). The picture is cut a little at the top and the bottom, and the floor plan covers its lower right corner. These close-ups do not show the dish rack, except at the edge of the Night Market's; the floor plan does.
- Results does not say which dishes were served, only how many orders.
- A walking chef's name tag may pass over food on a counter. Once the chef stops, the tag moves clear within about two seconds where there is room, though its edge may still touch the food.
- The lighting was measured on one graphics card only. On weak integrated graphics, use the Low setting (not tried on such a machine).
- The console shows a `THREE.Clock` deprecation warning on match pages. It comes from a library and is harmless.

## Looks, round 4

The looks were judged from screenshots and the model gallery only: no person has looked at or played the result. Sound was not judged, the later looks had at most two players in a match, and steam at Low was not looked at. These were noted and left (the pot's ring and the frame budget are above):

- With all four vessels of the four-stove island (2-5) at work, its steam is at the upper limit of what was accepted; a puff can for a moment wash about half of an item held behind a pot pale.
- A faced plate stack, sink or dirty return shows two outlines, the square and the object's own shape.
- The pale warning smoke is faint under the cream and red awning; the red ring with the "!" carries the warning there.
- The crate signs of pork, beef and shrimp are all reddish; their pictures tell them apart.
- In the first seconds of a match a chef's name tag can lie over the crate signs.
- The round pictures on the lobby's chapter tabs are too small to read, and the lobby picture shows a tight crop of the kitchen.
- Profile, History, How to play and Settings are on a blurred backdrop, and an empty History is one line of text.
- At 1920×1080 the large portrait on Results is slightly soft.
- Not built: a reflection on steel, a lighter floor for the Night Market, a smooth sticker edge on food pictures shown large, and a larger in-match display at 2560×1440 (it stops growing at 1.5 times). The curry pictures asked to be stronger were drawn again with the food redesign and have not been judged since.
- Four game windows on one PC without a graphics card are not supported: drawn in software they share one graphics process, and a frame takes 0.2 to 0.5 s (seen in the end-to-end tests).

## Play notes 1: throws, washing, labels and sound

The changes made after the owner first played the game. No person has played or listened to the result yet. Balance is under "Gameplay and balance" and the frame budget under "Graphics and performance".

**Throws**

- From a balloon basket that has no counter of its own (5-4 with four players, 5-5 with three or four), a missed throw crosses the sky to another basket. This can save up to 6.5 s of walking on 5-4 and 15.7 s on 5-5, as an aimed throw on 5-5 already does.
- The item of a player who leaves or disconnects jumps to its counter without being seen on the way.
- Another player's missed throw can be drawn leaving from the wrong side if they turn within a twentieth of a second of throwing, and a thrown item can jump sideways for one frame after a quick turn.
- The "Q Throw" label takes everyone else as standing still, so it can be wrong about a teammate who is moving.
- The label over a teammate can touch a chopping board, grill or stove beside them: in 12 to 27% of throws at 640×360, and up to 24% in larger windows. Its pointer stays on the teammate. A throw label over a station does not move aside for the key prompt.

**Washing place, labels and prompts**

- In the sink, one, two and three dishes look alike: the edge of the basin and the faucet hide the lower ones.
- The 8th and 9th clean dish of a kind add no height to their pile. No stage has that many.
- A washed dish can be taken in the 0.45 s before it lands on the rack: it vanishes from the air into the chef's hands.
- When the rack chooses which kind of dish to give, a filled dish that is burnt, wrong or too late for its order still counts as a dish already about.
- In the smallest windows a dish count may hide while the key prompt or a throw label is up (for the prompt, 20 of 1,287 places a chef can stand, almost all at 640×360). On the Night Market at 640×360 the lower of the rack's two counts then hangs beside the sink instead.
- A key prompt can cover part of your own chef (more than a quarter of the chef in about 1 of 6 places at windows near 640×480, far fewer at other sizes), and at a stack right beside a serving window it can cover the arrow over that window.
- A dish count may cover part of your own chef's hat. Prompts at other stations hang up to about 0.6 tile above them. At 640×360 the key bar covers the prompts of the bottom row for about the first 20 s of a match.
- The arrow over the serving window may cover a teammate who stands at a window in the bottom row or on a side wall, and a teammate's score crosses it. At 640×360 it reaches about 5 px into the band of the top display.

**Sound**

- The "hurry" cue can be late or lost if the browser tab is hidden while the match passes the 30 s mark. Nobody has listened to it yet.

**Left in the code**

- The floor item is still part of the types and the network protocol, although nothing can lie on the floor, and the tuning value `dropReach` is no longer used.
- Two tests of the simulation and one of the renderer can need more than Vitest's default 5 s on a busy machine; `pnpm test` allows 20 s.

## Food models

Every ingredient and dish was redesigned in a hand-painted look (the red onion, the shrimp and the raw egg as the owner chose them). No person has played with the result.

- The painted light is baked into the vertex colours: it does not turn with a carried or thrown item, and it follows the stage's time of day only as far as the scene's own lights do.
- Burnt food is a charred copy of the shape. It no longer keeps a pale bone, yolk or fat as a cue, and burnt filled breads look nearly the same whatever is in them.
- The weakest looks: spring rolls and shrimp and lettuce rolls look alike at icon size, as do pork rolls and pork and noodle rolls (the noodles only show through the skin); chicken on phở and ramen is pale on pale noodles; raw chicken is the plainest model; rice paper has a bold green weave; cooked rice noodles are pale on the Busy Street's pale counter (a colour distance of 40 by the measure of the palette rule, which asks 45 of palette colours).
- The palette test "crate ingredients stand out from the counter top" still reads the old `FOOD` colours for the raw looks, not what the painted models show. Only the rule that green food is lighter than the Night Market's jade counter is measured on the built models.
- Dishes have no faces that look further down than the camera can see, with a margin of 15 degrees for a chef who leans with a carried dish. A running chef leans 14 degrees and a dashing chef 18, so for the fraction of a second of a dash a sliver of a missing under-face could show at the edge of the food. A margin of 20 degrees would cost about 2,500 triangles in the busiest frame, which the budget does not have.
- A crate of an ingredient whose raw look is glossy (egg, rice paper) draws with one more material than before. Every stage still fits in 140 draw calls.
- A model is built the first time it appears: 37 ms at the worst (a burnt filled bread; 25 ms for the slowest dish; measured on 2027-01-01 on one PC). The burnt copies are the slowest, because `charredCopy` (`geometry.ts`) still works out smooth normals through text keys; the painted toolkit has a faster way that could replace it.

## Controls and accessibility

- Tab, Escape, F1–F12, Ctrl, Alt, Meta, the context-menu key, Print Screen and the lock keys cannot be bound to an action; every other key can.
- The game is played with a keyboard. There are no touch controls.

## Browsers and devices

- The game is built for PC browsers only (desktop and laptop), by the owner's decision. There is no phone or tablet support and no touch control.
- It was built and tested in Chromium (the real-browser passes and the end-to-end suite). Edge is based on Chromium and is expected to work; Firefox was not tested.
- Macs and the Safari browser are not supported and not tested for now, because nobody in the owner's group plays on a Mac. Support is to be added later, if it is needed. A small fallback for a missing `requestIdleCallback` is in the code, unused and untested in a real Safari.

## Languages

- The game is in English and Vietnamese. The Vietnamese wording is a first version that the owner has yet to confirm; see the next section.

## Not yet judged by a person

These need a human to look, listen or play; the automated checks cannot decide them.

- Sound: the "done" sounds are about 2.3 dB quieter than the others by the loudness rule, and the fanfare balance, the volume sliders and the audibility of music were never judged by ear.
- Star thresholds and difficulty: a human team should play each stage with 2, 3 and 4 players and retune the numbers (they are data only). The same goes for the lone cook's burn pressure on the Floating Restaurant, the Night Market aisles and the burn timing.
- The dishes of Milestone 10 and the stages of Milestones 11 and 12 have been played by test scripts only.
- Chapters 4 to 6 have been run in a real browser by scripts only, never played or looked at in a running game by a person. That pass did not check: a match to its natural end, stages 5-2, 5-4, 6-2 and 6-4 in play, a reload while embers fall, a slow or stalling network, or another graphics card or browser.
- The new sounds were measured but nobody has listened to them. The eruption rumble is 3.3 dB above the strongest older sound over 400 ms (−12.2 against −15.5 dBFS); its peaks are not higher.
- Some looks await the owner's eye: carried items facing up, the burn-warning badge over burnt food, the dark smoke above a fire, cooked rice and noodles on pale dishes, the 31 dishes and the filled breads in the painted look, and its two changes to what was accepted (the carrot on the bánh mì special and the lighter chopped herbs).
- Play over a real network, and the Low quality preset on a weak PC, were not tried.
- Vietnamese wording: the strings in `apps/web/src/i18n/vi.ts` still await the owner's confirmation (prompts, How to play tips, lobby announcements, Settings, Results and History labels, dish, level and chef names, and the names, stage texts, tips and messages of chapters 4 to 6).
- Never checked in a browser pass: the fullscreen toggle, Vietnamese room-code entry with a Telex input method, autofill, a catch on the Starter Kitchen, and three players on the Floating Restaurant.
