import type { FlightEnd } from "@kc/game-core";
import { useLayoutEffect, useRef, type CSSProperties, type JSX } from "react";
import type { Vector3 } from "three";
import { resolveBindings } from "../../game/bindings";
import { isOut } from "../../game/coreAdapter";
import { keyLabel } from "../../game/keyLabels";
import { useRuntimeHolder } from "../../game/matchController";
import { useT } from "../../i18n/useT";
import { anchors, type Placement } from "../../scene/anchors";
import { latestFrame } from "../../scene/frameBus";
import { sceneLookup } from "../../scene/sceneLookup";
import { useMatchHud } from "../../state/matchHud";
import { useSettings } from "../../state/settings";
import { useTargetStore } from "../../state/target";
import { cx } from "../../ui/cx";
import { hudLayoutFor } from "../../ui/hudLayout";
import { KeyCap } from "../../ui/KeyCap";
import { useViewport } from "../../ui/useViewport";
import styles from "./ThrowCue.module.css";
import { CHEF_MID, CHEF_SIZE, HELD_RING_GROUP, PROMPT_PLACE } from "./WorldLabels";

type Taker = Exclude<FlightEnd, { by: "miss" }>;

/** Over the head of a catching chef, at the usual place of the name tag, which it keeps clear of. */
const OVER_CHEF_LIFT = 2.1;

/** The chef's point at a height, or false while that chef is not on the field. */
function chefPoint(slot: number, lift: number, out: Vector3): boolean {
  const chef = latestFrame()?.chefs.find((c) => c.slot === slot);
  if (chef === undefined || isOut(chef)) return false;
  out.set(chef.x, lift, chef.y);
  return true;
}

function takerPoint(taker: Taker, out: Vector3): boolean {
  if (taker.by === "chef") return chefPoint(taker.slot, OVER_CHEF_LIFT, out);
  return sceneLookup()?.ringAnchor(taker.stationId, out) === true;
}

/**
 * Placed like the action prompt: clear of the station's tile and food, or of the catching chef, and of
 * the name tags.
 */
function placeOf(taker: Taker, onPlaced: Placement["onPlaced"]): Placement {
  if (taker.by === "station") return { ...PROMPT_PLACE, onPlaced };
  return {
    at: "around",
    avoid: (out) => chefPoint(taker.slot, CHEF_MID, out),
    avoidSize: CHEF_SIZE,
    avoidGroups: PROMPT_PLACE.avoidGroups,
    onPlaced,
  };
}

function Cue({ taker }: { taker: Taker }) {
  const t = useT();
  const stored = useSettings((s) => s.value.keyBindings);
  const ref = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    // The pointer on the cue's edge, as the action prompt has it.
    const point: Placement["onPlaced"] = (dx, side) => {
      if (tag.current === null) return;
      const { style, dataset } = tag.current;
      const at = `${Math.round(dx)}px`;
      if (style.getPropertyValue("--point") !== at) style.setProperty("--point", at);
      const to = side ?? "none";
      if (dataset.point !== to) dataset.point = to;
    };
    // In the group of the carried vessels' rings: that is what the action prompt keeps clear of.
    return anchors.register("throw-cue", el, (out) => takerPoint(taker, out), {
      group: HELD_RING_GROUP,
      place: placeOf(taker, point),
    });
  }, [taker]);
  const key = resolveBindings(stored).throw[0];
  return (
    <div
      ref={ref}
      className={styles.anchor}
      style={{ visibility: "hidden" }}
      data-testid="throw-cue"
      data-taker={taker.by === "chef" ? `chef ${taker.slot}` : `station ${taker.stationId}`}
    >
      <span ref={tag} className={styles.cue} data-point="none">
        <KeyCap size="small" label={keyLabel(key, t("keys.space"))} />
        {t("prompt.throw")}
      </span>
    </div>
  );
}

/**
 * Over the teammate or the station that would take what I hold if I threw it now: the throw key and the
 * word. Nothing in the line, no cue: the throw would go to the nearest free counter. At the station
 * right in front of me the action prompt already says what to do.
 */
export function ThrowCue(): JSX.Element {
  const runtime = useRuntimeHolder((s) => s.runtime);
  const playing = useMatchHud((s) => s.phase === "playing");
  const aim = useTargetStore((s) => s.throwAim);
  const inFront = useTargetStore((s) =>
    s.prompt?.target?.kind === "station" ? s.prompt.target.stationId : null,
  );
  const { scale } = hudLayoutFor(useViewport());
  const show =
    runtime !== null &&
    playing &&
    aim !== null &&
    aim.by !== "miss" &&
    !(aim.by === "station" && aim.stationId === inFront);
  return (
    <div
      className={cx("kc-px", styles.root)}
      aria-hidden="true"
      style={{ "--kc-unit": `${16 * scale}px` } as CSSProperties}
    >
      {show ? (
        <Cue key={aim.by === "chef" ? `c${aim.slot}` : `s${aim.stationId}`} taker={aim} />
      ) : null}
    </div>
  );
}
