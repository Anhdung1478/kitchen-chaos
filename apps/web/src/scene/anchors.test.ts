import { OrthographicCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnchorRegistry, separateTags, type Placement, type TagBox } from "./anchors";

const SIZE = { width: 800, height: 600 };

/** A camera 10 above the origin, looking straight down, 20 × 15 world units in view. */
function topDown(): OrthographicCamera {
  const camera = new OrthographicCamera(-10, 10, 7.5, -7.5, 0.1, 100);
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  return camera;
}

const at =
  (x: number, y: number, z: number) =>
  (out: Vector3): boolean => {
    out.set(x, y, z);
    return true;
  };

describe("AnchorRegistry", () => {
  const els: HTMLElement[] = [];
  const el = (): HTMLElement => {
    const made = document.createElement("div");
    els.push(made);
    return made;
  };
  afterEach(() => {
    els.length = 0;
  });

  it("places an anchor at the camera's target point in the viewport centre", () => {
    const reg = new AnchorRegistry();
    const label = el();
    reg.register("a", label, at(0, 0, 0));
    reg.project(topDown(), SIZE);
    expect(label.style.transform).toBe("translate3d(400px, 300px, 0px)");
    expect(label.style.visibility).toBe("visible");
  });

  it("keeps its transform against the reduced-motion rule (an important inline declaration)", () => {
    const reg = new AnchorRegistry();
    const label = el();
    reg.register("a", label, at(0, 0, 0));
    reg.project(topDown(), SIZE);
    expect(label.style.getPropertyPriority("transform")).toBe("important");
  });

  it("maps world x to screen x and world z to screen y (40 px per unit here)", () => {
    const reg = new AnchorRegistry();
    const label = el();
    reg.register("a", label, at(2, 0, 1));
    reg.project(topDown(), SIZE);
    expect(label.style.transform).toBe("translate3d(480px, 340px, 0px)");
  });

  it("hides an anchor whose world() returns false", () => {
    const reg = new AnchorRegistry();
    const label = el();
    let shown = true;
    reg.register("a", label, (out) => {
      out.set(0, 0, 0);
      return shown;
    });
    const camera = topDown();
    reg.project(camera, SIZE);
    expect(label.style.visibility).toBe("visible");
    shown = false;
    reg.project(camera, SIZE);
    expect(label.style.visibility).toBe("hidden");
  });

  it("hides anchors off-screen", () => {
    const reg = new AnchorRegistry();
    const off = el();
    reg.register("off", off, at(11, 0, 0));
    reg.project(topDown(), SIZE);
    expect(off.style.visibility).toBe("hidden");
  });

  it("hides anchors behind the HUD bands of the normal layout (1280 × 720: top 140, bottom 24)", () => {
    const reg = new AnchorRegistry();
    const cases = [
      ["top", -5, "hidden"], // y = 120 px
      ["belowTop", -4, "visible"], // y = 168 px
      ["bottom", 7.3, "hidden"], // y = 710 px > 696
      ["aboveBottom", 7, "visible"], // y = 696 px
    ] as const;
    const made = cases.map(([id, z]) => {
      const label = el();
      reg.register(id, label, at(0, 0, z));
      return label;
    });
    reg.project(topDown(), { width: 1280, height: 720 });
    cases.forEach(([id, , want], i) => expect(made[i]?.style.visibility, id).toBe(want));
  });

  it("uses the small layout's bands in a small window (640 × 360: top 77, bottom 13)", () => {
    const reg = new AnchorRegistry();
    const cases = [
      ["top", -4.5, "hidden"], // y = 72 px
      ["inSmallBand", -4, "visible"], // y = 84 px: hidden under the 140 px band of 1280 × 720
      ["bottom", 7.4, "hidden"], // y = 358 px > 346.8
      ["aboveBottom", 6.9, "visible"], // y = 346 px
    ] as const;
    const made = cases.map(([id, z]) => {
      const label = el();
      reg.register(id, label, at(0, 0, z));
      return label;
    });
    reg.project(topDown(), { width: 640, height: 360 });
    cases.forEach(([id, , want], i) => expect(made[i]?.style.visibility, id).toBe(want));
  });

  it("stops writing to an element once unregistered, and a re-registered id replaces the old one", () => {
    const reg = new AnchorRegistry();
    const first = el();
    const second = el();
    const off = reg.register("a", first, at(0, 0, 0));
    reg.register("a", second, at(0, 0, 0));
    off(); // the first registration's cleanup must not drop the second
    reg.project(topDown(), SIZE);
    expect(first.style.transform).toBe("");
    expect(second.style.transform).toBe("translate3d(400px, 300px, 0px)");
    reg.clear();
    const third = el();
    reg.register("b", third, at(0, 0, 0));
    expect(reg.size).toBe(1);
  });

  it("does not rewrite an unchanged position", () => {
    const reg = new AnchorRegistry();
    const label = el();
    reg.register("a", label, at(0, 0, 0));
    const camera = topDown();
    reg.project(camera, SIZE);
    label.style.transform = "translate3d(1px, 1px, 0px)";
    reg.project(camera, SIZE);
    expect(label.style.transform).toBe("translate3d(1px, 1px, 0px)");
  });
});

