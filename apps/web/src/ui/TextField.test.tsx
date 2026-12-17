import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { TextField } from "./TextField";

function Controlled(p: Partial<Parameters<typeof TextField>[0]>) {
  const [v, setV] = useState("");
  return <TextField label="Field" value={v} onChange={setV} {...p} />;
}

describe("TextField", () => {
  it("labels the input and reports typed text", async () => {
    render(<Controlled />);
    const input = screen.getByLabelText("Field");
    await userEvent.type(input, "hello");
    expect(input).toHaveValue("hello");
  });

  it("marks an error as invalid and describes the input with it", () => {
    render(<TextField label="Name" value="" onChange={() => undefined} error="Too short" />);
    const input = screen.getByLabelText("Name");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Too short");
  });

  it("is not invalid without an error", () => {
    render(<TextField label="Name" value="" onChange={() => undefined} hint="Be nice" />);
    const input = screen.getByLabelText("Name");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveAccessibleDescription("Be nice");
  });

  it("normalises a room code to the room alphabet, upper case, 6 characters", async () => {
    render(<Controlled kind="code" label="Code" />);
    const input = screen.getByLabelText("Code");
    await userEvent.type(input, "ab1o0i2c9z");
    expect(input).toHaveValue("AB2C9Z");
  });

  it("truncates a pasted code to 6 characters", async () => {
    render(<Controlled kind="code" label="Code" />);
    const input = screen.getByLabelText("Code");
    await userEvent.click(input);
    await userEvent.paste("abcdefghjk");
    expect(input).toHaveValue("ABCDEF");
  });

  it("calls onEnter on Enter", async () => {
    const onEnter = vi.fn();
    render(<Controlled onEnter={onEnter} />);
    await userEvent.type(screen.getByLabelText("Field"), "x{Enter}");
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it("reveals and hides a password with a button named differently from the field", async () => {
    render(
      <Controlled
        kind="password"
        label="Password"
        revealTestId="reveal"
        revealLabels={{ show: "Show password", hide: "Hide password" }}
      />,
    );
    const input = screen.getByLabelText("Password", { selector: "input" });
    expect(input).toHaveAttribute("type", "password");
    const reveal = screen.getByRole("button", { name: "Show password" });
    expect(reveal).toBe(screen.getByTestId("reveal"));
    expect(reveal).not.toHaveAttribute("aria-pressed");
    await userEvent.click(reveal);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBe(reveal);
    await userEvent.click(reveal);
    expect(input).toHaveAttribute("type", "password");
    expect(reveal).toHaveAccessibleName("Show password");
  });

  it("shows no reveal button without revealLabels", () => {
    render(<Controlled kind="password" label="Password" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("disables the input", () => {
    render(<TextField label="Name" value="" onChange={() => undefined} disabled />);
    expect(screen.getByLabelText("Name")).toBeDisabled();
  });

  it("forwards test ids", () => {
    render(
      <TextField
        label="Name"
        value=""
        onChange={() => undefined}
        error="bad"
        inputTestId="in"
        errorTestId="err"
      />,
    );
    expect(screen.getByTestId("in")).toBeInTheDocument();
    expect(screen.getByTestId("err")).toHaveTextContent("bad");
  });

  it("forwards autoCapitalize and spellCheck, and leaves them off a plain field", () => {
    const { unmount } = render(<TextField label="Plain" value="" onChange={() => undefined} />);
    const plain = screen.getByLabelText("Plain");
    expect(plain).not.toHaveAttribute("autocapitalize");
    expect(plain).not.toHaveAttribute("spellcheck");
    unmount();
    render(
      <TextField
        label="Set"
        value=""
        onChange={() => undefined}
        autoCapitalize="characters"
        spellCheck={false}
      />,
    );
    const set = screen.getByLabelText("Set");
    expect(set).toHaveAttribute("autocapitalize", "characters");
    expect(set).toHaveAttribute("spellcheck", "false");
  });

  it("holds errors in an always-mounted polite region, not an alert", () => {
    const { rerender } = render(<TextField label="Name" value="" onChange={() => undefined} />);
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();
    rerender(<TextField label="Name" value="" onChange={() => undefined} error="Too short" />);
    // The same element, now holding the text.
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent("Too short");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const input = screen.getByLabelText("Name");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toContain(region.id);
  });
});
