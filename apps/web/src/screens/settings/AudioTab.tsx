import { useT } from "../../i18n/useT";
import { useSettings } from "../../state/settings";
import { Slider } from "../../ui/Slider";
import styles from "./SettingsPanel.module.css";

const CHANNELS = [
  { id: "master", label: "settings.master" },
  { id: "music", label: "settings.music" },
  { id: "sfx", label: "settings.sfx" },
] as const;

export function AudioTab() {
  const t = useT();
  const audio = useSettings((s) => s.value.audio);
  return (
    <div className={styles.rows}>
      {CHANNELS.map(({ id, label }) => (
        <div key={id} className={styles.row}>
          <span className={styles.rowLabel}>{t(label)}</span>
          <Slider
            label={t(label)}
            value={Math.round(audio[id] * 100)}
            onChange={(v) =>
              useSettings.getState().update((s) => ({ ...s, audio: { ...s.audio, [id]: v / 100 } }))
            }
            formatValue={(v) => `${v}%`}
            data-testid={`settings-volume-${id}`}
          />
        </div>
      ))}
    </div>
  );
}
