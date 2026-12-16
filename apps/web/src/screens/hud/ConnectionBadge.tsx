import { useT } from "../../i18n/useT";
import { useMatchHud, type HudConnection } from "../../state/matchHud";
import { Badge } from "../../ui/Badge";
import { Icon } from "../../ui/icons";

const VARIANT = { good: "success", lagging: "warning", lost: "danger" } as const;

/** Online / Laggy / Offline. The word is always shown (colour is never the only signal). */
export function ConnectionBadge() {
  const t = useT();
  const status: HudConnection = useMatchHud((s) => s.connection);
  return (
    <span aria-live="polite" data-testid="hud-connection" data-status={status}>
      <Badge variant={VARIANT[status]}>
        <Icon name={status === "lost" ? "wifiOff" : "wifi"} size={14} />
        {t(`hud.connection.${status}`)}
      </Badge>
    </span>
  );
}
