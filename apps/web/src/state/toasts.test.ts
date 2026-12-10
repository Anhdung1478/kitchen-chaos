import { beforeEach, describe, expect, it } from "vitest";
import { useToasts } from "./toasts";

beforeEach(() => useToasts.setState({ items: [] }));

describe("useToasts", () => {
  it("returns increasing ids and keeps the 3 newest", () => {
    const ids = [1, 2, 3, 4].map((n) => useToasts.getState().push("info", `t${n}`));
    expect(new Set(ids).size).toBe(4);
    expect(useToasts.getState().items.map((i) => i.text)).toEqual(["t2", "t3", "t4"]);
  });

  it("dismisses by id", () => {
    const id = useToasts.getState().push("error", "x");
    useToasts.getState().dismiss(id);
    expect(useToasts.getState().items).toEqual([]);
  });
});
