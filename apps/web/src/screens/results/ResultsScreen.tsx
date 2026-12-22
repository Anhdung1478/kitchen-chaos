import { useEffect, useRef, useState } from "react";
import { playSound } from "../../game/audioBridge";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import type { MatchResult } from "../../net/protocol";
import { roomClient, type AckResult } from "../../net/roomClient";
import { selectIsHost, useRoom } from "../../state/room";
import { useMatchHud } from "../../state/matchHud";
import { useSession } from "../../state/session";
import { prefersReducedMotion } from "../../scene/reducedMotion";
import { useToasts } from "../../state/toasts";
import { Badge, Button, ChefPortrait, Panel, ScreenFrame, StarRating } from "../../ui";
import { MISSED_AFTER_MS, SAVING_SLOW_AFTER_MS, countUpValue, savingStatus } from "./countUp";
import { useMoreBelow } from "./scrollCue";
import { useRequest } from "../lobby/useRequest";
import styles from "./ResultsScreen.module.css";

const FANFARE_DELAY_MS = 300;
const COUNT_UP_MS = 800;
const TICK_MS = 33;

/** The score counting up from 0, once per result. */
function useCountUp(target: number, key: string): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setValue(target);
      return undefined;
    }
    const start = Date.now();
    setValue(0);
    const id = setInterval(() => {
      const elapsed = Date.now() - start;
      setValue(countUpValue(target, elapsed, COUNT_UP_MS));
      if (elapsed >= COUNT_UP_MS) clearInterval(id);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [target, key]);
  return value;
}

/** True once `ms` have passed since `active` last became true. */
function useElapsed(active: boolean, ms: number): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    setDone(false);
    if (!active) return undefined;
    const id = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(id);
  }, [active, ms]);
  return done;
}

const FANFARES = { 1: "fanfare1", 2: "fanfare2", 3: "fanfare3" } as const;

/** The match whose fanfare played last; outside the component so a re-mount stays silent. */
let lastFanfareMatch: string | null = null;

/** Plays the star fanfare once per result, shortly after the screen shows it. */
function useFanfare(result: MatchResult | null): void {
  const matchId = result?.matchId ?? null;
  const stars = result?.stars ?? 0;
  useEffect(() => {
    if (matchId === null || stars === 0 || lastFanfareMatch === matchId) return undefined;
    const id = setTimeout(() => {
      lastFanfareMatch = matchId;
      playSound(FANFARES[stars]);
    }, FANFARE_DELAY_MS);
    return () => clearTimeout(id);
  }, [matchId, stars]);
}

