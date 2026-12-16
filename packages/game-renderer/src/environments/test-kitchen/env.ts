import { Group, type Object3D } from "three";
import { apronGround } from "../apron-ground.js";
import { layoutFromAscii } from "../ascii-layout.js";
import { LEVEL_FIXTURES } from "../fixtures.js";
import { setModelMeta } from "../../meta.js";
import type { ModelContext } from "../../registry.js";

/** The test kitchen: the apron ground and nothing else. */
export function createTestEnv(ctx: ModelContext): Object3D {
  const fixture = LEVEL_FIXTURES["test-kitchen"];
  const layout =
    ctx.variant.layout ?? layoutFromAscii("test-kitchen", fixture.rows, fixture.crates);
  const root = new Group();
  root.name = ctx.key;
  root.add(apronGround(ctx.kit, layout));
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
