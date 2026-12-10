# Kitchen Chaos — Database Schema

PostgreSQL 17, accessed through Prisma. The schema file is `prisma/schema.prisma`, and changes go through Prisma migrations (`prisma migrate dev` in development, `prisma migrate deploy` in production).

Only accounts and finished results are stored. Rooms and running matches live in server memory, and nothing is written per movement, animation or tick.

## 1. Entity overview

```
User 1───1 PlayerProfile
User 1───1 PlayerSettings
User 1───* Session
User 1───* MatchParticipant *───1 Match
User 1───* LevelProgress
```

## 2. Prisma models

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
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
  createdAt     DateTime @default(now()) @db.Timestamptz(3)
  updatedAt     DateTime @updatedAt @db.Timestamptz(3)

  profile       PlayerProfile?
  settings      PlayerSettings?
  sessions      Session[]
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
  /// { moveUp: "KeyW", ..., interact: "KeyE", ... }. Empty = defaults.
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

model Match {
  /// Chosen by the server when the match STARTS. Makes saving idempotent.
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
  ADD CONSTRAINT match_player_count_chk CHECK ("playerCount" BETWEEN 2 AND 4),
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

## 4. Indexes and what they serve

| Index | Used by |
|---|---|
| `User.usernameLower` unique, `User.email` unique | Login lookup and duplicate checks. |
| `Session.tokenHash` unique | Every authenticated request and socket handshake. |
| `Session.userId` | "Log out everywhere", cascade deletes. |
| `Session.expiresAt` | Hourly cleanup of expired sessions. |
| `MatchParticipant (userId, matchId)` | A player's match history. Match ids are UUIDv7 (time-ordered), so this also returns them newest-first. |
| `Match (levelId, finalScore desc)` | Best scores per level (and future leaderboards). |
| `Match (endedAt desc)` | Recent matches, housekeeping. |
| `LevelProgress (userId, levelId)` primary key | Profile and personal-best check. |

## 5. Rules for writing

### Registration (one transaction)
Create `User`, `PlayerProfile` (display name = username) and `PlayerSettings` together. A unique-constraint error on `usernameLower` or `email` is turned into a field error ("username taken" or "email already registered"). The database constraint is the real guard, so two simultaneous registrations can't both succeed.

### Saving a match result (one transaction, idempotent)
The server creates the match id (UUIDv7) when the match starts. When the match ends, `MatchResultService.save(result)` runs **one** transaction:

1. `INSERT Match` with that id. If the row already exists (Prisma error `P2002`), the result was already saved: stop and report success. This makes a retry or a double trigger harmless.
2. `INSERT MatchParticipant` for every player who was in the match, including players who disconnected and didn't return.
3. For each participant, upsert `LevelProgress`: `matchesCompleted + 1`, `bestScore = GREATEST(bestScore, score)`, `bestStars = GREATEST(bestStars, stars)`. The upsert reads the old row first (`SELECT … FOR UPDATE`) to work out `personalBest` and the star difference.
4. Update each participant's `PlayerProfile` counters: `matchesPlayed + 1`, orders, `totalScore`, `bestScore`, and `totalStars` by the star difference from step 3.

The room also keeps an in-memory `resultSaved` flag, so the normal path only tries once. If the save fails (database down), the server retries with backoff up to 5 times, and the results screen shows "result not saved yet" until it succeeds.

### What is never stored
Positions, items, timers, orders in progress, lobby state and room codes.

## 6. Databases and environments

| Environment | Database | How it's created |
|---|---|---|
| Development | `kitchen_chaos` | Docker Compose `postgres` service, then `pnpm db:migrate`. |
| Tests | `kitchen_chaos_test` | The same Postgres container. Created by the Compose init script, migrated by the test setup, and tables are truncated between test files. |
| Production | `kitchen_chaos` | Compose `postgres` service with a named volume. `prisma migrate deploy` runs when the app container starts. |

Credentials come from environment variables (`DATABASE_URL`). `.env` is git-ignored, and `.env.example` shows the shape with placeholder values.
