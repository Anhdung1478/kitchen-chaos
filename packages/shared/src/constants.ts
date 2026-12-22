// Protocol and timing constants (network-protocol.md §2–§4, contracts.md §1).
// Both server and client import these.

/** Simulation ticks per second, on the server and in client prediction. */
export const TICK_RATE = 60;
/** A snapshot is sent every this many ticks (20 Hz). */
export const SNAPSHOT_EVERY_TICKS = 3;
/** Snapshots per second. */
export const SNAPSHOT_RATE = TICK_RATE / SNAPSHOT_EVERY_TICKS;
/** A full keyframe is sent at least every this many ticks (5 s). */
export const KEYFRAME_EVERY_TICKS = 300;
/** Remote chefs and flying items are drawn this far in the past, in milliseconds. */
export const INTERPOLATION_DELAY_MS = 100;
/** Countdown before play starts, in seconds. */
export const COUNTDOWN_SECONDS = 3;

// Server input queue (network-protocol.md §4, "How the server consumes inputs").
/** Inputs waiting per player; the oldest are dropped beyond this. */
export const INPUT_QUEUE_MAX = 12;
/**
 * Input budget bank: one credit per tick, at most this many banked. A movement step costs one, so
 * this is also how many steps a chef can be ahead of the ticks (200 ms, for inputs that come late).
 */
export const INPUT_CREDITS_MAX = 12;
/** At most this many inputs are applied in one tick. */
export const INPUT_MAX_PER_TICK = 2;
/** A 2nd input is taken in a tick when at least this many were waiting. */
export const INPUT_CATCHUP_THRESHOLD = 3;
/** 250 ms without any input: the chef comes to rest and stops working. */
export const INPUT_STALE_TICKS = 15;

/** Positions travel in 1/100 tile ("centi-tiles"): integers, except the receiver's own chef. */
export const POSITION_SCALE = 100;
/** Facing travels as an integer 0–255 for 0–360°. */
export const FACING_STEPS = 256;

/** Players in a room and in a match. */
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
/** Every player count a match can have; each level defines one difficulty profile per count. */
export const PLAYER_COUNTS = [1, 2, 3, 4] as const;
export type PlayerCount = (typeof PLAYER_COUNTS)[number];

/** Room codes: 6 characters, no look-alikes (no 0/O, 1/I). */
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Socket rate limits, per socket. Extra messages are dropped. */
export const MAX_INPUTS_PER_SECOND = 90;
export const MAX_LOBBY_REQUESTS_PER_SECOND = 10;

/** Room lifecycle timers, in seconds (network-protocol.md §3). */
export const LOBBY_SLOT_HOLD_SECONDS = 20;
export const HOST_MIGRATION_SECONDS = 20;
export const EMPTY_ROOM_DELETE_SECONDS = 60;
export const IDLE_LOBBY_CLOSE_SECONDS = 30 * 60;
export const ABANDONED_MATCH_SECONDS = 60;
export const DISCONNECTED_DROP_ITEM_SECONDS = 3;

/** Session cookie and socket session re-check (network-protocol.md §1–§2). */
export const SESSION_COOKIE_NAME = "kc_session";
export const SESSION_RECHECK_SECONDS = 60;
