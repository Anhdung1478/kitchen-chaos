# Milestone 9: single player and password reset

Design approved by the owner on 2026-12-22. Two independent features. The game rules, the look and the production set-up otherwise stay as they are.

## A. Single player (rooms of 1–4)

**Goal:** one player creates a room and starts at once, without a second account.

- `MIN_PLAYERS` becomes 1. The server's `LIMITS.minPlayersToStart` is taken from it, so the rule exists once.
- **Ready:** when the host is the only player holding a slot, `room:start` needs no ready flag, and the lobby shows no "ready first" hint. If another player is disconnected but still inside the slot hold, a host who is the only one connected cannot start or play again (`not_enough_players`, "Your teammate is reconnecting"), so a guest who is reloading is not thrown out; when the hold ends the host can start at once. With two or more connected players everyone must be ready, as before. The server is the judge; `lobbyRules.ts` mirrors it.
- **Results:** Play again works for one player, under the same rule. On the results screen a slot is held until the host goes back to the lobby.
- **Difficulty:** every level gets a profile `"1"`; the schema requires it. Player-count types become `1 | 2 | 3 | 4` through one shared type instead of repeated unions. `orderInterval`, `maxActiveOrders`, `recipeWeights`, `deadlineMultiplier` and the plate and bowl counts are chosen so one chef can keep up: slower orders, easier dishes, longer deadlines. `starThresholds` come from the balance model (`packages/game-core/scripts/balance.ts`), extended to one player. The 2, 3 and 4 player profiles do not change.
- **Solvable alone:** a headless test on the real engine lets one scripted chef cook and serve every dish of every level's menu, at that level's 1-player profile, inside the order's deadline and without teleporting. This includes crossing the Floating Restaurant gangplank and washing a dirty plate or bowl. If a dish cannot be done, the profile changes, not the rules.
- **Saving:** solo matches are saved like any other and count towards the same personal best per level.
- **Leaving:** if the only player disconnects, the existing slot-hold and empty-room rules apply; a test covers reconnecting to a solo match.
- Texts that say "2–4 players" or "at least 2 chefs" change in English and Vietnamese.

## B. Password reset by emailed code

**Flow:** Login → "Forgot password?" → enter the email → a 6-digit code arrives → enter the code and a new password → back to Login with a success message. The code is typed on the site; the mail contains no link. **(Replaced: see "Second version of the reset".)**

### API (`/api/auth`, same origin check, body limits and `noStore` as the other auth routes)

**This table is replaced: see "Second version of the reset".**

| Route | Body | Answers |
|---|---|---|
| `POST /password-reset/request` | `{ email, language: "en" \| "vi" }` | `202 {}` whether or not the account exists; `400` validation; `429 too_many_attempts`; `503 mail_unavailable` when no mail sender is configured |
| `POST /password-reset/confirm` | `{ email, code, newPassword }` | `204`; `400 invalid_reset_code` for a wrong, expired, used, replaced or never-issued code alike; `400` validation (same password rules as registration); `429 too_many_attempts` |

### Rules

- The code is 6 random digits from `node:crypto`, valid for 10 minutes, usable once. A new request replaces the old code. There is one row per user.
- Only an Argon2 hash of the code is stored (existing `PasswordHasher`): a plain digest of six digits could be reversed at once.
- Five wrong tries end a code. The try is counted in the database, atomically, before the code is checked, so parallel guesses cannot pass the limit.
- Limits: requests 3 per email in 15 minutes and 10 per email in 24 hours, 10 per address in an hour; confirmations 20 per address in 15 minutes. Limits are keyed by the typed email, so they say nothing about whether an account exists. **(The last sentence and the confirmation limit are replaced: see "Second version of the reset".)**
- Server-wide bounds: at most 200 reset mails in 24 hours; at the limit no new code is stored, so an earlier code stays valid. The work behind a request runs at most 2 at a time, with at most 50 waiting; further requests are dropped. Both cases still answer `202`, and each is logged at most once a minute. **(What the request answers in these two cases is replaced: see "Second version of the reset".)**
- **No account disclosure:** the request answers before any look-up, hashing or sending finishes, and the confirmation of an unknown email costs one dummy verify. **(Replaced: see "Second version of the reset".)**
- **Success** is one transaction: new password hash, every session of the user deleted, the reset row deleted. Then every live socket of those sessions is disconnected and the account's login-failure limits are cleared. The user logs in again; the reset does not log them in.
- Expired rows are deleted with the existing session purge.
- Logs carry outcomes, a user id and error classes only: never an email address, a code or a mail body. The one exception is the development sender below.

### Sending mail

- A small `Mailer` interface with three senders: SMTP (`nodemailer`, free and MIT-licensed), a development sender that prints the code to the server console, and an in-memory one for tests.
- Settings: `SMTP_HOST` (default `smtp.gmail.com`), `SMTP_PORT` (default `465`, TLS), `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` (default `SMTP_USER`). User and password go together: only one of them set is a start-up error.
- Without them, development uses the console sender and production answers `503 mail_unavailable`. The console sender can never run with `NODE_ENV=production`; tests never send real mail.
- Subject and text are in the language of the page, plain text plus simple HTML, no images, no link.
- Sending has a timeout and runs after the answer; a failure is logged by class and the player can ask again.

