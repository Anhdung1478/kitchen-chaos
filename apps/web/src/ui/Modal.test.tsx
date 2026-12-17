import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Modal } from "./Modal";

function Harness({ closeOnEscape = true }: { closeOnEscape?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Settings"
        closeOnEscape={closeOnEscape}
      >
        <button>First</button>
        <button>Last</button>
      </Modal>
    </>
  );
}

describe("Modal", () => {
  it("wraps Tab around the tabbable elements, ignoring buttons with tabindex -1", async () => {
    render(
      <Modal open onClose={() => undefined} title="T">
        <button>Real</button>
        <button tabIndex={-1}>Skipped</button>
      </Modal>,
    );
    screen.getByRole("button", { name: "Real" }).focus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Real" })).toHaveFocus();
  });

  it("renders nothing when closed", () => {
    render(
      <Modal open={false} onClose={() => undefined} title="T">
        x
      </Modal>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is a labelled modal dialog and makes the page inert", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(document.body).toContainElement(dialog);
    expect(
      screen.getByRole("button", { name: "Open it", hidden: true }).closest("[inert]"),
    ).not.toBeNull();
    expect(dialog.closest("[inert]")).toBeNull();
  });

  it("moves focus inside on open and cycles Tab and Shift+Tab", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    const close = screen.getByRole("button", { name: "Close dialog" });
    const last = screen.getByRole("button", { name: "Last" });
    expect(close).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    expect(last).toHaveFocus();
    await userEvent.tab();
    expect(close).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it("closes on Escape, restores focus to the opener and lifts inert", async () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open it" });
    await userEvent.click(opener);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(opener.closest("[inert]")).toBeNull();
  });

  it("ignores Escape when closeOnEscape is false", async () => {
    render(<Harness closeOnEscape={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("calls onClose from the close button and can hide it", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open onClose={onClose} title="T">
        x
      </Modal>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(
      <Modal open onClose={onClose} title="T" showClose={false}>
        x
      </Modal>,
    );
    expect(screen.queryByRole("button", { name: "Close dialog" })).not.toBeInTheDocument();
  });

  it("with two modals one Escape closes only the top one", async () => {
    const lower = vi.fn();
    const upper = vi.fn();
    render(
      <>
        <Modal open onClose={lower} title="Lower">
          <button>a</button>
        </Modal>
        <Modal open onClose={upper} title="Upper">
          <button>b</button>
        </Modal>
      </>,
    );
    await userEvent.keyboard("{Escape}");
    expect(upper).toHaveBeenCalledTimes(1);
    expect(lower).not.toHaveBeenCalled();
  });

  it("keeps the page inert until the last modal closes, in any order", () => {
    const page = document.createElement("div");
    document.body.appendChild(page);
    const ui = (a: boolean, b: boolean) => (
      <>
        <Modal open={a} onClose={() => undefined} title="A">
          x
        </Modal>
        <Modal open={b} onClose={() => undefined} title="B">
          y
        </Modal>
      </>
    );
    const { rerender } = render(ui(true, true));
    expect(page).toHaveAttribute("inert");
    rerender(ui(false, true));
    expect(page).toHaveAttribute("inert");
    expect(screen.getByRole("dialog", { name: "B" }).closest("[inert]")).toBeNull();
    rerender(ui(false, false));
    expect(page).not.toHaveAttribute("inert");
    page.remove();
  });

  it("lifts inert when unmounted while open", () => {
    const page = document.createElement("div");
    document.body.appendChild(page);
    const { unmount } = render(
      <Modal open onClose={() => undefined} title="A">
        x
      </Modal>,
    );
    expect(page).toHaveAttribute("inert");
    unmount();
    expect(page).not.toHaveAttribute("inert");
    page.remove();
  });

  it("keeps focus on the dialog when nothing inside is focusable", async () => {
    render(
      <Modal open onClose={() => undefined} title="Plain" showClose={false}>
        just text
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveFocus();
    await userEvent.tab();
    expect(dialog).toHaveFocus();
  });

  it("skips disabled and hidden controls in the Tab cycle", async () => {
    render(
      <Modal open onClose={() => undefined} title="T" showClose={false}>
        <button>One</button>
        <button disabled>Off</button>
        <button hidden>Gone</button>
        <button style={{ display: "none" }}>None</button>
        <button>Two</button>
      </Modal>,
    );
    expect(screen.getByRole("button", { name: "One" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Two" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "One" })).toHaveFocus();
  });

  it("does not throw when the opener is gone on close", async () => {
    function Gone() {
      const [open, setOpen] = useState(false);
      const [showOpener, setShowOpener] = useState(true);
      return (
        <>
          {showOpener ? (
            <button
              onClick={() => {
                setOpen(true);
                setShowOpener(false);
              }}
            >
              Open it
            </button>
          ) : null}
          <Modal open={open} onClose={() => setOpen(false)} title="T">
            x
          </Modal>
        </>
      );
    }
    render(<Gone />);
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
