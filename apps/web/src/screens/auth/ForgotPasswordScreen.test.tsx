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
const TOKEN = "tok-1f9c2a7b";
const verified = () => Response.json({ resetToken: TOKEN });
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

const gone = (id: string) => expect(screen.queryByTestId(id)).not.toBeInTheDocument();

async function toStepThree(code = "012345") {
  await toStepTwo();
  fetchMock.mockResolvedValueOnce(verified());
  await userEvent.type(byId("reset-code"), `${code}{Enter}`);
  await screen.findByTestId("reset-password");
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
  it("sends the address and the page's language, then says the code is on its way and focuses the code", async () => {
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
    [() => apiError(503, "mail_busy"), "We can't send mail right now. Try again later."],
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

  it("puts an unknown address on the email field, and drops the error once it is edited", async () => {
    fetchMock.mockResolvedValue(apiError(404, "email_not_found"));
    renderAt();
    await userEvent.type(byId("forgot-email"), `${EMAIL}{Enter}`);
    expect(await screen.findByTestId("forgot-email-error")).toHaveTextContent(
      "No account uses this email.",
    );
    expect(byId("forgot-email")).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(byId("forgot-email")).toHaveFocus());
    gone("forgot-error");
    gone("reset-code");
    await userEvent.type(byId("forgot-email"), "x");
    gone("forgot-email-error");
    expect(byId("forgot-email")).not.toHaveAttribute("aria-invalid");
  });

  it("is placed from the top, unlike login, so that its box can grow downward", async () => {
    renderAt();
    expect(screen.getByRole("main")).toHaveClass("anchored");
    await userEvent.click(byId("forgot-to-login"));
    expect(screen.getByRole("main")).not.toHaveClass("anchored");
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

describe("ForgotPasswordScreen, the code", () => {
  it("asks for the code alone, with a Send button", async () => {
    renderAt();
    await toStepTwo();
    expect(byId("reset-code")).toHaveAttribute("inputmode", "numeric");
    expect(byId("reset-code")).toHaveAttribute("autocomplete", "one-time-code");
    expect(byId("reset-code")).not.toHaveAttribute("readonly");
    expect(byId("reset-verify")).toHaveTextContent("Send");
    expect(byId("reset-resend")).toBeInTheDocument();
    expect(byId("reset-change-email")).toBeInTheDocument();
    gone("reset-password");
    gone("reset-submit");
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
    fetchMock.mockResolvedValueOnce(verified());
    await userEvent.type(byId("reset-code"), "012345{Enter}");
    expect(byId("reset-username")).toHaveValue(EMAIL);
  });

  it.each(["", "12345", "1234567", "１２３４５６"])(
    "refuses the code %j without a request and focuses it",
    async (code) => {
      renderAt();
      await toStepTwo();
      await userEvent.type(byId("reset-code"), `${code}{Enter}`);
      expect(byId("reset-code-error")).toHaveTextContent(
        t(code === "" ? "fieldError.required" : "auth.reset.codeFormat"),
      );
      await waitFor(() => expect(byId("reset-code")).toHaveFocus());
      expect(byId("reset-code")).toHaveValue(code);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it("removes spaces and dashes from a pasted code, keeps leading zeros and clears the error", async () => {
    renderAt();
    await toStepTwo();
    await userEvent.click(byId("reset-verify"));
    await userEvent.click(byId("reset-code"));
    await userEvent.paste(" 012-3 4–5 ");
    expect(byId("reset-code")).toHaveValue("012345");
    gone("reset-code-error");
  });

  it("puts a wrong code on the code field and focuses it", async () => {
    renderAt();
    await toStepTwo();
    fetchMock.mockResolvedValueOnce(apiError(400, "invalid_reset_code"));
    await userEvent.type(byId("reset-code"), "123456{Enter}");
    expect(await screen.findByTestId("reset-code-error")).toHaveTextContent(
      t("error.invalid_reset_code"),
    );
    await waitFor(() => expect(byId("reset-code")).toHaveFocus());
    gone("reset-error");
    gone("reset-password");
  });

  it("puts the server's validation of the code on its field", async () => {
    renderAt();
    await toStepTwo();
    fetchMock.mockResolvedValueOnce(
      apiError(400, "validation", undefined, { code: "invalid_format" }),
    );
    await userEvent.type(byId("reset-code"), "123456{Enter}");
    expect(await screen.findByTestId("reset-code-error")).toHaveTextContent(
      t("auth.reset.codeFormat"),
    );
  });

  it.each([
    [
      () => Promise.resolve(apiError(429, "too_many_attempts", { "retry-after": "30" })),
      `${t("error.too_many_attempts")} ${t("error.retryAfter", { n: 30 })}`,
    ],
    [() => Promise.reject(new TypeError("down")), t("error.network")],
  ])("shows a failed check as a form error and stays", async (answer, text) => {
    renderAt();
    await toStepTwo();
    fetchMock.mockImplementationOnce(answer);
    await userEvent.type(byId("reset-code"), "123456{Enter}");
    const error = await screen.findByTestId("reset-error");
    expect(error).toHaveTextContent(text);
    await waitFor(() => expect(error).toHaveFocus());
    expect(byId("reset-code")).toHaveValue("123456");
    gone("reset-password");
  });

  it("ignores a double submit", async () => {
    renderAt();
    await toStepTwo();
    const answer = deferred();
    await userEvent.type(byId("reset-code"), "123456{Enter}{Enter}");
    await userEvent.click(byId("reset-verify"));
    expect(byId("reset-verify")).toHaveAttribute("aria-disabled", "true");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await answer(apiError(400, "invalid_reset_code"));
  });

  it("keeps the accepted code as it was sent", async () => {
    renderAt();
    await toStepTwo();
    const answer = deferred();
    await userEvent.type(byId("reset-code"), "123456{Enter}");
    await userEvent.type(byId("reset-code"), "9");
    await answer(verified());
    expect(byId("reset-code")).toHaveValue("123456");
  });

  it.each([
    ["reset-change-email", "forgot-email"],
    ["forgot-to-login", "login-submit"],
  ])("drops a right code's answer that comes after %s", async (leave, there) => {
    renderAt();
    await toStepTwo();
    const answer = deferred();
    await userEvent.type(byId("reset-code"), "123456{Enter}");
    await userEvent.click(byId(leave));
    await answer(verified());
    expect(byId(there)).toBeInTheDocument();
    gone("reset-password");
    expect(useToasts.getState().items).toEqual([]);
  });

  it("focuses the address after 'Use another email'", async () => {
    renderAt();
    await toStepTwo();
    await userEvent.click(byId("reset-change-email"));
    expect(byId("forgot-email")).toHaveValue(EMAIL);
    expect(byId("forgot-status")).toHaveTextContent("");
    await waitFor(() => expect(byId("forgot-email")).toHaveFocus());
  });
});

describe("ForgotPasswordScreen, the new password", () => {
  it("extends the same box after the right code", async () => {
    renderAt();
    await toStepTwo();
    const heading = screen.getByRole("heading", { level: 2 });
    const code = byId("reset-code");
    const title = heading.textContent;
    expect(byId("reset-announce")).toHaveTextContent("");
    fetchMock.mockResolvedValueOnce(verified());
    await userEvent.type(code, "012345{Enter}");
    expect(calls()[1]).toEqual({
      url: "/api/auth/password-reset/verify",
      body: { email: EMAIL, code: "012345" },
    });
    expect(screen.getByRole("heading", { level: 2 })).toBe(heading);
    expect(heading).toHaveTextContent(title ?? "");
    expect(byId("reset-code")).toBe(code);
    expect(code).toHaveValue("012345");
    expect(code).toHaveAttribute("readonly");
    expect(byId("reset-announce")).toHaveAttribute("role", "status");
    expect(byId("reset-announce")).toHaveTextContent(t("auth.reset.codeAccepted"));
    await waitFor(() => expect(byId("reset-password")).toHaveFocus());
    expect(byId("reset-password")).toHaveAttribute("autocomplete", "new-password");
    expect(byId("reset-password")).toHaveAttribute("type", "password");
    await userEvent.click(byId("reset-password-reveal"));
    expect(byId("reset-password")).toHaveAttribute("type", "text");
    expect(byId("reset-submit")).toBeInTheDocument();
    gone("reset-verify");
    gone("reset-resend");
    expect(byId("reset-change-email")).toBeInTheDocument();
    expect(byId("forgot-to-login")).toBeInTheDocument();
  });

  it("saves the password with the token, goes to login with a toast and keeps nothing", async () => {
    renderAt("/forgot-password?next=%2Fhistory");
    await toStepThree();
    fetchMock.mockResolvedValueOnce(done());
    await userEvent.type(byId("reset-password"), "correct horse{Enter}");
    await screen.findByTestId("login-submit");
    expect(calls()[2]).toEqual({
      url: "/api/auth/password-reset/confirm",
      body: { resetToken: TOKEN, newPassword: "correct horse" },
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
    expect(kept).not.toContain(TOKEN);
  });

  it("saves with Enter in the locked code field too", async () => {
    renderAt();
    await toStepThree();
    await userEvent.type(byId("reset-password"), "correct horse");
    fetchMock.mockResolvedValueOnce(done());
    await userEvent.type(byId("reset-code"), "{Enter}");
    expect(await screen.findByTestId("login-submit")).toBeInTheDocument();
  });

  it("ignores the second press of a double Enter, but not a later one", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    renderAt();
    await toStepThree();
    await userEvent.keyboard("{Enter}");
    gone("reset-password-error");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    now += 1000;
    await userEvent.keyboard("{Enter}");
    expect(byId("reset-password-error")).toHaveTextContent(t("fieldError.required"));
  });

  it("ignores a repeating Enter key", async () => {
    renderAt();
    await toStepThree();
    expect(fireEvent.keyDown(byId("reset-password"), { key: "Enter", repeat: true })).toBe(false);
    await userEvent.type(byId("reset-password"), "correct horse");
    expect(fireEvent.keyDown(byId("reset-password"), { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(byId("reset-password"), { key: "Enter" })).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("checks the password before sending, focuses it and clears the error once fine", async () => {
    renderAt();
    await toStepThree();
    await userEvent.click(byId("reset-submit"));
    expect(byId("reset-password-error")).toHaveTextContent(t("fieldError.required"));
    await waitFor(() => expect(byId("reset-password")).toHaveFocus());
    await userEvent.type(byId("reset-password"), "short{Enter}");
    expect(byId("reset-password-error")).toHaveTextContent("At least 8 characters");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await userEvent.type(byId("reset-password"), " and long");
    gone("reset-password-error");
  });

  it("keeps the token when the server refuses the password", async () => {
    renderAt();
    await toStepThree();
    fetchMock.mockResolvedValueOnce(
      apiError(400, "validation", undefined, { newPassword: "same_as_username" }),
    );
    await userEvent.type(byId("reset-password"), "correct horse{Enter}");
    expect(await screen.findByTestId("reset-password-error")).toHaveTextContent(
      t("fieldError.same_as_username"),
    );
    fetchMock.mockResolvedValueOnce(done());
    await userEvent.type(byId("reset-password"), "2{Enter}");
    expect(await screen.findByTestId("login-submit")).toBeInTheDocument();
    expect(calls()[3]?.body).toEqual({ resetToken: TOKEN, newPassword: "correct horse2" });
  });

  it.each([
    [
      () => Promise.resolve(apiError(429, "too_many_attempts", { "retry-after": "30" })),
      `${t("error.too_many_attempts")} ${t("error.retryAfter", { n: 30 })}`,
    ],
    [() => Promise.reject(new TypeError("down")), t("error.network")],
  ])("shows a failed save as a form error and stays", async (answer, text) => {
    renderAt();
    await toStepThree();
    fetchMock.mockImplementationOnce(answer);
    await userEvent.type(byId("reset-password"), "correct horse{Enter}");
    const error = await screen.findByTestId("reset-error");
    expect(error).toHaveTextContent(text);
    await waitFor(() => expect(error).toHaveFocus());
    expect(byId("reset-password")).toHaveValue("correct horse");
  });

  it("goes back to the code when the token has expired", async () => {
    renderAt();
    await toStepThree();
    fetchMock.mockResolvedValueOnce(apiError(400, "invalid_reset_code"));
    await userEvent.type(byId("reset-password"), "correct horse{Enter}");
    expect(await screen.findByTestId("reset-error")).toHaveTextContent(t("auth.reset.expired"));
    expect(byId("reset-code")).toHaveValue("");
    expect(byId("reset-code")).not.toHaveAttribute("readonly");
    await waitFor(() => expect(byId("reset-code")).toHaveFocus());
    gone("reset-password");
    gone("reset-code-error");
    expect(byId("reset-announce")).toHaveTextContent("");
    // "We sent a code" no longer holds: hidden, but still holding its line.
    const sentLine = within(byId("forgot-status")).getByText(t("auth.forgot.sent"));
    expect(sentLine).toHaveClass("hidden");
    expect(byId("reset-verify")).toBeInTheDocument();
    expect(byId("reset-resend")).not.toHaveAttribute("aria-disabled");
    fetchMock.mockResolvedValueOnce(accepted());
    await userEvent.click(byId("reset-resend"));
    expect(await within(byId("forgot-status")).findByText(t("auth.reset.resent"))).not.toHaveClass(
      "hidden",
    );
    fetchMock.mockResolvedValueOnce(verified());
    await userEvent.type(byId("reset-code"), "654321{Enter}");
    expect(await screen.findByTestId("reset-password")).toHaveValue("");
    gone("reset-error");
  });

  it("ignores a double submit", async () => {
    renderAt();
    await toStepThree();
    const answer = deferred();
    await userEvent.type(byId("reset-password"), "correct horse{Enter}{Enter}");
    await userEvent.click(byId("reset-submit"));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await answer(apiError(503, "mail_busy"));
  });

  it("starts over with 'Use another email', forgetting the token", async () => {
    renderAt();
    await toStepThree();
    await userEvent.click(byId("reset-change-email"));
    await waitFor(() => expect(byId("forgot-email")).toHaveFocus());
    fetchMock.mockResolvedValueOnce(accepted());
    await userEvent.click(byId("forgot-submit"));
    expect(await screen.findByTestId("reset-code")).toHaveValue("");
    gone("reset-password");
    expect(byId("reset-resend")).toBeInTheDocument();
  });

  it.each([
    ["reset-change-email", "forgot-email", "/forgot-password"],
    ["forgot-to-login", "login-submit", "/login"],
  ])(
    "still says the password changed when the answer comes after %s, without navigating",
    async (leave, there, url) => {
      renderAt("/forgot-password?next=%2Fhistory");
      await toStepThree();
      const answer = deferred();
      await userEvent.type(byId("reset-password"), "correct horse{Enter}");
      await userEvent.click(byId(leave));
      await answer(done());
      expect(where.url).toBe(`${url}?next=%2Fhistory`);
      expect(byId(there)).toBeInTheDocument();
      expect(useToasts.getState().items.map((i) => [i.variant, i.text])).toEqual([
        ["success", t("auth.reset.done")],
      ]);
    },
  );

  it("says nothing about a late failure", async () => {
    renderAt();
    await toStepThree();
    const answer = deferred();
    await userEvent.type(byId("reset-password"), "correct horse{Enter}");
    await userEvent.click(byId("reset-change-email"));
    await answer(apiError(400, "invalid_reset_code"));
    gone("forgot-error");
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

  it("keeps the code's error when sending again fails", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.click(byId("reset-verify"));
    fetchMock.mockRejectedValueOnce(new TypeError("down"));
    fireEvent.click(byId("reset-resend"));
    await tick(0);
    expect(byId("reset-error")).toHaveTextContent(t("error.network"));
    expect(byId("reset-code-error")).toHaveTextContent(t("fieldError.required"));
  });

  it("shows Send as inactive while sending again", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.change(byId("reset-code"), { target: { value: "123456" } });
    const answer = deferred();
    fireEvent.click(byId("reset-resend"));
    expect(byId("reset-verify")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(byId("reset-verify"));
    fireEvent.submit(byId("reset-code"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    await answer(accepted());
    expect(byId("reset-verify")).not.toHaveAttribute("aria-disabled");
  });

  it("shows Send again as inactive while the code is checked", async () => {
    await stepTwoWithFakeTimers();
    await tick(60);
    fireEvent.change(byId("reset-code"), { target: { value: "123456" } });
    const answer = deferred();
    fireEvent.click(byId("reset-verify"));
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

describe("forgot-password errors after a language switch", () => {
  const vn = createT("vi");

  it("follows the language on both steps", async () => {
    fetchMock.mockResolvedValueOnce(accepted());
    renderAt();
    await userEvent.click(byId("forgot-submit"));
    act(() => useLanguage.getState().setLang("vi"));
    expect(byId("forgot-email-error")).toHaveTextContent(vn("fieldError.required"));
    act(() => useLanguage.getState().setLang("en"));
    await userEvent.type(byId("forgot-email"), EMAIL);
    await userEvent.click(byId("forgot-submit"));
    await screen.findByTestId("reset-code");
    fetchMock.mockResolvedValueOnce(apiError(400, "invalid_reset_code"));
    await userEvent.type(byId("reset-code"), "123456");
    await userEvent.click(byId("reset-verify"));
    await screen.findByText(t("error.invalid_reset_code"));
    act(() => useLanguage.getState().setLang("vi"));
    expect(byId("reset-code-error")).toHaveTextContent(vn("error.invalid_reset_code"));
  });
});
