// Dev sound board: a plain-DOM button list over the AudioEngine, mounted by the dev-only /dev/sound
// page. Dev-only English labels, inline styles only.
import type { GameEvent } from "@kc/shared";
import { mapEvent } from "./events";
import { SOUND_LEVELS } from "./synth/levels";
import type { AudioEngine, LoopName, OneShotName, Volumes } from "./types";

export interface SoundBoardEntry {
  group: string;
  label: string;
  kind: "oneShot" | "loop" | "other";
  action: () => void;
  /** Loop toggles only: whether the loop is on. */
  isOn?: () => boolean;
}

type Schedule = (fn: () => void, ms: number) => void;

const ONE_SHOT_GROUPS: Record<OneShotName, string> = {
  footstep: "Movement",
  dash: "Movement",
  chop: "Stations",
  chopDone: "Stations",
  cookDone: "Stations",
  washDone: "Stations",
  pickup: "Handling",
  place: "Handling",
  throw: "Handling",
  catch: "Handling",
  trash: "Handling",
  orderNew: "Orders",
  serve: "Orders",
  success: "Orders",
  expired: "Orders",
  reject: "Orders",
  burnWarning: "Fire",
  burnt: "Fire",
  fireStart: "Fire",
  fireOut: "Fire",
  countdownTick: "Countdown",
  countdownGo: "Countdown",
  hurry: "Countdown",
  fanfare1: "Fanfares",
  fanfare2: "Fanfares",
  fanfare3: "Fanfares",
  uiClick: "UI",
  uiHover: "UI",
  playerLeft: "Players",
  playerBack: "Players",
  carHorn: "Street",
  carPass: "Street",
  knockout: "Street",
  chefBack: "Street",
  walkerStep: "Street",
  plankCreak: "Sky",
  plankLock: "Sky",
  rumble: "Volcano",
  emberLand: "Volcano",
};

const LOOP_NAMES: readonly LoopName[] = [
  "boil",
  "fry",
  "steam",
  "grill",
  "fire",
  "extinguisher",
  "wind",
];
const SPAM_NAMES: readonly OneShotName[] = ["footstep", "chop", "pickup"];
const SPAM_COUNT = 10;
const SPAM_GAP_MS = 50;
const REFRESH_MS = 500;

export const SAMPLE_EVENTS: readonly { label: string; event: GameEvent }[] = [
  { label: "orderNew", event: { e: "orderNew", id: 1, recipeId: "salad" } },
  {
    label: "orderServed (combo 3)",
    event: { e: "orderServed", id: 1, slot: 0, base: 20, tip: 5, combo: 3, total: 25 },
  },
  { label: "orderExpired", event: { e: "orderExpired", id: 1, penalty: 10 } },
  { label: "dishRejected", event: { e: "dishRejected", slot: 0 } },
  { label: "chopDone", event: { e: "chopDone", itemId: 1 } },
  { label: "cookDone", event: { e: "cookDone", itemId: 1 } },
  { label: "washDone", event: { e: "washDone", stationId: 1 } },
  { label: "burnWarning", event: { e: "burnWarning", itemId: 1 } },
  { label: "burnt", event: { e: "burnt", itemId: 1 } },
  { label: "fireStart", event: { e: "fireStart", stationId: 1 } },
  { label: "fireOut", event: { e: "fireOut", stationId: 1 } },
  { label: "pickup (me)", event: { e: "pickup", slot: 0, itemId: 1 } },
  { label: "pickup (other chef)", event: { e: "pickup", slot: 1, itemId: 1 } },
  { label: "throw (me)", event: { e: "throw", slot: 0, itemId: 1 } },
  { label: "countdown 3", event: { e: "countdown", n: 3 } },
  { label: "countdown 0 (go)", event: { e: "countdown", n: 0 } },
  { label: "playerLeft", event: { e: "playerLeft", slot: 1 } },
  { label: "knockedOut", event: { e: "knockedOut", slot: 0, x: 850, y: 512 } },
  { label: "chefBack", event: { e: "chefBack", slot: 0 } },
  { label: "rumble", event: { e: "rumble" } },
  { label: "emberLanded", event: { e: "emberLanded", x: 4, y: 6 } },
  { label: "floorFireOut", event: { e: "floorFireOut", x: 4, y: 6, sprayed: true } },
];

/** The local slot used for the sample events. */
const LOCAL_SLOT = 0;

