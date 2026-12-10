import { render, screen } from "@testing-library/react";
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
