import { Navigate, Route, Routes } from "react-router";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { LobbyScreen } from "../screens/lobby/LobbyScreen";
import { MainMenuScreen } from "../screens/menu/MainMenuScreen";
import { useT } from "../i18n/useT";
import { ScreenFrame } from "../ui";
import { RequireAuth, RequireGuest } from "./guards";
import { PATHS } from "./paths";

// Placeholder until the game screen task replaces it.
function GameScreenPlaceholder() {
  return <main data-testid="game-placeholder" />;
}

// Placeholder until the results screen task replaces it.
function ResultsScreenPlaceholder() {
  const t = useT();
  return (
    <div data-testid="results-placeholder">
      <ScreenFrame title={t("results.title")}>{null}</ScreenFrame>
    </div>
  );
}

/** Later tasks add their routes inside the `RequireAuth` group. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<RequireGuest />}>
        <Route path={PATHS.login} element={<LoginScreen />} />
        <Route path={PATHS.register} element={<RegisterScreen />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route path={PATHS.menu} element={<MainMenuScreen />} />
        <Route path={PATHS.lobby} element={<LobbyScreen />} />
        <Route path={PATHS.game} element={<GameScreenPlaceholder />} />
        <Route path={PATHS.results} element={<ResultsScreenPlaceholder />} />
      </Route>
      <Route path="*" element={<Navigate to={PATHS.menu} replace />} />
    </Routes>
  );
}
