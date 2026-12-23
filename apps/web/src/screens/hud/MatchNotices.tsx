import { useCallback, useSyncExternalStore } from "react";
import { isOut } from "../../game/coreAdapter";
import type { MatchRuntime } from "../../game/runtime";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { cx } from "../../ui/cx";
import { Icon } from "../../ui/icons";
import styles from "./MatchNotices.module.css";

const NOTHING = () => undefined;

/** Phase 1 of the eruption's snapshot: the ground shakes, the embers come next. */
const RUMBLE = 1;

/**
 * What the snapshot state has to say to me in the middle of the match: that the volcano rumbles, and
 * that I am knocked out. Read from the state and not from the events, so that a player who comes back
 * in the middle of either sees it too.
 */
export function MatchNotices({ runtime }: { runtime: MatchRuntime | null }) {
  const t = useT();
  const playing = useMatchHud((s) => s.phase === "playing");
  const subscribe = useCallback(
    (onApplied: () => void) => runtime?.subscribe({ onApplied }) ?? NOTHING,
    [runtime],
  );
  const rumbles = useSyncExternalStore(
    subscribe,
    () => runtime?.view.env.get("eruption")?.phase === RUMBLE,
  );
  const out = useSyncExternalStore(subscribe, () => {
    const me = runtime?.view.players.get(runtime.mySlot);
    return me !== undefined && isOut(me);
  });
  return (
    <div className={styles.root} role="status" data-testid="hud-notices">
      {playing && rumbles ? (
        <p className={cx(styles.notice, styles.eruption)} data-testid="hud-eruption">
          <Icon name="alert" />
          {t("hud.eruption")}
        </p>
      ) : null}
      {playing && out ? (
        <p className={styles.notice} data-testid="hud-knocked-out">
          {t("hud.knockedOut")}
        </p>
      ) : null}
    </div>
  );
}
