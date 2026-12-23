import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { setUiSoundHandler } from "./uiSound";

afterEach(() => setUiSoundHandler(null));

describe("Button", () => {
  it("calls onClick once per click and plays the click sound", async () => {
    const onClick = vi.fn();
    const sound = vi.fn();
    setUiSoundHandler(sound);
    render(<Button onClick={onClick}>Go</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(sound).toHaveBeenCalledTimes(1);
  });

  it("ignores clicks when disabled", async () => {
    const onClick = vi.fn();
    const sound = vi.fn();
    setUiSoundHandler(sound);
    render(
      <Button disabled onClick={onClick}>
        Go
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Go" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(sound).not.toHaveBeenCalled();
  });

  it("ignores clicks and is aria-busy while loading", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Go
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Go" });
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("looks as if it waits only once it has waited 250 ms, though it is dead at once", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<Button>Go</Button>);
      const button = screen.getByRole("button", { name: "Go" });
      const looks = () => [button.hasAttribute("data-loading"), button.childElementCount];
      rerender(<Button loading>Go</Button>);
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveAttribute("data-pressed");
      act(() => vi.advanceTimersByTime(249));
      expect(looks()).toEqual([false, 1]);
      act(() => vi.advanceTimersByTime(1));
      expect(looks()).toEqual([true, 2]);
      expect(button).not.toHaveAttribute("data-pressed");
      rerender(<Button>Go</Button>);
      expect(looks()).toEqual([false, 1]);
      // The next wait starts from nothing.
      rerender(<Button loading>Go</Button>);
      expect(looks()).toEqual([false, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not submit a form while loading", async () => {
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading>
          Send
        </Button>
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("works from the keyboard and forwards data-testid", async () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} data-testid="go">
        Go
      </Button>,
    );
    screen.getByTestId("go").focus();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
