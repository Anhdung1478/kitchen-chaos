import { useEffect, useRef, useState } from "react";
import { stageLabel } from "../../campaign/stageLabel";
import { useT } from "../../i18n/useT";
import type { RoomState } from "../../net/protocol";

interface Seen {
  host: string;
  levelId: string;
  players: Map<string, { name: string; ready: boolean; connected: boolean }>;
}

function snapshot(room: RoomState): Seen {
  return {
    host: room.hostUserId,
    levelId: room.levelId,
    players: new Map(
      room.players.map((p) => [
        p.userId,
        { name: p.displayName, ready: p.ready, connected: p.connected },
      ]),
    ),
  };
}

/** One sentence per change since the last room state (join, leave, ready, connection, host); "" at first. */
export function useRoomAnnouncements(
  room: RoomState | null,
  myUserId: string | undefined,
  isHost: boolean,
): string {
  const t = useT();
  const [text, setText] = useState("");
  const seen = useRef<Seen | null>(null);

  useEffect(() => {
    if (room === null) {
      seen.current = null;
      setText("");
      return;
    }
    const before = seen.current;
    const now = snapshot(room);
    seen.current = now;
    if (before === null) return;
    const lines: string[] = [];
    for (const [id, p] of now.players) {
      const old = before.players.get(id);
      if (!old) lines.push(t("lobby.announce.joined", { name: p.name }));
      else if (p.connected !== old.connected) {
        lines.push(
          t(p.connected ? "lobby.announce.reconnected" : "lobby.announce.disconnected", {
            name: p.name,
          }),
        );
      } else if (p.ready !== old.ready && id !== myUserId) {
        lines.push(
          t(p.ready ? "lobby.announce.ready" : "lobby.announce.notReady", { name: p.name }),
        );
      }
    }
    for (const [id, p] of before.players) {
      if (!now.players.has(id)) lines.push(t("lobby.announce.left", { name: p.name }));
    }
    if (now.host !== before.host) {
      const host = now.players.get(now.host);
      if (host) lines.push(t("lobby.announce.newHost", { name: host.name }));
    }
    // With a new host the server may have moved the stage: the room:levelChanged toast says that.
    if (now.levelId !== before.levelId && now.host === before.host && !isHost) {
      lines.push(t("lobby.announce.levelChanged", { level: stageLabel(t, now.levelId) }));
    }
    if (lines.length > 0) setText(lines.join(" "));
  }, [room, myUserId, isHost, t]);

  return text;
}
