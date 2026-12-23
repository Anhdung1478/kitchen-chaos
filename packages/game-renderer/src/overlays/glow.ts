import {
  AdditiveBlending,
  Color,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import type { RendererKit } from "../kit";
import { CAMERA_ELEVATION_DEG } from "../scene/camera";
import { QUALITY_PRESETS } from "../scene/quality";
import type { ColorValue, Vec3 } from "../types";
import { glsl } from "./glsl";
import { LIGHT_FALLOFF, LIGHT_VERTEX } from "./light-pool";

/** A lamp that glows: its middle, and the radius of the lamp itself. */
export interface GlowSource {
  readonly at: Vec3;
  readonly radius: number;
  readonly color: ColorValue;
}

export const GLOW = {
  /** The halo's radius, in radii of its lamp. */
  reach: 3,
  strength: 0.5,
  /**
   * Times as strong in the composer's buffer. The light added there is linear, and the same light on a lamp or a lit
   * wall raises what the display shows by much less than light added to the finished picture.
   */
  composed: 2.6,
  /**
   * In the composer's buffer too: green light added over the lamp itself. The tone mapping turns a red lamp with orange
   * light on it pink; with this it burns yellow, as in the finished picture.
   */
  core: 1.6,
} as const;

const FRAGMENT = /* glsl */ `
${LIGHT_FALLOFF}
void main() {
  vec3 light = ${glsl(GLOW.strength)} * falloff();
  #ifndef TONE_MAPPING
  float near = max(0.0, 1.0 - dot(vAt, vAt));
  light = light * ${glsl(GLOW.composed)} + vec3(0.0, ${glsl(GLOW.core)} * pow(near, 14.0), 0.0);
  #endif
  gl_FragColor = vec4(shown(light), 1.0);
}
`;

/**
 * Soft halos round lamps: one instanced mesh of quads facing the game's camera (its angle never changes), added to
 * what is behind them. Hidden at low quality. The mesh belongs to the caller; it stops following the quality when it
 * is disposed.
 */
export function createGlowSprites(kit: RendererKit, sources: readonly GlowSource[]): InstancedMesh {
  const geometry = kit.geometries.get("overlay:glow", () => new PlaneGeometry(2, 2));
  const material = kit.materials.custom(
    "glow-sprite",
    () =>
      new ShaderMaterial({
        vertexShader: LIGHT_VERTEX,
        fragmentShader: FRAGMENT,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
  );
  const mesh = new InstancedMesh(geometry, material, sources.length);
  mesh.name = "glow-sprites";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData["noOutline"] = true;
  const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
  const facing = new Matrix4().makeRotationX(-elevation);
  // In front of the lamp, so that the halo lies over it too.
  const toCamera = new Vector3(0, Math.sin(elevation), Math.cos(elevation));
  const matrix = new Matrix4();
  const size = new Vector3();
  const at = new Vector3();
  const color = new Color();
  sources.forEach((source, i) => {
    const reach = source.radius * GLOW.reach;
    at.set(...source.at).addScaledVector(toCamera, source.radius * 1.5);
    matrix
      .copy(facing)
      .scale(size.set(reach, reach, 1))
      .setPosition(at);
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.set(source.color));
  });
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  const show = (): void => {
    mesh.visible = QUALITY_PRESETS[kit.quality].glow;
  };
  show();
  const stop = kit.onQualityChange(show);
  const release = (): void => {
    stop();
    untrack();
  };
  const untrack = kit.own({ dispose: release });
  mesh.addEventListener("dispose", release);
  return mesh;
}