/** Pure apart from the engine calls its actions make. */
export function buildSoundBoardModel(
  engine: AudioEngine,
  schedule: Schedule = (fn, ms) => void setTimeout(fn, ms),
): SoundBoardEntry[] {
  const entries: SoundBoardEntry[] = [];
  const names = Object.keys(SOUND_LEVELS) as OneShotName[];
  for (const name of names) {
    entries.push({
      group: ONE_SHOT_GROUPS[name],
      label: name,
      kind: "oneShot",
      action: () => void engine.play(name),
    });
  }
  for (const name of SPAM_NAMES) {
    entries.push({
      group: "Rate limiting",
      label: `Spam ${name} x${SPAM_COUNT} (${SPAM_GAP_MS} ms apart)`,
      kind: "other",
      action: () => {
        engine.play(name);
        for (let i = 1; i < SPAM_COUNT; i++)
          schedule(() => void engine.play(name), i * SPAM_GAP_MS);
      },
    });
  }
  for (const name of LOOP_NAMES) {
    const key = `board:${name}`;
    let on = false;
    entries.push({
      group: "Loops",
      label: name,
      kind: "loop",
      isOn: () => on,
      action: () => {
        on = !on;
        if (on) engine.startLoop(name, key);
        else engine.stopLoop(key);
      },
    });
  }
  entries.push({
    group: "Loops",
    label: "Start three boils",
    kind: "other",
    action: () => {
      for (const n of [1, 2, 3]) engine.startLoop("boil", `board:boil:${n}`);
    },
  });
  entries.push(
    { group: "Music", label: "Start music", kind: "other", action: () => engine.startMusic() },
    { group: "Music", label: "Stop music", kind: "other", action: () => engine.stopMusic() },
    {
      group: "Music",
      label: "Normal tempo",
      kind: "other",
      action: () => engine.setMusicTempo("normal"),
    },
    {
      group: "Music",
      label: "Final tempo (last 30 s)",
      kind: "other",
      action: () => engine.setMusicTempo("final"),
    },
  );
  return entries;
}

type Styled = HTMLElement;
function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  parent: Node,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}
function pad(node: Styled): void {
  node.style.margin = "2px";
}

/** Builds the board inside `root`. Returns the cleanup. */
export function mountSoundBoard(root: HTMLElement, engine: AudioEngine): () => void {
  const doc = root.ownerDocument;
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const schedule: Schedule = (fn, ms) => {
    const id = setTimeout(() => {
      timeouts.delete(id);
      fn();
    }, ms);
    timeouts.add(id);
  };
  const container = el(doc, "div", root);
  container.style.fontFamily = "sans-serif";
  container.style.padding = "12px";

  el(doc, "h1", container, "Sound board (dev)");
  const start = el(doc, "button", container, "Start audio");
  start.addEventListener("click", () => void engine.unlock());

  const volumes: Volumes = { ...engine.getVolumes() };
  const sliders = el(doc, "div", container);
  for (const key of ["master", "music", "sfx"] as const) {
    const label = el(doc, "label", sliders, `${key} `);
    label.style.marginRight = "12px";
    const input = el(doc, "input", label);
    input.type = "range";
    input.min = "0";
    input.max = "1";
    input.step = "0.01";
    input.value = String(volumes[key]);
    input.addEventListener("input", () => {
      volumes[key] = Number(input.value);
      engine.setVolumes({ ...volumes });
    });
  }

  const refreshers: (() => void)[] = [];
  let section: HTMLElement | null = null;
  let currentGroup = "";
  for (const entry of buildSoundBoardModel(engine, schedule)) {
    if (entry.group !== currentGroup) {
      currentGroup = entry.group;
      section = el(doc, "div", container);
      section.style.marginTop = "10px";
      const title = el(doc, "strong", section, `${currentGroup} `);
      title.style.display = "block";
    }
    if (section === null) continue;
    const button = el(doc, "button", section, entry.label);
    pad(button);
    const isOn = entry.isOn;
    const paint = (): void => {
      if (isOn === undefined) return;
      button.textContent = `${entry.label}: ${isOn() ? "on" : "off"}`;
    };
    if (isOn !== undefined) {
      paint();
      refreshers.push(paint);
    }
    button.addEventListener("click", () => {
      entry.action();
      paint();
    });
  }

  const events = el(doc, "div", container);
  events.style.marginTop = "10px";
  el(doc, "strong", events, "Play event ");
  const select = el(doc, "select", events);
  SAMPLE_EVENTS.forEach(({ label, event }, i) => {
    const cues = mapEvent(event, { localSlot: LOCAL_SLOT })
      .map((c) => c.name)
      .join("+");
    const option = el(doc, "option", select, `${label} -> ${cues === "" ? "(silent)" : cues}`);
    option.value = String(i);
  });
  const playEvent = el(doc, "button", events, "Play event");
  playEvent.addEventListener("click", () => {
    const sample = SAMPLE_EVENTS[Number(select.value)];
    if (sample !== undefined) engine.playEvent(sample.event, { localSlot: LOCAL_SLOT });
  });

  const status = el(doc, "p", container);
  status.style.fontFamily = "monospace";
  const refresh = (): void => {
    status.textContent = `state: ${engine.state}; loops: [${engine.activeLoopKeys().join(", ")}]`;
    for (const r of refreshers) r();
  };
  refresh();
  const timer = setInterval(refresh, REFRESH_MS);

  return () => {
    clearInterval(timer);
    for (const id of timeouts) clearTimeout(id);
    timeouts.clear();
    engine.stopAllLoops();
    engine.stopMusic();
    container.remove();
  };
}