### Web

- `/forgot-password`, two steps on one screen, linked from Login. Step two shows the email, a code field (numeric, one-time-code autofill), the new password with the registration rules, "Send again" with a 60-second countdown, and "Use another email". **(Replaced: see "Second version of the reset".)**
- Step one always says "If this email has an account, we sent a code." **(Replaced: see "Second version of the reset".)**
- English and Vietnamese, keyboard and focus rules, and the existing form components.

### Known limits

Accounts registered with an invented address cannot be recovered. Anyone can use up an email's request limit for a day. Gmail limits how many mails an account sends per day, so the server sends at most 200 reset mails in 24 hours. That limit is shared: someone who uses it up on purpose stops password resets for everyone until it clears or the server is restarted (logins are not affected). During a flood of requests extra ones are dropped without notice, and the player has to press "Send again". **(The last sentence, about dropped requests, is replaced: see "Second version of the reset".)**

## Second version of the reset (2026-12-22)

**Owner's decision:** the page moves on only when the email belongs to an account, the next step asks for the code alone, and after the right code the same box grows for the new password. So the page now tells whether an email has an account. This replaces the matching parts of section B; the rest of section B still holds.

### Contract (`/api/auth/password-reset`)

| Route | Body | Answers |
|---|---|---|
| `POST /request` | `{ email, language }` | `202 {}` when the account exists and the mail is queued; `404 email_not_found`; `400` validation; `429 too_many_attempts`; `503 mail_unavailable` (no sender); `503 mail_busy` (the queue is full or the day's mails are used up) |
| `POST /verify` (new) | `{ email, code }` | `200 { resetToken }`; `400 invalid_reset_code` (wrong, expired, used, replaced or never issued); `400` validation; `429` |
| `POST /confirm` | `{ resetToken, newPassword }` | `204`; `400 invalid_reset_code` (token unknown, used, replaced or expired); `400` validation (with `same_as_username` the token stays usable); `429` |

- The request limits still apply before the look-up and count unknown addresses too, so addresses cannot be probed in bulk. The account is looked up before the answer; the mail is still sent after it.
- Verify and confirm each allow 20 tries per address in 15 minutes.

### Token

The right code is spent at once, also under parallel requests, and is exchanged for a random 256-bit token, valid for 10 minutes and stored only as a hash. Only the token changes the password. Wrong codes typed afterwards do not destroy it. A new request replaces both the code and the token. The token is never logged or put in a URL.

### Screen states (`/forgot-password`, one box)

1. **Email.** The player moves on only after `202`. `email_not_found` is an error on the email field; `mail_busy` is a form error.
2. **Code.** The email line, the code field, "Send", "Send again" with its countdown, and "Use another email". No password field.
3. **Same box, extended,** after the right code. The code field stays, locked and shown as accepted; the new password field takes the place of "Send"; the box grows downward for "Save new password"; "Send again" is gone. Focus moves to the password field and the change is announced; no animation with reduced motion.

Saving leads to Login with the success message. If the token has expired, the screen returns to state 2 with an empty code field, says that a new code is needed and offers "Send again" at once.

"If this email has an account" is replaced by "We sent a code to your email."

**Result (2026-12-22, at c052600):** eslint, typecheck and prettier clean; `pnpm test` 370 files / 6812 tests; `pnpm test:integration` 15 files / 350 tests; `pnpm e2e` 28 of 28 in 14 spec files; `pnpm e2e:prod` 3 of 3. `verify` also runs a dummy check when no code is open, and a `mail_busy` answer gives the per-email requests back (c052600). The browser pass of this version passed (English and Vietnamese, 640x360 to 1920x1080, keyboard only and mouse only, and a 2-player match). Real mail, the 10-minute expiry and `mail_busy` were not tried in the browser.

## Tasks

- [x] **9.1 Single player**: shared rule, server, content profiles, balance model, engine test, lobby, texts, tests.
- [x] **9.2 Password reset, server**: shared schemas, migration, service, routes, mailer, settings, Compose and `.env.example`, unit and integration tests.
- [x] **9.3 Password reset, web**: screen, API client, texts, tests.
- [x] **9.4 End-to-end**: a solo match from an empty lobby to "Result saved"; a full reset with the code read from a test-only sender; the old password and old sessions refused.
- [x] **9.5 Documents and gate**: game design, protocol, database schema, deployment (Gmail set-up), known limitations, README; full gate and a real-browser pass; push. (Result, 2026-12-22 at 03cd08f: eslint, typecheck and prettier clean; `pnpm test` 370 files / 6785 tests; `pnpm test:integration` 15 files / 342 tests; `pnpm e2e` 28 of 28; `pnpm e2e:prod` 3 of 3; the real-browser pass passed. The push was still to be done when this was written.)

**Done when:** one logged-in player can play and save a match on all three levels, and a player with a real address can reset a forgotten password with an emailed code.

Where this stands (2026-12-22):

- Solo on all three levels: verified. Full solo matches were played and saved in the browser on Starter Kitchen, Night Market and Floating Restaurant, the last one with a reload in the middle. A headless test cooks and serves every dish of every level alone. The end-to-end solo match runs on the test kitchen.
- Password reset: verified with the development and test senders. Delivery to a real address through Gmail has not been tested.
