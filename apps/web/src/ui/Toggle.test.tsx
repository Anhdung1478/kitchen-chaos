import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Toggle } from "./Toggle";

describe("Toggle", () => {
  it("reports aria-checked", () => {
    const { rerender } = render(<Toggle checked={false} onChange={() => undefined} label="Fx" />);
    expect(screen.getByRole("switch", { name: "Fx" })).toHaveAttribute("aria-checked", "false");
    rerender(<Toggle checked onChange={() => undefined} label="Fx" />);
    expect(screen.getByRole("switch", { name: "Fx" })).toHaveAttribute("aria-checked", "true");
  });

  it("toggles on click, Space and Enter", async () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} onChange={onChange} label="Fx" />);
    const sw = screen.getByRole("switch");
    await userEvent.click(sw);
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("does nothing when disabled", async () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} onChange={onChange} label="Fx" disabled />);
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });
});
