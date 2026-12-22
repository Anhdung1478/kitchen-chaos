import { useEffect, useState } from "react";
import { otherLevels } from "../../campaign/progress";
import { useOwnStars } from "../../campaign/useOwnStars";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { roomClient, type AckResult } from "../../net/roomClient";
import { selectIsHost, selectMyPlayer, useRoom } from "../../state/room";
import { useSession } from "../../state/session";
import { useToasts } from "../../state/toasts";
import { Button, Icon, Panel, PlayerSlot, ScreenFrame } from "../../ui";
import { cx } from "../../ui/cx";
import { ChefPicker } from "./ChefPicker";
import { DifficultyPanel } from "./DifficultyPanel";
import { LevelPicker } from "./LevelPicker";
import { effectivePlayerCount, startState } from "./lobbyRules";
import { useRequest } from "./useRequest";
import { useRoomAnnouncements } from "./useRoomAnnouncements";
import styles from "./LobbyScreen.module.css";

type Area = "chef" | "level" | "main";
type Errors = Record<Area, string | null>;
const NO_ERRORS: Errors = { chef: null, level: null, main: null };
const MAP_HINT_ID = "lobby-map-hint";
const LEGEND_ID = "lobby-stage-legend";
const SLOTS = [0, 1, 2, 3] as const;

function ErrorText({ code, testId }: { code: string | null; testId: string }) {
  const t = useT();
  if (code === null) return null;
  return (
    <p className={styles.error} role="alert" data-testid={testId}>
      <Icon name="cross" size={16} />
      <span>{errorMessage(t, code)}</span>
    </p>
  );
}

