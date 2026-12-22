import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountNumber, countMs, countValue } from "./CountNumber";

const text = () => screen.getByTestId("n").textContent;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("countValue", () => {
  it("starts at the old number, eases out and reaches the new one exactly", () => {
    expect(countValue(100, 300, 0, 400)).toBe(100);
    const mid = countValue(100, 300, 200, 400);
    expect(mid).toBeGreaterThan(200);
    expect(mid).toBeLessThan(300);
    expect(Number.isInteger(mid)).toBe(true);
    expect(countValue(100, 300, 400, 400)).toBe(300);
  });

  it("counts down as well, never past the end", () => {
    expect(countValue(40, 30, 200, 400)).toBe(33);
    expect(countValue(40, 30, 5000, 400)).toBe(30);
  });

  it("takes longer for a large change, 600 ms at most", () => {
    expect(countMs(20)).toBe(165);
    expect(countMs(-20)).toBe(165);
    expect(countMs(5000)).toBe(600);
  });
});

describe("CountNumber", () => {
  it("starts at its value, and counts to a new one", () => {
    const { rerender } = render(<CountNumber value={120} data-testid="n" />);
    expect(text()).toBe("120");
    rerender(<CountNumber value={320} data-testid="n" />);
    expect(text()).toBe("120");
    act(() => void vi.advanceTimersByTime(150));
    expect(Number(text())).toBeGreaterThan(120);
    expect(Number(text())).toBeLessThan(320);
    act(() => void vi.advanceTimersByTime(300));
    expect(text()).toBe("320");
  });

  it("goes on from what it shows when the value changes again on the way", () => {
    const { rerender } = render(<CountNumber value={0} data-testid="n" />);
    rerender(<CountNumber value={400} data-testid="n" />);
    act(() => void vi.advanceTimersByTime(200));
    const seen = Number(text());
    expect(seen).toBeGreaterThan(0);
    rerender(<CountNumber value={600} data-testid="n" />);
    act(() => void vi.advanceTimersByTime(17));
    expect(Number(text())).toBeGreaterThanOrEqual(seen);
    act(() => void vi.advanceTimersByTime(700));
    expect(text()).toBe("600");
  });

  it("waits for its delay, and ends at once when told to be still", () => {
    const { rerender } = render(<CountNumber value={90} from={0} delay={450} data-testid="n" />);
    act(() => void vi.advanceTimersByTime(400));
    expect(text()).toBe("0");
    rerender(<CountNumber value={90} from={0} delay={450} still data-testid="n" />);
    expect(text()).toBe("90");
  });

  it("shows the value at once under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { rerender } = render(<CountNumber value={90} from={0} data-testid="n" />);
    expect(text()).toBe("90");
    rerender(<CountNumber value={150} data-testid="n" />);
    expect(text()).toBe("150");
  });
});
