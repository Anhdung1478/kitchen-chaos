import type { Page } from "@playwright/test";
import type { DebugMatch } from "./debug";
import { Chef, contentsOf, heldBy, itemOn } from "./kitchen";

// One ramen order in `test-kitchen` (docs/plans/track-content.md Task 4) by key presses, split
// between the chefs so that nobody walks through a chef standing still. Each chef works next to its
// own spawn: chef 1 (2,2) bones and noodles, chef 2 (4,3) chicken, chef 3 (2,3) bowl, pour and serve,
// chef 4 (5,2) egg. With fewer chefs, chef 1 also fetches the egg, and with two chef 2 also does the
// bowl. The pot (3,1) is used only from (3,2), by one chef at a time: each chef waits for the
// previous one to park. Grid (x right, y down):
//
//   ########      n soup bones (2,1)   U stove with pot (3,1)   O serving window (5,1)
//   ##nUgO##      g wheat noodles (4,1)   e eggs (6,2)   R dish rack (1,2)
//   #R1..4e#      K sink (1,3)   T trash (6,3)
//   #K3.2.T#      W bowls (2,4)   B board (3,4)   h chicken (4,4)   D dirty return (5,4)
//   ##WBhD##
//   ########

/** Spawn tile of chef k (k = 1..4) on test-kitchen. */
export const SPAWNS: readonly (readonly [number, number])[] = [
  [2, 2],
  [4, 3],
  [2, 3],
  [5, 2],
];

class Gate {
  readonly opened: Promise<void>;
  open: () => void = () => undefined;
  constructor() {
    this.opened = new Promise((resolve) => {
      this.open = resolve;
    });
  }
}

const holds =
  (slot: number, def: string, state?: string) =>
  (m: DebugMatch): boolean => {
    const item = heldBy(m, slot);
    return item?.def === def && (state === undefined || item.state === state);
  };
const potHolds = (def: string) => (m: DebugMatch) =>
  contentsOf(m, itemOn(m, 3, 1)).some((i) => i.def === def);
const potReady = (m: DebugMatch): boolean => {
  const inside = contentsOf(m, itemOn(m, 3, 1));
  return inside.length === 4 && inside.every((i) => i.state === "cooked");
};

/** From (2,2): soup bones into the pot, ending on (3,2). */
async function bones(c: Chef): Promise<void> {
  await c.face("up");
  await c.interact("takes soup bones", holds(c.slot, "soup-bones"));
  await c.walk([3, 2]);
  await c.face("up");
  await c.interact("bones into the pot", potHolds("soup-bones"));
}

/** From (3,2): noodles from (4,2), back to (3,2), into the pot. */
async function noodles(c: Chef): Promise<void> {
  await c.walk([4, 2]);
  await c.face("up");
  await c.interact("takes wheat noodles", holds(c.slot, "wheat-noodles"));
  await c.walk([3, 2]);
  await c.face("up");
  await c.interact("noodles into the pot", potHolds("wheat-noodles"));
}

async function bonesAndNoodles(c: Chef): Promise<void> {
  await bones(c);
  await noodles(c);
}

/** From (3,2): fetch an egg at (5,2), back to (3,2), into the pot. */
async function fetchEgg(c: Chef): Promise<void> {
  await c.walk([4, 2], [5, 2]);
  await c.face("right");
  await c.interact("takes an egg", holds(c.slot, "egg"));
  await c.walk([4, 2], [3, 2]);
  await c.face("up");
  await c.interact("egg into the pot", potHolds("egg"));
}

/** From spawn 2 (4,3): take, board, chop, pick up; once `potFree`, into the pot from (3,2). */
async function chicken(c: Chef, potFree: Promise<void>): Promise<void> {
  await c.face("down");
  await c.interact("takes chicken", holds(c.slot, "chicken"));
  await c.walk([3, 3]);
  await c.face("down");
  await c.interact("chicken onto the board", (m) => itemOn(m, 3, 4)?.def === "chicken");
  await c.holdPrep("chicken chopped", (m) => itemOn(m, 3, 4)?.state === "chopped");
  await c.interact("picks the chopped chicken up", holds(c.slot, "chicken", "chopped"));
  await potFree;
  await c.walk([3, 2]);
  await c.face("up");
  await c.interact("chicken into the pot", potHolds("chicken"));
}

/** At (2,3): take a bowl. */
async function takeBowl(c: Chef): Promise<void> {
  await c.face("down");
  await c.interact("takes a bowl", holds(c.slot, "bowl"));
}

