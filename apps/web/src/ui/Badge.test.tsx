import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./Badge";

describe("Badge", () => {
  it("uses the slot colour as an inline custom property", () => {
    render(
      <Badge variant="slot" slot={1}>
        P2
      </Badge>,
    );
    expect(screen.getByText("P2").style.getPropertyValue("--kc-badge-mark")).toBe(
      "var(--kc-slot-sky)",
    );
  });

  it("has no inline colour for other variants", () => {
    render(<Badge variant="success">ok</Badge>);
    expect(screen.getByText("ok").style.getPropertyValue("--kc-badge-mark")).toBe("");
  });
});

describe("Badge case", () => {
  it("shows its text as written unless it is asked for capitals", () => {
    render(
      <>
        <Badge upper data-testid="a">
          x
        </Badge>
        <Badge data-testid="b">x</Badge>
      </>,
    );
    expect(screen.getByTestId("a").className).toContain("kc-upper");
    expect(screen.getByTestId("b").className).not.toContain("kc-upper");
  });
});
