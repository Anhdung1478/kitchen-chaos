import { z } from "zod";
import {
  chefIdSchema,
  levelIdSchema,
  roomCodeSchema,
  savedDisplayNameSchema,
  uuidSchema,
} from "../validation";
import { SnapshotSchema, type Snapshot } from "./match";

// Rooms and lobby over Socket.IO (network-protocol.md §2–§3).

// ---------------------------------------------------------------- errors and acks

/** Socket error codes (network-protocol.md §2). */
export const SOCKET_ERROR_CODES = [
  "unauthorized",
  "invalid_payload",
  "rate_limited",
  "room_not_found",
  "room_full",
  "match_in_progress",
  "already_in_room",
  "not_in_room",
  "not_host",
  "not_enough_players",
  "players_not_ready",
  "invalid_level",
  "level_locked",
  "invalid_chef",
  "wrong_phase",
  "too_many_rooms",
] as const;
export type SocketErrorCode = (typeof SOCKET_ERROR_CODES)[number];
export const SocketErrorCodeSchema = z.enum(SOCKET_ERROR_CODES);

/** A successful ack: `{ ok: true }` plus the request's result fields. */
export type Ok<T extends object = Record<never, never>> = { ok: true } & T;
/** A failed ack. */
export interface Err {
  ok: false;
  code: SocketErrorCode;
}
/** What a lobby request's ack callback receives. */
export type AckResponse<T extends object = Record<never, never>> = Ok<T> | Err;
/** The ack callback a lobby request passes as its last argument. */
export type Ack<T extends object = Record<never, never>> = (response: AckResponse<T>) => void;

export const ErrSchema: z.ZodType<Err> = z.object({
  ok: z.literal(false),
  code: SocketErrorCodeSchema,
});

/** Builds the schema of an ack whose success adds `shape` to `{ ok: true }`. */
export function ackResponseSchema<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), ...shape }),
    z.object({ ok: z.literal(false), code: SocketErrorCodeSchema }),
  ]);
}

// ---------------------------------------------------------------- room state

export const ROOM_PHASES = ["lobby", "countdown", "playing", "results"] as const;
export type RoomPhase = (typeof ROOM_PHASES)[number];

export interface RoomPlayer {
  userId: string;
  slot: 0 | 1 | 2 | 3;
  displayName: string;
  chefId: string;
  ready: boolean;
  connected: boolean;
}
export const RoomPlayerSchema: z.ZodType<RoomPlayer> = z.object({
  userId: uuidSchema,
  slot: z.literal([0, 1, 2, 3]),
  displayName: savedDisplayNameSchema,
  chefId: chefIdSchema,
  ready: z.boolean(),
  connected: z.boolean(),
});

export interface RoomState {
  /** 6 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789. */
  code: string;
  phase: RoomPhase;
  hostUserId: string;
  levelId: string;
  /**
   * The campaign stages the host may choose, in campaign order. A level outside the campaign (the
   * test kitchen) is never listed and never locked.
   */
  openStages: string[];
  /** 1–4, ordered by slot. */
  players: RoomPlayer[];
  matchId: string | null;
}
export const RoomStateSchema: z.ZodType<RoomState> = z.object({
  code: roomCodeSchema,
  phase: z.enum(ROOM_PHASES),
  hostUserId: uuidSchema,
  levelId: levelIdSchema,
  openStages: z.array(levelIdSchema),
  players: z.array(RoomPlayerSchema).min(1).max(4),
  matchId: uuidSchema.nullable(),
});

// ---------------------------------------------------------------- client → server payloads

/** `{}`: the payload of room:create, leave, start, restart, backToLobby, resync, room:none and the session events. */
export type EmptyPayload = Record<never, never>;
export const EmptyPayloadSchema: z.ZodType<EmptyPayload> = z.object({});

export interface RoomJoinPayload {
  /** Case-insensitive as typed; the schema trims and uppercases it. */
  code: string;
}
export const RoomJoinPayloadSchema: z.ZodType<RoomJoinPayload, unknown> = z.object({
  code: roomCodeSchema,
});

export interface RoomSetReadyPayload {
  ready: boolean;
}
export const RoomSetReadyPayloadSchema: z.ZodType<RoomSetReadyPayload> = z.object({
  ready: z.boolean(),
});

