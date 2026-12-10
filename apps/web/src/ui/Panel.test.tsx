import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Panel } from "./Panel";

describe("Panel", () => {
  it("renders children and forwards test id and class", () => {
    render(
      <Panel data-testid="p" className="extra">
        hello
      </Panel>,
    );
    expect(screen.getByTestId("p")).toHaveTextContent("hello");
    expect(screen.getByTestId("p")).toHaveClass("extra");
  });

  it("shows the title as a heading", () => {
    render(<Panel title="Sign in">x</Panel>);
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });
});
