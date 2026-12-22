import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenTransition } from "./ScreenTransition";
import styles from "./ScreenTransition.module.css";

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function Screen({ name }: { name: string }) {
  return (
    <main>
      <button type="button">before</button>
      <h1>{name}</h1>
    </main>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("ScreenTransition", () => {
  it("animates its content in", () => {
    render(
      <ScreenTransition routeKey="/a">
        <Screen name="A" />
      </ScreenTransition>,
    );
    expect(screen.getByTestId("screen-transition")).toHaveClass(styles.enter!);
  });

  it("does not animate when told not to, and still moves focus", () => {
    const { rerender } = render(
      <ScreenTransition routeKey="/a">
        <Screen name="A" />
      </ScreenTransition>,
    );
    rerender(
      <ScreenTransition routeKey="/game" animate={false}>
        <Screen name="Game" />
      </ScreenTransition>,
    );
    expect(screen.getByTestId("screen-transition")).not.toHaveClass(styles.enter!);
    expect(screen.getByRole("heading", { name: "Game" })).toHaveFocus();
  });

  it("renders its children without the animation class under reduced motion", () => {
    stubReducedMotion(true);
    render(
      <ScreenTransition routeKey="/a">
        <Screen name="A" />
      </ScreenTransition>,
    );
    expect(screen.getByRole("heading", { name: "A" })).toBeInTheDocument();
    expect(screen.getByTestId("screen-transition")).not.toHaveClass(styles.enter!);
  });

  it("leaves focus alone on the first render, also in StrictMode", () => {
    render(
      <StrictMode>
        <ScreenTransition routeKey="/a">
          <Screen name="A" />
        </ScreenTransition>
      </StrictMode>,
    );
    expect(document.body).toHaveFocus();
  });

  it("moves focus to the new screen's h1 when the route changes", () => {
    const { rerender } = render(
      <ScreenTransition routeKey="/a">
        <Screen name="A" />
      </ScreenTransition>,
    );
    rerender(
      <ScreenTransition routeKey="/b">
        <Screen name="B" />
      </ScreenTransition>,
    );
    const h1 = screen.getByRole("heading", { name: "B" });
    expect(h1).toHaveFocus();
    expect(h1).toHaveAttribute("tabindex", "-1");
  });

  it("does not move focus when the route stays the same", () => {
    const { rerender } = render(
      <ScreenTransition routeKey="/a">
        <Screen name="A" />
      </ScreenTransition>,
    );
    screen.getByRole("button", { name: "before" }).focus();
    rerender(
      <ScreenTransition routeKey="/a">
        <Screen name="A again" />
      </ScreenTransition>,
    );
    expect(screen.getByRole("button", { name: "before" })).toHaveFocus();
  });

  it("does nothing when the new screen has no h1", () => {
    const { rerender } = render(
      <ScreenTransition routeKey="/a">
        <Screen name="A" />
      </ScreenTransition>,
    );
    rerender(
      <ScreenTransition routeKey="/game">
        <div>canvas</div>
      </ScreenTransition>,
    );
    expect(screen.getByText("canvas")).toBeInTheDocument();
  });
});

describe("ScreenTransition plates", () => {
  const css = readFileSync(join(import.meta.dirname, "ScreenTransition.module.css"), "utf8");

  it("numbers the plates in reading order, four steps at most", () => {
    render(
      <ScreenTransition routeKey="a">
        <main>
          {[0, 1, 2, 3, 4].map((i) => (
            <section key={i} data-plate="" data-testid="plate" />
          ))}
        </main>
      </ScreenTransition>,
    );
    const steps = screen
      .getAllByTestId("plate")
      .map((el) => el.style.getPropertyValue("--enter-step"));
    expect(steps).toEqual(["0", "1", "2", "3", "3"]);
  });

  it("never moves or clips the root, which holds fixed layers", () => {
    expect(css.match(/\.root\s*\{([^}]*)\}/)?.[1]?.trim()).toBe("height: 100%;");
    expect(css).not.toMatch(/\.enter\s*\{/);
    expect(css).not.toMatch(/overflow/);
  });
});
