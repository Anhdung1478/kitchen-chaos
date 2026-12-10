import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../i18n/language";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { useSession } from "../state/session";
import { useSettings } from "../state/settings";
import { PATHS, safeNext, withNext } from "./paths";
import { RequireAuth, RequireGuest } from "./guards";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};
const fetchMock = vi.fn<typeof fetch>();

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function Harness({ at }: { at: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route element={<RequireGuest />}>
          <Route path={PATHS.login} element={<LoginScreen />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path={PATHS.menu} element={<div data-testid="menu-stub" />} />
          <Route path={PATHS.profile} element={<div data-testid="profile-stub" />} />
        </Route>
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useSession.setState({ status: "checking", unreachableReason: null, user: null, notice: null });
});
afterEach(() => vi.unstubAllGlobals());

describe("RequireAuth and RequireGuest", () => {
  it("shows the loader while the session is being checked", () => {
    render(<Harness at="/profile" />);
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
  });

  it("sends an anonymous visitor to the login screen and back after logging in", async () => {
    useSession.setState({ status: "anonymous" });
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input) === "/api/auth/login"
          ? Response.json({ user: USER })
          : Response.json({ settings: useSettings.getState().value }),
      ),
    );
    render(<Harness at="/profile" />);
    expect(screen.getByTestId("where")).toHaveTextContent("/login?next=%2Fprofile");
    await userEvent.type(screen.getByTestId("login-identifier"), "chef_one");
    await userEvent.type(screen.getByTestId("login-password"), "hunter2hunter2{Enter}");
    await waitFor(() => expect(screen.getByTestId("profile-stub")).toBeInTheDocument());
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/profile$/);
  });

  it("sends a logged-in player away from the login screen to the menu", () => {
    useSession.setState({ status: "authenticated", user: USER });
    render(<Harness at="/login" />);
    expect(screen.getByTestId("menu-stub")).toBeInTheDocument();
  });

  it("follows a safe next parameter for a logged-in player and ignores an unsafe one", () => {
    useSession.setState({ status: "authenticated", user: USER });
    const { unmount } = render(<Harness at="/login?next=%2Fprofile" />);
    expect(screen.getByTestId("profile-stub")).toBeInTheDocument();
    unmount();
    render(<Harness at="/login?next=%2F%2Fevil.example" />);
    expect(screen.getByTestId("menu-stub")).toBeInTheDocument();
  });

  it("shows the unreachable screen with its reason, and retry asks the session again", async () => {
    useSession.setState({ status: "unreachable", unreachableReason: "network" });
    const retryBootstrap = vi.fn(() => Promise.resolve());
    useSession.setState({ retryBootstrap });
    render(<Harness at="/profile" />);
    const screenEl = screen.getByTestId("app-unreachable");
    expect(screenEl).toHaveAttribute("data-reason", "network");
    expect(screen.queryByTestId("login-identifier")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("app-retry"));
    expect(retryBootstrap).toHaveBeenCalledTimes(1);
  });

  it("shows the unreachable screen on the login route too", () => {
    useSession.setState({ status: "unreachable", unreachableReason: "server" });
    render(<Harness at="/login" />);
    expect(screen.getByTestId("app-unreachable")).toHaveAttribute("data-reason", "server");
  });
});

describe("safeNext", () => {
  it.each([
    ["/profile", "/profile"],
    ["/", "/"],
    ["/how-to-play", "/how-to-play"],
  ])("accepts the known path %s", (raw, expected) => {
    expect(safeNext(raw)).toBe(expected);
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "http://evil.example/profile",
    "javascript:alert(1)",
    "data:text/html,x",
    "evil.example",
    "profile",
    "/unknown",
    "/profile/../x",
    "/profile?x=1",
    "/profile#x",
    " /profile",
    "/profile ",
    "",
    null,
    undefined,
  ])("rejects %j and falls back to the menu", (raw) => {
    expect(safeNext(raw)).toBe("/");
  });

  it("withNext leaves the default out", () => {
    expect(withNext("/login", "/")).toBe("/login");
    expect(withNext("/login", "/profile")).toBe("/login?next=%2Fprofile");
  });
});
