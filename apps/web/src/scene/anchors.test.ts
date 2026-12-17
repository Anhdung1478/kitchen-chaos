import { OrthographicCamera, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { AnchorRegistry, separateTags, type TagBox } from "./anchors";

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

  it("hides anchors behind the HUD bands of the normal layout (1280 × 720: top 152, bottom 24)", () => {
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

  it("uses the small layout's bands in a small window (640 × 360: top 94, bottom 12)", () => {
    const reg = new AnchorRegistry();
    const cases = [
      ["top", -4, "hidden"], // y = 84 px
      ["inSmallBand", -3.5, "visible"], // y = 96 px: hidden under the normal 152 px band
      ["bottom", 7.4, "hidden"], // y = 358 px > 348
      ["aboveBottom", 7, "visible"], // y = 348 px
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
      place: { clearance: 28, avoid: at(5, 0, 5), avoidSize: { w: 40, h: 80 } },
    });
    reg.project(topDown(), SIZE);
    expect(label.style.transform).toBe("translate3d(400px, 272px, 0px)");
  });

  it("drops a placed label below its point when the acting chef stands where it would be", () => {
    const reg = new AnchorRegistry();
    const label = sized();
    // the chef is drawn 10 px above the target on screen (0.25 units), so the prompt above hits it
    reg.register("prompt", label, at(0, 0, 0), {
      place: { clearance: 28, avoid: at(0, 0, -0.5), avoidSize: { w: 40, h: 80 } },
    });
    reg.project(topDown(), SIZE);
    expect(label.style.transform).toBe("translate3d(400px, 352px, 0px)");
  });
});
