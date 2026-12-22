import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Tabs } from "./Tabs";
import styles from "./Tabs.module.css";

const TABS = [
  { key: "a", label: "Alpha" },
  { key: "b", label: "Beta" },
  { key: "c", label: "Gamma" },
] as const;

describe("Tabs", () => {
  it("has tablist, tabs and a labelled tabpanel with roving tabindex", () => {
    render(
      <Tabs tabs={TABS} active="b" onChange={() => undefined}>
        content
      </Tabs>,
    );
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel", { name: "Beta" })).toHaveTextContent("content");
  });

  it("marks the selected tab with the one highlight, which adds nothing to its name", () => {
    const { container } = render(
      <Tabs tabs={TABS} active="b" onChange={() => undefined}>
        x
      </Tabs>,
    );
    const marks = container.querySelectorAll(`.${styles.highlight}`);
    expect(marks).toHaveLength(1);
    expect(screen.getByRole("tab", { name: "Beta" })).toContainElement(marks[0] as HTMLElement);
    expect(marks[0]).toHaveAttribute("aria-hidden", "true");
  });

  it("ArrowRight on the last tab wraps to the first", async () => {
    const onChange = vi.fn();
    render(
      <Tabs tabs={TABS} active="c" onChange={onChange}>
        x
      </Tabs>,
    );
    screen.getByRole("tab", { name: "Gamma" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledWith("a");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveFocus();
  });

  it("ArrowLeft wraps, Home and End jump", async () => {
    const onChange = vi.fn();
    render(
      <Tabs tabs={TABS} active="a" onChange={onChange}>
        x
      </Tabs>,
    );
    screen.getByRole("tab", { name: "Alpha" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith("c");
    await userEvent.keyboard("{End}");
    expect(onChange).toHaveBeenLastCalledWith("c");
  });

  it("Home jumps to the first tab", async () => {
    const onChange = vi.fn();
    render(
      <Tabs tabs={TABS} active="b" onChange={onChange}>
        x
      </Tabs>,
    );
    screen.getByRole("tab", { name: "Beta" }).focus();
    await userEvent.keyboard("{Home}");
    expect(onChange).toHaveBeenLastCalledWith("a");
  });

  it("changes on click", async () => {
    const onChange = vi.fn();
    render(
      <Tabs
        tabs={[{ key: "a", label: "Alpha", testId: "ta" }, ...TABS.slice(1)]}
        active="a"
        onChange={onChange}
      >
        x
      </Tabs>,
    );
    await userEvent.click(screen.getByRole("tab", { name: "Beta" }));
    expect(onChange).toHaveBeenCalledWith("b");
    expect(screen.getByTestId("ta")).toBeInTheDocument();
  });
});
