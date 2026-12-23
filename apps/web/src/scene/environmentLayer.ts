// The mechanics of chapters 4 to 6 in the mounted kitchen, once per frame: one smoothed clock, what is
// drawn at it, the flames of the burning floor and the sounds. A level without a mechanic has nothing
// of it.
import type { FxSystem, LevelView } from "@kc/game-renderer";
import { isOut } from "../game/coreAdapter";
import type { ChefFrame, MatchRuntime, RenderFrame } from "../game/runtime";
import { EnvironmentLooks } from "./environmentLooks";
import { EnvironmentSounds, type SoundSink } from "./environmentSounds";
import { FloorFlames, type StationFlames } from "./floorFlames";
import { LookClock } from "./lookClock";

export class EnvironmentLayer {
  private readonly runtime: MatchRuntime;
  private readonly clock = new LookClock();
  private readonly looks: EnvironmentLooks;
  private readonly flames: FloorFlames | null;
  private readonly sounds: EnvironmentSounds;

  constructor(
    runtime: MatchRuntime,
    levelView: LevelView,
    fx: Pick<FxSystem, "loop">,
    stations: StationFlames,
    sink: SoundSink,
  ) {
    const { level, view } = runtime;
    this.runtime = runtime;
    this.looks = new EnvironmentLooks(level, view, levelView);
    const erupts = level.def.environment.some((m) => m.id === "eruption");
    this.flames = erupts ? new FloorFlames(fx, level.width, stations) : null;
    this.sounds = new EnvironmentSounds(level, sink);
  }

  /**
   * After runtime.frame(): it says the tick to draw. Once the match is over, everything stays where it
   * was drawn last: the prediction is settled then, so the runtime's tick falls back by the round trip.
   */
  update(frame: RenderFrame): void {
    const { clock, looks } = this;
    const ended = this.runtime.phase === "ended";
    if (ended) this.sounds.stop();
    if (ended && !Number.isNaN(clock.tick)) return;
    const tick = clock.update(this.runtime.lookTick, frame.nowMs);
    looks.update(tick);
    this.flames?.update(looks.fires);
    this.sounds.update(looks, tick, clock.jumped, myChef(frame));
  }

  dispose(): void {
    this.sounds.stop();
    this.flames?.dispose();
  }
}

/** My chef while on the field: not one who watches, nor one who is knocked out. */
function myChef(frame: RenderFrame): ChefFrame | null {
  for (let i = 0; i < frame.chefs.length; i++) {
    const chef = frame.chefs[i]!;
    if (chef.isLocal) return isOut(chef) ? null : chef;
  }
  return null;
}
