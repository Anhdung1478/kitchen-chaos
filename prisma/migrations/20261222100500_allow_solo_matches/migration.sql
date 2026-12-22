-- Single player: a match may have 1 to 4 players (it was 2 to 4). Written by hand, like the
-- constraint it replaces (database-schema.md §3). Every row that satisfied the old check satisfies
-- the new one, so no saved match changes.
ALTER TABLE "Match"
  DROP CONSTRAINT match_player_count_chk,
  ADD CONSTRAINT match_player_count_chk CHECK ("playerCount" BETWEEN 1 AND 4);
