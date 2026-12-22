import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Heading } from "./Heading";
import styles from "./Heading.module.css";

describe("Heading", () => {
  it("is a heading of the asked level, named by its own text", () => {
    render(
      <Heading level={3} id="x" data-testid="h">
        On the menu
      </Heading>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "On the menu" })).toBe(
      screen.getByTestId("h"),
    );
    expect(screen.getByTestId("h")).toHaveAttribute("id", "x");
  });

  it("mirrors its line only when centred", () => {
    const { rerender } = render(<Heading>a</Heading>);
    expect(screen.getByRole("heading")).not.toHaveClass(styles.center!);
    rerender(<Heading center>a</Heading>);
    expect(screen.getByRole("heading")).toHaveClass(styles.center!);
  });
});
