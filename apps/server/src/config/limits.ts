import { MIN_PLAYERS } from "@kc/shared";

export const LIMITS = {
  jsonBodyBytes: 16384,
  // Requests of one connection that wait for their answer at once. Browsers and proxies send the
  // next one after the answer; they open more connections instead.
  httpUnansweredRequests: 16,
  socketMaxPayloadBytes: 16384,
  // WebSocket frames one message may be split into. A browser sends a game message in one.
  socketMaxFragments: 16,
  sessionTtlMs: 1209600000,
  sessionRefreshAfterMs: 3600000,
  sessionPurgeIntervalMs: 3600000,
  limiterPruneIntervalMs: 600000,
  socketSessionRecheckMs: 60000,
  // Reading a player's progress as they enter a room. The browser gives up on the answer after 5 s.
  progressReadTimeoutMs: 2000,
  // The background reads after one that failed, each this long after the one before; then none.
  progressRetryDelaysMs: [2000, 5000, 15000],
  loginFailuresPerAccount: { limit: 5, windowMs: 900000 },
  loginFailuresPerIp: { limit: 20, windowMs: 900000 },
  // Accounts made. Every valid registration request counts for the second one: it bounds the
  // password hashing, and the names and addresses one can ask about.
  registrationsPerIp: { limit: 5, windowMs: 3600000 },
  registrationAttemptsPerIp: { limit: 30, windowMs: 3600000 },
  // Password reset by a mailed code. The per-email limits count the typed address before it is
  // looked up, so addresses without an account are limited too.
  passwordResetRequestsPerEmail: { limit: 3, windowMs: 900000 },
  passwordResetRequestsPerEmailDaily: { limit: 10, windowMs: 86400000 },
  passwordResetRequestsPerIp: { limit: 10, windowMs: 3600000 },
  passwordResetVerifiesPerIp: { limit: 20, windowMs: 900000 },
  // A reset token cannot be guessed (256 random bits): this only bounds the work.
  passwordResetConfirmsPerIp: { limit: 20, windowMs: 900000 },
  // The work after a reset request was answered. Two at a time leave half of Node's four hashing
  // threads to logins; when this many wait, further requests are refused with `mail_busy`.
  passwordResetConcurrency: 2,
  passwordResetMaxWaiting: 50,
  // Reset mails of the whole server. A free Gmail account may send about 500 a day.
  passwordResetMailsDaily: { limit: 200, windowMs: 86400000 },
  // How often each of the two situations above is logged.
  passwordResetWarnings: { limit: 1, windowMs: 60000 },
  passwordResetCodeTtlMs: 600000,
  // Counted anew from the moment the right code was typed.
  passwordResetTokenTtlMs: 600000,
  // Must equal the upper bound of the database's password_reset_tries_chk.
  passwordResetMaxTries: 5,
  // The SMTP phases, and one mail as a whole.
  smtpConnectionTimeoutMs: 10000,
  smtpGreetingTimeoutMs: 10000,
  smtpSocketTimeoutMs: 15000,
  mailSendTimeoutMs: 30000,
  socketInputs: { limit: 90, windowMs: 1000 },
  socketLobbyRequests: { limit: 10, windowMs: 1000 },
  socketInvalidPayloads: { limit: 20, windowMs: 10000 },
  // What ends a connection, on top of the limits above, which only drop: every WebSocket message
  // counts, and a large one as several. A game client sends about 60 a second and at most 10 more,
  // of about 90 bytes. After a lag they come at once, but a link silent for 10 s is given up, so
  // that is 700 messages: a quarter of `burst`. The refill is four times what a client sends.
  socketFlood: { burst: 3000, perSecond: 300, extraCostBytes: 256 },
  // How long the browser has to hear that it was disconnected before the connection is cut.
  socketFloodCloseMs: 1000,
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
