import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { useT } from "../../i18n/useT";
import { ScreenFrame } from "../../ui/ScreenFrame";
import { Panel } from "../../ui/Panel";
import { SettingsPanel } from "./SettingsPanel";
import styles from "./SettingsPanel.module.css";

export function SettingsScreen() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <ScreenFrame title={t("settings.title")} onBack={() => void navigate(PATHS.menu)} fill>
      <Panel className={styles.screenPanel}>
        <SettingsPanel inMatch={false} />
      </Panel>
    </ScreenFrame>
  );
}
