import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../../i18n/language";
import { createT } from "../../i18n/translate";
import type { AckResult } from "../../net/roomClient";
import type { RoomState } from "../../net/protocol";
import { useRoom } from "../../state/room";
import { PlayPanel } from "./PlayPanel";

const mocks = vi.hoisted(() => ({ create: vi.fn(), join: vi.fn() }));
vi.mock("../../net/roomClient", () => ({ roomClient: mocks }));

const t = createT("en");
const hint = t("menu.joinCodeHint", { length: 6 });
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
  useRoom.setState({ room: null, closedNotice: null });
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
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("carries the capitals, spellcheck and autocomplete attributes", () => {
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    expect(input).toHaveAttribute("autocapitalize", "characters");
    expect(input).toHaveAttribute("spellcheck", "false");
    expect(input).toHaveAttribute("autocomplete", "off");
    expect(input).not.toHaveAttribute("maxlength");
  });

  it("keeps only the normalised characters of typed text and shows the hint", async () => {
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    await userEvent.type(input, "a b");
    expect(input).toHaveValue("AB");
    await userEvent.type(input, "!");
    expect(input).toHaveValue("AB");
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("inserts a paste at the caret and cuts to the code length", async () => {
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    await userEvent.type(input, "AB");
    await userEvent.paste("CD");
    expect(input).toHaveValue("ABCD");
    await userEvent.paste("EFGH");
    expect(input).toHaveValue("ABCDEF");
  });

  it("replaces only the selection with a paste, and keeps the caret after it", async () => {
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code") as HTMLInputElement;
    await userEvent.type(input, "ABCDEF");
    input.setSelectionRange(2, 4);
    await userEvent.paste("xy");
    expect(input).toHaveValue("ABXYEF");
    expect(input.selectionStart).toBe(4);
    input.setSelectionRange(0, 0);
    await userEvent.paste("z");
    expect(input).toHaveValue("ZABXYE");
  });

  it("leaves the field unchanged for a paste that normalises to nothing", async () => {
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    await userEvent.type(input, "AB");
    await userEvent.paste("0o1i !");
    expect(input).toHaveValue("AB");
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("explains a code that is too short when Enter is pressed", async () => {
    render(<PlayPanel />);
    await userEvent.type(screen.getByTestId("menu-join-code"), "ab{Enter}");
    expect(mocks.join).not.toHaveBeenCalled();
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("leaves text alone during an input-method composition and cleans it when it ends", () => {
    render(<PlayPanel />);
    const input = screen.getByTestId("menu-join-code");
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "ab\u00e2" } });
    expect(input).toHaveValue("ab\u00e2");
    expect(screen.getByTestId("menu-join-submit")).toHaveAttribute("aria-disabled", "true");
    fireEvent.compositionEnd(input);
    expect(input).toHaveValue("AB");
  });

  it("clears the room-closed notice when a room is created or joined", async () => {
    mocks.create.mockResolvedValue({ ok: false, code: "timeout" });
    mocks.join.mockResolvedValue({ ok: false, code: "timeout" });
    useRoom.setState({ closedNotice: "idle" });
    render(<PlayPanel />);
    await userEvent.click(screen.getByTestId("menu-create-room"));
    expect(useRoom.getState().closedNotice).toBeNull();
    useRoom.setState({ closedNotice: "closed" });
    await userEvent.type(screen.getByTestId("menu-join-code"), "ABC234{Enter}");
    expect(useRoom.getState().closedNotice).toBeNull();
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

describe("PlayPanel without a connection", () => {
  it("takes the offline message away once the connection is back", async () => {
    mocks.create.mockResolvedValue({ ok: false, code: "offline" });
    mocks.join.mockResolvedValue({ ok: false, code: "offline" });
    useRoom.setState({ status: "connecting" });
    render(<PlayPanel />);
    await userEvent.click(screen.getByTestId("menu-create-room"));
    await userEvent.type(screen.getByTestId("menu-join-code"), "abc234");
    await userEvent.click(screen.getByTestId("menu-join-submit"));
    expect(screen.getByTestId("menu-create-error")).toHaveTextContent(t("error.offline"));
    expect(screen.getByTestId("menu-join-error")).toHaveTextContent(t("error.offline"));
    act(() => useRoom.setState({ status: "connected" }));
    expect(screen.queryByText(t("error.offline"))).toBeNull();
  });

  it("keeps any other refusal when the connection changes", async () => {
    mocks.join.mockResolvedValue({ ok: false, code: "room_full" });
    useRoom.setState({ status: "connecting" });
    render(<PlayPanel />);
    await userEvent.type(screen.getByTestId("menu-join-code"), "abc234");
    await userEvent.click(screen.getByTestId("menu-join-submit"));
    act(() => useRoom.setState({ status: "connected" }));
    expect(screen.getByTestId("menu-join-error")).toHaveTextContent(t("error.room_full"));
  });
});
