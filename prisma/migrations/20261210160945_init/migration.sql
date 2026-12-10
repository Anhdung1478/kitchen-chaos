-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "username" VARCHAR(20) NOT NULL,
    "usernameLower" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerProfile" (
    "userId" UUID NOT NULL,
    "displayName" VARCHAR(24) NOT NULL,
    "chefId" VARCHAR(32) NOT NULL DEFAULT 'tomato',
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "ordersCompleted" INTEGER NOT NULL DEFAULT 0,
    "ordersFailed" INTEGER NOT NULL DEFAULT 0,
    "totalScore" INTEGER NOT NULL DEFAULT 0,
    "bestScore" INTEGER NOT NULL DEFAULT 0,
    "totalStars" INTEGER NOT NULL DEFAULT 0,
    "preferences" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlayerProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PlayerSettings" (
    "userId" UUID NOT NULL,
    "audio" JSONB NOT NULL DEFAULT '{"master":0.8,"music":0.6,"sfx":0.9}',
    "graphics" JSONB NOT NULL DEFAULT '{"quality":"medium"}',
    "keyBindings" JSONB NOT NULL DEFAULT '{}',
    "language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlayerSettings_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" UUID NOT NULL,
    "levelId" VARCHAR(48) NOT NULL,
    "playerCount" SMALLINT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3) NOT NULL,
    "finalScore" INTEGER NOT NULL,
    "stars" SMALLINT NOT NULL,
    "ordersCompleted" INTEGER NOT NULL,
    "ordersFailed" INTEGER NOT NULL,
    "tipsTotal" INTEGER NOT NULL DEFAULT 0,
    "bestCombo" SMALLINT NOT NULL DEFAULT 1,

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchParticipant" (
    "matchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "slot" SMALLINT NOT NULL,
    "chefId" VARCHAR(32) NOT NULL,
    "ordersDelivered" INTEGER NOT NULL DEFAULT 0,
    "itemsChopped" INTEGER NOT NULL DEFAULT 0,
    "itemsCooked" INTEGER NOT NULL DEFAULT 0,
    "dishesWashed" INTEGER NOT NULL DEFAULT 0,
    "itemsThrown" INTEGER NOT NULL DEFAULT 0,
    "personalBest" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MatchParticipant_pkey" PRIMARY KEY ("matchId","userId")
);

-- CreateTable
CREATE TABLE "LevelProgress" (
    "userId" UUID NOT NULL,
    "levelId" VARCHAR(48) NOT NULL,
    "bestScore" INTEGER NOT NULL DEFAULT 0,
    "bestStars" SMALLINT NOT NULL DEFAULT 0,
    "matchesCompleted" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LevelProgress_pkey" PRIMARY KEY ("userId","levelId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_usernameLower_key" ON "User"("usernameLower");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Match_levelId_finalScore_idx" ON "Match"("levelId", "finalScore" DESC);

-- CreateIndex
CREATE INDEX "Match_endedAt_idx" ON "Match"("endedAt" DESC);

-- CreateIndex
CREATE INDEX "MatchParticipant_userId_matchId_idx" ON "MatchParticipant"("userId", "matchId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchParticipant_matchId_slot_key" ON "MatchParticipant"("matchId", "slot");

-- AddForeignKey
ALTER TABLE "PlayerProfile" ADD CONSTRAINT "PlayerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerSettings" ADD CONSTRAINT "PlayerSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LevelProgress" ADD CONSTRAINT "LevelProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Check constraints (database-schema.md §3). Prisma can't express these, so they are added by hand.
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
