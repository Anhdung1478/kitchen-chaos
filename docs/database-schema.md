# Kitchen Chaos — Database Schema

PostgreSQL 17, accessed through Prisma 7. The schema file is `prisma/schema.prisma`, and changes go through Prisma migrations (`prisma migrate dev` in development, `prisma migrate deploy` in production).

Prisma is pinned to the 7.x line. When this was written, the npm `latest` tag pointed at an 8.0 release candidate, and this project doesn't build on pre-releases.

Only accounts and finished results are stored. Rooms and running matches live in server memory, and nothing is written per movement, animation or tick.

## 1. Entity overview

```
User 1───1 PlayerProfile
User 1───1 PlayerSettings
User 1───* Session
User 1───0..1 PasswordReset
User 1───* MatchParticipant *───1 Match
User 1───* LevelProgress
```

## 2. Prisma models

```prisma
// Prisma 7 layout: the generated client is written into the server app, the
// connection URL lives in prisma.config.ts (read from DATABASE_URL), and the
// client connects through the pg driver adapter (@prisma/adapter-pg).
generator client {
  provider = "prisma-client"
  output   = "../apps/server/src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

model User {
  id            String   @id @default(uuid()) @db.Uuid
  /// As typed by the user (3–20 chars: letters, digits, underscore).
  username      String   @db.VarChar(20)
  /// Lowercased copy. Uniqueness is case-insensitive.
  usernameLower String   @unique @db.VarChar(20)
  /// Stored lowercased and trimmed.
  email         String   @unique @db.VarChar(254)
  /// Argon2id PHC string. Never a plaintext password.
  passwordHash  String
  /// Every stage is open for this account, for testing. Set by `pnpm account:all-stages`.
  allStagesOpen Boolean  @default(false)
  createdAt     DateTime @default(now()) @db.Timestamptz(3)
  updatedAt     DateTime @updatedAt @db.Timestamptz(3)

  profile       PlayerProfile?
  settings      PlayerSettings?
  sessions      Session[]
  passwordReset PasswordReset?
  participations MatchParticipant[]
  levelProgress LevelProgress[]
}

model PlayerProfile {
  userId          String   @id @db.Uuid
  displayName     String   @db.VarChar(24)
  /// Chef preset id from game-content, e.g. "tomato".
  chefId          String   @default("tomato") @db.VarChar(32)

  // Lifetime statistics, updated once per finished match.
  matchesPlayed   Int      @default(0)
  ordersCompleted Int      @default(0)
  ordersFailed    Int      @default(0)
  totalScore      Int      @default(0)
  bestScore       Int      @default(0)
  /// Sum of each level's highest star rating.
  totalStars      Int      @default(0)

  /// Free-form profile preferences (e.g. favourite level). Validated by zod.
  preferences     Json     @default("{}")
  updatedAt       DateTime @updatedAt @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model PlayerSettings {
  userId      String   @id @db.Uuid
  /// { master: 0..1, music: 0..1, sfx: 0..1 }
  audio       Json     @default("{\"master\":0.8,\"music\":0.6,\"sfx\":0.9}")
  /// { quality: "low" | "medium" | "high" }
  graphics    Json     @default("{\"quality\":\"medium\"}")
  /// Sparse map from key action to one or two KeyboardEvent.code values,
  /// e.g. { "moveUp": ["KeyI", "ArrowUp"], "interact": ["KeyF"] }. A missing action uses its defaults; {} = all defaults.
  /// Actions: moveUp, moveDown, moveLeft, moveRight, interact, prepare, dash, throw, settings. Validated by SettingsDtoSchema.
  keyBindings Json     @default("{}")
  /// "en" | "vi"
  language    String   @default("en") @db.VarChar(5)
  updatedAt   DateTime @updatedAt @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Session {
  id         String   @id @default(uuid()) @db.Uuid
  /// SHA-256 (hex) of the cookie token. The raw token is never stored.
  tokenHash  String   @unique @db.Char(64)
  userId     String   @db.Uuid
  createdAt  DateTime @default(now()) @db.Timestamptz(3)
  lastUsedAt DateTime @default(now()) @db.Timestamptz(3)
  expiresAt  DateTime @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
}

/// The one password reset a user may have open: a code, then a token. A new request replaces it.
model PasswordReset {
  userId    String   @id @db.Uuid
  /// Argon2id PHC string of the six-digit code. The code itself is never stored. Null once the
  /// right code was typed: then `tokenHash` is set.
  codeHash  String?
  /// SHA-256 (hex) of the token the right code was exchanged for. The raw token is never stored.
  tokenHash String?  @unique @db.Char(64)
  /// Tries against this code, counted before the code is checked. At most 5.
  tries     Int      @default(0) @db.SmallInt
  createdAt DateTime @db.Timestamptz(3)
  expiresAt DateTime @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([expiresAt])
}

model Match {
  /// Random UUID chosen by the server when the match STARTS, not when it is
  /// saved. That makes saving idempotent: the same match can only insert once.
  id              String   @id @db.Uuid
  /// Level id from game-content, e.g. "starter-kitchen".
  levelId         String   @db.VarChar(48)
  playerCount     Int      @db.SmallInt
  startedAt       DateTime @db.Timestamptz(3)
  endedAt         DateTime @db.Timestamptz(3)
  finalScore      Int
  stars           Int      @db.SmallInt
  ordersCompleted Int
  ordersFailed    Int
  tipsTotal       Int      @default(0)
  bestCombo       Int      @default(1) @db.SmallInt

  participants MatchParticipant[]

  @@index([levelId, finalScore(sort: Desc)])
  @@index([endedAt(sort: Desc)])
}

model MatchParticipant {
  matchId          String  @db.Uuid
  userId           String  @db.Uuid
  slot             Int     @db.SmallInt
  chefId           String  @db.VarChar(32)

  // Per-player statistics for the match.
  ordersDelivered  Int     @default(0)
  itemsChopped     Int     @default(0)
  itemsCooked      Int     @default(0)
  dishesWashed     Int     @default(0)
  itemsThrown      Int     @default(0)
  /// True if this was the player's best score on this level so far.
  personalBest     Boolean @default(false)

  match Match @relation(fields: [matchId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([matchId, userId])
  @@unique([matchId, slot])
  @@index([userId, matchId])
}

model LevelProgress {
  userId           String   @db.Uuid
  levelId          String   @db.VarChar(48)
  bestScore        Int      @default(0)
  bestStars        Int      @default(0) @db.SmallInt
  matchesCompleted Int      @default(0)
  updatedAt        DateTime @updatedAt @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, levelId])
}
```

