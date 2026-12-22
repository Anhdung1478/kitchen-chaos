import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { useLanguage } from "../../i18n/language";
import { formatDate, formatNumber } from "../../i18n/translate";
import { useT } from "../../i18n/useT";
import { Button, ChefPortrait, Panel, ScreenFrame, StarRating } from "../../ui";
import { PersonalBestBadge } from "./PersonalBestBadge";
import { stageLabel } from "../../campaign/stageLabel";
import { useMatchHistory } from "./useMatchHistory";
import styles from "./HistoryScreen.module.css";

/** The Match history screen: every finished match, newest first, paged. */
export function HistoryScreen() {
  const t = useT();
  const lang = useLanguage((s) => s.lang);
  const navigate = useNavigate();
  const { items, status, loadMore, retry } = useMatchHistory();
  const scroll = useRef<HTMLDivElement>(null);
  /** Set when the player pressed Load more, so focus is only moved for them. */
  const askedForMore = useRef(false);
  useEffect(() => {
    if (!askedForMore.current || status === "loading") return;
    askedForMore.current = false;
    const region = scroll.current;
    // The button is gone after the last page (or replaced by Retry): focus would fall to the body.
    if (region !== null && !region.contains(document.activeElement)) {
      region.focus({ preventScroll: true });
    }
  }, [status]);
  const empty = items.length === 0 && status === "done";

  return (
    <ScreenFrame
      title={t("history.title")}
      onBack={() => void navigate(PATHS.menu)}
      width="wide"
      fill
    >
      <Panel padding="sm" className={styles.panel}>
        {empty ? (
          <p className={styles.empty} data-testid="history-empty">
            {t("history.empty")}
          </p>
        ) : items.length === 0 && status === "error" ? (
          <div className={styles.empty} data-testid="history-error">
            <p>{t("history.loadFailed")}</p>
            <Button variant="secondary" onClick={retry} data-testid="history-retry">
              {t("common.retry")}
            </Button>
          </div>
        ) : items.length === 0 && status === "loading" ? (
          <p className={styles.empty} role="status" data-testid="history-loading">
            {t("common.loading")}
          </p>
        ) : (
          <div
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
                            <ChefPortrait key={p.userId} chefId={p.chefId} size={32} />
                          ))}
                      </span>
                    </td>
                    <td className={styles.num}>{formatNumber(m.finalScore, lang)}</td>
                    <td>
                      <StarRating stars={m.stars} size="sm" />
                    </td>
                    <td className={styles.num}>
                      {m.ordersCompleted} / {m.ordersFailed}
                    </td>
                    <td>{m.personalBest ? <PersonalBestBadge /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className={styles.more}>
              {status === "error" ? (
                <>
                  <p className={styles.failed} data-testid="history-error">
                    {t("history.loadFailed")}
                  </p>
                  <Button variant="secondary" onClick={retry} data-testid="history-retry">
                    {t("common.retry")}
                  </Button>
                </>
              ) : status === "done" ? null : (
                <Button
                  variant="secondary"
                  loading={status === "loading"}
                  onClick={() => {
                    askedForMore.current = true;
                    loadMore();
                  }}
                  data-testid="history-load-more"
                >
                  {t("history.loadMore")}
                </Button>
              )}
            </div>
          </div>
        )}
      </Panel>
    </ScreenFrame>
  );
}
