import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../i18n/language";
import { api } from "../net/api";
import { createT } from "../i18n/translate";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { useToasts } from "../state/toasts";
import { ToastHost } from "../ui";
import { AppRoutes } from "./routes";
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
          <Route path={PATHS.register} element={<RegisterScreen />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path={PATHS.menu} element={<div data-testid="menu-stub" />} />
          <Route path={PATHS.profile} element={<div data-testid="profile-stub" />} />
        </Route>
      </Routes>
      <Where />
      <ToastHost />
    </MemoryRouter>
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useToasts.setState({ items: [] });
  useSession.setState({ status: "checking", unreachableReason: null, user: null, notice: null });
});
afterEach(() => vi.unstubAllGlobals());

describe("RequireAuth and RequireGuest", () => {
  it("shows the loader while the session is being checked", () => {
    render(<Harness at="/profile" />);
    expect(screen.getByTestId("app-loading")).toHaveAttribute("data-waiting");
    expect(screen.getByText(t("common.loading"))).toHaveClass("kc-late");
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
    "/forgot-password",
    "/profile/../x",
    "/profile?x=1",
    "/profile#x",
    " /profile",
    "/profile ",
    "/login",
    "/register",
    "/login?next=/profile",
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

const t = createT("en");

function RealApp({ at }: { at: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <AppRoutes />
      <Where />
      <ToastHost />
    </MemoryRouter>
  );
}

/** Records whether the main menu (protected content) was ever added to the document. */
function watchMenu(): { appeared: () => boolean; stop: () => void } {
  let seen = false;
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      for (const node of r.addedNodes) {
        if (node instanceof Element && node.querySelector('[data-testid="menu-greeting"]')) {
          seen = true;
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return { appeared: () => seen, stop: () => observer.disconnect() };
}

describe("guards with the real routes", () => {
  it("a 401 in the middle of use sends the player to login with next, with one expired toast", async () => {
    useSession.setState({ status: "authenticated", user: USER });
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: "unauthorized", message: "x" } }, { status: 401 }),
    );
    render(<Harness at="/profile" />);
    expect(screen.getByTestId("profile-stub")).toBeInTheDocument();
    await act(async () => {
      await api.getProfile();
    });
    expect(screen.getByTestId("where")).toHaveTextContent("/login?next=%2Fprofile");
    expect(screen.queryByTestId("profile-stub")).not.toBeInTheDocument();
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("auth.sessionExpired")),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("toast")).toHaveLength(1);
    expect(useSession.getState().status).toBe("anonymous");
  });

  it("a 401 at the main menu ends on /login", async () => {
    useSession.setState({ status: "authenticated", user: USER });
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: "unauthorized", message: "x" } }, { status: 401 }),
    );
    render(<RealApp at="/" />);
    expect(screen.getByTestId("menu-greeting")).toBeInTheDocument();
    await act(async () => {
      await api.getProfile();
    });
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/login$/);
    expect(screen.queryByTestId("menu-greeting")).not.toBeInTheDocument();
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("auth.sessionExpired")),
    ).toBeInTheDocument();
  });

  it("renders nothing protected while checking", () => {
    const watch = watchMenu();
    render(<RealApp at="/" />);
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("menu-greeting")).not.toBeInTheDocument();
    expect(watch.appeared()).toBe(false);
    watch.stop();
  });

  it("renders nothing protected for an anonymous visitor, before or after the redirect", async () => {
    useSession.setState({ status: "anonymous" });
    const watch = watchMenu();
    render(<RealApp at="/" />);
    await Promise.resolve();
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/login$/);
    expect(screen.getByTestId("login-submit")).toBeInTheDocument();
    expect(screen.queryByTestId("menu-greeting")).not.toBeInTheDocument();
    expect(watch.appeared()).toBe(false);
    watch.stop();
  });

  it("the login route shows the loader while checking, not the form", () => {
    render(<RealApp at="/login" />);
    expect(screen.getByTestId("app-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("login-identifier")).not.toBeInTheDocument();
  });

  it.each([
    ["checking", "app-loading"],
    ["anonymous", "login-submit"],
    ["unreachable", "app-unreachable"],
    ["authenticated", "menu-greeting"],
  ] as const)("an unknown path ends at the right screen when %s", (status, testId) => {
    useSession.setState({ status, user: status === "authenticated" ? USER : null });
    render(<RealApp at="/no-such-page" />);
    expect(screen.getByTestId(testId)).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent(
      status === "anonymous" ? /^\/login$/ : /^\/$/,
    );
  });

  it("keeps the language switch on the loading and unreachable screens", async () => {
    const { unmount } = render(<RealApp at="/" />);
    expect(screen.getByTestId("language-switch-vi")).toBeInTheDocument();
    unmount();
    useSession.setState({ status: "unreachable", unreachableReason: "network" });
    render(<RealApp at="/" />);
    await userEvent.click(screen.getByTestId("language-switch-vi"));
    expect(screen.getByTestId("app-retry")).toHaveTextContent(createT("vi")("common.retry"));
  });

  it("next survives the Login to Register link and a successful registration", async () => {
    useSession.setState({ status: "anonymous" });
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input) === "/api/auth/register"
          ? Response.json({ user: USER }, { status: 201 })
          : Response.json({ settings: useSettings.getState().value }),
      ),
    );
    render(<Harness at="/login?next=%2Fprofile" />);
    await userEvent.click(screen.getByTestId("login-to-register"));
    expect(screen.getByTestId("where")).toHaveTextContent("/register?next=%2Fprofile");
    await userEvent.click(screen.getByTestId("register-to-login"));
    expect(screen.getByTestId("where")).toHaveTextContent("/login?next=%2Fprofile");
    await userEvent.click(screen.getByTestId("login-to-register"));
    await userEvent.type(screen.getByTestId("register-username"), "chef_one");
    await userEvent.type(screen.getByTestId("register-email"), "chef@example.com");
    await userEvent.type(screen.getByTestId("register-password"), "hunter2hunter2{Enter}");
    await waitFor(() => expect(screen.getByTestId("profile-stub")).toBeInTheDocument());
  });
});
