import { CHAPTERS } from "@kc/game-content";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { checkDisplayName, normalizeDisplayName } from "@kc/shared";
import { PATHS } from "../../app/paths";
import { bestStarsOf, campaignSummary, otherLevels, starCount } from "../../campaign/progress";
import { StageProgress } from "../../campaign/StageProgress";
import { errorMessage, fieldErrorMessage } from "../../i18n/labels";
import { formatDate, formatNumber } from "../../i18n/translate";
import { useT } from "../../i18n/useT";
import { api, type ApiResult } from "../../net/api";
import type { LevelProgressDto, MatchHistoryEntry, ProfileDto } from "../../net/protocol";
import { useSession } from "../../state/session";
import { useToasts } from "../../state/toasts";
import { Button, ChefPortrait, Heading, Panel, ScreenFrame, StarRating, TextField } from "../../ui";
import { cx } from "../../ui/cx";
import { useLanguage } from "../../i18n/language";
import { PersonalBestBadge } from "../history/PersonalBestBadge";
import { stageLabel } from "../../campaign/stageLabel";
import { ChefPicker } from "../lobby/ChefPicker";
import { apiMessages, type Message } from "../auth/formErrors";
import styles from "./ProfileScreen.module.css";

const RECENT_COUNT = 5;

interface Loaded {
  profile: ProfileDto;
  levelProgress: readonly LevelProgressDto[];
  recent: readonly MatchHistoryEntry[];
}

type Load = { status: "loading" } | { status: "error" } | ({ status: "ready" } & Loaded);

