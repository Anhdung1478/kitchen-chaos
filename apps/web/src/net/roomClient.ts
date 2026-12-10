import { useRoom } from "../state/room";
import { connection } from "./connection";
import {
  OkAckSchema,
  RoomAckSchema,
  RoomResyncAckSchema,
  type RoomState,
  type Snapshot,
  type SocketErrorCode,
} from "./protocol";
import type { GameSocket } from "./socket";

export type AckResult<T> =
  { ok: true; value: T } | { ok: false; code: SocketErrorCode | "timeout" | "offline" };

/** The lobby requests (network-protocol.md §3), each answered through a Socket.IO ack. */
export interface RoomClient {
  create(): Promise<AckResult<RoomState>>;
  join(code: string): Promise<AckResult<RoomState>>;
  leave(): Promise<AckResult<null>>;
  setReady(ready: boolean): Promise<AckResult<null>>;
  setChef(chefId: string): Promise<AckResult<null>>;
  setLevel(levelId: string): Promise<AckResult<null>>;
  start(): Promise<AckResult<null>>;
  restart(): Promise<AckResult<null>>;
  backToLobby(): Promise<AckResult<null>>;
  /** `RoomResyncResult.keyframe` is optional on the wire; here it is null when absent. */
  resync(): Promise<AckResult<{ room: RoomState; keyframe: Snapshot | null }>>;
}

const DEFAULT_TIMEOUT_MS = 5000;
const OFFLINE = { ok: false, code: "offline" } as const;
const TIMEOUT = { ok: false, code: "timeout" } as const;
/** An ack that is not the documented shape. */
const MALFORMED = { ok: false, code: "invalid_payload" } as const;

type Emit = (socket: GameSocket, ack: (response: unknown) => void) => void;

function decodeOk(raw: unknown): AckResult<null> {
  const parsed = OkAckSchema.safeParse(raw);
  if (!parsed.success) return MALFORMED;
  return parsed.data.ok ? { ok: true, value: null } : { ok: false, code: parsed.data.code };
}

function decodeRoom(raw: unknown): AckResult<RoomState> {
  const parsed = RoomAckSchema.safeParse(raw);
  if (!parsed.success) return MALFORMED;
  return parsed.data.ok
    ? { ok: true, value: parsed.data.room }
    : { ok: false, code: parsed.data.code };
}

function decodeResync(raw: unknown): AckResult<{ room: RoomState; keyframe: Snapshot | null }> {
  const parsed = RoomResyncAckSchema.safeParse(raw);
  if (!parsed.success) return MALFORMED;
  if (!parsed.data.ok) return { ok: false, code: parsed.data.code };
  return { ok: true, value: { room: parsed.data.room, keyframe: parsed.data.keyframe ?? null } };
}

/**
 * Lobby requests over the socket that `getSocket` returns.
 * - Not connected: resolves `offline` at once and emits nothing.
 * - No ack within `timeoutMs`: resolves `timeout`; an ack that comes later is ignored.
 * - The connection drops while waiting: resolves `offline` at once (the ack can never arrive on a
 *   new connection; the server's rejoin then sends the room state).
 * - An ack that is not the documented shape resolves `invalid_payload`.
 * A successful create, join or resync puts the room in the store; a successful leave calls `onLeft`.
 */
export function createRoomClient(
  getSocket: () => GameSocket | null,
  onLeft: () => void,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): RoomClient {
  function call<T>(
    emit: Emit,
    decode: (raw: unknown) => AckResult<T>,
    onOk?: (value: T) => void,
  ): Promise<AckResult<T>> {
    const socket = getSocket();
    if (socket === null || !socket.connected) return Promise.resolve(OFFLINE);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: AckResult<T>): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.off("disconnect", onDrop);
        if (result.ok) onOk?.(result.value);
        resolve(result);
      };
      const onDrop = (): void => finish(OFFLINE);
      const timer = setTimeout(() => finish(TIMEOUT), timeoutMs);
      socket.on("disconnect", onDrop);
      emit(socket, (response) => finish(decode(response)));
    });
  }

  const setRoom = (room: RoomState): void => useRoom.getState().setRoom(room);

  return {
    create: () => call((s, ack) => s.emit("room:create", {}, ack), decodeRoom, setRoom),
    join: (code) =>
      call((s, ack) => s.emit("room:join", { code: code.toUpperCase() }, ack), decodeRoom, setRoom),
    leave: () => call((s, ack) => s.emit("room:leave", {}, ack), decodeOk, onLeft),
    setReady: (ready) => call((s, ack) => s.emit("room:setReady", { ready }, ack), decodeOk),
    setChef: (chefId) => call((s, ack) => s.emit("room:setChef", { chefId }, ack), decodeOk),
    setLevel: (levelId) => call((s, ack) => s.emit("room:setLevel", { levelId }, ack), decodeOk),
    start: () => call((s, ack) => s.emit("room:start", {}, ack), decodeOk),
    restart: () => call((s, ack) => s.emit("room:restart", {}, ack), decodeOk),
    backToLobby: () => call((s, ack) => s.emit("room:backToLobby", {}, ack), decodeOk),
    resync: () =>
      call(
        (s, ack) => s.emit("room:resync", {}, ack),
        decodeResync,
        (value) => setRoom(value.room),
      ),
  };
}

/** The app's room client, over the connection manager's socket. */
export const roomClient: RoomClient = createRoomClient(
  () => connection.socket(),
  () => connection.roomLeft(),
);
