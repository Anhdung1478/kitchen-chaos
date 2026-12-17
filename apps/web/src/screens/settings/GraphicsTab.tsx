import { useEffect, useState } from "react";
import { isFullscreen, onFullscreenChange, toggleFullscreen } from "../../game/fullscreen";
import { useT } from "../../i18n/useT";
import { useSettings } from "../../state/settings";
import { cx } from "../../ui/cx";
import { Toggle } from "../../ui/Toggle";
import styles from "./SettingsPanel.module.css";

const QUALITIES = ["low", "medium", "high"] as const;

export function GraphicsTab() {
  const t = useT();
  const quality = useSettings((s) => s.value.graphics.quality);
  const [full, setFull] = useState(() => isFullscreen(document));
  useEffect(() => onFullscreenChange(document, setFull), []);
  return (
    <div className={styles.rows}>
      <p className={styles.sectionLabel}>{t("settings.qualityLabel")}</p>
      <div className={styles.cards}>
        {QUALITIES.map((q) => (
          <button
            key={q}
            type="button"
            className={cx(styles.card, quality === q && styles.cardOn)}
            aria-pressed={quality === q}
            onClick={() =>
              useSettings
                .getState()
                .update((s) => ({ ...s, graphics: { ...s.graphics, quality: q } }))
            }
            data-testid={`settings-quality-${q}`}
          >
            <span className={styles.cardTitle}>{t(`settings.quality.${q}`)}</span>
            <span className={styles.cardDesc}>{t(`settings.quality.${q}Desc`)}</span>
          </button>
        ))}
      </div>
      <p className={styles.qualityNote} data-testid="settings-quality-note">
        {t("settings.qualityNote")}
      </p>
      <div className={styles.row}>
        <span className={styles.rowLabel}>{t("settings.fullscreen")}</span>
        <Toggle
          checked={full}
          label={t("settings.fullscreen")}
          onChange={() => void toggleFullscreen(document).catch(() => undefined)}
          data-testid="settings-fullscreen"
        />
      </div>
    </div>
  );
}