describe("separateTags", () => {
  const tag = (order: number, x: number, y: number): TagBox => ({ order, x, y, w: 100, h: 24 });

  it("lifts the lower-slot tag by one tag height when two tags overlap", () => {
    const a = tag(0, 400, 300);
    const b = tag(1, 450, 310);
    separateTags([a, b]);
    expect(b.y).toBe(310);
    expect(a.y).toBe(310 - 24);
  });

  it("leaves tags apart from each other alone", () => {
    const a = tag(0, 400, 300);
    const b = tag(1, 520, 300); // 120 px apart, boxes 100 wide
    const c = tag(2, 400, 340); // below a, more than a tag height away
    separateTags([a, b, c]);
    expect([a.y, b.y, c.y]).toEqual([300, 300, 340]);
  });

  it("stacks three chefs on one spot, highest slot lowest, and checks again after a lift", () => {
    const a = tag(0, 400, 300);
    const b = tag(1, 400, 300);
    const c = tag(2, 400, 300);
    separateTags([a, b, c]);
    expect(c.y).toBe(300);
    expect(b.y).toBe(276);
    expect(a.y).toBe(252);
  });
});

describe("AnchorRegistry groups", () => {
  it("moves overlapping name tags of one group apart in the projection", () => {
    const reg = new AnchorRegistry();
    const sized = (): HTMLElement => {
      const made = document.createElement("div");
      Object.defineProperty(made, "offsetWidth", { value: 100 });
      Object.defineProperty(made, "offsetHeight", { value: 24 });
      return made;
    };
    const mine = sized();
    const theirs = sized();
    const other = sized();
    reg.register("name-0", mine, at(0, 0, 0), { group: "name", order: 0 });
    reg.register("name-1", theirs, at(0.5, 0, 0), { group: "name", order: 1 });
    reg.register("prompt", other, at(0, 0, 0)); // not in the group: not moved
    reg.project(topDown(), SIZE);
    expect(theirs.style.transform).toBe("translate3d(420px, 300px, 0px)");
    expect(mine.style.transform).toBe("translate3d(400px, 276px, 0px)");
    expect(other.style.transform).toBe("translate3d(400px, 300px, 0px)");
  });
});