/** Loads the profile and the five newest matches together; any failure is one error with a retry. */
function useProfileData(): { load: Load; reload(): void } {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    Promise.all([api.getProfile(), api.listMatches({ limit: RECENT_COUNT })])
      .then(([profile, matches]) => {
        if (!current) return;
        if (!profile.ok || !matches.ok) setLoad({ status: "error" });
        else
          setLoad({
            status: "ready",
            profile: profile.data.profile,
            levelProgress: profile.data.levelProgress,
            recent: matches.data.matches,
          });
      })
      .catch(() => {
        if (current) setLoad({ status: "error" });
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  const reload = useCallback(() => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { load, reload };
}

function Tile({
  id,
  statId,
  label,
  value,
  total,
}: {
  id: string;
  statId: string;
  label: string;
  value: number;
  /** Shown behind the number: "7 / 90". */
  total?: number;
}) {
  const lang = useLanguage((s) => s.lang);
  return (
    <div className={styles.tile} data-testid={statId} data-value={value}>
      <dt className={styles.tileLabel}>{label}</dt>
      <dd className={styles.tileValue} data-testid={id}>
        <span className={value === 0 ? styles.zero : undefined}>{formatNumber(value, lang)}</span>
        {total === undefined ? null : (
          <span className={styles.tileTotal}> / {formatNumber(total, lang)}</span>
        )}
      </dd>
    </div>
  );
}

/** A request that rejects counts as a failed one (a network error). */
async function attempt<T>(send: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  try {
    return await send();
  } catch {
    return { ok: false, status: 0, code: "network", fields: {} };
  }
}

function IdentityCard({ initial }: { initial: ProfileDto }) {
  const t = useT();
  const [name, setName] = useState(initial.displayName);
  const [savedName, setSavedName] = useState(initial.displayName);
  const [serverError, setServerError] = useState<Message | null>(null);
  const [saving, setSaving] = useState(false);
  const [chef, setChef] = useState(initial.chefId);
  /** The chef the server last confirmed, the one the latest click wants, and whether a save is running. */
  const confirmedChef = useRef(initial.chefId);
  const wantedChef = useRef(initial.chefId);
  const chefSaving = useRef(false);
  /** The chef toast on screen: the next one replaces it, so slow clicks do not stack either. */
  const chefToast = useRef<number | null>(null);
  /** False once the card is gone: a save still finishes (and patches the session) but touches no state. */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const code = checkDisplayName(name);
  const typedError = code === null ? null : fieldErrorMessage(t, code, "displayName");
  const error = typedError ?? serverError?.(t) ?? null;
  const unchanged = normalizeDisplayName(name) === savedName;

  const saveName = async () => {
    if (saving || code !== null || unchanged) return;
    setSaving(true);
    const sent = normalizeDisplayName(name);
    const result = await attempt(() => api.patchProfile({ displayName: sent }));
    if (result.ok)
      useSession.getState().patchUser({ displayName: result.data.profile.displayName });
    if (!mounted.current) return;
    setSaving(false);
    if (result.ok) {
      const saved = result.data.profile.displayName;
      // Keep what was typed while the save was running.
      setName((typed) => (normalizeDisplayName(typed) === sent ? saved : typed));
      setSavedName(saved);
      setServerError(null);
      useToasts.getState().push("success", t("profile.updated"));
      return;
    }
    const mapped = apiMessages(t, result, ["displayName"]);
    if (result.code === "validation" && mapped.fields.displayName !== undefined) {
      // A message is a function, which the setter would otherwise call as an updater.
      const message = mapped.fields.displayName;
      setServerError(() => message);
    } else {
      useToasts.getState().push("error", errorMessage(t, result.code));
    }
  };

  /**
   * One chef save at a time: a click while one runs only records what is wanted, and the loop sends
   * it when the running save settles. A failure (or a rejection) goes back to what the server last
   * confirmed (unless a newer click wants something else), so the picker, the session and the server
   * end up agreeing. A save queued when the player leaves is still sent; only state and toasts stop.
   */
  const pickChef = async (id: string) => {
    if (id === wantedChef.current) return;
    wantedChef.current = id;
    setChef(id);
    if (chefSaving.current) return;
    chefSaving.current = true;
    let lastSaved = false;
    try {
      while (wantedChef.current !== confirmedChef.current) {
        const target = wantedChef.current;
        const result = await attempt(() => api.patchProfile({ chefId: target }));
        if (result.ok) {
          confirmedChef.current = result.data.profile.chefId;
          useSession.getState().patchUser({ chefId: confirmedChef.current });
          lastSaved = true;
        } else {
          lastSaved = false;
          if (mounted.current) useToasts.getState().push("error", errorMessage(t, result.code));
        }
        if (wantedChef.current === target) wantedChef.current = confirmedChef.current;
      }
    } finally {
      chefSaving.current = false;
      wantedChef.current = confirmedChef.current;
      if (mounted.current) {
        setChef(wantedChef.current);
        // One toast for a burst of quick changes, when its last save went through.
        if (lastSaved) {
          if (chefToast.current !== null) useToasts.getState().dismiss(chefToast.current);
          chefToast.current = useToasts.getState().push("success", t("profile.updated"));
        }
      }
    }
  };

  return (
    <div className={styles.identity}>
      <div className={styles.who}>
        <ChefPortrait chefId={chef} size={64} />
        <div className={styles.names}>
          <p className={styles.shown}>{savedName}</p>
          <p className={styles.username} data-testid="profile-username">
            @{initial.username}
          </p>
        </div>
      </div>
      <form
        className={styles.nameForm}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void saveName();
        }}
      >
        <TextField
          label={t("profile.displayName")}
          hint={t("profile.displayNameHint")}
          value={name}
          onChange={(v) => {
            setName(v);
            setServerError(null);
          }}
          error={error}
          autoComplete="nickname"
          inputTestId="profile-display-name"
          errorTestId="profile-display-name-error"
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          loading={saving}
          disabled={code !== null || unchanged}
          data-testid="profile-display-name-save"
        >
          {t("common.save")}
        </Button>
      </form>
      <section className={styles.chefs} aria-label={t("profile.chef")}>
        <Heading>{t("profile.chef")}</Heading>
        <ChefPicker value={chef} onChange={(id) => void pickChef(id)} testIdPrefix="profile-chef" />
      </section>
    </div>
  );
}

function LevelRow({ levelId, progress }: { levelId: string; progress: LevelProgressDto | null }) {
  const t = useT();
  const lang = useLanguage((s) => s.lang);
  return (
    <li
      className={styles.level}
      data-testid={`profile-level-${levelId}`}
      data-best-score={progress?.bestScore ?? 0}
      data-stars={progress?.bestStars ?? 0}
      data-matches={progress?.matchesCompleted ?? 0}
    >
      <span className={styles.levelName}>{stageLabel(t, levelId)}</span>
      {progress === null ? (
        <span className={styles.none}>
          <span aria-hidden="true">—</span>
          <span className="kc-visually-hidden">{t("profile.notPlayed")}</span>
        </span>
      ) : (
        <>
          <span className={styles.levelBest}>
            {t("profile.levelBest", { score: formatNumber(progress.bestScore, lang) })}
          </span>
          <StarRating stars={progress.bestStars} size="sm" />
          <span className={styles.levelMatches}>
            {t.plural("profile.levelMatches", progress.matchesCompleted, {
              count: progress.matchesCompleted,
            })}
          </span>
        </>
      )}
    </li>
  );
}

function RecentRow({ match }: { match: MatchHistoryEntry }) {
  const t = useT();
  const lang = useLanguage((s) => s.lang);
  return (
    <li className={styles.recent} data-testid={`profile-recent-${match.matchId}`}>
      <span className={styles.recentDate}>{formatDate(match.endedAt, lang)}</span>
      <span className={styles.levelName}>{stageLabel(t, match.levelId)}</span>
      <span className={styles.recentScore}>{formatNumber(match.finalScore, lang)}</span>
      <StarRating stars={match.stars} size="sm" />
      {match.personalBest ? <PersonalBestBadge /> : null}
    </li>
  );
}

function ProfileBody({ data }: { data: Loaded }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile, levelProgress, recent } = data;
  const byLevel = new Map(levelProgress.map((p) => [p.levelId, p]));
  const stars = bestStarsOf(levelProgress);
  const summary = campaignSummary(stars);
  const others = otherLevels(import.meta.env.MODE, null);
  const rows = (ids: readonly string[]) => (
    <ul className={styles.list}>
      {ids.map((id) => (
        <LevelRow key={id} levelId={id} progress={byLevel.get(id) ?? null} />
      ))}
    </ul>
  );
  return (
    <Panel padding="sm" className={styles.plate}>
      <div
        className={styles.scroll}
        tabIndex={0}
        role="region"
        aria-label={t("profile.details")}
        data-testid="profile-scroll"
      >
        <div className={styles.grid}>
          <IdentityCard initial={profile} />
          <div className={styles.stats}>
            <dl className={styles.tiles}>
              <Tile
                id="profile-total-matches"
                statId="profile-stat-matches"
                label={t("profile.totalMatches")}
                value={profile.matchesPlayed}
              />
              <Tile
                id="profile-best-score"
                statId="profile-stat-best-score"
                label={t("profile.bestScore")}
                value={profile.bestScore}
              />
              <Tile
                id="profile-total-stars"
                statId="profile-stat-stars"
                label={t("profile.totalStars")}
                value={profile.totalStars}
                total={summary.total}
              />
            </dl>
            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <Heading className={styles.sectionTitle}>{t("profile.levels")}</Heading>
                <StageProgress summary={summary} data-testid="profile-progress" />
              </div>
              {CHAPTERS.map((c, i) => (
                <section key={c.id} data-testid={`profile-chapter-${c.id}`}>
                  <Heading level={3} className={styles.chapter}>
                    <span>
                      {t("stage.chapter", {
                        n: i + 1,
                        name: t.has(c.nameKey) ? t(c.nameKey) : c.id,
                      })}
                    </span>
                    <span className={styles.chapterStars}>
                      {t("stage.starsOf", { ...starCount(stars, c.stages) })}
                    </span>
                  </Heading>
                  {rows(c.stages)}
                </section>
              ))}
              {others.length === 0 ? null : (
                <section>
                  <Heading level={3} className={styles.chapter}>
                    {t("stage.others")}
                  </Heading>
                  {rows(others)}
                </section>
              )}
            </section>
            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <Heading className={styles.sectionTitle}>{t("profile.recent")}</Heading>
                {recent.length > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void navigate(PATHS.history)}
                    data-testid="profile-see-all"
                  >
                    {t("profile.seeAll")}
                  </Button>
                ) : null}
              </div>
              {recent.length === 0 ? (
                <p className={styles.muted} data-testid="profile-no-matches">
                  {t("profile.noMatches")}
                </p>
              ) : (
                <ul className={styles.list}>
                  {recent.map((m) => (
                    <RecentRow key={m.matchId} match={m} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** The Profile screen: who you are, your lifetime numbers, your best per stage and your latest matches. */
export function ProfileScreen() {
  const t = useT();
  const navigate = useNavigate();
  const { load, reload } = useProfileData();
  return (
    <ScreenFrame title={t("profile.title")} onBack={() => void navigate(PATHS.menu)} fill>
      {load.status === "loading" ? (
        <p
          className={cx("kc-late", styles.state)}
          role="status"
          data-testid="profile-loading"
          data-waiting=""
        >
          {t("common.loading")}
        </p>
      ) : load.status === "error" ? (
        <Panel className={styles.error} data-testid="profile-error">
          <p>{t("profile.loadFailed")}</p>
          <Button variant="secondary" onClick={reload} data-testid="profile-retry">
            {t("common.retry")}
          </Button>
        </Panel>
      ) : (
        <ProfileBody data={load} />
      )}
    </ScreenFrame>
  );
}
