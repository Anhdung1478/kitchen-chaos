import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { useT } from "../../i18n/useT";
import { ScreenFrame } from "../../ui/ScreenFrame";
import { Panel } from "../../ui/Panel";
import { SettingsPanel } from "./SettingsPanel";

export function SettingsScreen() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <ScreenFrame title={t("settings.title")} onBack={() => void navigate(PATHS.menu)}>
      <Panel>
        <SettingsPanel inMatch={false} />
      </Panel>
    </ScreenFrame>
  );
}
