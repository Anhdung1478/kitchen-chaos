import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeImage } from "../test/pictures";

// Which sheets have loaded is kept for the whole page, so each test gets its own copy of the module.
async function setup() {
  vi.resetModules();
  FakeImage.made = [];
  const pictures = await import("./pictures");
  pictures.loadPictures();
  function Probe({ model }: { model: string }) {
    const picture = pictures.usePicture(model);
    return <p>{picture === null ? "none" : `${picture.column},${picture.row}`}</p>;
  }
  const text = () => screen.getByRole("paragraph").textContent;
  const [food, chefs] = [/food\.webp/, /chefs\.webp/].map((name) =>
    FakeImage.made.find((i) => name.test(i.src)),
  );
  if (food === undefined || chefs === undefined) throw new Error("a sheet was not asked for");
  return { ...pictures, Probe, text, food, chefs };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Image", FakeImage);
});
afterEach(() => vi.useRealTimers());

describe("pictures", () => {
  it("fetches each sheet once, when the app starts, and none when a picture is shown", async () => {
    const { Probe } = await setup();
    render(<Probe model="dish:banh-mi" />);
    render(<Probe model="chef:tomato" />);
    expect(FakeImage.made).toHaveLength(2);
  });

  it("shows a picture once its own sheet has loaded, also where it was mounted before", async () => {
    const { Probe, text, food, chefs } = await setup();
    render(<Probe model="chef:tomato" />);
    act(() => food.onload?.());
    expect(text()).toBe("none");
    act(() => chefs.onload?.());
    expect(text()).toBe("0,0");
  });

  it("gives every picture a place of its own", async () => {
    const { pictureOf } = await setup();
    const { default: sheets } = await import("../assets/pictures/sheets.json");
    const places = sheets.flatMap((s) =>
      s.keys.map((key) => {
        const p = pictureOf(key);
        expect(p !== null && p.column < p.columns && p.row < p.rows, key).toBe(true);
        return `${p?.url} ${p?.column} ${p?.row}`;
      }),
    );
    expect(new Set(places).size).toBe(places.length);
  });

  it("has nothing for a model it does not know", async () => {
    const { Probe, text, food, chefs } = await setup();
    render(<Probe model="dish:nope" />);
    act(() => [food, chefs].forEach((i) => i.onload?.()));
    expect(text()).toBe("none");
  });

  it("keeps the fallback when a sheet fails, fetches it again later, and stops after a few times", async () => {
    const { Probe, text, food, MAX_RETRIES, RETRY_AFTER_MS } = await setup();
    render(<Probe model="dish:banh-mi" />);
    act(() => food.onerror?.());
    vi.advanceTimersByTime(RETRY_AFTER_MS - 1);
    expect(FakeImage.made).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeImage.made).toHaveLength(3);
    expect(text()).toBe("none");
    for (let i = 0; i < MAX_RETRIES + 3; i += 1) {
      FakeImage.made.at(-1)?.onerror?.();
      vi.advanceTimersByTime(RETRY_AFTER_MS);
    }
    expect(FakeImage.made).toHaveLength(2 + MAX_RETRIES);
    act(() => FakeImage.made.at(-1)?.onload?.());
    expect(text()).not.toBe("none");
  });
});
