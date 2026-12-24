import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEntry } from "./entry";

function Thing({ id }: { id: string }) {
  return <i data-testid={id}>{useEntry("thing")}</i>;
}

const delay = (id: string) => Number(screen.getByTestId(id).textContent);

describe("useEntry", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lets a thing enter once: a screen that takes over goes on where the one before is", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const { rerender, unmount } = render(<Thing key="a" id="a" />, { wrapper: StrictMode });
    expect(delay("a")).toBe(0);
    now.mockReturnValue(1300);
    rerender(<Thing key="b" id="b" />);
    expect(delay("b")).toBe(-300);
    now.mockReturnValue(5000);
    rerender(<Thing key="c" id="c" />);
    expect(delay("c")).toBe(-4000);
    unmount();
    render(<Thing id="d" />);
    expect(delay("d")).toBe(0);
  });
});
