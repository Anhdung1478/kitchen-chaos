import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { useToasts } from "../../state/toasts";
import { ToastHost } from "../../ui";

const t = createT("en");
const EMAIL = "lan@example.com";
const fetchMock = vi.fn<typeof fetch>();

const accepted = () => Response.json({}, { status: 202 });
const done = () => new Response(null, { status: 204 });
const apiError = (
  status: number,
  code: string,
  headers?: Record<string, string>,
  fields?: Record<string, string>,
) =>
  Response.json(
    { error: { code, message: "x", ...(fields ? { fields } : {}) } },
    { status, ...(headers ? { headers } : {}) },
  );

let where: { url: string; state: unknown } = { url: "", state: null };
function Where() {
  const l = useLocation();
  where = { url: `${l.pathname}${l.search}`, state: l.state as unknown };
  return null;
}

function renderAt(
  at: string | { pathname: string; search?: string; state?: unknown } = "/forgot-password",
) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppRoutes />
      <ToastHost />
      <Where />
    </MemoryRouter>,
  );
}

const byId = (id: string) => screen.getByTestId(id);
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    body: JSON.parse(String(init?.body)) as unknown,
  }));

/** A fetch whose answer the test gives later. */
function deferred(): (r: Response) => Promise<void> {
  let resolve: (r: Response) => void = () => undefined;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise<Response>((r) => {
        resolve = r;
      }),
  );
  return async (r) => {
    await act(async () => {
      resolve(r);
      await new Promise((tick) => setTimeout(tick, 0));
    });
  };
}

async function toStepTwo(email = EMAIL) {
  fetchMock.mockResolvedValueOnce(accepted());
  await userEvent.type(byId("forgot-email"), email);
  await userEvent.click(byId("forgot-submit"));
  await screen.findByTestId("reset-code");
}

