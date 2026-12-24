import { createPrng } from "@kc/game-renderer";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RingGeometry,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type PerspectiveCamera,
  type Vector3,
  type Vector3Tuple,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TITLE } from "./title-settings";

/** Colours of every corner of a shape, by where it lies; with `alpha`, how much of it covers what is behind. */
function paint(
  geometry: BufferGeometry,
  colourAt: (x: number, y: number, z: number) => { colour: Color; alpha?: number },
): BufferGeometry {
  const at = geometry.getAttribute("position");
  const colours = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i += 1) {
    const { colour, alpha = 1 } = colourAt(at.getX(i), at.getY(i), at.getZ(i));
    colours.set([colour.r, colour.g, colour.b, alpha], i * 4);
  }
  geometry.setAttribute("color", new BufferAttribute(colours, 4));
  geometry.deleteAttribute("uv");
  return geometry;
}

const plain = (geometry: BufferGeometry, hex: string, alpha = 1): BufferGeometry => {
  const colour = new Color(hex);
  return paint(geometry, () => ({ colour, alpha }));
};

/** One mesh of many painted shapes. */
function together(shapes: BufferGeometry[], material: MeshBasicMaterial | MeshStandardMaterial) {
  const merged = mergeGeometries(shapes.map((s) => (s.index === null ? s : s.toNonIndexed())));
  for (const shape of shapes) shape.dispose();
  if (merged === null) throw new Error("the shapes of the title picture do not fit together");
  return new Mesh(merged, material);
}

/** Between two colours, by steps the eye finds even. */
const blend = (from: Color, to: Color, share: number): Color => {
  const [a, b] = [from, to].map((c) => c.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace));
  const t = Math.min(Math.max(share, 0), 1);
  const mix = (x = 0, y = 0): number => x + (y - x) * t;
  return new Color().setRGB(mix(a?.r, b?.r), mix(a?.g, b?.g), mix(a?.b, b?.b), SRGBColorSpace);
};

const smooth = (t: number): number => {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
};

const flat = (transparent = false): MeshBasicMaterial =>
  new MeshBasicMaterial({
    vertexColors: true,
    fog: false,
    toneMapped: false,
    transparent,
    depthWrite: !transparent,
  });

/** A star with four points. */
function sparkle(radius: number): BufferGeometry {
  const shape = new Shape();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? radius : radius * 0.16;
    const angle = (i / 8) * 2 * Math.PI + Math.PI / 2;
    const [x, y] = [Math.cos(angle) * r, Math.sin(angle) * r];
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return new ShapeGeometry(shape);
}

/** A disc that is whole in the middle and gone at its rim. */
const halo = (radius: number, hex: string, alpha: number): BufferGeometry => {
  const colour = new Color(hex);
  return paint(new RingGeometry(0, radius, 64, 24), (x, y) => ({
    colour,
    alpha: alpha * (1 - Math.hypot(x, y) / radius) ** 2,
  }));
};

/** The night sky with its moon and stars: hangs from the camera, so that all of it is placed in the picture. */
export function createSky(camera: PerspectiveCamera): Group {
  const { top, roofs, roofsAt, moon, stars, cloud } = TITLE.sky;
  const distance = camera.far * 0.9;
  const height = 2 * distance * Math.tan((camera.fov * Math.PI) / 360);
  const width = height * camera.aspect;
  const sky = new Group();
  const hang = (mesh: Mesh, order: number, away: number): void => {
    mesh.position.z = -distance * away;
    mesh.scale.setScalar(away);
    mesh.renderOrder = order;
    sky.add(mesh);
  };
  /** Shares of the picture, from its top left corner, to places in the sky. */
  const place = (x: number, y: number): [number, number] => [(x - 0.5) * width, (0.5 - y) * height];

  const [high, low] = [new Color(top), new Color(roofs)];
  hang(
    together(
      [
        paint(new PlaneGeometry(width * 1.1, height * 1.1, 1, 60), (_, y) => ({
          colour: blend(high, low, smooth((0.5 - y / height) / roofsAt)),
        })),
      ],
      flat(),
    ),
    -30,
    1,
  );

  const [mx, my] = place(...moon.at);
  const radius = moon.radius * height;
  const face = new Color(moon.colour);
  const marks = moon.marks.map(([x, y, r]) =>
    plain(new CircleGeometry(r * radius, 32), moon.mark).translate(
      mx + x * radius,
      my + y * radius,
      0,
    ),
  );
  hang(
    together(
      [
        halo(radius * (1 + 2 * moon.glow.reach), moon.colour, moon.glow.alpha).translate(mx, my, 0),
        // Paler towards the lit side.
        paint(new CircleGeometry(radius, 96), (x, y) => ({
          colour: blend(face, new Color(moon.shade), smooth((x - y) / radius / 2.4 + 0.1)),
        })).translate(mx, my, 0),
        ...marks,
      ],
      flat(true),
    ),
    -28,
    0.98,
  );

  const random = createPrng(stars.seed);
  const lights: BufferGeometry[] = [];
  while (lights.length < stars.count) {
    const [fx, fy] = [random(), random() * stars.lowest];
    const [x, y] = place(fx, fy);
    const size = stars.size[0] + (stars.size[1] - stars.size[0]) * random() ** 3;
    const bright = 0.45 + 0.55 * random();
    if (Math.hypot(x - mx, y - my) < radius * 2.2) continue;
    const big = lights.length % 6 === 0;
    lights.push(
      plain(
        big ? sparkle(size * height * 3.2) : new CircleGeometry(size * height, 12),
        stars.colour,
        big ? 0.95 : bright,
      ).translate(x, y, 0),
    );
  }
  hang(together(lights, flat(true)), -29, 0.99);

  // Long thin clouds that catch the light of the market.
  const mist = new Color(cloud.colour);
  hang(
    together(
      cloud.at.map(([x, y, w, h, alpha]) => {
        const [cx, cy] = place(x, y);
        const [halfW, halfH] = [(w * width) / 2, (h * height) / 2];
        return paint(new RingGeometry(0, 1, 64, 16), (px, py) => ({
          colour: mist,
          alpha: alpha * Math.max(1 - Math.hypot(px, py), 0) ** 1.5,
        }))
          .scale(halfW, halfH, 1)
          .translate(cx, cy, 0);
      }),
      flat(true),
    ),
    -27,
    0.97,
  );
  return sky;
}

