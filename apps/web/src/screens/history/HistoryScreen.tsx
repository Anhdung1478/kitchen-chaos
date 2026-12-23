import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { useLanguage } from "../../i18n/language";
import { formatDate, formatNumber } from "../../i18n/translate";
import { useT } from "../../i18n/useT";
import { Button, ChefPortrait, Panel, ScreenFrame, StarRating } from "../../ui";
import { cx } from "../../ui/cx";
import { SLOT_COLOR_NAMES } from "../../ui/theme";
import { PersonalBestBadge } from "./PersonalBestBadge";
import { stageLabel } from "../../campaign/stageLabel";
import { useMatchHistory } from "./useMatchHistory";
import styles from "./HistoryScreen.module.css";

/** A number of a column; a zero is faint. */
function Count({ value }: { value: number }) {
  const lang = useLanguage((s) => s.lang);
  return <span className={value === 0 ? styles.zero : undefined}>{formatNumber(value, lang)}</span>;
}

/** The Match history screen: every finished match, newest first, paged. */
export function HistoryScreen() {
  const t = useT();
  const lang = useLanguage((s) => s.lang);
  const navigate = useNavigate();
  const { items, status, loadMore, retry } = useMatchHistory();
  const scroll = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLDivElement>(null);
  /** How many matches were listed when the player asked for more or tried again; null when neither. */
  const askedAt = useRef<number | null>(null);
  const count = items.length;
  // The answer to the player's own press takes the focus with it: to the first new match, else to
  // the button that is there now. The focus never falls to the body, and is left alone when the
  // player has moved it on meanwhile.
  useLayoutEffect(() => {
    if (askedAt.current === null) return;
    // Shorter than before: the list starts again from the newest match.
    const from = Math.min(askedAt.current, count);
    askedAt.current = status === "loading" ? from : null;
    const active = document.activeElement;
    const lost = active === null || active === document.body || active === message.current;
    if (!lost && more.current?.contains(active) !== true) return;
    const row = scroll.current?.querySelectorAll<HTMLElement>("tbody > tr")[from];
    if (row !== undefined) row.focus();
    else if (lost) {
      const place = scroll.current ?? message.current;
      (place?.querySelector("button") ?? place)?.focus();
    }
  }, [status, count]);
  const ask = (request: () => void) => () => {
    askedAt.current = count;
    request();
  };
  // Without a match there is one line: loading, none yet, or what went wrong.
  const none = count === 0 && status !== "idle" ? status : null;

  return (
    <ScreenFrame
      title={t("history.title")}
      onBack={() => void navigate(PATHS.menu)}
      width="wide"
      fill
      className={styles.page}
    >
      <Panel padding="sm" className={styles.panel}>
        {none !== null ? (
          <div
            key="message"
            ref={message}
            className={cx(styles.empty, none === "loading" && "kc-late")}
            tabIndex={-1}
            role={none === "loading" ? "status" : undefined}
            data-waiting={none === "loading" ? "" : undefined}
            data-testid={`history-${none === "done" ? "empty" : none}`}
          >
            <p>
              {t(
                none === "loading"
                  ? "common.loading"
                  : none === "error"
                    ? "history.loadFailed"
                    : "history.empty",
              )}
            </p>
            {none === "error" ? (
              <Button variant="secondary" onClick={ask(retry)} data-testid="history-retry">
                {t("common.retry")}
              </Button>
            ) : null}
          </div>
        ) : (
          <div
            key="list"
            ref={scroll}
            className={styles.scroll}
            tabIndex={0}
            role="region"
            aria-label={t("history.title")}
            data-testid="history-scroll"
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("history.date")}</th>
                  <th scope="col">{t("history.level")}</th>
                  <th scope="col">{t("history.players")}</th>
                  <th scope="col" className={styles.num}>
                    {t("history.score")}
                  </th>
                  <th scope="col">{t("history.stars")}</th>
                  <th scope="col" className={styles.num}>
                    {t("history.orders")}
                  </th>
                  <th scope="col">
                    <span className={styles.hidden}>{t("history.pb")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr
                    key={m.matchId}
                    tabIndex={-1}
                    data-testid={`history-row-${m.matchId}`}
                    data-score={m.finalScore}
                    data-stars={m.stars}
                    data-level={m.levelId}
                    data-personal-best={m.personalBest}
                  >
                    <td className={styles.date}>{formatDate(m.endedAt, lang)}</td>
                    <td className={styles.level}>{stageLabel(t, m.levelId)}</td>
                    <td>
                      <span className={styles.chefs}>
                        {[...m.players]
                          .sort((a, b) => a.slot - b.slot)
                          .map((p) => (
                            // The ring says which slot the chef played in.
                            <span
                              key={p.userId}
                              style={
                                {
                                  "--kc-portrait-ring": `var(--kc-slot-${SLOT_COLOR_NAMES[p.slot]})`,
                                } as CSSProperties
                              }
                            >
                              <ChefPortrait chefId={p.chefId} size={32} />
                            </span>
                          ))}
                      </span>
                    </td>
                    <td className={styles.num}>
                      <Count value={m.finalScore} />
                    </td>
                    <td>
                      <StarRating stars={m.stars} size="sm" />
                    </td>
                    <td className={styles.num}>
                      <Count value={m.ordersCompleted} /> / <Count value={m.ordersFailed} />
                    </td>
                    <td>{m.personalBest ? <PersonalBestBadge /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div ref={more} className={styles.more}>
              {status === "error" ? (
                <p className={styles.failed} data-testid="history-error">
                  {t("history.loadFailed")}
                </p>
              ) : null}
              {/* One button for both, so that it keeps the focus while it changes. */}
              {status === "done" ? null : (
                <Button
                  variant="secondary"
                  loading={status === "loading"}
                  onClick={ask(status === "error" ? retry : loadMore)}
                  data-testid={status === "error" ? "history-retry" : "history-load-more"}
                >
                  {t(status === "error" ? "common.retry" : "history.loadMore")}
                </Button>
              )}
            </div>
          </div>
        )}
      </Panel>
    </ScreenFrame>
  );
}
