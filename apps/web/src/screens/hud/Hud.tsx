import type { CSSProperties } from "react";
import { useRuntimeHolder } from "../../game/matchController";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { cx } from "../../ui/cx";
import { IconButton } from "../../ui/IconButton";
import { hudLayoutFor, HUD_CLUSTER } from "../../ui/hudLayout";
import { Panel } from "../../ui/Panel";
import { ConnectionBadge } from "./ConnectionBadge";
import { ControlsHint } from "./ControlsHint";
import styles from "./Hud.module.css";
import { HudFlash } from "./HudFlash";
import { MatchNotices } from "./MatchNotices";
import { OrderQueue } from "./OrderQueue";
import { ScoreBox } from "./ScoreBox";
import { TimerBox } from "./TimerBox";
import { useHudFeed } from "./useHudFeed";
import { useViewport } from "../../ui/useViewport";

/**
 * The in-match HUD, drawn as DOM over the canvas: the orders hanging from a rail across the top, the
 * timer / score / connection / settings cluster top-right, the notices of an eruption and of my own
 * knock-out under the orders, the controls strip bottom-left. It never takes the
 * pointer or the keyboard from the game: the layer ignores the pointer and only the gear button
 * (which gives the focus back after a click) takes it. Navigation is not its business.
 */
export function Hud() {
  const t = useT();
  const runtime = useRuntimeHolder((s) => s.runtime);
  const { marks, flash, pop } = useHudFeed(runtime);
  const viewport = useViewport();
  const layout = hudLayoutFor(viewport);
  // The sizes come from ui/hudLayout.ts, the same numbers the camera fit keeps clear.
  const vars = {
    pointerEvents: "none",
    "--hud-scale": layout.scale,
    "--hud-top": `${layout.top}px`,
    "--hud-side": `${layout.side}px`,
    "--hud-bottom": `${layout.bottom}px`,
    "--hud-cluster-w": `${HUD_CLUSTER.width}px`,
    "--hud-cluster-h": `${HUD_CLUSTER.height}px`,
  } as CSSProperties;
  return (
    <div
      className={cx("kc-px", styles.root)}
      data-testid="hud"
      data-size={layout.size}
      style={vars}
    >
      <HudFlash trigger={flash} />
      <div className={styles.top}>
        <OrderQueue marks={marks} viewport={viewport} />
        <Panel variant="hud" padding="sm" className={styles.cluster}>
          <TimerBox />
          <ConnectionBadge />
          <span className={styles.settings} style={{ pointerEvents: "auto" }}>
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
          <ScoreBox pop={pop} />
        </Panel>
      </div>
      <MatchNotices runtime={runtime} />
      <ControlsHint />
    </div>
  );
}
