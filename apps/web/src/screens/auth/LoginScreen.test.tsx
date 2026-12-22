import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { useToasts } from "../../state/toasts";
import { ToastHost } from "../../ui";

const t = createT("en");
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};
const fetchMock = vi.fn<typeof fetch>();

const apiError = (status: number, code: string, headers?: Record<string, string>) =>
  Response.json({ error: { code, message: "x" } }, { status, ...(headers ? { headers } : {}) });

function renderLogin(at = "/login") {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppRoutes />
      <ToastHost />
    </MemoryRouter>,
  );
}

async function fill(identifier: string, password: string) {
  await userEvent.type(screen.getByTestId("login-identifier"), identifier);
  await userEvent.type(screen.getByTestId("login-password"), password);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useToasts.setState({ items: [] });
  useSession.setState({ status: "anonymous", unreachableReason: null, user: null, notice: null });
});
afterEach(() => vi.unstubAllGlobals());

describe("LoginScreen", () => {
  it("shows a wrong password as a form error and keeps the identifier", async () => {
    fetchMock.mockResolvedValue(apiError(401, "invalid_credentials"));
    renderLogin();
    await fill("chef_one", "wrong-password");
    await userEvent.click(screen.getByTestId("login-submit"));
    expect(await screen.findByTestId("login-error")).toHaveTextContent(
      t("error.invalid_credentials"),
    );
    expect(screen.getByTestId("login-identifier")).toHaveValue("chef_one");
    expect(screen.getByTestId("login-submit")).not.toHaveAttribute("aria-disabled");
  });

  it("adds the wait time to a 429", async () => {
    fetchMock.mockResolvedValue(apiError(429, "too_many_attempts", { "retry-after": "30" }));
    renderLogin();
    await fill("chef_one", "wrong-password");
    await userEvent.click(screen.getByTestId("login-submit"));
    const error = await screen.findByTestId("login-error");
    expect(error).toHaveTextContent(t("error.too_many_attempts"));
    expect(error).toHaveTextContent("Try again in 30 s.");
  });

  it("asks for both fields, ties each error to its field and focuses the first", async () => {
    renderLogin();
    await userEvent.click(screen.getByTestId("login-submit"));
    const identifier = screen.getByTestId("login-identifier");
    expect(screen.getByTestId("login-identifier-error")).toHaveTextContent(
      t("fieldError.required"),
    );
    expect(screen.getByTestId("login-password-error")).toBeInTheDocument();
    expect(identifier).toHaveAttribute("aria-invalid", "true");
    expect(identifier).toHaveAccessibleDescription(t("fieldError.required"));
    await waitFor(() => expect(identifier).toHaveFocus());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a second submit while one is in flight and disables the button", async () => {
    let finish: (r: Response) => void = () => undefined;
    fetchMock.mockImplementation(
      (input) =>
        new Promise<Response>((resolve) => {
          if (String(input) === "/api/auth/login") finish = resolve;
          else resolve(Response.json({ settings: useSettings.getState().value }));
        }),
    );
    renderLogin();
    await fill("chef_one", "hunter2hunter2");
    await userEvent.type(screen.getByTestId("login-password"), "{Enter}");
    expect(screen.getByTestId("login-submit")).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(screen.getByTestId("login-password"), "{Enter}");
    await userEvent.click(screen.getByTestId("login-submit"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(apiError(401, "invalid_credentials"));
    await screen.findByTestId("login-error");
  });

  it("logs in with Enter, sends the credentials only in the body and keeps the password out of storage", async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input) === "/api/auth/login"
          ? Response.json({ user: USER })
          : Response.json({ settings: useSettings.getState().value }),
      ),
    );
    renderLogin("/login?next=%2Fhistory");
    await fill("chef_one", "hunter2hunter2{Enter}");
    await waitFor(() => expect(useSession.getState().status).toBe("authenticated"));
    const call = fetchMock.mock.calls.find(([url]) => String(url) === "/api/auth/login");
    expect(call?.[0]).toBe("/api/auth/login");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      identifier: "chef_one",
      password: "hunter2hunter2",
    });
    expect(JSON.stringify(useSession.getState())).not.toContain("hunter2");
    expect(JSON.stringify({ ...localStorage })).not.toContain("hunter2");
  });

  it("shows the session notice as a toast once and clears it", async () => {
    useSession.setState({ notice: "expired" });
    renderLogin();
    expect(
      await within(await screen.findByTestId("toast")).findByText(t("auth.sessionExpired")),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("toast")).toHaveLength(1);
    expect(useSession.getState().notice).toBeNull();
  });

  it("names the reveal button from the catalogue and toggles the password", async () => {
    renderLogin();
    const reveal = screen.getByTestId("login-password-reveal");
    expect(reveal).toHaveAccessibleName(t("auth.showPassword"));
    await userEvent.click(reveal);
    expect(reveal).toHaveAccessibleName(t("auth.hidePassword"));
    expect(screen.getByTestId("login-password")).toHaveAttribute("type", "text");
  });

  it("links to the register screen", async () => {
    renderLogin();
    await userEvent.click(screen.getByTestId("login-to-register"));
    expect(screen.getByTestId("register-submit")).toBeInTheDocument();
  });
});

describe("LoginScreen focus and language", () => {
  it("focuses the form error when no field is invalid", async () => {
    fetchMock.mockResolvedValue(apiError(401, "invalid_credentials"));
    renderLogin();
    await fill("chef_one", "wrong-password");
    await userEvent.click(screen.getByTestId("login-submit"));
    const error = await screen.findByTestId("login-error");
    await waitFor(() => expect(error).toHaveFocus());
  });

  it("renders in Vietnamese", () => {
    useLanguage.getState().setLang("vi");
    renderLogin();
    const vi = createT("vi");
    expect(screen.getByRole("heading", { name: vi("auth.login.title") })).toBeInTheDocument();
    expect(screen.getByTestId("login-submit")).toHaveAccessibleName(vi("auth.login.submit"));
  });
});

describe("LoginScreen errors after a language switch", () => {
  const vn = createT("vi");

  it("follows the language for field errors", async () => {
    renderLogin();
    await userEvent.click(screen.getByTestId("login-submit"));
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("login-identifier-error")).toHaveTextContent(
      vn("fieldError.required"),
    );
  });

  it("follows the language for an error from the server, wait time included", async () => {
    fetchMock.mockResolvedValue(apiError(429, "too_many_attempts", { "Retry-After": "30" }));
    renderLogin();
    await fill("chef_one", "wrong-password");
    await userEvent.click(screen.getByTestId("login-submit"));
    await screen.findByTestId("login-error");
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("login-error")).toHaveTextContent(
      `${vn("error.too_many_attempts")} ${vn("error.retryAfter", { n: 30 })}`,
    );
  });
});
