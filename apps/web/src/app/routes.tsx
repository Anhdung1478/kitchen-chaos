import { Navigate, Route, Routes } from "react-router";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { LobbyScreen } from "../screens/lobby/LobbyScreen";
import { MainMenuScreen } from "../screens/menu/MainMenuScreen";
import { ResultsScreen } from "../screens/results/ResultsScreen";
import { RequireAuth, RequireGuest } from "./guards";
import { PATHS } from "./paths";

// Placeholder until the game screen task replaces it.
function GameScreenPlaceholder() {
  return <main data-testid="game-placeholder" />;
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
        <Route path={PATHS.results} element={<ResultsScreen />} />
      </Route>
      <Route path="*" element={<Navigate to={PATHS.menu} replace />} />
    </Routes>
  );
}
