import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "../state/toasts";
import { ToastHost } from "./Toast";

beforeEach(() => {
  vi.useFakeTimers();
  useToasts.setState({ items: [] });
});
afterEach(() => vi.useRealTimers());

describe("ToastHost", () => {
  it("shows at most 3 toasts, dropping the oldest", () => {
    render(<ToastHost />);
    act(() => {
      for (const n of [1, 2, 3, 4]) useToasts.getState().push("info", `Toast ${n}`);
    });
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.queryByText("Toast 1")).not.toBeInTheDocument();
    expect(screen.getByText("Toast 4")).toBeInTheDocument();
  });

  it("dismisses info after 4 s and errors after 6 s", () => {
    render(<ToastHost />);
    act(() => {
      useToasts.getState().push("info", "Info one");
      useToasts.getState().push("error", "Error one");
    });
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.queryByText("Info one")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Error one");
    act(() => void vi.advanceTimersByTime(1100));
    expect(screen.queryByText("Error one")).not.toBeInTheDocument();
  });

  it("is a polite live region and the close button dismisses", async () => {
    vi.useRealTimers();
    render(<ToastHost />);
    expect(screen.getByTestId("toast-host")).toHaveAttribute("aria-live", "polite");
    act(() => void useToasts.getState().push("success", "Saved"));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("clears timers on unmount", () => {
    const { unmount } = render(<ToastHost />);
    act(() => void useToasts.getState().push("info", "Bye"));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
