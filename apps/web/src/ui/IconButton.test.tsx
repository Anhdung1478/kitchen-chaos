import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { IconButton } from "./IconButton";
import { Icon } from "./icons";

describe("IconButton", () => {
  it("is named by its label and clickable", async () => {
    const onClick = vi.fn();
    render(<IconButton icon="copy" label="Copy code" onClick={onClick} />);
    const b = screen.getByRole("button", { name: "Copy code" });
    expect(b).toHaveAttribute("title", "Copy code");
    await userEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("ignores clicks when disabled", async () => {
    const onClick = vi.fn();
    render(<IconButton icon="copy" label="Copy" disabled onClick={onClick} />);
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Icon", () => {
  it("is hidden from assistive tech without a title and exposed with one", () => {
    const { container, rerender } = render(<Icon name="star" />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    rerender(<Icon name="star" title="Star" />);
    expect(screen.getByRole("img", { name: "Star" })).toBeInTheDocument();
  });
});
