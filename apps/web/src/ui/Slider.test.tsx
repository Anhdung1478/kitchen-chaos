import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Slider } from "./Slider";

async function press(value: number, key: string) {
  const onChange = vi.fn();
  render(<Slider value={value} onChange={onChange} label="Volume" />);
  screen.getByRole("slider").focus();
  await userEvent.keyboard(key);
  return onChange;
}

describe("Slider", () => {
  it("exposes slider semantics", () => {
    render(<Slider value={50} onChange={() => undefined} label="Volume" />);
    const s = screen.getByRole("slider", { name: "Volume" });
    expect(s).toHaveAttribute("aria-valuenow", "50");
    expect(s).toHaveAttribute("aria-valuemin", "0");
    expect(s).toHaveAttribute("aria-valuemax", "100");
    expect(screen.getByText("50")).toBeInTheDocument();
    expect(s).toHaveAttribute("aria-valuetext", "50");
  });

  it("ArrowRight adds 5 and ArrowLeft subtracts 5", async () => {
    expect(await press(50, "{ArrowRight}")).toHaveBeenCalledWith(55);
    cleanup();
    expect(await press(50, "{ArrowLeft}")).toHaveBeenCalledWith(45);
  });

  it("PageDown subtracts 20 and PageUp adds 20", async () => {
    expect(await press(50, "{PageDown}")).toHaveBeenCalledWith(30);
    cleanup();
    expect(await press(50, "{PageUp}")).toHaveBeenCalledWith(70);
  });

  it("Home and End jump to the limits", async () => {
    expect(await press(50, "{End}")).toHaveBeenCalledWith(100);
    cleanup();
    expect(await press(50, "{Home}")).toHaveBeenCalledWith(0);
  });

  it("clamps at 0 and 100", async () => {
    expect(await press(100, "{ArrowRight}")).not.toHaveBeenCalled();
    cleanup();
    expect(await press(0, "{ArrowLeft}")).not.toHaveBeenCalled();
    cleanup();
    expect(await press(95, "{PageUp}")).toHaveBeenCalledWith(100);
    cleanup();
    expect(await press(10, "{PageDown}")).toHaveBeenCalledWith(0);
  });

  it("formats the readout with formatValue", () => {
    render(
      <Slider value={50} onChange={() => undefined} label="Volume" formatValue={(v) => `${v}%`} />,
    );
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuetext", "50%");
  });

  it("ignores keys when disabled", async () => {
    const onChange = vi.fn();
    render(<Slider value={50} onChange={onChange} label="Volume" disabled />);
    screen.getByRole("slider").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("slider")).toHaveAttribute("aria-disabled", "true");
  });
});
