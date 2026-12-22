import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../app/routes";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import { useSession } from "../../state/session";
import { useSettings } from "../../state/settings";

const t = createT("en");
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "chef_one",
  chefId: "tomato",
};
const fetchMock = vi.fn<typeof fetch>();

function renderRegister() {
  return render(
    <MemoryRouter initialEntries={["/register"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

async function fillAll() {
  await userEvent.type(screen.getByTestId("register-username"), "chef_one");
  await userEvent.type(screen.getByTestId("register-email"), "chef@example.com");
  await userEvent.type(screen.getByTestId("register-password"), "hunter2hunter2");
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useSession.setState({ status: "anonymous", unreachableReason: null, user: null, notice: null });
});
afterEach(() => vi.unstubAllGlobals());

describe("RegisterScreen", () => {
  it("announces a blur-time field error to screen readers", async () => {
    renderRegister();
    await userEvent.type(screen.getByTestId("register-username"), "ab");
    await userEvent.tab();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const region = screen.getByTestId("register-username-error").parentElement;
    expect(region).toHaveAttribute("role", "status");
    expect(region).toHaveTextContent("At least 3 characters");
    expect(screen.getByTestId("register-username")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("register-username").getAttribute("aria-describedby")).toContain(
      (region as HTMLElement).id,
    );
  });

  it("validates the username on blur", async () => {
    renderRegister();
    await userEvent.type(screen.getByTestId("register-username"), "ab");
    await userEvent.tab();
    expect(screen.getByTestId("register-username-error")).toHaveTextContent(
      "At least 3 characters",
    );
    expect(screen.getByTestId("register-username")).toHaveAccessibleDescription(
      expect.stringContaining("At least 3 characters"),
    );
  });

  it("validates all fields on submit, focuses the first invalid one and sends nothing", async () => {
    renderRegister();
    await userEvent.type(screen.getByTestId("register-email"), "not-an-email");
    await userEvent.type(screen.getByTestId("register-password"), "short");
    await userEvent.click(screen.getByTestId("register-submit"));
    expect(screen.getByTestId("register-username-error")).toHaveTextContent(
      t("fieldError.required"),
    );
    expect(screen.getByTestId("register-email-error")).toHaveTextContent(
      t("fieldError.invalid_format"),
    );
    expect(screen.getByTestId("register-password-error")).toHaveTextContent(
      "At least 8 characters",
    );
    await waitFor(() => expect(screen.getByTestId("register-username")).toHaveFocus());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a taken email on the email field", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: "email_taken", message: "x" } }, { status: 409 }),
    );
    renderRegister();
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    expect(await screen.findByTestId("register-email-error")).toHaveTextContent(
      t("error.email_taken"),
    );
    expect(screen.queryByTestId("register-error")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("register-email")).toHaveFocus());
    expect(screen.getByTestId("register-username")).toHaveValue("chef_one");
  });

  it("shows server validation codes per field and the validation text as form error", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: "validation", message: "x", fields: { password: "too_common" } } },
        { status: 400 },
      ),
    );
    renderRegister();
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    expect(await screen.findByTestId("register-password-error")).toHaveTextContent(
      t("fieldError.too_common"),
    );
    expect(screen.getByTestId("register-error")).toHaveTextContent(t("error.validation"));
  });

  it("registers, goes to the menu and keeps the password out of the session and storage", async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input) === "/api/auth/register"
          ? Response.json({ user: USER }, { status: 201 })
          : Response.json({ settings: useSettings.getState().value }),
      ),
    );
    renderRegister();
    await fillAll();
    await userEvent.type(screen.getByTestId("register-password"), "{Enter}");
    expect(await screen.findByTestId("menu-greeting")).toHaveTextContent("Hi, chef_one!");
    const call = fetchMock.mock.calls.find(([url]) => String(url) === "/api/auth/register");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      username: "chef_one",
      email: "chef@example.com",
      password: "hunter2hunter2",
    });
    expect(JSON.stringify(useSession.getState())).not.toContain("hunter2");
    expect(JSON.stringify({ ...localStorage })).not.toContain("hunter2");
  });

  it("disables the submit button while a request is in flight", async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    renderRegister();
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    expect(screen.getByTestId("register-submit")).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(screen.getByTestId("register-submit"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

const apiError = (status: number, code: string, headers?: Record<string, string>) =>
  Response.json({ error: { code, message: "x" } }, { status, ...(headers ? { headers } : {}) });

describe("RegisterScreen server errors and editing", () => {
  it("shows the wait time of a 429", async () => {
    fetchMock.mockResolvedValue(apiError(429, "rate_limited", { "retry-after": "45" }));
    renderRegister();
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    const error = await screen.findByTestId("register-error");
    expect(error).toHaveTextContent(t("error.rate_limited"));
    expect(error).toHaveTextContent("Try again in 45 s.");
  });

  it("puts a taken username on the username field, focused and described", async () => {
    fetchMock.mockResolvedValue(apiError(409, "username_taken"));
    renderRegister();
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    const input = screen.getByTestId("register-username");
    expect(await screen.findByTestId("register-username-error")).toHaveTextContent(
      t("error.username_taken"),
    );
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveAccessibleDescription(expect.stringContaining(t("error.username_taken")));
    expect(screen.queryByTestId("register-error")).not.toBeInTheDocument();
  });

  it("shows the generic message for an unknown error code and focuses the form error", async () => {
    fetchMock.mockResolvedValue(apiError(500, "something_new"));
    renderRegister();
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    const error = await screen.findByTestId("register-error");
    expect(error).toHaveTextContent(t("error.unknown"));
    await waitFor(() => expect(error).toHaveFocus());
  });

  it("re-checks a field error when the field is edited", async () => {
    renderRegister();
    await userEvent.type(screen.getByTestId("register-username"), "ab");
    await userEvent.tab();
    expect(screen.getByTestId("register-username-error")).toBeInTheDocument();
    await userEvent.type(screen.getByTestId("register-username"), "c");
    expect(screen.queryByTestId("register-username-error")).not.toBeInTheDocument();
    await userEvent.type(screen.getByTestId("register-username"), "!");
    expect(screen.queryByTestId("register-username-error")).not.toBeInTheDocument();
  });

  it("re-checks the password error when the username changes", async () => {
    renderRegister();
    await userEvent.type(screen.getByTestId("register-username"), "chef_one");
    await userEvent.type(screen.getByTestId("register-password"), "CHEF_ONE");
    await userEvent.tab();
    expect(screen.getByTestId("register-password-error")).toHaveTextContent(
      t("fieldError.same_as_username"),
    );
    await userEvent.type(screen.getByTestId("register-username"), "x");
    expect(screen.queryByTestId("register-password-error")).not.toBeInTheDocument();
  });

  it("limits the fields to the shared maximum lengths", () => {
    renderRegister();
    expect(screen.getByTestId("register-username")).toHaveAttribute("maxlength", "20");
    expect(screen.getByTestId("register-email")).toHaveAttribute("maxlength", "254");
    expect(screen.getByTestId("register-password")).toHaveAttribute("maxlength", "128");
  });

  it("renders in Vietnamese", () => {
    useLanguage.getState().setLang("vi");
    renderRegister();
    expect(
      screen.getByRole("heading", { name: createT("vi")("auth.register.title") }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("register-submit")).toHaveAccessibleName(
      createT("vi")("auth.register.submit"),
    );
  });
});

describe("RegisterScreen errors after a language switch", () => {
  const vn = createT("vi");

  it("follows the language for a field error and one from the server", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: "username_taken", message: "x" } }, { status: 409 }),
    );
    renderRegister();
    await userEvent.click(screen.getByTestId("register-submit"));
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("register-email-error")).toHaveTextContent(vn("fieldError.required"));
    act(() => useLanguage.getState().setLang("en"));
    await fillAll();
    await userEvent.click(screen.getByTestId("register-submit"));
    await screen.findByText(t("error.username_taken"));
    act(() => useLanguage.getState().setLang("vi"));
    expect(screen.getByTestId("register-username-error")).toHaveTextContent(
      vn("error.username_taken"),
    );
  });
});