export interface RoomSetChefPayload {
  chefId: string;
}
export const RoomSetChefPayloadSchema: z.ZodType<RoomSetChefPayload> = z.object({
  chefId: chefIdSchema,
});

export interface RoomSetLevelPayload {
  levelId: string;
}
export const RoomSetLevelPayloadSchema: z.ZodType<RoomSetLevelPayload> = z.object({
  levelId: levelIdSchema,
});

// ---------------------------------------------------------------- ack results

/** room:create and room:join: `{ ok, room }`. */
export interface RoomResult {
  room: RoomState;
}
export const RoomAckSchema = ackResponseSchema({ room: RoomStateSchema });

/** room:resync: `{ ok, room, keyframe? }`. */
export interface RoomResyncResult {
  room: RoomState;
  keyframe?: Snapshot;
}
export const RoomResyncAckSchema = ackResponseSchema({
  room: RoomStateSchema,
  keyframe: SnapshotSchema.optional(),
});

/** Requests whose ack is just `{ ok }`. */
export const OkAckSchema = ackResponseSchema({});

// ---------------------------------------------------------------- server → client payloads

/** room:closed */
export interface RoomClosed {
  /** Why the room was closed, for example "idle". */
  reason: string;
}
export const RoomClosedSchema: z.ZodType<RoomClosed> = z.object({ reason: z.string().min(1) });

/**
 * room:levelChanged: the host changed and had not opened the chosen stage, so the room now has
 * their furthest open one. Follows the `room:state` with the change.
 */
export interface RoomLevelChanged {
  levelId: string;
}
export const RoomLevelChangedSchema: z.ZodType<RoomLevelChanged> = z.object({
  levelId: levelIdSchema,
});

// ---------------------------------------------------------------- event maps

/** Lobby requests the client sends. Each ends with an ack callback. */
export interface RoomClientEvents {
  "room:create": (payload: EmptyPayload, ack: Ack<RoomResult>) => void;
  "room:join": (payload: RoomJoinPayload, ack: Ack<RoomResult>) => void;
  "room:leave": (payload: EmptyPayload, ack: Ack) => void;
  "room:setReady": (payload: RoomSetReadyPayload, ack: Ack) => void;
  "room:setChef": (payload: RoomSetChefPayload, ack: Ack) => void;
  "room:setLevel": (payload: RoomSetLevelPayload, ack: Ack) => void;
  "room:start": (payload: EmptyPayload, ack: Ack) => void;
  "room:restart": (payload: EmptyPayload, ack: Ack) => void;
  "room:backToLobby": (payload: EmptyPayload, ack: Ack) => void;
  "room:resync": (payload: EmptyPayload, ack: Ack<RoomResyncResult>) => void;
}

/** Room and session events the server sends. */
export interface RoomServerEvents {
  "room:state": (payload: RoomState) => void;
  "room:levelChanged": (payload: RoomLevelChanged) => void;
  "room:closed": (payload: RoomClosed) => void;
  "room:none": (payload: EmptyPayload) => void;
  "session:replaced": (payload: EmptyPayload) => void;
  "session:expired": (payload: EmptyPayload) => void;
}

/** The zod schema for each client room request payload, by event name. */
export const roomClientPayloadSchemas = {
  "room:create": EmptyPayloadSchema,
  "room:join": RoomJoinPayloadSchema,
  "room:leave": EmptyPayloadSchema,
  "room:setReady": RoomSetReadyPayloadSchema,
  "room:setChef": RoomSetChefPayloadSchema,
  "room:setLevel": RoomSetLevelPayloadSchema,
  "room:start": EmptyPayloadSchema,
  "room:restart": EmptyPayloadSchema,
  "room:backToLobby": EmptyPayloadSchema,
  "room:resync": EmptyPayloadSchema,
} as const;

/** The zod schema for each server room event payload, by event name. */
export const roomServerPayloadSchemas = {
  "room:state": RoomStateSchema,
  "room:levelChanged": RoomLevelChangedSchema,
  "room:closed": RoomClosedSchema,
  "room:none": EmptyPayloadSchema,
  "session:replaced": EmptyPayloadSchema,
  "session:expired": EmptyPayloadSchema,
} as const;
