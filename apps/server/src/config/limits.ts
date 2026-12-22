import { MIN_PLAYERS } from "@kc/shared";

export const LIMITS = {
  jsonBodyBytes: 16384,
  socketMaxPayloadBytes: 16384,
  sessionTtlMs: 1209600000,
  sessionRefreshAfterMs: 3600000,
  sessionPurgeIntervalMs: 3600000,
  limiterPruneIntervalMs: 600000,
  socketSessionRecheckMs: 60000,
  loginFailuresPerAccount: { limit: 5, windowMs: 900000 },
  loginFailuresPerIp: { limit: 20, windowMs: 900000 },
  registrationsPerIp: { limit: 5, windowMs: 3600000 },
  socketInputs: { limit: 90, windowMs: 1000 },
  socketLobbyRequests: { limit: 10, windowMs: 1000 },
  socketInvalidPayloads: { limit: 20, windowMs: 10000 },
  socketHandshakesPerAddressPerMinute: 60,
  // How long a logged-out session id is remembered, so a handshake that resolved just before the
  // logout cannot connect after it; and the most ids remembered at once.
  socketRevokedSessionMemoryMs: 10000,
  socketRevokedSessionMemoryMax: 10000,
  roomCapacity: 4,
  // Rooms the server holds at once (a room is held from creation until it closes). No value is
  // planned in the docs; 200 is generous for a friends-sized game and bounds memory.
  maxRooms: 200,
  minPlayersToStart: MIN_PLAYERS,
  // Must equal hostMigrationMs: lobby host migration happens through the host's slot hold
  // (RoomManager checks this at load).
  lobbySlotHoldMs: 20000,
  // Must equal lobbySlotHoldMs (see above).
  hostMigrationMs: 20000,
  emptyRoomMs: 60000,
  idleLobbyMs: 1800000,
  loopIntervalMs: 4,
  maxTicksPerWake: 5,
  maxBacklogTicks: 60,
  saveRetryDelaysMs: [1000, 2000, 4000, 8000, 16000],
  serializableAttempts: 3,
  // Largest score and counters a saved match may carry. The hardest 3-star threshold is 935 and a
  // 300 s match serves about 100 orders (a few thousand points at most), so these leave two orders
  // of magnitude of headroom and stay far below the database's int4 limit (2147483647).
  maxMatchScore: 1000000,
  maxMatchCounter: 100000,
  // The save transaction: how long it may wait for a connection, and how long it may run. Prisma's
  // defaults are 2 s and 5 s. Each saver attempt is therefore bounded by maxWait + timeout (25 s);
  // the saver awaits an attempt before it schedules the next retry delay.
  saveTransactionMaxWaitMs: 10000,
  saveTransactionTimeoutMs: 15000,
} as const;
