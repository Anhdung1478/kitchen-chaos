import { CHAPTERS, stageAfter, stageNumber } from "@kc/game-content";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { stageLabel, stageName } from "../../campaign/stageLabel";
import { playSound } from "../../game/audioBridge";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import type { MatchResult } from "../../net/protocol";
import { roomClient, type AckResult } from "../../net/roomClient";
import { useRoom } from "../../state/room";
import { useMatchHud } from "../../state/matchHud";
import { useSession } from "../../state/session";
import { prefersReducedMotion } from "../../scene/reducedMotion";
import { useToasts } from "../../state/toasts";
import { Backdrop, Button, ChefPortrait, Heading, Icon, Panel, StarRating } from "../../ui";
import { CountNumber } from "../../ui/CountNumber";
import { cx } from "../../ui/cx";
import { MOTION_MS, SLOT_COLOR_NAMES } from "../../ui/theme";
import { PersonalBestBadge } from "../history/PersonalBestBadge";
import { MISSED_AFTER_MS, SAVING_SLOW_AFTER_MS, savingStatus } from "./countUp";
import { useMoreBelow } from "./scrollCue";
import { useRequest } from "../lobby/useRequest";
import styles from "./ResultsScreen.module.css";

/** The beat of the first star; the fanfare starts with it. */
const STAR_BEAT = 2;

/** A number of the match's rows; a zero is faint. */
function Figure({ value }: { value: number }) {
  return <dd className={value === 0 ? styles.zero : undefined}>{value}</dd>;
}

/**
 * True while the result may come in beat by beat: until the first key or press, which ends it at
 * once and does its own work as well. Never under reduced motion.
 */
function useBeats(key: string | null): boolean {
  const [ended, setEnded] = useState<string | null>(null);
  const moving = key !== null && ended !== key && !prefersReducedMotion();
  useEffect(() => {
    if (!moving) return undefined;
    const end = () => setEnded(key);
    window.addEventListener("keydown", end, true);
    window.addEventListener("pointerdown", end, true);
    return () => {
      window.removeEventListener("keydown", end, true);
      window.removeEventListener("pointerdown", end, true);
    };
  }, [moving, key]);
  return moving;
}

/** The beat of a part and of what is in it. */
const beat = (n: number) => ({ "--beat": n }) as CSSProperties;
/** The place in a list that comes in row by row. */
const item = (n: number) => ({ "--item": n }) as CSSProperties;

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

/** Plays the star fanfare once per result, `delay` ms from now: when the first star lands. */
function useFanfare(result: MatchResult | null, delay: number): void {
  const matchId = result?.matchId ?? null;
  const stars = result?.stars ?? 0;
  useEffect(() => {
    if (matchId === null || stars === 0 || lastFanfareMatch === matchId) return undefined;
    const id = setTimeout(() => {
      lastFanfareMatch = matchId;
      playSound(FANFARES[stars]);
    }, delay);
    return () => clearTimeout(id);
  }, [matchId, stars, delay]);
}

/** The medal over the card: a steaming bowl for a stage passed, an empty one otherwise. */
function Medal({ won }: { won: boolean }) {
  return (
    <div className={styles.medal} aria-hidden="true">
      <svg viewBox="0 0 40 40" focusable="false">
        <path className={styles.bowl} d="M6 19h28a14 13 0 0 1-28 0z" />
        <path className={styles.foot} d="M14 36h12" />
        {won ? (
          <path
            className={styles.steam}
            d="M14 13c-2-3 2-4.5 0-8M20 13c-2-3 2-4.5 0-8M26 13c-2-3 2-4.5 0-8"
          />
        ) : null}
      </svg>
    </div>
  );
}

