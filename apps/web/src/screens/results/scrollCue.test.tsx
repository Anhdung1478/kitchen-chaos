import { render, screen, fireEvent } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import { moreBelow, useMoreBelow } from "./scrollCue";

describe("moreBelow", () => {
  it("is true only while content is hidden below", () => {
    expect(moreBelow(400, 0, 200)).toBe(true);
    expect(moreBelow(400, 150, 200)).toBe(true);
    expect(moreBelow(400, 200, 200)).toBe(false); // at the end
    expect(moreBelow(400, 199.5, 200)).toBe(false); // rounding slack
    expect(moreBelow(200, 0, 200)).toBe(false); // everything fits
  });
});

function Probe({ rows }: { rows: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const more = useMoreBelow(ref, rows);
  return (
    <div ref={ref} data-testid="area" data-more={String(more)}>
      <div data-testid="content" />
    </div>
  );
}

function size(testId: string, values: Partial<Record<keyof HTMLElement, number>>) {
  for (const [k, value] of Object.entries(values)) {
    Object.defineProperty(screen.getByTestId(testId), k, {
      value,
      configurable: true,
      writable: true,
    });
  }
}

describe("useMoreBelow", () => {
  it("follows scrolling and the rows changing", () => {
    const { rerender } = render(<Probe rows={4} />);
    const area = screen.getByTestId("area");
    expect(area).toHaveAttribute("data-more", "false");
    size("area", { scrollHeight: 400, clientHeight: 200, scrollTop: 0 });
    size("content", { offsetHeight: 400 });
    rerender(<Probe rows={5} />);
    expect(area).toHaveAttribute("data-more", "true");
    size("area", { scrollTop: 200 });
    fireEvent.scroll(area);
    expect(area).toHaveAttribute("data-more", "false");
  });

  it("does not count where a row is drawn while it moves in", () => {
    const { rerender } = render(<Probe rows={1} />);
    // Every row fits; the last one is still on its way up, which adds to the scrollable height.
    size("area", { scrollHeight: 92, clientHeight: 80, scrollTop: 0 });
    size("content", { offsetHeight: 80 });
    rerender(<Probe rows={2} />);
    expect(screen.getByTestId("area")).toHaveAttribute("data-more", "false");
  });
});