interface Tower {
  readonly x: number;
  readonly width: number;
  readonly height: number;
}

/** The town behind the market: rows of towers with lit windows, paler the further away. */
export function createTown(): Group {
  const { rows, window } = TITLE.town;
  const town = new Group();
  const bodies: BufferGeometry[] = [];
  const panes: BufferGeometry[] = [];
  const box = (size: Vector3Tuple, at: Vector3Tuple, front: Color, foot: Color): void => {
    const [w, h, d] = size;
    const side = blend(front, new Color(TITLE.town.shade), 0.5);
    const shape = new BoxGeometry(w, h, d).toNonIndexed().translate(...at);
    const normal = shape.getAttribute("normal");
    let i = 0;
    bodies.push(
      paint(shape, (_, y) => {
        const facing = normal.getZ(i) > 0.5;
        i += 1;
        const wall = facing ? front : side;
        return { colour: blend(foot, wall, y / TITLE.town.glowUpTo) };
      }),
    );
  };
  rows.forEach((row) => {
    const random = createPrng(row.seed);
    const front = new Color(row.colour);
    const foot = new Color(row.foot);
    const towers: Tower[] = [];
    for (let x = row.from; x < row.to;) {
      const width = 2.2 + random() * 1.7;
      const calm = x > TITLE.town.calmFrom;
      const height = row.height[0] + random() * (row.height[1] - row.height[0]);
      towers.push({ x: x + width / 2, width, height: calm ? height * 0.72 : height });
      x += width + random() * row.gap;
    }
    towers.forEach(({ x, width, height }, n) => {
      box([width, height, 2], [x, height / 2, row.z - 1], front, foot);
      // A parapet, and on some roofs a water tank or a mast.
      box([width + 0.12, 0.12, 2.1], [x, height + 0.06, row.z - 1], front, foot);
      if (n % 3 === 0) {
        box([0.7, 0.5, 0.6], [x - width * 0.18, height + 0.42, row.z - 0.8], front, foot);
      } else if (n % 3 === 1) {
        box([0.05, 1, 0.05], [x + width * 0.22, height + 0.6, row.z - 0.8], front, foot);
        box([0.4, 0.04, 0.04], [x + width * 0.22, height + 0.85, row.z - 0.8], front, foot);
      }
      const calm = x > TITLE.town.calmFrom;
      const columns = Math.max(2, Math.floor((width - 0.3) / window.pitch[0]));
      const floors = Math.floor((height - window.lowest - 0.35) / window.pitch[1]);
      const free: [number, number][] = [];
      for (let c = 0; c < columns; c += 1) for (let f = 0; f < floors; f += 1) free.push([c, f]);
      const wanted = calm
        ? 2
        : window.lit[0] + Math.floor(random() * (window.lit[1] - window.lit[0] + 1));
      for (let lit = 0; lit < wanted && free.length > 0; lit += 1) {
        const [cell] = free.splice(Math.floor(random() * free.length), 1);
        if (cell === undefined) break;
        const [c, f] = cell;
        const px = x + (c - (columns - 1) / 2) * window.pitch[0];
        const py = height - 0.55 - f * window.pitch[1];
        const colour = window.colours[Math.floor(random() ** 2 * window.colours.length)] ?? "";
        const [w, h] = window.size;
        panes.push(
          plain(new PlaneGeometry(w, h), colour, 1).translate(px, py, row.z + 0.02),
          plain(new PlaneGeometry(w, 0.035), row.colour, 1).translate(
            px,
            py + h * 0.1,
            row.z + 0.03,
          ),
          plain(new PlaneGeometry(0.035, h), row.colour, 1).translate(px, py, row.z + 0.03),
        );
      }
    });
  });
  town.add(together(bodies, flat()), together(panes, flat()));
  return town;
}

