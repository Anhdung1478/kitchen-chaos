import { Group, Vector3 } from "three";
import { VEHICLE_IDS, WALKER_LOOKS, type VehicleId, type WalkerLook } from "../../keys.js";
import type { RendererKit } from "../../kit.js";
import type { ThemeMovers } from "../../scene/theme-movers.js";
import type { LaneLayout, LevelLayout } from "../../types.js";
import { walkerGates, yawOfAngle } from "../facing.js";
import { signParts } from "./car-sign.js";
import { createCrowd, type Crowd } from "./crowd.js";
import { poseWalk, rigWalker, type WalkerRig } from "./walkers.js";
import { rigVehicle, rollWheels, type VehicleRig } from "./vehicles.js";

const THEME = "busy-street";
/**
 * The most walkers of one look, and vehicles for each lane of their kind, that are drawn at once. In the five stages
 * there are never more than two walkers of a look and one car of a lane at a time (movers.test.ts). Room costs no draw
 * call, so there is plenty of it: whoever comes on top of that is not drawn, but still stands in the chefs' way.
 */
export const CAPACITY = { walkersPerLook: 12, carsPerLane: 4 } as const;
/** Where the sign stands: just outside its lane's edge, and near the outer edge of the entry gate's cell. */
const SIGN = { beside: 0.05, inset: 0.14 } as const;
/** Flashes of the sign each second, one lamp after the other, and how much a lamp grows in its flash. */
const FLASH = { perSecond: 4, from: 0.9, to: 1.25 } as const;

/**
 * Beside the lane's entry, on the side away from the other lanes. Its face is towards the camera whichever way the
 * lane runs.
 */
function signPlace(lane: LaneLayout, layout: LevelLayout): Vector3 {
  const length = lane.axis === "x" ? layout.width : layout.height;
  const along = lane.direction === 1 ? SIGN.inset : length - SIGN.inset;
  const laneBefore = (layout.lanes ?? []).some(
    (other) => other.axis === lane.axis && other.at === lane.at - 1,
  );
  const across = laneBefore ? lane.at + 1 + SIGN.beside : lane.at - SIGN.beside;
  return lane.axis === "x" ? new Vector3(along, 0, across) : new Vector3(across, 0, along);
}

/** One model that is posed for each walker or vehicle in turn, and the copies it leaves behind. */
interface Cast<Rig> {
  readonly rig: Rig;
  readonly crowd: Crowd;
}

/**
 * The walkers (in a level with gates that are no lane's end), the vehicles and one sign for each lane. What a pose
 * shows follows from the pose alone: a walk from its `walked`, the wheels from the place on the lane. The setters run
 * every frame and make nothing.
 */
export function createBusyStreetMovers(kit: RendererKit, layout: LevelLayout): ThemeMovers {
  const root = new Group();
  const lanes = layout.lanes ?? [];

  const walkers: Partial<Record<WalkerLook, Cast<WalkerRig>>> = {};
  if (walkerGates(layout).length > 0) {
    for (const look of WALKER_LOOKS) {
      const model = kit.registry.createSync(`walker:${look}`, { theme: THEME });
      const rig = rigWalker(model, look);
      const parts = [rig.body, rig.left, rig.right];
      const crowd = createCrowd(kit, root, model, parts, CAPACITY.walkersPerLook);
      walkers[look] = { rig, crowd };
    }
  }

  const vehicles: Partial<Record<VehicleId, Cast<VehicleRig>>> = {};
  for (const id of VEHICLE_IDS) {
    const count = lanes.filter((lane) => lane.vehicle === id).length;
    if (count === 0) continue;
    const model = kit.registry.createSync(`vehicle:${id}`, { theme: THEME });
    const rig = rigVehicle(model, id);
    const parts = [rig.body, rig.wheels];
    vehicles[id] = {
      rig,
      crowd: createCrowd(kit, root, model, parts, count * CAPACITY.carsPerLane),
    };
  }

  const signs = lanes.length > 0 ? createSigns(kit, root, layout, lanes) : undefined;

  return {
    root,
    ...(signs && { still: signs.posts }),
    setWalkers(poses) {
      for (let i = 0; i < WALKER_LOOKS.length; i += 1) {
        const look = WALKER_LOOKS[i];
        if (look !== undefined) walkers[look]?.crowd.clear();
      }
      for (let i = 0; i < poses.length; i += 1) {
        const pose = poses[i];
        const cast = pose && walkers[pose.look];
        if (pose === undefined || cast === undefined) continue;
        cast.rig.root.position.set(pose.x, 0, pose.y);
        cast.rig.root.rotation.y = yawOfAngle(pose.angle);
        poseWalk(cast.rig, pose.walked);
        cast.crowd.add();
      }
      for (let i = 0; i < WALKER_LOOKS.length; i += 1) {
        const look = WALKER_LOOKS[i];
        if (look !== undefined) walkers[look]?.crowd.show();
      }
    },
    setCars(poses) {
      for (let i = 0; i < VEHICLE_IDS.length; i += 1) {
        const id = VEHICLE_IDS[i];
        if (id !== undefined) vehicles[id]?.crowd.clear();
      }
      for (let i = 0; i < poses.length; i += 1) {
        const pose = poses[i];
        const cast = pose && vehicles[pose.vehicle];
        if (pose === undefined || cast === undefined) continue;
        cast.rig.root.position.set(pose.x, 0, pose.y);
        cast.rig.root.rotation.y = yawOfAngle(pose.angle);
        // The place along its heading is how far it has rolled, but for a constant.
        rollWheels(cast.rig, pose.x * Math.cos(pose.angle) + pose.y * Math.sin(pose.angle));
        cast.crowd.add();
      }
      for (let i = 0; i < VEHICLE_IDS.length; i += 1) {
        const id = VEHICLE_IDS[i];
        if (id !== undefined) vehicles[id]?.crowd.show();
      }
    },
    setCarWarnings(lit) {
      signs?.light(lit);
    },
  };
}

/** A sign for each lane: the posts always stand there and are part of the scenery, and each lit sign shows one of its two lamps in turn. */
function createSigns(
  kit: RendererKit,
  root: Group,
  layout: LevelLayout,
  lanes: readonly LaneLayout[],
): { posts: Group; light(lit: readonly boolean[]): void } {
  const model = kit.registry.createSync("prop:car-sign", { theme: THEME });
  const { post, lampA, lampB } = signParts(model);
  const places = lanes.map((lane) => signPlace(lane, layout));

  const posts = new Group();
  for (const place of places) {
    const standing = post.clone();
    standing.position.copy(place);
    posts.add(standing);
  }

  // The two lamps are alike but for their place: one stands in for both.
  const homes = [lampA.position.clone(), lampB.position.clone()] as const;
  const lamps = createCrowd(kit, root, model, [lampA], lanes.length);
  return {
    posts,
    light(lit) {
      const flash = kit.time.value * FLASH.perSecond;
      const turn = flash % 1;
      lampA.position.copy(Math.floor(flash) % 2 === 0 ? homes[0] : homes[1]);
      lampA.scale.setScalar(FLASH.from + (FLASH.to - FLASH.from) * Math.sin(turn * Math.PI));
      lamps.clear();
      for (let i = 0; i < places.length; i += 1) {
        const place = places[i];
        if (place === undefined || lit[i] !== true) continue;
        model.position.copy(place);
        lamps.add();
      }
      lamps.show();
    },
  };
}
