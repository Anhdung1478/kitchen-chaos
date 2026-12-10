import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { AckResult } from "../../net/roomClient";
import type { RoomState } from "../../net/protocol";
import { PlayPanel } from "./PlayPanel";

const mocks = vi.hoisted(() => ({ create: vi.fn(), join: vi.fn() }));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));

const t = createT("en");
type RoomResult = AckResult<RoomState>;

function deferred() {
  let resolve!: (r: RoomResult) => void;
  const promise = new Promise<RoomResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.create.mockReset();
  mocks.join.mockReset();
  useLanguage.getState().setLang("en");
});

describe("PlayPanel", () => {
  it("sends one create request on a double click", async () => {
    const d = deferred();
    mocks.create.mockReturnValue(d.promise);
    render(<PlayPanel />);
    const button = screen.getByTestId("menu-create-room");
    await userEvent.dblClick(button);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("menu-join-submit")).toHaveAttribute("aria-disabled", "true");
    await act(async () => d.resolve({ ok: false, code: "timeout" }));
    expect(button).not.toHaveAttribute("aria-busy");
    expect(screen.getByTestId("menu-create-error")).toHaveTextContent(t("error.timeout"));
  });

  it("keeps Join disabled until the code has 6 characters, then sends it in capitals", async () => {
    mocks.join.mockResolvedValue({ ok: false, code: "room_full" });
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    const submit = screen.getByTestId("menu-join-submit");
    await userEvent.type(input, "abc2");
    expect(submit).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(submit);
    expect(mocks.join).not.toHaveBeenCalled();
    await userEvent.type(input, "34");
    expect(submit).not.toHaveAttribute("aria-disabled");
    await userEvent.click(submit);
    expect(mocks.join).toHaveBeenCalledExactlyOnceWith("ABC234");
  });

  it("accepts a pasted lower-case code with spaces", async () => {
    mocks.join.mockResolvedValue({ ok: false, code: "room_full" });
    render(<PlayPanel />);
    await userEvent.click(screen.getByTestId("menu-join-code"));
    await userEvent.paste("ab c 2 34");
    expect(screen.getByTestId("menu-join-code")).toHaveValue("ABC234");
  });

  it("shows the refusal under the field, focuses it, and clears it when the code is edited", async () => {
    mocks.join.mockResolvedValue({ ok: false, code: "room_not_found" });
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    await userEvent.type(input, "ABC234{Enter}");
    expect(mocks.join).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("menu-join-error")).toHaveTextContent(
      t("error.room_not_found"),
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveFocus();
    await userEvent.type(input, "{Backspace}");
    expect(screen.queryByTestId("menu-join-error")).toBeNull();
  });

  it("does not submit twice while a join is pending", async () => {
    const d = deferred();
    mocks.join.mockReturnValue(d.promise);
    render(<PlayPanel />);
    await userEvent.type(screen.getByTestId("menu-join-code"), "ABC234");
    const submit = screen.getByTestId("menu-join-submit");
    await userEvent.dblClick(submit);
    expect(mocks.join).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("menu-create-room")).toHaveAttribute("aria-disabled", "true");
    await act(async () => d.resolve({ ok: false, code: "match_in_progress" }));
    expect(screen.getByTestId("menu-join-error")).toHaveTextContent(t("error.match_in_progress"));
  });

  it("uses the generic text for a code it does not know", async () => {
    mocks.create.mockResolvedValue({ ok: false, code: "from_the_future" });
    render(<PlayPanel />);
    await userEvent.click(screen.getByTestId("menu-create-room"));
    expect(await screen.findByTestId("menu-create-error")).toHaveTextContent(t("error.unknown"));
  });
});