describe("AnchorRegistry placement", () => {
  const sized = (): HTMLElement => {
    const made = document.createElement("div");
    const box = document.createElement("span");
    Object.defineProperty(box, "offsetWidth", { value: 100 });
    Object.defineProperty(box, "offsetHeight", { value: 24 });
    made.appendChild(box);
    return made;
  };

  it("lifts a placed label clear of its point (the ring) and keeps it there when nothing is in the way", () => {
    const reg = new AnchorRegistry();
    const label = sized();
    reg.register("prompt", label, at(0, 0, 0), {
      place: { at: "around", clearance: 28, avoid: at(5, 0, 5), avoidSize: { w: 40, h: 80 } },
    });
    reg.project(topDown(), SIZE);
    expect(label.style.transform).toBe("translate3d(400px, 272px, 0px)");
  });

  it("drops a placed label below its point when the acting chef stands where it would be", () => {
    const reg = new AnchorRegistry();
    const label = sized();
    // the chef is drawn 10 px above the target on screen (0.25 units), so the prompt above hits it
    reg.register("prompt", label, at(0, 0, 0), {
      place: { at: "around", clearance: 28, avoid: at(0, 0, -0.5), avoidSize: { w: 40, h: 80 } },
    });
    reg.project(topDown(), SIZE);
    expect(label.style.transform).toBe("translate3d(400px, 352px, 0px)");
  });

  it("says on which side of a placed label its point is, for the label's pointer", () => {
    const placed = (x: number, chefZ: number) => {
      const reg = new AnchorRegistry();
      const onPlaced = vi.fn();
      const avoidSize = { w: 40, h: 80 };
      reg.register("prompt", sized(), at(x, 0, 0), {
        place: { at: "around", clearance: 28, avoid: at(x, 0, chefZ), avoidSize, onPlaced },
      });
      reg.project(topDown(), SIZE);
      return onPlaced.mock.calls;
    };
    expect(placed(0, 5)).toEqual([[0, "below"]]); // the prompt hangs over its target
    expect(placed(0, -0.5)).toEqual([[0, "above"]]); // the chef is there: the prompt goes under it
    // At the window's edge the label is pushed in and its point is left of its middle.
    const [dx] = placed(-9.9, 5)[0] as [number];
    expect(dx).toBeLessThan(0);
  });

  it("gives the pointer no side once the label has gone past other food", () => {
    // Tiles of 40 pixels, the target at (400, 300) with food of its own and beside it.
    const placed = (chefZ: number, ...foods: [x: number, z: number][]) => {
      const reg = new AnchorRegistry();
      const onPlaced = vi.fn();
      const el = sized();
      const avoidSize = { w: 40, h: 80 };
      reg.setObstacles((add) => {
        for (const [x, z] of foods) add(x, 0, z, 0.68, 0.62, 6);
      });
      reg.register("prompt", el, at(0, 0, 0), {
        place: {
          at: "around",
          clearance: 24,
          avoidFood: true,
          avoid: at(0, 0, chefZ),
          avoidSize,
          onPlaced,
        },
      });
      reg.project(topDown(), SIZE);
      const y = Number(/, (-?[\d.]+)px, 0px/.exec(el.style.transform)?.[1]);
      return { side: onPlaced.mock.calls[0]?.[1] as unknown, y };
    };
    const row: [number, number][] = [
      [0, 0],
      [1, 0],
    ];
    const plain = placed(5, ...row);
    expect(plain.side).toBe("below");
    // The row behind has food and the chef stands in front: the prompt goes over that row.
    const over = placed(1, ...row, [0, -1]);
    expect(over.y).toBeLessThan(plain.y);
    expect(over.side).toBeNull();
    // The same with the food of that row beside the target's column, under the prompt's end.
    expect(placed(1, ...row, [0.7, -1]).side).toBeNull();
    // Food in front as well, and the chef behind: the prompt goes under it.
    const under = placed(-1, ...row, [0, 1], [0, -1]);
    expect(under.y).toBeGreaterThan(plain.y);
    expect(under.side).toBeNull();
    // Food behind and nobody in front: right under its target, which it points at.
    expect(placed(5, ...row, [0, -1]).side).toBe("above");
  });
});

/** An element whose box (a span inside, like the real labels) counts every size read. */
function counted(w: number, h: number): { el: HTMLElement; box: HTMLElement; reads: () => number } {
  const el = document.createElement("div");
  const box = document.createElement("span");
  let n = 0;
  Object.defineProperty(box, "offsetWidth", {
    get: () => {
      n += 1;
      return w;
    },
  });
  Object.defineProperty(box, "offsetHeight", {
    get: () => {
      n += 1;
      return h;
    },
  });
  el.appendChild(box);
  return { el, box, reads: () => n };
}

