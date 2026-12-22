import { useEffect, useState } from "react";
import { resolveBindings, type BindingAction } from "../../game/bindings";
import { keyLabel } from "../../game/keyLabels";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { useSettings } from "../../state/settings";
import { KeyCap } from "../../ui/KeyCap";
import { MOTION_MS } from "../../ui/theme";
import styles from "./Hud.module.css";

/** How long the strip stays after play starts. */
export const CONTROLS_HINT_MS = 20_000;
const FADE_MS = MOTION_MS.fast;

const ROWS: readonly {
  id: "move" | "interact" | "prepare" | "dash" | "throw";
  keys: readonly BindingAction[];
}[] = [
  { id: "move", keys: ["moveUp", "moveLeft", "moveDown", "moveRight"] },
  { id: "interact", keys: ["interact"] },
  { id: "prepare", keys: ["prepare"] },
  { id: "dash", keys: ["dash"] },
  { id: "throw", keys: ["throw"] },
];

/** Bottom-left strip of the player's own keys; it fades out 20 s after play starts. */
export function ControlsHint() {
  const t = useT();
  const playing = useMatchHud((s) => s.phase === "playing");
  const stored = useSettings((s) => s.value.keyBindings);
  const [stage, setStage] = useState<"hidden" | "shown" | "fading">("hidden");

  useEffect(() => {
    if (!playing) {
      setStage("hidden");
      return;
    }
    setStage("shown");
    const fade = setTimeout(() => setStage("fading"), CONTROLS_HINT_MS);
    const gone = setTimeout(() => setStage("hidden"), CONTROLS_HINT_MS + FADE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(gone);
    };
  }, [playing]);

  if (stage === "hidden") return null;
  const bindings = resolveBindings(stored);
  const space = t("keys.space");
  return (
    <ul
      className={styles.controls}
      data-testid="hud-controls"
      data-fading={stage === "fading" ? "true" : undefined}
    >
      {ROWS.map((row) => (
        <li key={row.id} className={styles.control}>
          <span className={styles.keys}>
            {row.keys.map((action) => (
              <KeyCap key={action} size="small" label={keyLabel(bindings[action][0], space)} />
            ))}
          </span>
          <span>{t(`hud.controls.${row.id}`)}</span>
        </li>
      ))}
    </ul>
  );
}
