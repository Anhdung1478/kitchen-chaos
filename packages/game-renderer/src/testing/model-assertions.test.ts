import { hostConsole } from "../host-console";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { describe, expect, it } from "vitest";
import {
  burntModel,
  ingredientModel,
  pieces,
  registerIngredient,
  type LookBuild,
} from "../ingredients/common";
import type { PartSpec } from "../geometry";
import { createBlockout } from "../blockout";
import { createRendererKit, type RendererKit } from "../kit";
import { createModelRegistry } from "../registry";
import { getModelMeta, setModelMeta, markDynamic, type ModelMeta } from "../meta";
import { createSmokeWisp } from "../props/smoke-wisp";
import {
  captureConsole,
  expectDeterministic,
  expectDistinctLooks,
  expectModelMeta,
  expectSameModel,
  expectFitsFootprint,
  expectIngredientFamily,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "./model-assertions";

function box(kit: ReturnType<typeof createRendererKit>, w: number, y = 0): Mesh {
  const geometry = kit.geometries.get(`test:box:${w}`, () => new BoxGeometry(w, 0.2, w));
  const mesh = new Mesh(geometry, kit.materials.matte);
  mesh.position.y = y + 0.1;
  return mesh;
}

describe("measure", () => {
  const kit = createRendererKit();
  it("reports size, triangles and draw calls, skipping invisible and dynamic parts in the signature", () => {
    const root = new Group();
    const a = box(kit, 0.4);
    const hidden = box(kit, 0.5);
    hidden.visible = false;
    const dyn = box(kit, 0.6);
    markDynamic(dyn);
    root.add(a, hidden, dyn);
    const m = measure(root);
    expect(m.drawCalls).toBe(2);
    expect(m.triangles).toBe(24);
    expect(m.signature).toBe(`${a.geometry.uuid}/${kit.materials.matte.uuid}`);
    expect(m.size.x).toBeCloseTo(0.6, 5);
    expect(m.materials.has(kit.materials.matte)).toBe(true);
  });

  it("ignores the smoke wisp in the box", () => {
    const burnt = kit.registry.createSync("ingredient:bread:burnt");
    expect(measure(burnt).box.max.y).toBeLessThan(0.4);
  });
});

describe("assertions", () => {
  const kit = createRendererKit();
  it("expectFitsFootprint fails for a box that is too wide, with the box in the message", () => {
    const wide = box(kit, 1.2);
    expect(() => expectFitsFootprint(wide, 0.5, 0.5, 1)).toThrow(/box/i);
    expect(() => expectFitsFootprint(box(kit, 0.9), 0.5, 0.5, 1)).not.toThrow();
  });

  it("expectOnGround checks the lowest point", () => {
    expect(() => expectOnGround(box(kit, 0.4))).not.toThrow();
    expect(() => expectOnGround(box(kit, 0.4, 0.1))).toThrow();
  });

  it("expectWithinBudget handles a null triangle budget", () => {
    const g = new Group();
    g.add(box(kit, 0.4));
    expect(() => expectWithinBudget(g, "effects")).not.toThrow();
    expect(() => expectWithinBudget(g, "ingredient")).not.toThrow();
    const many = new Group();
    for (let i = 0; i < 3; i += 1) many.add(box(kit, 0.4));
    expect(() => expectWithinBudget(many, "ingredient")).toThrow();
  });

  it("expectNoNewResources passes for a template and fails for a factory that allocates", () => {
    const k = createRendererKit();
    expect(() => expectNoNewResources(k, "station:sink")).not.toThrow();
    let n = 0;
    k.registry.register(
      "station:trash",
      (ctx) => {
        n += 1;
        return new Mesh(
          ctx.kit.geometries.get(`leak:${n}`, () => new BoxGeometry(1, 1, 1)),
          ctx.kit.materials.matte,
        );
      },
      { replace: true, mode: "fresh" },
    );
    expect(() => expectNoNewResources(k, "station:trash")).toThrow();
    k.dispose();
  });

  it("expectDistinctLooks fails for two clones of one template and honours exempt pairs", () => {
    const template = box(kit, 0.4);
    const looks: Record<string, Object3D> = { a: template.clone(), b: template.clone() };
    expect(() => expectDistinctLooks(looks)).toThrow();
    expect(() => expectDistinctLooks(looks, [["b", "a"]])).not.toThrow();
    expect(() => expectDistinctLooks({ a: box(kit, 0.4), b: box(kit, 0.3) })).not.toThrow();
  });

  it("expectIngredientFamily fails on blockouts that cannot pass (not distinct or no wisp)", () => {
    const built = createRendererKit();
    // Blockouts only: a registry without the built-in families, whichever of them have landed.
    const k: RendererKit = {
      ...built,
      registry: createModelRegistry(() => k, { blockout: createBlockout }),
    };
    expect(() => expectIngredientFamily(k, "cucumber")).toThrow();
    built.dispose();
  });

  it("captureConsole collects and restores", () => {
    const original = hostConsole.warn;
    const spy = captureConsole();
    hostConsole.warn("x");
    hostConsole.log("y");
    spy.restore();
    expect(spy.warnings).toContain("x");
    expect(hostConsole.warn).toBe(original);
  });

  it("setModelMeta stores plain JSON", () => {
    const g = new Group();
    setModelMeta(g, {
      key: "station:sink",
      family: "station",
      blockout: false,
      anchors: {},
      footprint: [0.5, 0.5],
    });
    expect(JSON.parse(JSON.stringify(g.userData))).toEqual(g.userData);
  });
});

describe("strict helpers", () => {
  it("fail on an empty model unless emptiness is allowed", () => {
    const empty = new Group();
    expect(() => expectFitsFootprint(empty, 1, 1, 1)).toThrow(/empty bounding box/);
    expect(() => expectOnGround(empty)).toThrow(/empty bounding box/);
    expect(() => expectFitsFootprint(empty, 1, 1, 1, { allowEmpty: true })).not.toThrow();
    expect(() => expectOnGround(empty, 0.005, { allowEmpty: true })).not.toThrow();
  });

  it("count one draw call per material group", () => {
    const kit = createRendererKit();
    const geometry = new BoxGeometry(0.2, 0.2, 0.2);
    geometry.clearGroups();
    geometry.addGroup(0, 12, 0);
    geometry.addGroup(12, 12, 1);
    geometry.addGroup(24, 12, 1);
    const mesh = new Mesh(geometry, [kit.materials.matte, kit.materials.glossy]);
    expect(measure(mesh).drawCalls).toBe(3);
    kit.dispose();
  });
});

describe("expectModelMeta", () => {
  const kit = createRendererKit();
  const station = (patch: Partial<ModelMeta> = {}, width = 1): Mesh => {
    const mesh = box(kit, width);
    mesh.position.y = 0.1;
    setModelMeta(mesh, {
      key: "station:sink",
      family: "station",
      blockout: false,
      anchors: { top: [0, 0.2, 0], ring: [0, 1, 0] },
      footprint: [0.5, 0.5],
      ...patch,
    });
    return mesh;
  };
  const expected = { key: "station:sink", family: "station" } as const;

  it("accepts a well-described model", () => {
    expect(() => expectModelMeta(station(), expected)).not.toThrow();
  });

  it("names each problem", () => {
    expect(() => expectModelMeta(box(kit, 0.4), expected)).toThrow(/no model meta/);
    expect(() => expectModelMeta(station(), { ...expected, key: "station:trash" })).toThrow(
      /meta\.key/,
    );
    expect(() => expectModelMeta(station(), { ...expected, family: "tile" })).toThrow(
      /meta\.family/,
    );
    expect(() => expectModelMeta(station({ blockout: true }), expected)).toThrow(/blockout/);
    expect(() => expectModelMeta(station({}, 1.4), expected)).toThrow(
      /bigger than its declared footprint/,
    );
    expect(() => expectModelMeta(station({ anchors: { ring: [0, 1, 0] } }), expected)).toThrow(
      /missing anchors\.top/,
    );
    expect(() => expectModelMeta(station({ anchors: { top: [0, 0.2, 0] } }), expected)).toThrow(
      /missing anchors\.ring/,
    );
    expect(() =>
      expectModelMeta(station({ anchors: { top: [0, 5, 0], ring: [0, 1, 0] } }), expected),
    ).toThrow(/anchor top/);
    expect(() =>
      expectModelMeta(station({ anchors: { top: [0, 0.2, 0], ring: [3, 1, 0] } }), expected),
    ).toThrow(/anchor ring/);
    expect(() =>
      expectModelMeta(
        station({ anchors: { top: [Number.NaN, 0.2, 0], ring: [0, 1, 0] } }),
        expected,
      ),
    ).toThrow(/not finite/);
  });

  it("rejects a tiny model that declares a large footprint, unless slack is given", () => {
    const tiny = station({}, 0.4);
    expect(() => expectModelMeta(tiny, expected)).toThrow(
      /declared footprint is larger than the model/,
    );
    expect(() => expectModelMeta(tiny, { ...expected, footprintSlack: 0.4 })).not.toThrow();
  });

  it("checks anchors against the measured box, not the declared footprint", () => {
    const tiny = station({ anchors: { top: [0.4, 0.2, 0], ring: [0, 1, 0] } }, 0.4);
    expect(() => expectModelMeta(tiny, { ...expected, footprintSlack: 0.4 })).toThrow(/anchor top/);
  });

  it("requires contents on cookware and containers", () => {
    const pot = station({ key: "cookware:pot", family: "cookware", anchors: {} });
    expect(() => expectModelMeta(pot, { key: "cookware:pot", family: "cookware" })).toThrow(
      /missing anchors\.contents/,
    );
  });

  it("still checks key, family and anchors on an allowed-empty model, and rejects the unparsable-key placeholder", () => {
    const k = createRendererKit();
    const spy = captureConsole();
    try {
      const placeholder = k.registry.createSync("what:ever");
      expect(() =>
        expectModelMeta(placeholder, { key: "what:ever", family: "env", allowEmpty: true }),
      ).toThrow(/blockout/);
    } finally {
      spy.restore();
      k.dispose();
    }
    const empty = new Group();
    setModelMeta(empty, {
      key: "env:test-kitchen",
      family: "env",
      blockout: false,
      anchors: { fx: [Number.POSITIVE_INFINITY, 0, 0] },
      footprint: [0, 0],
    });
    expect(() =>
      expectModelMeta(empty, { key: "env:test-kitchen", family: "env", allowEmpty: true }),
    ).toThrow(/not finite/);
    expect(() => expectModelMeta(empty, { key: "env:test-kitchen", family: "env" })).toThrow();
    expect(() =>
      expectModelMeta(empty, { key: "env:other", family: "env", allowEmpty: true }),
    ).toThrow(/meta\.key/);
    k.dispose();
  });
});

describe("expectSameModel", () => {
  const kit = createRendererKit();
  type Tweak = (root: Group, mesh: Mesh, instanced: InstancedMesh) => void;
  function make(tweak?: Tweak): Group {
    const root = new Group();
    const mesh = new Mesh(
      kit.geometries.get("same:a", () => new BoxGeometry(1, 1, 1)).clone(),
      kit.materials.matte.clone(),
    );
    mesh.name = "body";
    const instanced = new InstancedMesh(mesh.geometry, mesh.material, 2);
    instanced.setMatrixAt(1, new Matrix4().makeTranslation(1, 0, 0));
    root.add(mesh, instanced);
    setModelMeta(root, {
      key: "station:sink",
      family: "station",
      blockout: false,
      anchors: {},
      footprint: [0.5, 0.5],
    });
    tweak?.(root, mesh, instanced);
    return root;
  }

  it("passes for identical models", () => {
    expect(() => expectSameModel(make(), make())).not.toThrow();
  });

  const cases: [string, Tweak, RegExp][] = [
    [
      "a vertex",
      (_r, m) => {
        m.geometry.getAttribute("position").setX(3, 9);
      },
      /attribute "position" differs at element/,
    ],
    [
      "the index",
      (_r, m) => {
        m.geometry.setIndex([0, 1, 2]);
      },
      /geometry index differs/,
    ],
    [
      "a child's position",
      (_r, m) => {
        m.position.x = 0.5;
      },
      /position differs/,
    ],
    [
      "a material colour",
      (_r, m) => {
        (m.material as MeshStandardMaterial).color.setHex(0x123456);
      },
      /material 0 look differs/,
    ],
    [
      "visibility",
      (_r, m) => {
        m.visible = false;
      },
      /visibility differs/,
    ],
    [
      "a metadata field",
      (r) => {
        r.userData["kc"].footprint = [0.4, 0.4];
      },
      /metadata \(userData\) differs/,
    ],
    [
      "an instance matrix",
      (_r, _m, i) => {
        i.setMatrixAt(1, new Matrix4().makeTranslation(2, 0, 0));
      },
      /instance matrices differ/,
    ],
    [
      "a node count",
      (r) => {
        r.add(new Group());
      },
      /node count differs/,
    ],
  ];
  for (const [name, tweak, message] of cases) {
    it(`names a difference in ${name}`, () => {
      expect(() => expectSameModel(make(), make(tweak))).toThrow(message);
    });
  }
});

describe("expectDeterministic", () => {
  it("passes for built-in keys, themed or not", () => {
    expect(() => expectDeterministic("station:stove")).not.toThrow();
    expect(() => expectDeterministic("station:stove", { theme: "night-market" })).not.toThrow();
  });
});

describe("expectIngredientFamily on a synthetic ingredient", () => {
  interface Flaws {
    chopPieces?: number;
    cookedLike?: boolean;
    cookedMaterial?: "matte" | "glossy";
    bigRaw?: boolean;
    burntBright?: boolean;
    noWisp?: boolean;
    lifted?: boolean;
    emptyRaw?: boolean;
  }
  const ID = "carrot";

  function family(flaws: Flaws = {}): RendererKit {
    const kit = createRendererKit();
    const raw = (): LookBuild => ({
      parts: [
        {
          shape: flaws.bigRaw
            ? { kind: "sphere", radius: 0.15, widthSegments: 40, heightSegments: 40 }
            : { kind: "roundedBox", size: [0.3, 0.2, 0.3], radius: 0.02 },
          color: 0xe9b872,
          position: [0, 0.1, 0],
        },
      ],
      material: "matte",
      layer: "base",
      pieces: 1,
    });
    const chopped = (): LookBuild => ({
      parts: pieces("fan4", () => [
        { shape: { kind: "roundedBox", size: [0.08, 0.04, 0.08], radius: 0.01 }, color: 0xe9b872 },
      ]),
      material: "matte",
      layer: "base",
      pieces: flaws.chopPieces ?? 4,
    });
    const cooked = (): LookBuild => ({
      parts: flaws.cookedLike
        ? chopped().parts
        : [
            {
              shape: { kind: "roundedBox", size: [0.3, 0.2, 0.3], radius: 0.02 },
              color: 0x6b3a14,
              position: [0, 0.1, 0],
            },
          ],
      material: flaws.cookedMaterial ?? "glossy",
      layer: "base",
      pieces: 1,
    });
    const burntSource = (): LookBuild =>
      flaws.burntBright ? raw() : { ...raw(), parts: raw().parts };
    registerIngredient(kit.registry, ID, {
      raw: (ctx) => {
        if (flaws.emptyRaw) return new Group();
        const model = ingredientModel(ctx, ID, "raw", raw);
        if (flaws.lifted) model.position.y = 0.1;
        return model;
      },
      chopped: (ctx) => ingredientModel(ctx, ID, "chopped", chopped),
      cooked: (ctx) => ingredientModel(ctx, ID, "cooked", cooked),
      burnt: (ctx) => {
        if (flaws.burntBright) {
          const bright = ingredientModel(ctx, ID, "burnt", () => ({
            ...raw(),
            parts: [{ ...(raw().parts[0] as PartSpec), color: 0xffffff }],
          }));
          const group = new Group();
          group.add(bright, createSmokeWisp(ctx.kit.materials, ctx.kit.geometries));
          setModelMeta(group, getModelMeta(bright) as ModelMeta);
          return group;
        }
        const model = burntModel(ctx, ID, burntSource);
        if (flaws.noWisp) model.remove(model.getObjectByName("smoke-wisp") as Object3D);
        return model;
      },
    });
    return kit;
  }

  it("passes for a good family", () => {
    const kit = family();
    expect(() => expectIngredientFamily(kit, ID)).not.toThrow();
    kit.dispose();
  });

  const cases: [string, Flaws, RegExp][] = [
    ["chopped without pieces", { chopPieces: 1 }, /chopped pieces/],
    ["cooked like its source", { cookedLike: true }, /too like its source/],
    ["cooked without a glossy material", { cookedMaterial: "matte" }, /glossy or liquid/],
    ["burnt too bright", { burntBright: true }, /burnt luminance/],
    ["burnt without a wisp", { noWisp: true }, /smoke wisp/],
    ["over budget", { bigRaw: true }, /ingredient triangles/],
    ["off the ground", { lifted: true }, /not on the ground/],
    ["empty", { emptyRaw: true }, /empty bounding box/],
  ];
  for (const [name, flaws, message] of cases) {
    it(`fails for ${name}`, () => {
      const kit = family(flaws);
      expect(() => expectIngredientFamily(kit, ID)).toThrow(message);
      kit.dispose();
    });
  }
});