async function fillReset(code: string, password: string) {
  if (code !== "") await userEvent.type(byId("reset-code"), code);
  if (password !== "") await userEvent.type(byId("reset-password"), password);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  sessionStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useToasts.setState({ items: [] });
  useSession.setState({ status: "anonymous", unreachableReason: null, user: null, notice: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ForgotPasswordScreen, step 1", () => {
  it("sends the address and the page's language, then shows the neutral message and focuses the code", async () => {
    renderAt();
    expect(byId("forgot-status")).toHaveTextContent("");
    await toStepTwo(`  ${EMAIL} `);
    expect(calls()).toEqual([
      { url: "/api/auth/password-reset/request", body: { email: EMAIL, language: "en" } },
    ]);
    expect(byId("forgot-status")).toHaveTextContent(t("auth.forgot.sent"));
    expect(byId("forgot-status")).toHaveAttribute("role", "status");
    expect(byId("reset-email")).toHaveTextContent(EMAIL);
    await waitFor(() => expect(byId("reset-code")).toHaveFocus());
    expect(where.url).toBe("/forgot-password");
  });

  it("asks for the Vietnamese mail on a Vietnamese page", async () => {
    useLanguage.getState().setLang("vi");
    renderAt();
    await toStepTwo();
    expect(calls()[0]?.body).toEqual({ email: EMAIL, language: "vi" });
    expect(byId("forgot-status")).toHaveTextContent(createT("vi")("auth.forgot.sent"));
  });

  it.each([
    ["", "fieldError.required"],
    ["lan", "fieldError.invalid_format"],
  ] as const)("refuses the address %j on the field and focuses it", async (typed, key) => {
    renderAt();
    if (typed !== "") await userEvent.type(byId("forgot-email"), typed);
    await userEvent.click(byId("forgot-submit"));
    expect(byId("forgot-email-error")).toHaveTextContent(t(key));
    await waitFor(() => expect(byId("forgot-email")).toHaveFocus());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [() => apiError(503, "mail_unavailable"), t("error.mail_unavailable")],
    [
      () => apiError(429, "too_many_attempts", { "retry-after": "90" }),
      `${t("error.too_many_attempts")} ${t.plural("error.retryAfterMinutes", 2)}`,
    ],
    [() => Promise.reject(new TypeError("down")), t("error.network")],
  ])("shows a failure as a form error and stays", async (answer, text) => {
    fetchMock.mockImplementation(() => Promise.resolve(answer()));
    renderAt();
    await userEvent.type(byId("forgot-email"), EMAIL);
    await userEvent.click(byId("forgot-submit"));
    const error = await screen.findByTestId("forgot-error");
    expect(error).toHaveTextContent(text);
    await waitFor(() => expect(error).toHaveFocus());
    expect(screen.queryByTestId("reset-code")).not.toBeInTheDocument();
  });

  it("says that reset by email is not set up", () => {
    expect(t("error.mail_unavailable")).toBe(
      "Password reset by email is not set up on this server.",
    );
  });

  it("puts a server validation error on the email field", async () => {
    fetchMock.mockResolvedValue(
      apiError(400, "validation", undefined, { email: "invalid_format" }),
    );
    renderAt();
    await userEvent.type(byId("forgot-email"), EMAIL);
    await userEvent.click(byId("forgot-submit"));
    expect(await screen.findByTestId("forgot-email-error")).toHaveTextContent(
      t("fieldError.invalid_format"),
    );
  });

  it("ignores a double submit", async () => {
    const answer = deferred();
    renderAt();
    await userEvent.type(byId("forgot-email"), `${EMAIL}{Enter}{Enter}`);
    await userEvent.click(byId("forgot-submit"));
    expect(byId("forgot-submit")).toHaveAttribute("aria-disabled", "true");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await answer(accepted());
    expect(byId("reset-code")).toBeInTheDocument();
  });

  it("ignores the answer for an address that was changed meanwhile", async () => {
    const answer = deferred();
    renderAt();
    await userEvent.type(byId("forgot-email"), `${EMAIL}{Enter}`);
    await userEvent.type(byId("forgot-email"), "x");
    expect(byId("forgot-submit")).not.toHaveAttribute("aria-disabled");
    await answer(accepted());
    expect(screen.queryByTestId("reset-code")).not.toBeInTheDocument();
  });

  it("is for guests only", () => {
    useSession.setState({
      status: "authenticated",
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        username: "chef_one",
        displayName: "Lan",
        chefId: "tomato",
      },
    });
    fetchMock.mockResolvedValue(done());
    renderAt();
    expect(screen.queryByTestId("forgot-email")).not.toBeInTheDocument();
    expect(where.url).toBe("/");
  });

  it("sends a logged-in player on to next", () => {
    useSession.setState({
      status: "authenticated",
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        username: "chef_one",
        displayName: "Lan",
        chefId: "tomato",
      },
    });
    fetchMock.mockResolvedValue(Response.json({ matches: [], nextCursor: null }));
    renderAt("/forgot-password?next=%2Fhistory");
    expect(screen.queryByTestId("forgot-email")).not.toBeInTheDocument();
    expect(where.url).toBe("/history");
  });

  it("drops the handed-over address from the history entry, keeping next", async () => {
    renderAt({
      pathname: "/forgot-password",
      search: "?next=%2Fhistory",
      state: { email: EMAIL },
    });
    await waitFor(() => expect(where.state).toBeNull());
    expect(where.url).toBe("/forgot-password?next=%2Fhistory");
    expect(byId("forgot-email")).toHaveValue(EMAIL);
  });

  it("links back to the login screen, keeping next", async () => {
    renderAt("/forgot-password?next=%2Fhistory");
    await userEvent.click(byId("forgot-to-login"));
    expect(where.url).toBe("/login?next=%2Fhistory");
  });
});

