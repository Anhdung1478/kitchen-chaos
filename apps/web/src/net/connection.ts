import { stageLabel } from "../campaign/stageLabel";
import { useLanguage } from "../i18n/language";
import { createT } from "../i18n/translate";
import { CLOSED_NOTICE_KEYS, useRoom, type ClosedNotice } from "../state/room";
import { useSession, type SessionState } from "../state/session";
import { useToasts } from "../state/toasts";
import {
  matchServerPayloadSchemas,
  roomServerPayloadSchemas,
  type GameEvent,
  type MatchResult,
  type MatchSaved,
  type MatchStart,
  type Snapshot,
} from "./protocol";
import { createPayloadCheck } from "./serverPayloads";
import { createGameSocket, type GameSocket } from "./socket";

/** After the server disconnects us (not for a session reason), one new attempt after 1 s. */
export const KICK_RETRY_DELAY_MS = 1000;
/** A second server disconnect within 10 s of that attempt means the connection is lost. */
export const KICK_WINDOW_MS = 10_000;

type TimerHandle = ReturnType<typeof setTimeout>;

/** Where match traffic goes (the match controller). Without a sink it is dropped. */
export interface MatchSink {
  onMatchStart(m: MatchStart): void;
  onSnapshot(s: Snapshot): void;
  onEvents(e: readonly GameEvent[]): void;
  onMatchEnd(r: MatchResult): void;
  onMatchSaved(s: MatchSaved): void;
  onConnectionChange(connected: boolean): void;
  onRoomLeft(): void;
}

/**
 * Owns the one game socket (network-protocol.md §2, §3, §6). It follows the session: a socket for
 * the logged-in user, none otherwise. The server decides where a returning player belongs, so the
 * manager keeps no room code: it applies `room:state`, `room:closed` and `room:none` as they come.
 * Every server payload except `match:snap` is checked against its shared schema first; a bad one
 * is dropped. (The contract has no client-side snapshot check, and snapshots are the hot path.)
 */
export class ConnectionManager {
  private readonly createSocket: () => GameSocket;
  private sink: MatchSink | null = null;
  private current: GameSocket | null = null;
  /** The user `current` was opened for. */
  private owner: string | null = null;
  private unbind: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;
  private connected = false;
  /** Waiting to connect again after a server disconnect. */
  private retryTimer: TimerHandle | null = null;
  /** Running for 10 s after that attempt: a server disconnect meanwhile is final. */
  private windowTimer: TimerHandle | null = null;
  private readonly setTimer: (fn: () => void, ms: number) => TimerHandle;
  private readonly clearTimer: (handle: TimerHandle) => void;
  private readonly check = createPayloadCheck();

  /** `setTimeout` and `clearTimeout` drive the retry after a server disconnect (tests inject fakes). */
  constructor(opts: {
    createSocket: () => GameSocket;
    setTimeout?: typeof setTimeout;
    clearTimeout?: typeof clearTimeout;
  }) {
    this.createSocket = opts.createSocket;
    const set = opts.setTimeout ?? setTimeout;
    const clear = opts.clearTimeout ?? clearTimeout;
    this.setTimer = (fn, ms) => set(fn, ms);
    this.clearTimer = (handle) => clear(handle);
  }

  /** Follows the session: connect when authenticated, disconnect when anonymous or unreachable. Idempotent. */
  start(): void {
    if (this.unsubscribe !== null) return;
    this.unsubscribe = useSession.subscribe((state) => this.follow(state));
    this.follow(useSession.getState());
  }

