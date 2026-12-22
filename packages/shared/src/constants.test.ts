import { describe, expect, it } from "vitest";
import {
  INPUT_CATCHUP_THRESHOLD,
  INPUT_CREDITS_MAX,
  INPUT_MAX_PER_TICK,
  INPUT_QUEUE_MAX,
  INPUT_STALE_TICKS,
  KEYFRAME_EVERY_TICKS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_COUNTS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SNAPSHOT_RATE,
  TICK_RATE,
} from "./constants";

describe("protocol constants", () => {
  it("ticks at 60 Hz, snapshots at 20 Hz and sends a keyframe every 5 s", () => {
    expect(TICK_RATE).toBe(60);
    expect(SNAPSHOT_RATE).toBe(20);
    expect(KEYFRAME_EVERY_TICKS / TICK_RATE).toBe(5);
  });

  it("has the input queue limits 12 / 12 / 2 / 3", () => {
    expect([
      INPUT_QUEUE_MAX,
      INPUT_CREDITS_MAX,
      INPUT_MAX_PER_TICK,
      INPUT_CATCHUP_THRESHOLD,
    ]).toEqual([12, 12, 2, 3]);
  });

  it("treats inputs as stale after 250 ms of ticks", () => {
    expect((INPUT_STALE_TICKS / TICK_RATE) * 1000).toBe(250);
  });

  it("allows 1–4 players", () => {
    expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([1, 4]);
    expect(PLAYER_COUNTS).toEqual([1, 2, 3, 4]);
  });

  it("uses 6-character room codes without look-alike characters", () => {
    expect(ROOM_CODE_LENGTH).toBe(6);
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    for (const lookAlike of ["0", "O", "1", "I"]) {
      expect(ROOM_CODE_ALPHABET).not.toContain(lookAlike);
    }
  });
});
