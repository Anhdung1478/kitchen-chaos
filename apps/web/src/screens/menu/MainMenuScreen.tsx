import { useState } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { campaignSummary } from "../../campaign/progress";
import { StageProgress } from "../../campaign/StageProgress";
import { useOwnStars } from "../../campaign/useOwnStars";
import { useT } from "../../i18n/useT";
import { useSession } from "../../state/session";
import { Button, ChefPortrait, LanguageSwitch } from "../../ui";
import { PlayPanel } from "./PlayPanel";
import { RoomClosedNotice } from "./RoomClosedNotice";
import styles from "./MainMenuScreen.module.css";

/** The main menu: the Play panel (create and join a room) and the links to the other screens. */
export function MainMenuScreen() {
  const t = useT();
  const navigate = useNavigate();
  const user = useSession((s) => s.user);
  const stars = useOwnStars();
  const [loggingOut, setLoggingOut] = useState(false);

  const go = (path: string) => () => void navigate(path);
  const logout = () => {
    setLoggingOut(true);
    void useSession.getState().logout();
  };

  return (
    <main className={styles.page}>
      <div className={styles.top}>
        <h1 className={styles.logo}>{t("common.appName")}</h1>
        <div className={styles.user}>
          {user ? <ChefPortrait chefId={user.chefId} size={48} /> : null}
          <div>
            <p className={styles.greeting} data-testid="menu-greeting">
              {t("menu.greeting", { name: user?.displayName ?? "" })}
            </p>
            {stars === null ? null : (
              <StageProgress summary={campaignSummary(stars)} data-testid="menu-progress" />
            )}
          </div>
          <LanguageSwitch />
        </div>
      </div>
      <p className={styles.tagline}>{t("menu.tagline")}</p>
      <RoomClosedNotice />
      <PlayPanel />
      <div className={styles.grid}>
        <Button
          variant="ghost"
          size="md"
          icon="trophy"
          onClick={go(PATHS.profile)}
          data-testid="menu-profile"
        >
          {t("menu.profile")}
        </Button>
        <Button
          variant="ghost"
          size="md"
          icon="clock"
          onClick={go(PATHS.history)}
          data-testid="menu-history"
        >
          {t("menu.history")}
        </Button>
        <Button
          variant="ghost"
          size="md"
          icon="knife"
          onClick={go(PATHS.howToPlay)}
          data-testid="menu-how-to-play"
        >
          {t("menu.howToPlay")}
        </Button>
        <Button
          variant="ghost"
          size="md"
          icon="gear"
          onClick={go(PATHS.settings)}
          data-testid="menu-settings"
        >
          {t("menu.settings")}
        </Button>
      </div>
      <Button
        className={styles.logout}
        variant="ghost"
        size="sm"
        loading={loggingOut}
        onClick={logout}
        data-testid="menu-logout"
      >
        {t("menu.logout")}
      </Button>
    </main>
  );
}
