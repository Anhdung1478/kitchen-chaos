import { render, screen, waitFor } from "@testing-library/react";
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
