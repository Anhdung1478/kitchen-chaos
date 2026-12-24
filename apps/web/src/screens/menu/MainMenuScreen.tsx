import { useState } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { campaignSummary } from "../../campaign/progress";
import { StageProgress } from "../../campaign/StageProgress";
import { useOwnStars } from "../../campaign/useOwnStars";
import { useT } from "../../i18n/useT";
import { useSession } from "../../state/session";
import { Button, ChefPortrait, LanguageSwitch } from "../../ui";
import { Logo } from "../../ui/Logo";
import { TitleArt } from "../../ui/TitleArt";
import { PlayPanel } from "./PlayPanel";
import { RoomClosedNotice } from "./RoomClosedNotice";
import styles from "./MainMenuScreen.module.css";

/**
 * The main menu over the title picture: the plate for playing (who you are, create and join a room),
 * the doors to the other screens, and Log out.
 */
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

  const doors = [
    ["profile", "trophy", PATHS.profile, "menu-profile"],
    ["history", "clock", PATHS.history, "menu-history"],
    ["howToPlay", "info", PATHS.howToPlay, "menu-how-to-play"],
    ["settings", "gear", PATHS.settings, "menu-settings"],
  ] as const;

  return (
    <main className={styles.page}>
      <TitleArt />
      <div className={styles.language}>
        <LanguageSwitch />
      </div>
      <div className={styles.side}>
        <Logo />
        <p className={styles.tagline}>{t("menu.tagline")}</p>
        <div className={styles.rises}>
          <div className={styles.notice}>
            <RoomClosedNotice />
          </div>
          <PlayPanel>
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
          </PlayPanel>
          <div className={styles.doors}>
            {doors.map(([name, icon, path, testId]) => (
              <Button
                key={name}
                className={styles.door}
                variant="ghost"
                icon={icon}
                onClick={go(path)}
                data-testid={testId}
              >
                {t(`menu.${name}`)}
              </Button>
            ))}
          </div>
        </div>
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
