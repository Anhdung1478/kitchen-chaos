import { useRuntimeHolder } from "../../game/matchController";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { IconButton } from "../../ui/IconButton";
import { Panel } from "../../ui/Panel";
import { ConnectionBadge } from "./ConnectionBadge";
import { ControlsHint } from "./ControlsHint";
import styles from "./Hud.module.css";
import { HudFlash } from "./HudFlash";
import { OrderQueue } from "./OrderQueue";
import { ScoreBox } from "./ScoreBox";
import { TimerBox } from "./TimerBox";
import { useHudFeed } from "./useHudFeed";

/**
 * The in-match HUD, drawn as DOM over the canvas: order queue top-left, the timer / score /
 * connection / settings cluster top-right, the controls strip bottom-left. It never takes the
 * pointer or the keyboard from the game: the layer ignores the pointer and only the gear button
 * (which gives the focus back after a click) takes it. Navigation is not its business.
 */
export function Hud() {
  const t = useT();
  const runtime = useRuntimeHolder((s) => s.runtime);
  const { marks, flash, pop } = useHudFeed(runtime);
  return (
    <div className={styles.root} data-testid="hud" style={{ pointerEvents: "none" }}>
      <HudFlash trigger={flash} />
      <div className={styles.top}>
        <OrderQueue marks={marks} />
        <Panel variant="hud" padding="sm" className={styles.cluster}>
          <TimerBox />
          <ScoreBox pop={pop} />
          <div className={styles.status}>
            <ConnectionBadge />
            <span style={{ pointerEvents: "auto" }}>
              <IconButton
                icon="gear"
                label={t("hud.openSettings")}
                data-testid="hud-settings"
                onClick={() => {
                  // A button that keeps the focus would turn the game's Space into a click.
                  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                  useMatchHud.getState().set({ overlayOpen: true });
                }}
              />
            </span>
          </div>
        </Panel>
      </div>
      <ControlsHint />
    </div>
  );
}
