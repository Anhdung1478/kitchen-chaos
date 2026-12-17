import { useState } from "react";
import { useT } from "../../i18n/useT";
import { useSettings } from "../../state/settings";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { cx } from "../../ui/cx";
import { Tabs } from "../../ui/Tabs";
import { AudioTab } from "./AudioTab";
import { ControlsTab } from "./ControlsTab";
import { GraphicsTab } from "./GraphicsTab";
import { LanguageTab } from "./LanguageTab";
import styles from "./SettingsPanel.module.css";

type TabKey = "audio" | "graphics" | "controls" | "language";
const TAB_KEYS: readonly TabKey[] = ["audio", "graphics", "controls", "language"];

/** Sound, Graphics, Controls and Language, with the save status; shared by the screen and the overlay. */
export function SettingsPanel({ inMatch }: { inMatch: boolean }) {
  const t = useT();
  const [tab, setTab] = useState<TabKey>("audio");
  const saveStatus = useSettings((s) => s.saveStatus);
  const loadStatus = useSettings((s) => s.loadStatus);
  // A failed load wins over the save status: nothing is saved until the load works.
  const status = loadStatus === "error" ? "error" : saveStatus;
  return (
    <div className={cx(styles.panel, inMatch && styles.inMatch)} data-in-match={inMatch}>
      <Tabs<TabKey>
        tabs={TAB_KEYS.map((k) => ({
          key: k,
          label: t(`settings.tab.${k}`),
          testId: `settings-tab-${k}`,
        }))}
        active={tab}
        onChange={setTab}
        className={cx(!inMatch && styles.tabs)}
      >
        {tab === "audio" ? <AudioTab /> : null}
        {tab === "graphics" ? <GraphicsTab /> : null}
        {tab === "controls" ? <ControlsTab /> : null}
        {tab === "language" ? <LanguageTab /> : null}
      </Tabs>
      <div className={styles.status} data-testid="settings-save-status" data-status={status}>
        {status === "saving" ? (
          <Badge variant="neutral">{t("settings.saveStatus.saving")}</Badge>
        ) : null}
        {status === "saved" ? (
          <Badge variant="success">{t("settings.saveStatus.saved")}</Badge>
        ) : null}
        {status === "error" ? (
          <>
            <Badge variant="danger">{t("settings.saveStatus.error")}</Badge>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void useSettings.getState().retry()}
              data-testid="settings-retry"
            >
              {t("common.retry")}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