describe("the link on the login screen", () => {
  it("keeps next and hands an email over outside the URL", async () => {
    renderAt("/login?next=%2Fhistory");
    await userEvent.type(byId("login-identifier"), ` ${EMAIL} `);
    await userEvent.click(byId("login-to-forgot"));
    expect(where.url).toBe("/forgot-password?next=%2Fhistory");
    expect(byId("forgot-email")).toHaveValue(EMAIL);
  });

  it("hands nothing over when a username was typed", async () => {
    renderAt("/login");
    await userEvent.type(byId("login-identifier"), "chef_one");
    await userEvent.click(byId("login-to-forgot"));
    expect(where.url).toBe("/forgot-password");
    expect(byId("forgot-email")).toHaveValue("");
    expect(where.state).toBeNull();
  });
});

describe("ForgotPasswordScreen, step 2", () => {
  it("has the autofill and keypad attributes", async () => {
    renderAt();
    await toStepTwo();
    expect(byId("reset-code")).toHaveAttribute("inputmode", "numeric");
    expect(byId("reset-code")).toHaveAttribute("autocomplete", "one-time-code");
    expect(byId("reset-password")).toHaveAttribute("autocomplete", "new-password");
    expect(byId("reset-password")).toHaveAttribute("type", "password");
    await userEvent.click(byId("reset-password-reveal"));
    expect(byId("reset-password")).toHaveAttribute("type", "text");
  });

  it("gives password managers the address in a hidden username field", async () => {
    renderAt();
    await toStepTwo();
    const username = byId("reset-username");
    expect(username).toHaveValue(EMAIL);
    expect(username).toHaveAttribute("autocomplete", "username");
    expect(username).toHaveAttribute("readonly");
    expect(username).toHaveAttribute("tabindex", "-1");
    expect(username).toHaveAttribute("aria-hidden", "true");
    expect(username).toHaveClass("kc-visually-hidden");
    expect(byId("reset-code")).toHaveFocus();
  });

  it.each(["1234567", "１２３４５６"])("refuses the code %j without a request", async (code) => {
    renderAt();
    await toStepTwo();
    await fillReset(code, "correct horse{Enter}");
    expect(byId("reset-code-error")).toHaveTextContent(t("auth.reset.codeFormat"));
    expect(byId("reset-code")).toHaveValue(code);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("removes spaces and dashes from a pasted code and keeps leading zeros", async () => {
    renderAt();
    await toStepTwo();
    await userEvent.click(byId("reset-code"));
    await userEvent.paste(" 012-3 4–5 ");
    expect(byId("reset-code")).toHaveValue("012345");
  });

  it("saves the password, goes to login with a toast and keeps nothing", async () => {
    renderAt("/forgot-password?next=%2Fhistory");
    await toStepTwo();
    fetchMock.mockResolvedValueOnce(done());
    await fillReset("012345", "correct horse{Enter}");
    await screen.findByTestId("login-submit");
    expect(calls()[1]).toEqual({
      url: "/api/auth/password-reset/confirm",
      body: { email: EMAIL, code: "012345", newPassword: "correct horse" },
    });
    expect(where).toEqual({ url: "/login?next=%2Fhistory", state: null });
    const toast = await screen.findByTestId("toast");
    expect(toast).toHaveAttribute("data-variant", "success");
    expect(within(toast).getByText(t("auth.reset.done"))).toBeInTheDocument();
    expect(useSession.getState().status).toBe("anonymous");
    const kept = JSON.stringify([
      useSession.getState(),
      useToasts.getState(),
      { ...localStorage },
      { ...sessionStorage },
      where,
    ]);
    expect(kept).not.toContain("correct horse");
    expect(kept).not.toContain("012345");
  });

  it("checks both fields before sending and focuses the first invalid one", async () => {
    renderAt();
    await toStepTwo();
    await userEvent.click(byId("reset-submit"));
    expect(byId("reset-code-error")).toHaveTextContent(t("fieldError.required"));
    expect(byId("reset-password-error")).toHaveTextContent(t("fieldError.required"));
    await waitFor(() => expect(byId("reset-code")).toHaveFocus());
    await fillReset("12345", "short");
    await userEvent.click(byId("reset-submit"));
    expect(byId("reset-code-error")).toHaveTextContent(t("auth.reset.codeFormat"));
    expect(byId("reset-password-error")).toHaveTextContent("At least 8 characters");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears a field error once the value is fine", async () => {
    renderAt();
    await toStepTwo();
    await userEvent.click(byId("reset-submit"));
    await fillReset("123456", "correct horse");
    expect(screen.queryByTestId("reset-code-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reset-password-error")).not.toBeInTheDocument();
  });

  it("puts a wrong code on the code field and focuses it", async () => {
    renderAt();
    await toStepTwo();
    fetchMock.mockResolvedValueOnce(apiError(400, "invalid_reset_code"));
    await fillReset("123456", "correct horse{Enter}");
    expect(await screen.findByTestId("reset-code-error")).toHaveTextContent(
      t("error.invalid_reset_code"),
    );
    await waitFor(() => expect(byId("reset-code")).toHaveFocus());
    expect(screen.queryByTestId("reset-error")).not.toBeInTheDocument();
  });

  it.each([
    [{ newPassword: "same_as_username" }, "reset-password-error", t("fieldError.same_as_username")],
    [{ code: "invalid_format" }, "reset-code-error", t("auth.reset.codeFormat")],
  ])("puts the server's %j on its field", async (fields, testId, text) => {
    renderAt();
    await toStepTwo();
    fetchMock.mockResolvedValueOnce(apiError(400, "validation", undefined, fields));
    await fillReset("123456", "correct horse{Enter}");
    expect(await screen.findByTestId(testId)).toHaveTextContent(text);
  });

  it.each([
    [
      () => Promise.resolve(apiError(429, "too_many_attempts", { "retry-after": "30" })),
      `${t("error.too_many_attempts")} ${t("error.retryAfter", { n: 30 })}`,
    ],
    [() => Promise.reject(new TypeError("down")), t("error.network")],
    [() => Promise.resolve(apiError(503, "mail_unavailable")), t("error.mail_unavailable")],
  ])("shows a confirmation failure as a form error", async (answer, text) => {
    renderAt();
    await toStepTwo();
    fetchMock.mockImplementationOnce(answer);
    await fillReset("123456", "correct horse{Enter}");
    const error = await screen.findByTestId("reset-error");
    expect(error).toHaveTextContent(text);
    await waitFor(() => expect(error).toHaveFocus());
    expect(byId("reset-code")).toHaveValue("123456");
  });

  it("ignores a double submit", async () => {
    renderAt();
    await toStepTwo();
    const answer = deferred();
    await fillReset("123456", "correct horse{Enter}{Enter}");
    await userEvent.click(byId("reset-submit"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await answer(apiError(400, "invalid_reset_code"));
  });

  it.each([
    ["reset-change-email", "forgot-email", "/forgot-password"],
    ["forgot-to-login", "login-submit", "/login"],
  ])(
    "still says the password changed when the answer comes after %s, without navigating",
    async (leave, there, url) => {
      renderAt("/forgot-password?next=%2Fhistory");
      await toStepTwo();
      const answer = deferred();
      await fillReset("123456", "correct horse{Enter}");
      await userEvent.click(byId(leave));
      await answer(done());
      expect(where.url).toBe(`${url}?next=%2Fhistory`);
      expect(byId(there)).toBeInTheDocument();
      expect(useToasts.getState().items.map((i) => [i.variant, i.text])).toEqual([
        ["success", t("auth.reset.done")],
      ]);
    },
  );

  it("says nothing about a late failure, and focuses the address after 'Use another email'", async () => {
    renderAt();
    await toStepTwo();
    const answer = deferred();
    await fillReset("123456", "correct horse{Enter}");
    await userEvent.click(byId("reset-change-email"));
    expect(byId("forgot-email")).toHaveValue(EMAIL);
    expect(byId("forgot-status")).toHaveTextContent("");
    await waitFor(() => expect(byId("forgot-email")).toHaveFocus());
    await answer(apiError(400, "invalid_reset_code"));
    expect(screen.queryByTestId("forgot-error")).not.toBeInTheDocument();
    expect(useToasts.getState().items).toEqual([]);
  });
});

describe("ForgotPasswordScreen, Send again", () => {
  const tick = (seconds: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(seconds * 1000);
    });

  /** Reaches step 2 under fake timers (user-event and `findBy` need real ones). */
  async function stepTwoWithFakeTimers() {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(accepted());
    const view = renderAt();
    fireEvent.change(byId("forgot-email"), { target: { value: EMAIL } });
    fireEvent.click(byId("forgot-submit"));
    await tick(0);
    return view;
  }

  it("counts 60 seconds down before it can be used, outside any live region", async () => {
    await stepTwoWithFakeTimers();
    const resend = byId("reset-resend");
    expect(resend).toHaveAttribute("aria-disabled", "true");
    expect(resend).toHaveTextContent(t("auth.reset.resendIn", { n: 60 }));
    expect(resend.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    fireEvent.click(resend);
    await tick(59);
    expect(resend).toHaveTextContent(t("auth.reset.resendIn", { n: 1 }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(resend).toHaveTextContent(t("auth.reset.resend"));
    expect(resend).not.toHaveAttribute("aria-disabled");
    // jsdom's own one-frame focus fix-up is a timer too: let it pass.
    await tick(0.1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends again once, announces it, empties the code and restarts the countdown", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.change(byId("reset-code"), { target: { value: "111111" } });
    fetchMock.mockResolvedValueOnce(accepted());
    fireEvent.click(byId("reset-resend"));
    fireEvent.click(byId("reset-resend"));
    await tick(0);
    expect(calls()).toHaveLength(2);
    expect(calls()[1]).toEqual(calls()[0]);
    expect(byId("forgot-status")).toHaveTextContent(t("auth.reset.resent"));
    expect(byId("reset-code")).toHaveValue("");
    expect(byId("reset-code")).toHaveFocus();
    expect(byId("reset-resend")).toHaveTextContent(t("auth.reset.resendIn", { n: 60 }));
  });

  it("shows why sending again failed", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fetchMock.mockResolvedValueOnce(apiError(429, "too_many_attempts", { "retry-after": "600" }));
    fireEvent.click(byId("reset-resend"));
    await tick(0);
    expect(byId("reset-error")).toHaveTextContent(t.plural("error.retryAfterMinutes", 10));
    expect(byId("reset-resend")).not.toHaveAttribute("aria-disabled");
  });

  it("keeps the field errors when sending again fails", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.click(byId("reset-submit"));
    fetchMock.mockRejectedValueOnce(new TypeError("down"));
    fireEvent.click(byId("reset-resend"));
    await tick(0);
    expect(byId("reset-error")).toHaveTextContent(t("error.network"));
    expect(byId("reset-code-error")).toHaveTextContent(t("fieldError.required"));
    expect(byId("reset-password-error")).toHaveTextContent(t("fieldError.required"));
  });

  it("shows Save as inactive while sending again", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.change(byId("reset-code"), { target: { value: "123456" } });
    fireEvent.change(byId("reset-password"), { target: { value: "correct horse" } });
    const answer = deferred();
    fireEvent.click(byId("reset-resend"));
    expect(byId("reset-submit")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(byId("reset-submit"));
    fireEvent.submit(byId("reset-code"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    await answer(accepted());
    expect(byId("reset-submit")).not.toHaveAttribute("aria-disabled");
  });

  it("shows Send again as inactive while saving", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.change(byId("reset-code"), { target: { value: "123456" } });
    fireEvent.change(byId("reset-password"), { target: { value: "correct horse" } });
    const answer = deferred();
    fireEvent.click(byId("reset-submit"));
    expect(byId("reset-resend")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(byId("reset-resend"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    await answer(apiError(400, "invalid_reset_code"));
    expect(byId("reset-resend")).not.toHaveAttribute("aria-disabled");
  });

  it("clears its timer when the screen is left", async () => {
    const view = await stepTwoWithFakeTimers();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.unmount();
    await tick(0.1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
