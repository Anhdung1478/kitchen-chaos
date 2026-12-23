import { Group, type Object3D } from "three";
import { VEHICLE_IDS, WALKER_LOOKS, type VehicleId, type WalkerLook } from "../../keys.js";
import type { RendererKit } from "../../kit.js";
import { createModelPool, hideFrom, type ThemeMovers } from "../../scene/theme-movers.js";
import type { LaneLayout, LevelLayout } from "../../types.js";
import { walkerGates, yawOfAngle } from "../facing.js";

const THEME = "busy-street";
/** The most walkers of one look, and vehicles of one kind for each of its lanes, that are drawn at once. */
export const CAPACITY = { walkersPerLook: 12, carsPerLane: 3 } as const;
/** The sign stands this far beside the middle of its lane, on the entry gate. */
const SIGN_OFFSET = 0.48;
/** Lamp flashes each second. */
const BLINK = 4;

function placeSign(sign: Object3D, lane: LaneLayout, layout: LevelLayout): void {
  const length = lane.axis === "x" ? layout.width : layout.height;
  const along = lane.direction === 1 ? 0.5 : length - 0.5;
  const across = lane.at + 0.5 - SIGN_OFFSET;
  if (lane.axis === "x") {
    sign.position.set(along, 0, across);
    sign.rotation.y = Math.PI / 2;
  } else {
    sign.position.set(across, 0, along);
  }
}

/**
 * The walkers (in a level with gates that are no lane's end), the vehicles and one sign for each lane. The car sign's
 * lamps blink in turn while its lane is warned of.
 */
export function createBusyStreetMovers(kit: RendererKit, layout: LevelLayout): ThemeMovers {
  const root = new Group();
  const lanes = layout.lanes ?? [];

  const hasWalkers = walkerGates(layout).length > 0;
  const walkers = new Map<WalkerLook, Object3D[]>(
    WALKER_LOOKS.map((look) => [
      look,
      hasWalkers
        ? createModelPool(kit, root, `walker:${look}`, THEME, CAPACITY.walkersPerLook)
        : [],
    ]),
  );
  const cars = new Map<VehicleId, Object3D[]>(
    VEHICLE_IDS.map((id) => [
      id,
      createModelPool(
        kit,
        root,
        `vehicle:${id}`,
        THEME,
        lanes.filter((l) => l.vehicle === id).length * CAPACITY.carsPerLane,
      ),
    ]),
  );
  const lamps = lanes.map((lane) => {
    const sign = kit.registry.createSync("prop:car-sign", { theme: THEME });
    placeSign(sign, lane, layout);
    root.add(sign);
    const a = sign.getObjectByName("lamp-a");
    const b = sign.getObjectByName("lamp-b");
    if (a) a.visible = false;
    if (b) b.visible = false;
    return { a, b };
  });

  // Reused by the setters: how many of each kind are drawn so far.
  const used = { shopper: 0, porter: 0, tourist: 0, van: 0, scooter: 0 };

  return {
    root,
    setWalkers(poses) {
      used.shopper = 0;
      used.porter = 0;
      used.tourist = 0;
      for (let i = 0; i < poses.length; i += 1) {
        const pose = poses[i];
        if (pose === undefined) continue;
        const model = walkers.get(pose.look)?.[used[pose.look]];
        if (model === undefined) continue;
        used[pose.look] += 1;
        model.visible = true;
        // A step's bob, from the distance walked.
        model.position.set(pose.x, 0.05 * Math.abs(Math.sin(pose.walked * Math.PI * 2)), pose.y);
        model.rotation.y = yawOfAngle(pose.angle);
      }
      for (let i = 0; i < WALKER_LOOKS.length; i += 1) {
        const look = WALKER_LOOKS[i] as WalkerLook;
        hideFrom(walkers.get(look) as Object3D[], used[look]);
      }
    },
    setCars(poses) {
      used.van = 0;
      used.scooter = 0;
      for (let i = 0; i < poses.length; i += 1) {
        const pose = poses[i];
        if (pose === undefined) continue;
        const model = cars.get(pose.vehicle)?.[used[pose.vehicle]];
        if (model === undefined) continue;
        used[pose.vehicle] += 1;
        model.visible = true;
        model.position.set(pose.x, 0, pose.y);
        model.rotation.y = yawOfAngle(pose.angle);
      }
      for (let i = 0; i < VEHICLE_IDS.length; i += 1) {
        const id = VEHICLE_IDS[i] as VehicleId;
        hideFrom(cars.get(id) as Object3D[], used[id]);
      }
    },
    setCarWarnings(lit) {
      const first = Math.floor(kit.time.value * BLINK) % 2 === 0;
      for (let i = 0; i < lamps.length; i += 1) {
        const pair = lamps[i];
        if (pair === undefined) continue;
        const on = lit[i] === true;
        if (pair.a) pair.a.visible = on && first;
        if (pair.b) pair.b.visible = on && !first;
      }
    },
  };
}
