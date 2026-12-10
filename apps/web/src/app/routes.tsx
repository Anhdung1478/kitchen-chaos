import { Navigate, Route, Routes } from "react-router";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { MainMenuScreen } from "../screens/menu/MainMenuScreen";
import { RequireAuth, RequireGuest } from "./guards";
import { PATHS } from "./paths";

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
      </Route>
      <Route path="*" element={<Navigate to={PATHS.menu} replace />} />
    </Routes>
  );
}