/** The square in front of the stall: stone slabs, warm where the chefs stand. */
export function createSquare(): Mesh {
  const { from, to, slab, gap, colours, pool, y } = TITLE.square;
  const random = createPrng(77);
  const [warm, stone] = [new Color(pool.colour), colours.map((c) => new Color(c))];
  const slabs: BufferGeometry[] = [];
  const lit = (base: Color, x: number, z: number): Color => {
    const d = Math.hypot((x - pool.at[0]) / pool.radius[0], (z - pool.at[1]) / pool.radius[1]);
    return blend(base, warm, pool.strength * (1 - smooth(d)));
  };
  let row = 0;
  for (let z = from[1]; z < to[1]; z += slab[1], row += 1) {
    for (let x = from[0] - (row % 2) * (slab[0] / 2); x < to[0]; x += slab[0]) {
      const base = blend(stone[0] ?? warm, stone[1] ?? warm, random());
      const top = new PlaneGeometry(slab[0] - gap, slab[1] - gap, 6, 4)
        .rotateX(-Math.PI / 2)
        .translate(x + slab[0] / 2, y, z + slab[1] / 2);
      slabs.push(paint(top, (px, _, pz) => ({ colour: lit(base, px, pz) })));
    }
  }
  const mesh = together(
    slabs,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }),
  );
  mesh.receiveShadow = true;
  // What shows in the joints.
  const joint = new Color(TITLE.square.joint);
  const under = together(
    [
      paint(
        new PlaneGeometry(to[0] - from[0], to[1] - from[1], 80, 40)
          .rotateX(-Math.PI / 2)
          .translate((from[0] + to[0]) / 2, y - 0.012, (from[1] + to[1]) / 2),
        (px, _, pz) => ({ colour: lit(joint, px, pz) }),
      ),
    ],
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }),
  );
  under.receiveShadow = true;
  mesh.add(under);
  return mesh;
}

/** A light with a soft halo: `alpha` is its strength in the middle. */
export interface Lamp {
  readonly at: Vector3;
  readonly colour: string;
  readonly radius: number;
  readonly alpha: number;
}

/** The halos of lamps, facing the camera. */
export function createHalos(camera: PerspectiveCamera, lamps: readonly Lamp[]): Mesh {
  const material = flat(true);
  material.blending = AdditiveBlending;
  const mesh = together(
    lamps.map(({ at, colour, radius, alpha }) =>
      halo(radius, colour, alpha).applyQuaternion(camera.quaternion).translate(at.x, at.y, at.z),
    ),
    material,
  );
  mesh.renderOrder = 5;
  return mesh;
}

/** Thin ribbons of steam that rise from `from` and fade, facing the camera. */
export function createSteam(camera: PerspectiveCamera, from: readonly Vector3[]): Mesh {
  const { colour, alpha, size } = TITLE.steam;
  const white = new Color(colour);
  const ribbons = from.flatMap((at, n) =>
    [-0.32, 0.05, 0.36].map((side, i) => {
      const tall = size * (i === 1 ? 1.25 : 0.95);
      const wide = size * 0.24;
      const ribbon = paint(new PlaneGeometry(wide, tall, 10, 32), (x, y) => {
        const along = y / tall + 0.5;
        const across = 1 - Math.abs((2 * x) / wide);
        return {
          colour: white,
          alpha: alpha * across ** 1.5 * Math.sin(Math.PI * along ** 0.6) ** 1.4,
        };
      });
      const place = ribbon.getAttribute("position");
      for (let p = 0; p < place.count; p += 1) {
        const along = place.getY(p) / tall + 0.5;
        const swing = Math.sin(along * 5.2 + i * 2.1 + n) * size * 0.11 * (0.3 + along);
        place.setX(p, place.getX(p) * (0.6 + 0.7 * along) + side * size + swing);
        place.setY(p, along * tall);
      }
      return ribbon.applyQuaternion(camera.quaternion).translate(at.x, at.y, at.z);
    }),
  );
  const mesh = together(ribbons, flat(true));
  mesh.renderOrder = 6;
  return mesh;
}
