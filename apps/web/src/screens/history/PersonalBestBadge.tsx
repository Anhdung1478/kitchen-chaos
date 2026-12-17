import { useT } from "../../i18n/useT";
import { Badge } from "../../ui";

/** "New best": the match set a personal best when it was played (not that it is the best today). */
export function PersonalBestBadge() {
  const t = useT();
  const hint = t("history.pbHint");
  return (
    <span title={hint}>
      <Badge variant="personalBest">{t("history.pb")}</Badge>
      <span className="kc-visually-hidden">{hint}</span>
    </span>
  );
}
