import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { AuthFrame } from "../screens/auth/AuthLayout";
import { ForgotPasswordScreen } from "../screens/auth/ForgotPasswordScreen";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { GameScreen } from "../screens/game/GameScreen";
import { HistoryScreen } from "../screens/history/HistoryScreen";
import { HowToPlayScreen } from "../screens/howto/HowToPlayScreen";
import { LobbyScreen } from "../screens/lobby/LobbyScreen";
import { MainMenuScreen } from "../screens/menu/MainMenuScreen";
import { ProfileScreen } from "../screens/profile/ProfileScreen";
import { ResultsScreen } from "../screens/results/ResultsScreen";
import { SettingsScreen } from "../screens/settings/SettingsScreen";
import { RequireAuth, RequireGuest } from "./guards";
import { DEV_SOUND_PATH, devRoutesEnabled, GUEST_PATHS, PATHS } from "./paths";
import { ScreenTransition } from "./ScreenTransition";

/**
 * Dev-only (`devRoutesEnabled()`): a dynamic import, so no sound-board code ships in a production build.
 * The inline `MODE === "development"` is there so the bundler folds the whole branch (and the import)
 * away at build time; a call to `devRoutesEnabled()` alone is not folded.
 */
const SoundBoardScreen =
  import.meta.env.MODE === "development" && devRoutesEnabled()
    ? lazy(() =>
        import("../screens/dev/SoundBoardScreen").then((m) => ({ default: m.SoundBoardScreen })),
      )
    : null;

/** Every screen's route element: the change from one to the next, and focus on the new screen's h1 after navigation. */
function TransitionLayout() {
  const { pathname } = useLocation();
  return (
    <ScreenTransition
      routeKey={pathname}
      frame={GUEST_PATHS.has(pathname) ? "guest" : pathname}
      animate={pathname !== PATHS.game}
    >
      <Outlet />
    </ScreenTransition>
  );
}

/** Later tasks add their routes inside the `RequireAuth` group. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<TransitionLayout />}>
        <Route element={<RequireGuest />}>
          <Route element={<AuthFrame />}>
            <Route path={PATHS.login} element={<LoginScreen />} />
            <Route path={PATHS.register} element={<RegisterScreen />} />
            <Route path={PATHS.forgotPassword} element={<ForgotPasswordScreen />} />
          </Route>
        </Route>
        <Route element={<RequireAuth />}>
          <Route path={PATHS.menu} element={<MainMenuScreen />} />
          <Route path={PATHS.lobby} element={<LobbyScreen />} />
          <Route path={PATHS.game} element={<GameScreen />} />
          <Route path={PATHS.results} element={<ResultsScreen />} />
          <Route path={PATHS.profile} element={<ProfileScreen />} />
          <Route path={PATHS.history} element={<HistoryScreen />} />
          <Route path={PATHS.howToPlay} element={<HowToPlayScreen />} />
          <Route path={PATHS.settings} element={<SettingsScreen />} />
        </Route>
        {SoundBoardScreen !== null && (
          <Route
            path={DEV_SOUND_PATH}
            element={
              <Suspense fallback={null}>
                <SoundBoardScreen />
              </Suspense>
            }
          />
        )}
        <Route path="*" element={<Navigate to={PATHS.menu} replace />} />
      </Route>
    </Routes>
  );
}
