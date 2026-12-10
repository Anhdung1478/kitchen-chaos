import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { Toggle } from "./Toggle";
import { setUiSoundHandler } from "./uiSound";

afterEach(() => setUiSoundHandler(null));

describe("disabled controls", () => {
  it("a disabled submit Button does not submit by click or by Enter in a field", async () => {
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <input aria-label="name" />
        <Button type="submit" disabled>
          Send
        </Button>
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.type(screen.getByLabelText("name"), "x{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("Enter and Space do nothing and make no sound; focus still works", async () => {
    const sound = vi.fn();
    const onClick = vi.fn();
    const onChange = vi.fn();
    setUiSoundHandler(sound);
    render(
      <>
        <Button disabled onClick={onClick}>
          B
        </Button>
        <IconButton icon="gear" label="I" disabled onClick={onClick} />
        <Toggle checked={false} onChange={onChange} label="T" disabled />
      </>,
    );
    const controls = [
      screen.getByRole("button", { name: "B" }),
      screen.getByRole("button", { name: "I" }),
      screen.getByRole("switch", { name: "T" }),
    ];
    for (const control of controls) {
      expect(control).toHaveAttribute("aria-disabled", "true");
    }
    await userEvent.tab();
    for (const control of controls) {
      expect(control).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await userEvent.keyboard(" ");
      await userEvent.tab();
    }
    expect(onClick).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(sound).not.toHaveBeenCalled();
  });
});