  /** Stops following the session and drops the socket. Idempotent. */
  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.dispose();
  }

  setMatchSink(s: MatchSink | null): void {
    this.sink = s;
  }

  socket(): GameSocket | null {
    return this.current;
  }

  /** The player left the room (a successful `room:leave`): clears the room and tells the sink. */
  roomLeft(): void {
    useRoom.getState().setRoom(null);
    this.sink?.onRoomLeft();
  }

  /**
   * Acts only when the wanted socket owner changes, so other session updates (a new display name,
   * a notice) do nothing. `checking` changes nothing: it only follows "unreachable" or a page load.
   */
  private follow(state: SessionState): void {
    if (state.status === "checking") return;
    const wanted = state.status === "authenticated" && state.user !== null ? state.user.id : null;
    if (wanted === this.owner) return;
    this.dispose();
    if (wanted !== null) this.open(wanted);
  }

  private open(userId: string): void {
    const s = this.createSocket();
    this.current = s;
    this.owner = userId;
    this.unbind = this.bind(s);
    useRoom.getState().setRoomKnown(false);
    useRoom.getState().setStatus("connecting");
    s.connect();
  }

  private clearTimers(): void {
    if (this.retryTimer !== null) this.clearTimer(this.retryTimer);
    if (this.windowTimer !== null) this.clearTimer(this.windowTimer);
    this.retryTimer = null;
    this.windowTimer = null;
  }

  /** Lost for good: the player must act (reload). No timer is left behind. */
  private goOffline(): void {
    this.clearTimers();
    useRoom.getState().setStatus("offline");
  }

  /**
   * The server disconnected us for a reason other than the session: try once more after 1 s.
   * A second server disconnect within 10 s of that attempt is final (no kick loop).
   */
  private serverDisconnected(s: GameSocket): void {
    if (this.windowTimer !== null || this.retryTimer !== null) {
      this.goOffline();
      return;
    }
    useRoom.getState().setStatus("reconnecting");
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      if (this.current !== s) return;
      this.windowTimer = this.setTimer(() => {
        this.windowTimer = null;
      }, KICK_WINDOW_MS);
      s.connect();
    }, KICK_RETRY_DELAY_MS);
  }

  /** Removes every listener first, so nothing from this socket reaches the stores afterwards. */
  private dispose(): void {
    const s = this.current;
    if (s === null) return;
    this.unbind?.();
    this.unbind = null;
    this.current = null;
    this.owner = null;
    this.clearTimers();
    s.disconnect();
    const room = useRoom.getState();
    room.setStatus("idle");
    room.setClosedNotice(null);
    room.setRoomKnown(true);
    if (this.connected) {
      this.connected = false;
      this.sink?.onConnectionChange(false);
    }
    if (room.room !== null) this.roomLeft();
  }

  private bind(s: GameSocket): () => void {
    const live = (): boolean => this.current === s;
    const room = () => useRoom.getState();
    const { check } = this;
    const rooms = roomServerPayloadSchemas;
    const matches = matchServerPayloadSchemas;
    /** Set when the server ended the session on this socket: its disconnect is then not retried. */
    let sessionEnded = false;

    const onConnect = (): void => {
      if (!live()) return;
      this.connected = true;
      room().setRoomKnown(false);
      room().setStatus("connected");
      this.sink?.onConnectionChange(true);
    };
    const onDisconnect = (reason: string): void => {
      if (!live()) return;
      if (this.connected) {
        this.connected = false;
        this.sink?.onConnectionChange(false);
      }
      if (reason === "io server disconnect" && !sessionEnded) this.serverDisconnected(s);
      else if (reason === "io server disconnect" || reason === "io client disconnect")
        this.goOffline();
      else room().setStatus("reconnecting");
    };
    const onConnectError = (err: Error): void => {
      if (!live()) return;
      if (err.message === "unauthorized") {
        // The session subscription then disposes this socket.
        useSession.getState().expire("expired");
        return;
      }
      if (!s.active) this.goOffline();
    };
    const onGaveUp = (): void => {
      if (live()) this.goOffline();
    };
    const onRoomState = (raw: unknown): void => {
      if (!live()) return;
      const r = check("room:state", rooms["room:state"], raw);
      if (r === null) return;
      room().setRoom(r);
      room().setRoomKnown(true);
    };
    const onLevelChanged = (raw: unknown): void => {
      if (!live()) return;
      const changed = check("room:levelChanged", rooms["room:levelChanged"], raw);
      if (changed === null) return;
      const t = createT(useLanguage.getState().lang);
      const text = t("lobby.levelMoved", { stage: stageLabel(t, changed.levelId) });
      useToasts.getState().push("info", text);
    };
    const onRoomClosed = (raw: unknown): void => {
      if (!live()) return;
      const closed = check("room:closed", rooms["room:closed"], raw);
      if (closed !== null) this.roomGone(closed.reason === "idle" ? "idle" : "closed");
    };
    const onRoomNone = (raw: unknown): void => {
      if (!live() || check("room:none", rooms["room:none"], raw) === null) return;
      // Only news when we thought we had a room. As the first word of a new connection it says that
      // our place is gone, not why: the hold ran out, or the room closed.
      if (room().room !== null) this.roomGone(room().roomKnown ? "closed" : "lost");
      room().setRoomKnown(true);
    };
    const onReplaced = (raw: unknown): void => {
      if (!live() || check("session:replaced", rooms["session:replaced"], raw) === null) return;
      sessionEnded = true;
      useSession.getState().expire("replaced");
    };
    const onExpired = (raw: unknown): void => {
      if (!live() || check("session:expired", rooms["session:expired"], raw) === null) return;
      sessionEnded = true;
      useSession.getState().expire("expired");
    };
    const onMatchStart = (raw: unknown): void => {
      if (!live()) return;
      const m: MatchStart | null = check("match:start", matches["match:start"], raw);
      if (m !== null) this.sink?.onMatchStart(m);
    };
    const onSnap = (snap: Snapshot): void => {
      if (live()) this.sink?.onSnapshot(snap);
    };
    const onEvents = (raw: unknown): void => {
      if (!live()) return;
      const events: GameEvent[] | null = check("match:events", matches["match:events"], raw);
      if (events !== null) this.sink?.onEvents(events);
    };
    const onMatchEnd = (raw: unknown): void => {
      if (!live()) return;
      const r: MatchResult | null = check("match:end", matches["match:end"], raw);
      if (r !== null) this.sink?.onMatchEnd(r);
    };
    const onMatchSaved = (raw: unknown): void => {
      if (!live()) return;
      const saved: MatchSaved | null = check("match:saved", matches["match:saved"], raw);
      if (saved !== null) this.sink?.onMatchSaved(saved);
    };

    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    s.on("connect_error", onConnectError);
    s.io.on("reconnect_failed", onGaveUp);
    s.on("room:state", onRoomState);
    s.on("room:levelChanged", onLevelChanged);
    s.on("room:closed", onRoomClosed);
    s.on("room:none", onRoomNone);
    s.on("session:replaced", onReplaced);
    s.on("session:expired", onExpired);
    s.on("match:start", onMatchStart);
    s.on("match:snap", onSnap);
    s.on("match:events", onEvents);
    s.on("match:end", onMatchEnd);
    s.on("match:saved", onMatchSaved);

    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.off("connect_error", onConnectError);
      s.io.off("reconnect_failed", onGaveUp);
      s.off("room:state", onRoomState);
      s.off("room:levelChanged", onLevelChanged);
      s.off("room:closed", onRoomClosed);
      s.off("room:none", onRoomNone);
      s.off("session:replaced", onReplaced);
      s.off("session:expired", onExpired);
      s.off("match:start", onMatchStart);
      s.off("match:snap", onSnap);
      s.off("match:events", onEvents);
      s.off("match:end", onMatchEnd);
      s.off("match:saved", onMatchSaved);
    };
  }

  /** We are no longer in the room: clear it, note why, toast, tell the sink. */
  private roomGone(notice: ClosedNotice): void {
    const t = createT(useLanguage.getState().lang);
    useRoom.getState().setClosedNotice(notice);
    useToasts.getState().push("warning", t(CLOSED_NOTICE_KEYS[notice]));
    this.roomLeft();
  }
}

/** The app's connection; `App` starts it. */
export const connection = new ConnectionManager({ createSocket: createGameSocket });
