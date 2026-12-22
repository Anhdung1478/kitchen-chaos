import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { useSession } from "../state/session";
import { PATHS, safeNext, withNext } from "./paths";
import { LoadingScreen, UnreachableScreen } from "./UnreachableScreen";

/** Routes for logged-in players. Anonymous visitors go to the login screen and come back after. */
export function RequireAuth() {
  const status = useSession((s) => s.status);
  const { pathname } = useLocation();
  if (status === "checking") return <LoadingScreen />;
  if (status === "unreachable") return <UnreachableScreen />;
  if (status === "anonymous") {
    return <Navigate to={withNext(PATHS.login, safeNext(pathname))} replace />;
  }
  return <Outlet />;
}

/** Login, register and password reset: a player who is already logged in goes on to `next` or the main menu. */
export function RequireGuest() {
  const status = useSession((s) => s.status);
  const [params] = useSearchParams();
  if (status === "checking") return <LoadingScreen />;
  if (status === "unreachable") return <UnreachableScreen />;
  if (status === "authenticated") return <Navigate to={safeNext(params.get("next"))} replace />;
  return <Outlet />;
}