/** From (2,3) with a bowl: to (3,2), pour once everything is cooked, serve from (5,2). */
async function pourAndServe(c: Chef): Promise<void> {
  await c.walk([3, 3], [3, 2]);
  await c.face("up");
  await c.sampleFrames("cook wait");
  await c.waitFor("everything in the pot cooked", potReady, 30_000);
  await c.interact("pours the ramen into the bowl", (m) => {
    const bowl = heldBy(m, c.slot);
    return bowl?.def === "bowl" && contentsOf(m, bowl).length === 4;
  });
  await c.walk([4, 2], [5, 2]);
  await c.face("up");
  await c.interact("serves at the window", (m) => heldBy(m, c.slot) === null && m.score > 0);
}

/** Chef k for each page: the chef standing on spawn k. */
export async function chefsBySpawn(pages: readonly Page[]): Promise<Chef[]> {
  const chefs: Chef[] = [];
  for (const page of pages) {
    const probe = new Chef("?", page, -1);
    const m = await probe.state();
    const tile = [Math.floor(m.me.x), Math.floor(m.me.y)];
    const k = SPAWNS.findIndex(([x, y]) => x === tile[0] && y === tile[1]);
    if (k < 0) throw new Error(`a chef starts on (${tile.join(", ")}), not on a spawn`);
    chefs[k] = new Chef(`chef ${k + 1}`, page, m.mySlot);
  }
  if (chefs.length !== pages.length || chefs.some((c) => c === undefined)) {
    throw new Error("the chefs are not on spawns 1..n");
  }
  return chefs;
}

/** Runs the split for 2, 3 or 4 chefs (chef k on spawn k) until the order is served. */
export async function cookRamen(chefs: readonly Chef[]): Promise<void> {
  const [c1, c2, c3, c4] = chefs;
  if (c1 === undefined || c2 === undefined) throw new Error("ramen needs at least two chefs");
  const c1Done = new Gate();
  const eggIn = new Gate();
  const chickenIn = new Gate();

  const chef1 = async () => {
    await bonesAndNoodles(c1);
    if (c4 === undefined) {
      await fetchEgg(c1);
      await c1.walk([4, 2], [5, 2], [5, 3]);
      eggIn.open();
    } else {
      await c1.walk([2, 2]);
    }
    c1Done.open();
  };
  const chef4 = async () => {
    if (c4 === undefined) return;
    await c4.face("right");
    await c4.interact("takes an egg", holds(c4.slot, "egg"));
    await c1Done.opened;
    await c4.walk([4, 2], [3, 2]);
    await c4.face("up");
    await c4.interact("egg into the pot", potHolds("egg"));
    await c4.walk([4, 2], [5, 2], [5, 3]);
    eggIn.open();
  };
  const chef2 = async () => {
    await chicken(c2, eggIn.opened);
    if (c3 === undefined) {
      await c2.walk([3, 3], [2, 3]);
      await takeBowl(c2);
      await pourAndServe(c2);
    } else {
      await c2.walk([3, 3], [4, 3]);
      chickenIn.open();
    }
  };
  const chef3 = async () => {
    if (c3 === undefined) return;
    await takeBowl(c3);
    await chickenIn.opened;
    await pourAndServe(c3);
  };
  await Promise.all([chef1(), chef2(), chef3(), chef4()]);
}

/**
 * Two chefs, some five seconds of the match sooner than cookRamen: the chicken, which boils longer than
 * the egg, goes in while chef 1 fetches that. For a spec that has more to do after the serve. Each chef
 * waits until the other is off (3,2); chef 1 ends on (5,3), chef 2 on (5,2).
 */
export async function cookRamenSooner(c1: Chef, c2: Chef): Promise<void> {
  const noodlesIn = new Gate();
  const chickenIn = new Gate();
  const eggIn = new Gate();
  const chef1 = async () => {
    await bonesAndNoodles(c1);
    await c1.walk([4, 2], [5, 2]);
    noodlesIn.open();
    await c1.face("right");
    await c1.interact("takes an egg", holds(c1.slot, "egg"));
    await chickenIn.opened;
    await c1.walk([4, 2], [3, 2]);
    await c1.face("up");
    await c1.interact("egg into the pot", potHolds("egg"));
    await c1.walk([4, 2], [5, 2], [5, 3]);
    eggIn.open();
  };
  const chef2 = async () => {
    await chicken(c2, noodlesIn.opened);
    await c2.walk([3, 3], [2, 3]);
    chickenIn.open();
    await takeBowl(c2);
    await eggIn.opened;
    await pourAndServe(c2);
  };
  await Promise.all([chef1(), chef2()]);
}

/**
 * One chef alone, from spawn 1. The bones boil longest and go in first; each later ingredient
 * reaches the pot before the burn timer of the ones already cooked runs out, which adding it resets.
 */
export async function cookRamenSolo(chef: Chef): Promise<void> {
  await bones(chef);
  await chef.walk([3, 3], [4, 3]);
  await chicken(chef, Promise.resolve());
  await noodles(chef);
  await fetchEgg(chef);
  await chef.walk([3, 3], [2, 3]);
  await takeBowl(chef);
  await pourAndServe(chef);
}
