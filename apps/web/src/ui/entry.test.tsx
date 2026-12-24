import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { useEntry } from "./entry";

function Thing({ id }: { id: string }) {
  return <i data-testid={id}>{useEntry("thing") ? "enters" : "stays"}</i>;
}

describe("useEntry", () => {
  it("lets a thing enter once, and not again on a screen that takes over from another", () => {
    const { rerender, unmount } = render(<Thing key="a" id="a" />, { wrapper: StrictMode });
    expect(screen.getByTestId("a")).toHaveTextContent("enters");
    rerender(<Thing key="b" id="b" />);
    expect(screen.getByTestId("b")).toHaveTextContent("stays");
    unmount();
    render(<Thing id="c" />);
    expect(screen.getByTestId("c")).toHaveTextContent("enters");
  });
});