/** The lobby. The phase router decides when this screen is shown; it never navigates by phase. */
export function LobbyScreen() {
  const t = useT();
  const room = useRoom((s) => s.room);
  const user = useSession((s) => s.user);
  const userId = user?.id;
  const isHost = useRoom((s) => selectIsHost(s, userId));
  const me = useRoom((s) => selectMyPlayer(s, userId));
  const [errors, setErrors] = useState<Errors>(NO_ERRORS);
  const [chefChoice, setChefChoice] = useState<string | null>(null);
  const chefReq = useRequest();
  const levelReq = useRequest();
  const readyReq = useRequest();
  const startReq = useRequest();
  const leaveReq = useRequest();
  const ownStars = useOwnStars();
  const announcement = useRoomAnnouncements(room, userId, isHost);
  const myChef = me?.chefId;

  // An error belongs to the state it was about: any newer room state ends it, and so does a
  // change of the thing a chef or level error is about.
  useEffect(() => {
    setErrors((e) => (e.main === null ? e : { ...e, main: null }));
  }, [room]);
  useEffect(() => {
    setErrors((e) => (e.chef === null ? e : { ...e, chef: null }));
  }, [myChef]);
  const levelId = room?.levelId;
  useEffect(() => {
    setErrors((e) => (e.level === null ? e : { ...e, level: null }));
  }, [levelId]);

  // The server's chef replaces the optimistic one as soon as it differs from what we last saw.
  useEffect(() => {
    setChefChoice(null);
  }, [myChef]);

  if (room === null) return null;

  /**
   * Shows a refusal. `not_in_room` and `wrong_phase` mean the store is behind the server: ask for
   * the room once. If the player holds no room after that, the store is cleared so the phase
   * router leaves the lobby. A failed resync of a `wrong_phase` (a timeout, say) changes nothing.
   */
  const fail = async (area: Area, r: AckResult<unknown>) => {
    if (r.ok) return;
    setErrors((e) => ({ ...e, [area]: r.code }));
    useToasts.getState().push("error", errorMessage(t, r.code));
    if (r.code !== "not_in_room" && r.code !== "wrong_phase") return;
    const again = await roomClient.resync();
    if (again.ok) return;
    if (r.code === "not_in_room" || again.code === "not_in_room") useRoom.getState().setRoom(null);
  };
  const clear = (area: Area) => setErrors((e) => ({ ...e, [area]: null }));

  const copyCode = async () => {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(room.code);
      useToasts.getState().push("success", t("lobby.codeCopied"));
    } catch {
      useToasts.getState().push("warning", t("lobby.copyFailed"));
    }
  };

  const pickChef = (id: string) =>
    void chefReq.run(async () => {
      clear("chef");
      setChefChoice(id);
      const r = await roomClient.setChef(id);
      if (!r.ok) {
        setChefChoice(null);
        await fail("chef", r);
      }
    });
  const pickLevel = (id: string) =>
    void levelReq.run(async () => {
      clear("level");
      await fail("level", await roomClient.setLevel(id));
    });
  const toggleReady = () =>
    void readyReq.run(async () => {
      if (!me) return;
      clear("main");
      await fail("main", await roomClient.setReady(!me.ready));
    });
  const start = () =>
    void startReq.run(async () => {
      clear("main");
      await fail("main", await roomClient.start());
    });
  const leave = () =>
    void leaveReq.run(async () => {
      clear("main");
      await fail("main", await roomClient.leave());
    });

  // Alone there is nobody else's progress to confuse the stars and locks with.
  const legend =
    room.players.length < 2 ? null : t(isHost ? "lobby.starsOwn" : "lobby.starsOwnLocksHost");
  const described = [...(isHost ? [] : [MAP_HINT_ID]), ...(legend === null ? [] : [LEGEND_ID])];

  const { canStart, hint } = startState(room, userId ?? "");
  const hintKey =
    hint === "notHost"
      ? "lobby.waitingForHost"
      : hint === "needPlayers"
        ? "lobby.startNeedPlayers"
        : hint === "needReady"
          ? "lobby.startNeedReady"
          : null;

  return (
    <ScreenFrame title={t("lobby.title")} width="wide" className={styles.frame}>
      <div className={styles.screen} data-testid="lobby">
        <Panel padding="sm" className={styles.codePanel}>
          <div className={styles.codeRow}>
            <span className={styles.codeLabel}>{t("lobby.roomCode")}</span>
            <span className={styles.code} aria-hidden="true" data-testid="lobby-code">
              <span>{room.code.slice(0, 3)}</span>
              <span>{room.code.slice(3)}</span>
            </span>
            <span className="kc-visually-hidden">
              {t("lobby.roomCodeSpoken", { code: room.code.split("").join(" ") })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              icon="copy"
              onClick={() => void copyCode()}
              data-testid="lobby-copy"
            >
              {t("lobby.copyCode")}
            </Button>
            <span className={styles.share}>{t("lobby.shareHint")}</span>
          </div>
        </Panel>

        <div className={styles.slots}>
          {SLOTS.map((slot) => {
            const p = room.players.find((x) => x.slot === slot) ?? null;
            return (
              <PlayerSlot
                key={slot}
                slot={slot}
                player={p}
                isHost={p !== null && p.userId === room.hostUserId}
                isYou={p !== null && p.userId === userId}
                testId={`lobby-slot-${slot}`}
              />
            );
          })}
        </div>

        <div className={styles.columns}>
          <Panel title={t("lobby.chooseChef")} padding="sm">
            <ChefPicker
              value={chefChoice ?? myChef ?? ""}
              onChange={pickChef}
              testIdPrefix="lobby-chef"
              disabled={me === null || chefReq.pending}
            />
            <ErrorText code={errors.chef} testId="lobby-chef-error" />
          </Panel>
          <Panel title={t("lobby.map")} padding="sm">
            <LevelPicker
              others={otherLevels(import.meta.env.MODE, room.levelId)}
              openStages={room.openStages}
              ownStars={ownStars}
              isHost={isHost}
              value={room.levelId}
              onChange={pickLevel}
              playerCount={effectivePlayerCount(room)}
              disabled={!isHost || levelReq.pending}
              describedBy={described.length > 0 ? described.join(" ") : undefined}
            />
            {legend === null ? null : (
              <p className={cx(styles.note, styles.legend)} id={LEGEND_ID}>
                {legend}
              </p>
            )}
            {isHost ? null : (
              <p className={cx(styles.note, styles.mapNote)} id={MAP_HINT_ID}>
                {t("lobby.hostPicksMap")}
              </p>
            )}
            <ErrorText code={errors.level} testId="lobby-level-error" />
            <DifficultyPanel levelId={room.levelId} playerCount={effectivePlayerCount(room)} />
          </Panel>
        </div>

        <div className={styles.actions}>
          <Button
            variant="ghost"
            loading={leaveReq.pending}
            onClick={leave}
            data-testid="lobby-leave"
          >
            {t("lobby.leave")}
          </Button>
          <ErrorText code={errors.main} testId="lobby-error" />
          {hintKey ? (
            <p className={styles.hint} data-testid="lobby-start-hint" hidden={errors.main !== null}>
              {t(hintKey)}
            </p>
          ) : null}
          <Button
            variant={me?.ready ? "ghost" : "secondary"}
            size="lg"
            loading={readyReq.pending}
            disabled={me === null}
            onClick={toggleReady}
            data-testid="lobby-ready"
          >
            {me?.ready ? t("lobby.setNotReady") : t("lobby.setReady")}
          </Button>
          <Button
            variant="primary"
            size="lg"
            loading={startReq.pending}
            disabled={!canStart}
            onClick={start}
            data-testid="lobby-start"
          >
            {t("lobby.start")}
          </Button>
        </div>
        <div
          className="kc-visually-hidden"
          role="status"
          aria-live="polite"
          data-testid="lobby-announcer"
        >
          {announcement}
        </div>
      </div>
    </ScreenFrame>
  );
}