## 3. Extra constraints (raw SQL in the first migration)

Prisma can't express check constraints, so the migration adds them by hand:

```sql
ALTER TABLE "Match"
  ADD CONSTRAINT match_player_count_chk CHECK ("playerCount" BETWEEN 1 AND 4), -- 2 AND 4 until the migration *_allow_solo_matches
  ADD CONSTRAINT match_stars_chk        CHECK ("stars" BETWEEN 0 AND 3),
  ADD CONSTRAINT match_score_chk        CHECK ("finalScore" >= 0),
  ADD CONSTRAINT match_orders_chk       CHECK ("ordersCompleted" >= 0 AND "ordersFailed" >= 0),
  ADD CONSTRAINT match_time_chk         CHECK ("endedAt" >= "startedAt");

ALTER TABLE "MatchParticipant"
  ADD CONSTRAINT participant_slot_chk CHECK ("slot" BETWEEN 0 AND 3);

ALTER TABLE "LevelProgress"
  ADD CONSTRAINT progress_stars_chk CHECK ("bestStars" BETWEEN 0 AND 3),
  ADD CONSTRAINT progress_score_chk CHECK ("bestScore" >= 0);

ALTER TABLE "User"
  ADD CONSTRAINT user_username_lower_chk CHECK ("usernameLower" = lower("username")),
  ADD CONSTRAINT user_email_lower_chk    CHECK ("email" = lower("email"));
```

The migration `password_reset` adds one more, on its own table:

```sql
ALTER TABLE "PasswordReset"
  ADD CONSTRAINT password_reset_tries_chk CHECK ("tries" BETWEEN 0 AND 5);
```

The migration `password_reset_token` makes `codeHash` optional, adds `tokenHash`, and allows exactly one of the two. Rows from before hold a code and stay valid:

```sql
ALTER TABLE "PasswordReset"
  ADD CONSTRAINT password_reset_secret_chk CHECK (num_nonnulls("codeHash", "tokenHash") = 1);
```

## 4. Indexes and what they serve

| Index | Used by |
|---|---|
| `User.usernameLower` unique, `User.email` unique | Login lookup and duplicate checks. |
| `Session.tokenHash` unique | Every authenticated request and socket handshake. |
| `PasswordReset.tokenHash` unique | Saving the new password. |
| `Session.userId` | Password reset ("log out everywhere"), cascade deletes. |
| `Session.expiresAt`, `PasswordReset.expiresAt` | Hourly cleanup of expired sessions, reset codes and reset tokens. |
| `MatchParticipant (userId, matchId)` | A player's match history: find the user's matches, then join `Match` and sort by `endedAt` (newest first). Paging uses the cursor `(endedAt, id)`. A player has at most a few thousand rows, so this stays fast. |
| `Match (levelId, finalScore desc)` | Best scores per level (and future leaderboards). |
| `Match (endedAt desc)` | Recent matches, housekeeping. |
| `LevelProgress (userId, levelId)` primary key | Profile and personal-best check. |

Note: match-history paging is O(a user's matches) per page today (each page reads all of the user's participant rows and sorts them by `Match.endedAt`). If a user passes roughly 10k matches, copy `endedAt` onto `MatchParticipant` and index `(userId, endedAt desc, matchId desc)`. No migration now.

## 5. Rules for writing

### Registration (one transaction)
Create `User`, `PlayerProfile` (display name = username) and `PlayerSettings` together. A unique-constraint error on `usernameLower` or `email` is turned into a field error ("username taken" or "email already registered"). The database constraint is the real guard, so two simultaneous registrations can't both succeed.

