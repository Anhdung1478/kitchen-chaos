import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../i18n/language";
import { useSession } from "../state/session";
import { useSettings } from "../state/settings";
import { useToasts } from "../state/toasts";
import { AppRoutes } from "./routes";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Lan",
  chefId: "tomato",
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

/** Presses Tab until `stop` says to quit (or `max` presses), returning each focused element. */
async function tabThrough(max: number): Promise<HTMLElement[]> {
  const user = userEvent.setup();
  const seen: HTMLElement[] = [];
  for (let i = 0; i < max; i++) {
    await user.tab();
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body || seen.includes(el)) break;
    seen.push(el);
  }
  return seen;
}

/** The language switch sits in the top corner of both screens, so it is the first stop; the rest follows. */
const withoutLanguageSwitch = (order: HTMLElement[]) =>
  order.filter((el) => !el.dataset.testid?.startsWith("language-switch-"));

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 })),
  );
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useToasts.setState({ items: [] });
});
afterEach(() => vi.unstubAllGlobals());

describe("focus order follows the visual order", () => {
  it("Login: identifier, password, reveal, submit, register link", async () => {
    useSession.setState({ status: "anonymous", user: null, notice: null });
    renderAt("/login");
    const order = await tabThrough(12);
    expect(order[0]?.dataset.testid).toBe("language-switch-en");
    const ids = withoutLanguageSwitch(order)
      .map((el) => el.dataset.testid)
      .filter((id): id is string => id !== undefined);
    expect(ids).toEqual([
      "login-identifier",
      "login-password",
      "login-password-reveal",
      "login-submit",
      "login-to-register",
    ]);
  });

  it("Main menu: Create room first, Log out last", async () => {
    useSession.setState({ status: "authenticated", user: USER, notice: null });
    renderAt("/");
    expect(screen.getByTestId("menu-greeting")).toBeInTheDocument();
    const all = await tabThrough(30);
    expect(all[0]?.dataset.testid).toBe("language-switch-en");
    const order = withoutLanguageSwitch(all);
    expect(order[0]).toBe(screen.getByTestId("menu-create-room"));
    expect(order[order.length - 1]).toBe(screen.getByTestId("menu-logout"));
  });

  it("lands on the new screen's h1 after navigating by link", async () => {
    useSession.setState({ status: "anonymous", user: null, notice: null });
    renderAt("/login");
    await userEvent.click(screen.getByTestId("login-to-register"));
    expect(await screen.findByTestId("register-submit")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });
});