/** The results screen. The phase router decides when it shows; it never navigates by phase. */
export function ResultsScreen() {
  const t = useT();
  const room = useRoom((s) => s.room);
  // A result or saved line from another match (a failed match leaves the old one behind) is absent.
  const currentMatch = room?.matchId ?? null;
  const result = useMatchHud((s) =>
    s.result !== null && s.result.matchId === currentMatch ? s.result : null,
  );
  const saved = useMatchHud((s) =>
    s.saved !== null && s.saved.matchId === currentMatch ? s.saved : null,
  );
  const userId = useSession((s) => s.user?.id);
  const isHost = useRoom((s) => selectIsHost(s, userId));
  const restartReq = useRequest();
  const lobbyReq = useRequest();
  const leaveReq = useRequest();
  const hasResult = result !== null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const more = useMoreBelow(scrollRef, result?.players.length ?? 0);

  const missed = useElapsed(!hasResult, MISSED_AFTER_MS);
  const slow = useElapsed(hasResult, SAVING_SLOW_AFTER_MS);
  const animated = useCountUp(result?.score ?? 0, result?.matchId ?? "");
  useFanfare(result);

  /** Shows a refusal; a store that is behind the server gets one resync, as in the lobby. */
  const fail = async (r: AckResult<unknown>) => {
    if (r.ok) return;
    useToasts.getState().push("error", errorMessage(t, r.code));
    if (r.code !== "not_in_room" && r.code !== "wrong_phase") return;
    const again = await roomClient.resync();
    if (again.ok) return;
    if (r.code === "not_in_room" || again.code === "not_in_room") useRoom.getState().setRoom(null);
  };
  const playAgain = () =>
    void restartReq.run(async () => {
      const r = await roomClient.restart();
      // The slot of a teammate who is away is held until the lobby, so say how to go on without them.
      if (!r.ok && r.code === "not_enough_players") {
        useToasts.getState().push("error", t("results.teammateAway"));
        return;
      }
      await fail(r);
    });
  const toLobby = () => void lobbyReq.run(async () => fail(await roomClient.backToLobby()));
  const leave = () => void leaveReq.run(async () => fail(await roomClient.leave()));

  const status = savingStatus(result, saved, slow ? SAVING_SLOW_AFTER_MS : 0);
  const personalBest =
    userId !== undefined && saved !== null && saved.personalBests[userId] === true;
  const stars = result?.stars ?? 0;

  const footer = isHost ? (
    <div className={styles.actions}>
      <Button
        variant="ghost"
        loading={lobbyReq.pending}
        onClick={toLobby}
        data-testid="results-back-to-lobby"
      >
        {t("results.backToLobby")}
      </Button>
      <Button
        variant="primary"
        size="lg"
        loading={restartReq.pending}
        onClick={playAgain}
        data-testid="results-play-again"
      >
        {t("results.playAgain")}
      </Button>
    </div>
  ) : (
    <div className={styles.actions}>
      <p className={styles.waiting} data-testid="results-waiting-host">
        {t("results.waitingForHost")}
      </p>
      <Button
        variant="ghost"
        loading={leaveReq.pending}
        onClick={leave}
        data-testid="results-leave"
      >
        {t("results.leaveRoom")}
      </Button>
    </div>
  );

  let body;
  if (result === null) {
    body = missed ? (
      <p className={styles.note} role="status" data-testid="results-missed">
        {t("results.missed")}
      </p>
    ) : (
      <p className={styles.note} role="status" data-testid="results-loading">
        {t("results.loading")}
      </p>
    );
  } else {
    const players = [...result.players].sort((a, b) => a.slot - b.slot);
    body = (
      <>
        <Panel padding="lg" className={styles.summary} data-testid="results-summary">
          <h2 className={styles.headline}>{t(`results.headline.${result.stars}`)}</h2>
          <p className={styles.scoreLabel}>{t("results.teamScore")}</p>
          <p className={styles.score}>
            <span aria-hidden="true" data-testid="results-score-anim">
              {animated}
            </span>
            <span className="kc-visually-hidden" data-testid="results-score">
              {result.score}
            </span>
          </p>
          <div data-testid="results-stars" data-stars={result.stars}>
            <StarRating
              stars={result.stars}
              size="lg"
              reveal={stars > 0}
              captions={[
                t("results.starThreshold", { score: result.starThresholds[0] }),
                t("results.starThreshold", { score: result.starThresholds[1] }),
                t("results.starThreshold", { score: result.starThresholds[2] }),
              ]}
            />
          </div>
          {stars === 0 ? <p className={styles.note}>{t("results.noStars")}</p> : null}
          {personalBest ? (
            <div data-testid="results-personal-best">
              <Badge variant="personalBest">{t("results.personalBest")}</Badge>
            </div>
          ) : null}
          <dl className={styles.totals}>
            <div>
              <dt>{t("results.completed")}</dt>
              <dd>{result.ordersCompleted}</dd>
            </div>
            <div>
              <dt>{t("results.failed")}</dt>
              <dd>{result.ordersFailed}</dd>
            </div>
            <div>
              <dt>{t("results.tips")}</dt>
              <dd>{result.tipsTotal}</dd>
            </div>
            <div>
              <dt title={t("results.bestComboHint")} aria-describedby="results-best-combo-hint">
                {t("results.bestCombo")}
                <span id="results-best-combo-hint" className="kc-visually-hidden">
                  {t("results.bestComboHint")}
                </span>
              </dt>
              <dd>{`x${result.bestCombo}`}</dd>
            </div>
          </dl>
          <p
            className={styles.saving}
            role="status"
            data-testid="results-saving"
            data-status={status}
          >
            {status === "saved"
              ? t("results.saved")
              : status === "delayed"
                ? t("results.savingSlow")
                : t("results.saving")}
          </p>
        </Panel>
        <Panel padding="sm" data-testid="results-players">
          <div className={styles.playersWrap} data-more={more ? "true" : "false"}>
            <div
              ref={scrollRef}
              className={styles.playersScroll}
              role="region"
              tabIndex={0}
              aria-label={t("results.team")}
            >
              <table className={styles.players}>
                <thead>
                  <tr>
                    <th scope="col">{t("results.team")}</th>
                    <th scope="col">{t("results.stat.delivered")}</th>
                    <th scope="col">{t("results.stat.chopped")}</th>
                    <th scope="col">{t("results.stat.cooked")}</th>
                    <th scope="col">{t("results.stat.washed")}</th>
                  </tr>
                </thead>
                <tbody>
                  {players.map((p) => {
                    const rp = room?.players.find((x) => x.userId === p.userId);
                    const chefKey = `chef.${p.chefId}`;
                    const name = rp?.displayName ?? (t.has(chefKey) ? t(chefKey) : p.chefId);
                    return (
                      <tr key={p.userId} data-testid={`results-player-${p.slot}`}>
                        <th scope="row">
                          <span className={styles.who}>
                            <ChefPortrait chefId={rp?.chefId ?? p.chefId} size={32} />
                            <span className={styles.name} title={name}>
                              {name}
                            </span>
                          </span>
                        </th>
                        <td>{p.stats.ordersDelivered}</td>
                        <td>{p.stats.itemsChopped}</td>
                        <td>{p.stats.itemsCooked}</td>
                        <td>{p.stats.dishesWashed}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Panel>
      </>
    );
  }

  return (
    <ScreenFrame title={t("results.title")} width="wide">
      <div className={styles.screen} data-testid="results">
        {body}
        {footer}
      </div>
    </ScreenFrame>
  );
}