/** The results screen. The phase router decides when it shows; it never navigates by phase. */
export function ResultsScreen() {
  const t = useT();
  const live = useRoom((s) => s.room);
  // Once the room is somewhere else this screen is about to go: it stays as it was until then.
  const [room, setRoom] = useState(live);
  if (live !== room && live?.phase === "results") setRoom(live);
  // A result or saved line from another match (a failed match leaves the old one behind) is absent.
  const currentMatch = room?.matchId ?? null;
  const result = useMatchHud((s) =>
    s.result !== null && s.result.matchId === currentMatch ? s.result : null,
  );
  const saved = useMatchHud((s) =>
    s.saved !== null && s.saved.matchId === currentMatch ? s.saved : null,
  );
  const userId = useSession((s) => s.user?.id);
  const isHost = userId !== undefined && room?.hostUserId === userId;
  const connected = useRoom((s) => s.status === "connected");
  const restartReq = useRequest();
  const nextReq = useRequest();
  const lobbyReq = useRequest();
  const leaveReq = useRequest();
  const hasResult = result !== null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const more = useMoreBelow(scrollRef, result?.players.length ?? 0);

  const missed = useElapsed(!hasResult, MISSED_AFTER_MS);
  const slow = useElapsed(hasResult, SAVING_SLOW_AFTER_MS);
  const moving = useBeats(result?.matchId ?? null);
  // The same time the star's own delay is made of; with no beats the stars are there now.
  useFanfare(result, moving ? STAR_BEAT * MOTION_MS.story : 0);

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
  /** To the lobby with the next stage chosen: everybody sees its menu and gets ready. */
  const toNextStage = (levelId: string) =>
    void nextReq.run(async () => {
      const back = await roomClient.backToLobby();
      await fail(back.ok ? await roomClient.setLevel(levelId) : back);
    });
  const toLobby = () => void lobbyReq.run(async () => fail(await roomClient.backToLobby()));
  const leave = () => void leaveReq.run(async () => fail(await roomClient.leave()));

  const status = savingStatus(result, saved, slow ? SAVING_SLOW_AFTER_MS : 0);
  const personalBest =
    userId !== undefined && saved !== null && saved.personalBests[userId] === true;
  const stars = result?.stars ?? 0;
  const won = stars >= 1;
  const alone = result?.playerCount === 1;
  // The beats, 450 ms apart: the verdict, the score, each star won, the new best, the match, the
  // team, the foot. The match waits only half a beat after the new best, which is often not there.
  const bestBeat = STAR_BEAT + stars;
  const matchBeat = bestBeat + (won ? 0.5 : 0);
  const teamBeat = matchBeat + 1;
  const footBeat = teamBeat + (alone ? 0 : 1);
  const played = result?.levelId ?? null;
  const inCampaign = played !== null && stageNumber(played) !== null;
  const next = won && played !== null ? stageAfter(played) : null;
  // The room says which stages its host may choose; a stage this match opened is there once saved.
  const nextIsOpen = next !== null && room !== null && room.openStages.includes(next);
  const opened = saved?.openedStages ?? [];
  // Next stage is the way forward when there is one; otherwise playing again is.
  const offersNext = next !== null && (nextIsOpen || status !== "saved");
  // The kitchen behind the card: the chapter just played.
  const shownStage = played ?? room?.levelId ?? "";
  const chapter = CHAPTERS.find((c) => c.stages.includes(shownStage))?.id;
  // A new host may have moved the room to another stage: then "again" is not what Play does.
  const movedTo = room !== null && played !== null && room.levelId !== played ? room.levelId : null;

  const buttons = isHost ? (
    <>
      <Button
        variant="ghost"
        loading={lobbyReq.pending}
        disabled={!connected}
        onClick={toLobby}
        data-testid="results-back-to-lobby"
      >
        {t("results.backToLobby")}
      </Button>
      <Button
        variant={offersNext ? "secondary" : "primary"}
        loading={restartReq.pending}
        disabled={!connected}
        onClick={playAgain}
        data-testid="results-play-again"
      >
        {movedTo === null
          ? t("results.playAgain")
          : t("results.playStage", { stage: stageNumber(movedTo) ?? stageLabel(t, movedTo) })}
      </Button>
      {offersNext ? (
        <Button
          variant="primary"
          loading={nextReq.pending}
          disabled={!nextIsOpen || !connected}
          onClick={() => toNextStage(next as string)}
          data-testid="results-next-stage"
        >
          {t("results.nextStage")}
        </Button>
      ) : null}
    </>
  ) : (
    <>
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
    </>
  );

  const players = result === null ? [] : [...result.players].sort((a, b) => a.slot - b.slot);
  const number = result === null ? null : stageNumber(result.levelId);

  return (
    <main className={styles.screen}>
      <Backdrop chapter={chapter} strong />
      <Panel
        variant="ornate"
        className={cx(styles.card, moving && styles.beats)}
        data-testid="results"
      >
        {result === null ? (
          <>
            <h1 className={styles.verdict} data-won="false">
              {t("results.title")}
            </h1>
            {missed ? (
              <p className={styles.note} role="status" data-testid="results-missed">
                {t("results.missed")}
              </p>
            ) : (
              <p className={styles.note} role="status" data-testid="results-loading">
                {t("results.loading")}
              </p>
            )}
          </>
        ) : (
          <>
            <Medal won={won} />
            {won ? <div className={cx(styles.glow, styles.fade)} aria-hidden="true" /> : null}
            <div className={styles.summary} data-testid="results-summary">
              <h1
                className={cx(styles.verdict, styles.settle)}
                data-testid={won ? "results-headline" : undefined}
                data-won={won}
              >
                {won ? t("results.won") : t("results.title")}
              </h1>
              <Heading center className={cx(styles.stage, styles.fade)} data-testid="results-stage">
                <span>
                  {number === null ? null : <b>{number}</b>}
                  {number === null ? null : " "}
                  {stageName(t, result.levelId)}
                </span>
              </Heading>
              {won ? (
                <p className={cx(styles.line, styles.fade)}>
                  {t(`results.${alone ? "alone" : "headline"}.${result.stars}`)}
                </p>
              ) : (
                <p
                  className={cx(styles.line, styles.fade)}
                  data-testid="results-headline"
                  data-won={won}
                >
                  {t("results.notYet", { score: result.starThresholds[0] })}
                </p>
              )}

              <div className={cx(styles.hero, styles.beat)} style={beat(1)}>
                <div className={styles.scoreColumn}>
                  <p className={styles.scoreLabel}>
                    {t(alone ? "results.ownScore" : "results.teamScore")}
                  </p>
                  <p className={styles.score}>
                    <CountNumber
                      key={result.matchId}
                      value={result.score}
                      from={0}
                      delay={MOTION_MS.story}
                      still={!moving}
                      data-testid="results-score-anim"
                    />
                    <span className="kc-visually-hidden" data-testid="results-score">
                      {result.score}
                    </span>
                  </p>
                </div>
                <div className={styles.divider} aria-hidden="true" />
                <div className={styles.starColumn}>
                  <div
                    className={styles.stars}
                    data-testid="results-stars"
                    data-stars={result.stars}
                  >
                    <StarRating
                      stars={result.stars}
                      size="lg"
                      reveal={moving ? STAR_BEAT * MOTION_MS.story : undefined}
                      captions={[
                        t("results.starThreshold", { score: result.starThresholds[0] }),
                        t("results.starThreshold", { score: result.starThresholds[1] }),
                        t("results.starThreshold", { score: result.starThresholds[2] }),
                      ]}
                    />
                  </div>
                  <div className={cx(styles.best, styles.beat)} style={beat(bestBeat)}>
                    {personalBest ? (
                      <div data-testid="results-personal-best">
                        <PersonalBestBadge label={t("results.personalBest")} />
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className={alone ? styles.colsAlone : styles.cols}>
              <div style={beat(matchBeat)}>
                <Heading className={styles.beat}>{t("lobby.map")}</Heading>
                <dl className={styles.totals}>
                  <div className={styles.beat} style={item(0)}>
                    <dt>{t("results.completed")}</dt>
                    <Figure value={result.ordersCompleted} />
                  </div>
                  <div
                    className={cx(styles.beat, result.ordersFailed > 0 && styles.bad)}
                    style={item(1)}
                  >
                    <dt>{t("results.failed")}</dt>
                    <Figure value={result.ordersFailed} />
                  </div>
                  <div className={styles.beat} style={item(2)}>
                    <dt>{t("results.tips")}</dt>
                    <Figure value={result.tipsTotal} />
                  </div>
                  <div className={cx(styles.beat, styles.gold)} style={item(3)}>
                    <dt
                      title={t("results.bestComboHint")}
                      aria-describedby="results-best-combo-hint"
                    >
                      {t("results.bestCombo")}
                      <span id="results-best-combo-hint" className="kc-visually-hidden">
                        {t("results.bestComboHint")}
                      </span>
                    </dt>
                    {/* One dish is no combo yet. */}
                    <dd className={result.bestCombo <= 1 ? styles.zero : undefined}>
                      {`×${result.bestCombo}`}
                    </dd>
                  </div>
                </dl>
              </div>
              {alone ? null : (
                <div className={styles.team} style={beat(teamBeat)} data-testid="results-players">
                  <Heading className={styles.beat}>{t("results.team")}</Heading>
                  <div className={styles.playersWrap} data-more={more ? "true" : "false"}>
                    <div
                      ref={scrollRef}
                      className={styles.playersScroll}
                      role="region"
                      tabIndex={0}
                      aria-label={t("results.team")}
                    >
                      <table className={styles.players}>
                        <thead className={styles.fade}>
                          <tr>
                            <th scope="col">
                              <span className="kc-visually-hidden">{t("results.team")}</span>
                            </th>
                            <th scope="col">{t("results.stat.delivered")}</th>
                            <th scope="col">{t("results.stat.chopped")}</th>
                            <th scope="col">{t("results.stat.cooked")}</th>
                            <th scope="col">{t("results.stat.washed")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {players.map((p, row) => {
                            const colour = `var(--kc-slot-${SLOT_COLOR_NAMES[p.slot]})`;
                            return (
                              <tr
                                key={p.userId}
                                className={cx(styles.beat, p.userId === userId && styles.mine)}
                                style={
                                  {
                                    ...item(row),
                                    "--slot": colour,
                                    "--kc-portrait-ring": colour,
                                  } as CSSProperties
                                }
                                data-testid={`results-player-${p.slot}`}
                              >
                                <th scope="row">
                                  <span className={styles.who}>
                                    <ChefPortrait chefId={p.chefId} size={26} />
                                    <span className={styles.name} title={p.displayName}>
                                      {p.displayName}
                                    </span>
                                  </span>
                                </th>
                                {[
                                  p.stats.ordersDelivered,
                                  p.stats.itemsChopped,
                                  p.stats.itemsCooked,
                                  p.stats.dishesWashed,
                                ].map((value, i) => (
                                  <td key={i} className={value === 0 ? styles.zero : undefined}>
                                    {value}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        <div className={styles.actions} style={beat(footBeat)}>
          {result === null ? null : (
            <div className={cx(styles.notes, styles.fade)}>
              <p
                className={styles.saving}
                role="status"
                data-testid="results-saving"
                data-status={status}
              >
                {status === "saved" ? <Icon name="check" size={15} /> : null}
                {status === "saved"
                  ? t("results.saved")
                  : status === "delayed"
                    ? t(
                        next !== null && !nextIsOpen
                          ? "results.savingSlowWon"
                          : "results.savingSlow",
                      )
                    : t("results.saving")}
              </p>
              <p className={styles.opened} role="status" data-testid="results-opened">
                {opened.length === 0
                  ? null
                  : t.plural("results.opened", opened.length, {
                      stages: opened.map((id) => stageLabel(t, id)).join(", "),
                    })}
              </p>
              {won && inCampaign && next === null ? (
                <p className={styles.opened} data-testid="results-last-stage">
                  {t("results.lastStage")}
                </p>
              ) : null}
            </div>
          )}
          <div className={cx(styles.buttons, styles.fade)}>{buttons}</div>
        </div>
      </Panel>
    </main>
  );
}
