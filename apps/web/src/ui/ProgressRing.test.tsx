import { render } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { ProgressRing, setRingValue } from "./ProgressRing";

function fill(svg: SVGSVGElement): SVGPathElement {
  const el = svg.querySelector<SVGPathElement>("path[data-ring-fill]");
  if (!el) throw new Error("no fill");
  return el;
}

describe("ProgressRing", () => {
  it("setRingValue writes 75% of the circumference at 0.25", () => {
    const ref = createRef<SVGSVGElement>();
    render(<ProgressRing variant="progress" ringRef={ref} />);
    const svg = ref.current as SVGSVGElement;
    setRingValue(svg, 0.25);
    const circ = Number(fill(svg).getAttribute("stroke-dasharray"));
    expect(Number(fill(svg).getAttribute("stroke-dashoffset"))).toBeCloseTo(circ * 0.75, 5);
    setRingValue(svg, 1);
    expect(Number(fill(svg).getAttribute("stroke-dashoffset"))).toBe(0);
    setRingValue(svg, 7);
    expect(Number(fill(svg).getAttribute("stroke-dashoffset"))).toBe(0);
  });

  it("treats NaN as empty and skips redundant writes", () => {
    const ref = createRef<SVGSVGElement>();
    render(<ProgressRing variant="progress" initial={0.5} ringRef={ref} />);
    const svg = ref.current as SVGSVGElement;
    const circ = Number(fill(svg).getAttribute("stroke-dasharray"));
    setRingValue(svg, Number.NaN);
    expect(Number(fill(svg).getAttribute("stroke-dashoffset"))).toBeCloseTo(circ, 5);
    const spy = vi.spyOn(fill(svg), "setAttribute");
    setRingValue(svg, 0);
    setRingValue(svg, 0);
    expect(spy).not.toHaveBeenCalled();
  });

  it("starts at the initial value and is full when done", () => {
    const a = createRef<SVGSVGElement>();
    const b = createRef<SVGSVGElement>();
    render(
      <>
        <ProgressRing variant="burn" initial={0.5} ringRef={a} />
        <ProgressRing variant="done" ringRef={b} />
      </>,
    );
    const circ = Number(fill(a.current as SVGSVGElement).getAttribute("stroke-dasharray"));
    expect(Number(fill(a.current as SVGSVGElement).getAttribute("stroke-dashoffset"))).toBeCloseTo(
      circ / 2,
      5,
    );
    expect(Number(fill(b.current as SVGSVGElement).getAttribute("stroke-dashoffset"))).toBe(0);
  });

  it("shows a ! for warning", () => {
    const { container } = render(<ProgressRing variant="warning" size={32} />);
    expect(container.querySelector("text")).toHaveTextContent("!");
  });
});