### Password reset
The code is six digits, so a plain digest of it could be reversed at once: only an Argon2id hash is stored, one row per user. The right code is exchanged for a token of 256 random bits, for which SHA-256 is enough, as for sessions.

- **Asking** upserts the user's row: a new `codeHash`, `tokenHash` null, `tries` 0, `expiresAt` 10 minutes ahead.
- **Trying** is one `UPDATE ... SET "tries" = "tries" + 1 WHERE ... "codeHash" IS NOT NULL AND "expiresAt" > now AND "tries" < 5 RETURNING "codeHash"`, run before the code is checked. PostgreSQL checks the condition again on the locked row, so parallel guesses never pass five. A row that holds a token is not touched.
- **The right code** is spent by one `UPDATE` by user id **and** the `codeHash` that was checked: `codeHash` null, `tokenHash` set, `expiresAt` 10 minutes ahead. Nothing updated means another request spent the code or a new one replaced it: no token.
- **Changing the password** is one transaction: delete the row by user id **and** `tokenHash` (nothing deleted means another confirmation used the token or a new request replaced it: stop), update `User.passwordHash`, delete every `Session` of the user.
- **A login at the same moment:** a login creates its session with `INSERT ... SELECT ... FROM "User" WHERE "id" = ... AND "passwordHash" = <the hash it verified> FOR SHARE`. The reset locks the same `User` row, so the login either finishes first and its session is deleted, or waits, finds another hash and fails.

### Stage progress
`LevelProgress.bestStars` is the progress: a stage is won at 1 star, and the open stages are computed from those rows when they are needed, never stored. `User.allStagesOpen` opens every stage for one account without changing them; `pnpm -s account:all-stages <e-mail> on|off` sets it for exactly that account (`-s` keeps pnpm from echoing the typed address). It prints whether the database is local or remote and the outcome, never the address or the connection URL.

### Saving a match result (one transaction, idempotent)
The server creates the match id (`crypto.randomUUID()`) when the match starts. When the match ends, `MatchResultService.save(result, startedAt, endedAt)` runs **one** transaction at `Serializable` isolation:

1. `INSERT Match` with that id. If the row already exists (Prisma error `P2002`), the result was already saved: stop and report success. This makes a retry or a double trigger harmless.
2. `INSERT MatchParticipant` for every player who **started** the match, including players who disconnected or left before the end.
3. For each participant, upsert `LevelProgress`: `matchesCompleted + 1`, `bestScore = GREATEST(bestScore, score)`, `bestStars = GREATEST(bestStars, stars)`. The old row is read first, inside the same transaction, to work out `personalBest` and the star difference. A personal best needs a score above 0 and above the old best.
4. Update each participant's `PlayerProfile` counters: `matchesPlayed + 1`, orders, `totalScore`, `bestScore`, and `totalStars` by the star difference from step 3. The old counters are read inside the same transaction and each total is written as `min(int4 maximum, old + add)`: a total saturates at 2147483647 instead of making the save fail.

Before any write the result is validated: the score must be at most 1,000,000 and every other counter (orders, tips, each player's stats) at most 100,000 (`LIMITS.maxMatchScore`, `LIMITS.maxMatchCounter`); a larger value is refused as an invalid result and never retried. The transaction waits at most 10 s for a connection and runs at most 15 s (`LIMITS.saveTransactionMaxWaitMs`, `saveTransactionTimeoutMs`).

`Serializable` isolation means a competing write to the same rows makes the transaction fail cleanly (Prisma error `P2034`) and it is simply retried. In practice there is no competitor, because a user can be in only one room at a time.

The room also keeps an in-memory `resultSaved` flag, so the normal path only tries once. If the save fails (database down), the server retries with delays of 1, 2, 4, 8 and 16 s (six attempts in all), and the results screen shows "saving…" until it succeeds.

### Known limits of saving
Documented, not changed in code; Milestone 8.2 collects them with the other known limits.
- A result whose save fails on all six attempts (about 31 s of database outage, plus the time each attempt takes) is given up: it is logged by match id, never written, the Results screen stays on "saving…", and a rejoining player never receives `match:saved`.
- A server crash or restart between a match ending and its save completing loses that result. A graceful shutdown waits at most 5 s for saves in flight.
- A restart during a match loses the match: rooms and running matches live in memory by design. Everything that was saved lives in PostgreSQL and survives a restart, including sessions, so players stay signed in.

### What is never stored
Positions, items, timers, orders in progress, lobby state and room codes.

## 6. Databases and environments

| Environment | Database | How it's created |
|---|---|---|
| Development | `kitchen_chaos` | Docker Compose `postgres` service, then `pnpm db:migrate`. |
| Tests | `kitchen_chaos_test` | The same Postgres container. Created by the Compose init script, migrated by the test setup, and tables are truncated between test files. |
| Production | `kitchen_chaos` | Compose `postgres` service with a named volume. `prisma migrate deploy` runs when the app container starts. |

Credentials come from environment variables (`DATABASE_URL`). `.env` is git-ignored, and `.env.example` shows the shape with placeholder values.