describe("AnchorRegistry measuring", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a label's size once, not every frame (a steady frame does no layout read)", () => {
    const reg = new AnchorRegistry();
    const tag = counted(100, 24);
    const prompt = counted(120, 28);
    reg.register("name-0", tag.el, at(0, 0, 0), { group: "nametag", order: 0 });
    reg.register("prompt", prompt.el, at(0, 0, 0), {
      place: { at: "around", clearance: 28, avoid: () => false, avoidSize: { w: 40, h: 80 } },
    });
    const camera = topDown();
    reg.project(camera, SIZE);
    const after = [tag.reads(), prompt.reads()];
    expect(after[0]).toBeGreaterThan(0);
    expect(after[1]).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) reg.project(camera, SIZE);
    expect([tag.reads(), prompt.reads()]).toEqual(after);
  });

  /** Stubs ResizeObserver and records what the registry asks of it. */
  function stubObserver() {
    const log = { observed: [] as Element[], unobserved: [] as Element[], disconnects: 0 };
    let callback: ResizeObserverCallback = () => undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          callback = cb;
        }
        observe(target: Element) {
          log.observed.push(target);
        }
        unobserve(target: Element) {
          log.unobserved.push(target);
        }
        disconnect() {
          log.disconnects += 1;
        }
      },
    );
    const resize = (target: Element, inlineSize: number, blockSize: number) =>
      callback([{ target, borderBoxSize: [{ inlineSize, blockSize }] }] as never, {} as never);
    return { log, resize };
  }
  const placed: Placement = {
    at: "around",
    clearance: 28,
    avoid: () => false,
    avoidSize: { w: 40, h: 80 },
  };

  it("follows a size change reported by the ResizeObserver, without reading the layout", () => {
    const { log, resize } = stubObserver();
    const reg = new AnchorRegistry();
    const label = counted(100, 24);
    // 20 px from the left edge: the box is held inside the window, so its width decides x
    reg.register("prompt", label.el, at(-9.5, 0, 0), { place: placed });
    const camera = topDown();
    reg.project(camera, SIZE);
    expect(log.observed).toEqual([label.box]);
    expect(label.el.style.transform).toBe("translate3d(54px, 272px, 0px)");
    const reads = label.reads();
    resize(label.box, 200, 24);
    reg.project(camera, SIZE);
    expect(label.el.style.transform).toBe("translate3d(104px, 272px, 0px)");
    expect(label.reads()).toBe(reads);
  });

  it("unobserves a label's box when it unregisters, and disconnects on clear()", () => {
    const { log } = stubObserver();
    const reg = new AnchorRegistry();
    const label = counted(100, 24);
    const off = reg.register("prompt", label.el, at(0, 0, 0), { place: placed });
    reg.project(topDown(), SIZE);
    off();
    expect(log.unobserved).toEqual([label.box]);
    reg.clear();
    expect(log.disconnects).toBe(1);
  });

  it("measures again when the label's first child is replaced", () => {
    const { log } = stubObserver();
    const reg = new AnchorRegistry();
    const label = counted(100, 24);
    reg.register("prompt", label.el, at(-9.5, 0, 0), { place: placed });
    const camera = topDown();
    reg.project(camera, SIZE);
    expect(label.el.style.transform).toBe("translate3d(54px, 272px, 0px)");
    const next = counted(200, 24);
    label.el.replaceChildren(next.box);
    reg.project(camera, SIZE);
    expect(next.reads()).toBeGreaterThan(0);
    expect(log.unobserved).toEqual([label.box]);
    expect(log.observed).toEqual([label.box, next.box]);
    expect(label.el.style.transform).toBe("translate3d(104px, 272px, 0px)");
  });
});

