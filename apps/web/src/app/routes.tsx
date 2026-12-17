import { Navigate, Route, Routes } from "react-router";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { SoundBoardScreen } from "../screens/dev/SoundBoardScreen";
import { GameScreen } from "../screens/game/GameScreen";
import { HowToPlayScreen } from "../screens/howto/HowToPlayScreen";
import { LobbyScreen } from "../screens/lobby/LobbyScreen";
import { MainMenuScreen } from "../screens/menu/MainMenuScreen";
import { ResultsScreen } from "../screens/results/ResultsScreen";
import { RequireAuth, RequireGuest } from "./guards";
import { DEV_SOUND_PATH, PATHS } from "./paths";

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
        <Route path={PATHS.game} element={<GameScreen />} />
        <Route path={PATHS.results} element={<ResultsScreen />} />
        <Route path={PATHS.howToPlay} element={<HowToPlayScreen />} />
      </Route>
      {import.meta.env.DEV && <Route path={DEV_SOUND_PATH} element={<SoundBoardScreen />} />}
      <Route path="*" element={<Navigate to={PATHS.menu} replace />} />
    </Routes>
  );
}
