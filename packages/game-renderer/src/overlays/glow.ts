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
   * Times as strong in the composer's buffer. The light added there is linear: on a lamp or a lit wall it raises what
   * the display shows by less than light added to the finished picture. Much more than this turns the lamps white.
   */
  composed: 1.5,
  /** In the composer's buffer too: green light over the lamp itself, which burns yellow then, as in the finished picture. */
  core: 0.25,
} as const;

const FRAGMENT = /* glsl */ `
${LIGHT_FALLOFF}
void main() {
  vec3 light = ${glsl(GLOW.strength)} * falloff();
  // The composer's buffer holds linear light: the colour space's encoding leaves a grey as it is.
  bool composed = linearToOutputTexel(vec4(0.5)).r < 0.6;
  light = shown(light);
  if (composed) {
    float near = max(0.0, 1.0 - dot(vAt, vAt));
    light = ${glsl(GLOW.composed)} * light + vec3(0.0, ${glsl(GLOW.core)} * pow(near, 14.0), 0.0);
  }
  gl_FragColor = vec4(light, 1.0);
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