describe("AnchorRegistry prompt and name tags", () => {
  const sizedAt = (w: number, h: number): HTMLElement => counted(w, h).el;
  const clearOfTags: Placement = {
    at: "around",
    clearance: 28,
    avoid: () => false,
    avoidSize: { w: 40, h: 80 },
  };

  it("drops the prompt below its point when a name tag (any chef's) sits where it would be", () => {
    const reg = new AnchorRegistry();
    const tag = sizedAt(100, 24);
    const prompt = sizedAt(100, 24);
    // the tag's bottom is at y 272 (0.7 units above the centre), where the prompt would go
    reg.register("name-1", tag, at(0, 0, -0.7), { group: "nametag", order: 1 });
    reg.register("prompt", prompt, at(0, 0, 0), {
      place: { ...clearOfTags, avoidGroups: ["nametag"] },
    });
    reg.project(topDown(), SIZE);
    expect(tag.style.transform).toBe("translate3d(400px, 272px, 0px)");
    expect(prompt.style.transform).toBe("translate3d(400px, 352px, 0px)");
  });

  it("with two chefs side by side, clears both tags and keeps the tags where they are", () => {
    const reg = new AnchorRegistry();
    const mine = sizedAt(100, 24);
    const theirs = sizedAt(100, 24);
    const prompt = sizedAt(100, 24);
    reg.register("name-0", mine, at(-1.5, 0, -0.7), { group: "nametag", order: 0 });
    reg.register("name-1", theirs, at(1.5, 0, -0.7), { group: "nametag", order: 1 });
    reg.register("prompt", prompt, at(0, 0, 0), {
      place: { ...clearOfTags, avoidGroups: ["nametag"] },
    });
    reg.project(topDown(), SIZE);
    // tags 100 wide at x 340 and 460 (120 apart, so not lifted): the prompt (x 350-450) overlaps both
    expect(mine.style.transform).toBe("translate3d(340px, 272px, 0px)");
    expect(theirs.style.transform).toBe("translate3d(460px, 272px, 0px)");
    expect(prompt.style.transform).toBe("translate3d(400px, 352px, 0px)");
  });

  it("goes over the upper tag when tags block both above and below", () => {
    const reg = new AnchorRegistry();
    const above = sizedAt(100, 24);
    const below = sizedAt(100, 24);
    const prompt = sizedAt(100, 24);
    reg.register("name-0", above, at(0, 0, -0.7), { group: "nametag", order: 0 });
    reg.register("name-1", below, at(0, 0, 1.6), { group: "nametag", order: 1 }); // bottom y 364
    reg.register("prompt", prompt, at(0, 0, 0), {
      place: { ...clearOfTags, avoidGroups: ["nametag"] },
    });
    reg.project(topDown(), SIZE);
    expect(prompt.style.transform).toBe("translate3d(400px, 244px, 0px)");
  });

  it("moves a centred label of a group clear of a tag, and the prompt clear of both", () => {
    const reg = new AnchorRegistry();
    const tag = sizedAt(100, 24);
    const prompt = sizedAt(100, 24);
    const ring = document.createElement("div");
    // registered before the ring, as in the HUD: the ring is still placed first
    reg.register("prompt", prompt, at(0, 0, 0), {
      place: { ...clearOfTags, avoidGroups: ["nametag", "held-ring"] },
    });
    reg.register("name-0", tag, at(0, 0, -0.7), { group: "nametag", order: 0 }); // y 248-272
    reg.register("held-ring-0", ring, at(0, 0, -1), {
      group: "held-ring",
      place: { at: "centred", size: { w: 32, h: 32 }, avoidGroups: ["nametag", "held-ring"] },
    });
    reg.project(topDown(), SIZE);
    // centred on y 260, inside the tag: the way up is as short as the way down
    expect(ring.style.transform).toBe("translate3d(400px, 228px, 0px)");
    expect(prompt.style.transform).toBe("translate3d(400px, 352px, 0px)");
  });

  it("ignores the tags when the placement names no group", () => {
    const reg = new AnchorRegistry();
    const tag = sizedAt(100, 24);
    const prompt = sizedAt(100, 24);
    reg.register("name-1", tag, at(0, 0, -0.7), { group: "nametag", order: 1 });
    reg.register("prompt", prompt, at(0, 0, 0), { place: clearOfTags });
    reg.project(topDown(), SIZE);
    expect(prompt.style.transform).toBe("translate3d(400px, 272px, 0px)");
  });
});
