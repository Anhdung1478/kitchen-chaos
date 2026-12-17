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
  return <div ref={ref} data-testid="area" data-more={String(more)} />;
}

function size(
  el: HTMLElement,
  v: { scrollHeight: number; clientHeight: number; scrollTop: number },
) {
  for (const [k, value] of Object.entries(v)) {
    Object.defineProperty(el, k, { value, configurable: true, writable: true });
  }
}

describe("useMoreBelow", () => {
  it("follows scrolling and the rows changing", () => {
    const { rerender } = render(<Probe rows={4} />);
    const el = screen.getByTestId("area");
    expect(el.dataset.more).toBe("false");
    size(el, { scrollHeight: 400, clientHeight: 200, scrollTop: 0 });
    rerender(<Probe rows={5} />);
    expect(el.dataset.more).toBe("true");
    size(el, { scrollHeight: 400, clientHeight: 200, scrollTop: 200 });
    fireEvent.scroll(el);
    expect(el.dataset.more).toBe("false");
  });
});
