import { useState } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { campaignSummary } from "../../campaign/progress";
import { StageProgress } from "../../campaign/StageProgress";
import { useOwnStars } from "../../campaign/useOwnStars";
import { useT } from "../../i18n/useT";
import { useSession } from "../../state/session";
import { Backdrop, Button, ChefPortrait, LanguageSwitch } from "../../ui";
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
      <Backdrop ground="left" />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <div className={styles.head}>
        <h1 className={styles.logo}>{t("common.appName")}</h1>
        <p className={styles.tagline}>{t("menu.tagline")}</p>
      </div>
      <div className={styles.user}>
        {user ? <ChefPortrait chefId={user.chefId} size={52} /> : null}
        <div className={styles.who}>
          <p className={styles.greeting} data-testid="menu-greeting">
            {t("menu.greeting", { name: user?.displayName ?? "" })}
          </p>
          {stars === null ? null : (
            <StageProgress summary={campaignSummary(stars)} data-testid="menu-progress" />
          )}
        </div>
      </div>
      {/* Before the links in the document: playing is the first thing the keyboard reaches. */}
      <div className={styles.notice}>
        <RoomClosedNotice />
      </div>
      <div className={styles.play}>
        <PlayPanel />
      </div>
      <div className={styles.links}>
        <Button
          className={styles.link}
          variant="ghost"
          icon="trophy"
          onClick={go(PATHS.profile)}
          data-testid="menu-profile"
        >
          {t("menu.profile")}
        </Button>
        <Button
          className={styles.link}
          variant="ghost"
          icon="clock"
          onClick={go(PATHS.history)}
          data-testid="menu-history"
        >
          {t("menu.history")}
        </Button>
        <Button
          className={styles.link}
          variant="ghost"
          icon="info"
          onClick={go(PATHS.howToPlay)}
          data-testid="menu-how-to-play"
        >
          {t("menu.howToPlay")}
        </Button>
        <Button
          className={styles.link}
          variant="ghost"
          icon="gear"
          onClick={go(PATHS.settings)}
          data-testid="menu-settings"
        >
          {t("menu.settings")}
        </Button>
      </div>
      <Button
        className={styles.logout}
        variant="danger"
        loading={loggingOut}
        onClick={logout}
        data-testid="menu-logout"
      >
        {t("menu.logout")}
      </Button>
    </main>
  );
}
