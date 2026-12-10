import { useLanguage } from "../i18n/language";
import { createT } from "../i18n/translate";
import { useRoom } from "../state/room";
import { useSession, type SessionState } from "../state/session";
import { useToasts } from "../state/toasts";
import type {
  GameEvent,
  MatchResult,
  MatchSaved,
  MatchStart,
  RoomClosed,
  RoomState,
  Snapshot,
} from "./protocol";
import { createGameSocket, type GameSocket } from "./socket";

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

  /**
   * `setTimeout` and `clearTimeout` are accepted for the contract's signature; the manager has no
   * timer since `room:none` replaced the 3-second guess.
   */
  constructor(opts: {
    createSocket: () => GameSocket;
    setTimeout?: typeof setTimeout;
    clearTimeout?: typeof clearTimeout;
  }) {
    this.createSocket = opts.createSocket;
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
    useRoom.getState().setStatus("connecting");
    s.connect();
  }

  /** Removes every listener first, so nothing from this socket reaches the stores afterwards. */
  private dispose(): void {
    const s = this.current;
    if (s === null) return;
    this.unbind?.();
    this.unbind = null;
    this.current = null;
    this.owner = null;
    s.disconnect();
    const room = useRoom.getState();
    room.setStatus("idle");
    room.setClosedNotice(null);
    if (this.connected) {
      this.connected = false;
      this.sink?.onConnectionChange(false);
    }
    if (room.room !== null) this.roomLeft();
  }

  private bind(s: GameSocket): () => void {
    const live = (): boolean => this.current === s;
    const room = () => useRoom.getState();

    const onConnect = (): void => {
      if (!live()) return;
      this.connected = true;
      room().setStatus("connected");
      this.sink?.onConnectionChange(true);
    };
    const onDisconnect = (reason: string): void => {
      if (!live()) return;
      const retrying = reason !== "io server disconnect" && reason !== "io client disconnect";
      room().setStatus(retrying ? "reconnecting" : "offline");
      if (this.connected) {
        this.connected = false;
        this.sink?.onConnectionChange(false);
      }
    };
    const onConnectError = (err: Error): void => {
      if (!live()) return;
      if (err.message === "unauthorized") {
        // The session subscription then disposes this socket.
        useSession.getState().expire("expired");
        return;
      }
      if (!s.active) room().setStatus("offline");
    };
    const onGaveUp = (): void => {
      if (live()) room().setStatus("offline");
    };
    const onRoomState = (r: RoomState): void => {
      if (live()) room().setRoom(r);
    };
    const onRoomClosed = ({ reason }: RoomClosed): void => {
      if (live()) this.roomGone(reason === "idle" ? "idle" : "closed");
    };
    const onRoomNone = (): void => {
      // Only news when we thought we had a room: a reconnect after it closed.
      if (live() && room().room !== null) this.roomGone("closed");
    };
    const onReplaced = (): void => {
      if (live()) useSession.getState().expire("replaced");
    };
    const onExpired = (): void => {
      if (live()) useSession.getState().expire("expired");
    };
    const onMatchStart = (m: MatchStart): void => {
      if (live()) this.sink?.onMatchStart(m);
    };
    const onSnap = (snap: Snapshot): void => {
      if (live()) this.sink?.onSnapshot(snap);
    };
    const onEvents = (events: GameEvent[]): void => {
      if (live()) this.sink?.onEvents(events);
    };
    const onMatchEnd = (r: MatchResult): void => {
      if (live()) this.sink?.onMatchEnd(r);
    };
    const onMatchSaved = (saved: MatchSaved): void => {
      if (live()) this.sink?.onMatchSaved(saved);
    };

    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    s.on("connect_error", onConnectError);
    s.io.on("reconnect_failed", onGaveUp);
    s.on("room:state", onRoomState);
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

  /** The room closed (while we were here or away): clear it, note why, toast, tell the sink. */
  private roomGone(notice: "closed" | "idle"): void {
    const t = createT(useLanguage.getState().lang);
    useRoom.getState().setClosedNotice(notice);
    useToasts
      .getState()
      .push("warning", t(notice === "idle" ? "menu.roomClosedIdle" : "menu.roomClosed"));
    this.roomLeft();
  }
}

/** The app's connection; `App` starts it. */
export const connection = new ConnectionManager({ createSocket: createGameSocket });
