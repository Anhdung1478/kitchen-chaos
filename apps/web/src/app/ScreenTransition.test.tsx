import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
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

describe("ScreenTransition entry clip", () => {
  it("clips overflow only until the entry animation ends", () => {
    render(
      <ScreenTransition routeKey="a">
        <h1>A</h1>
      </ScreenTransition>,
    );
    const root = screen.getByTestId("screen-transition");
    const clip = root.parentElement as HTMLElement;
    expect(clip.className).toContain("entering");
    // jsdom has no CSS animations, so React listens for the prefixed event name
    fireEvent.animationEnd(root);
    fireEvent(root, new Event("webkitAnimationEnd", { bubbles: true }));
    expect(clip.className).not.toContain("entering");
    const css = readFileSync(join(import.meta.dirname, "ScreenTransition.module.css"), "utf8");
    expect(css).toMatch(/\.entering\s*\{[^}]*overflow:\s*clip/);
    expect(css).not.toMatch(/\.(root|clip)\s*\{[^}]*overflow/);
  });

  it("never clips a screen that does not animate", () => {
    render(
      <ScreenTransition routeKey="m" animate={false}>
        <h1>M</h1>
      </ScreenTransition>,
    );
    expect(screen.getByTestId("screen-transition").parentElement?.className).not.toContain(
      "entering",
    );
  });
});
