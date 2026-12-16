import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { newMatch } from "../testing/match";
import { spawnOrder, tickOrders } from "./orders";
import type { Order } from "./types";

useFixtureContent();

function order(id: number, recipeId: string, spawnTick: number, durationTicks: number): Order {
  return { id, recipeId, spawnTick, durationTicks, expiresAtTick: spawnTick + durationTicks };
}

describe("spawnOrder", () => {
  it("creates order 1 with the profile-scaled deadline and emits orderNew", () => {
    const state = newMatch();
    state.tick = 181;
    state.profile = { ...state.profile, recipeWeights: { "fried-rice": 1 } };
    const events: GameEvent[] = [];
    const o = spawnOrder(state, events);
    expect(o).toEqual({
      id: 1,
      recipeId: "fried-rice",
      spawnTick: 181,
      durationTicks: 4800,
      expiresAtTick: 4981,
    });
    expect(state.orders).toEqual([o]);
    expect(state.nextOrderId).toBe(2);
    expect(state.lastRecipeId).toBe("fried-rice");
    expect(events).toEqual([{ e: "orderNew", id: 1, recipeId: "fried-rice" }]);
  });

  it("scales the deadline by deadlineMultiplier", () => {
    const state = newMatch();
    state.profile = {
      ...state.profile,
      recipeWeights: { "fried-rice": 1 },
      deadlineMultiplier: 1.5,
    };
    expect(spawnOrder(state, []).durationTicks).toBe(7200);
  });
});

describe("tickOrders", () => {
  it("spawns into an empty list and leaves nextOrderTick alone", () => {
    const state = newMatch();
    state.tick = 181;
    const events: GameEvent[] = [];
    tickOrders(state, events);
    expect(state.orders).toHaveLength(1);
    expect(state.nextOrderTick).toBe(181);
    expect(events.map((e) => e.e)).toEqual(["orderNew"]);
  });

  it("does not spawn before nextOrderTick", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 4800));
    state.nextOrderId = 2;
    state.nextOrderTick = 1000;
    state.tick = 999;
    tickOrders(state, []);
    expect(state.orders).toHaveLength(1);
    expect(state.nextOrderTick).toBe(1000);
  });

  it("spawns at nextOrderTick when there is room and advances by orderInterval", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 4800));
    state.nextOrderId = 2;
    state.nextOrderTick = 1000;
    state.tick = 1000;
    tickOrders(state, []);
    expect(state.orders).toHaveLength(2);
    expect(state.nextOrderTick).toBe(2200);
  });

  it("does not spawn when full but still advances nextOrderTick", () => {
    const state = newMatch();
    const max = state.profile.maxActiveOrders;
    for (let i = 1; i <= max; i++) state.orders.push(order(i, "fried-rice", 0, 4800));
    state.nextOrderId = max + 1;
    state.nextOrderTick = 1000;
    state.tick = 1000;
    const events: GameEvent[] = [];
    tickOrders(state, events);
    expect(state.orders).toHaveLength(max);
    expect(state.nextOrderTick).toBe(2200);
    expect(events).toEqual([]);
  });

  it("expires at t === expiresAtTick with a penalty of 10 and resets the combo", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 500), order(2, "banh-mi", 0, 4800));
    state.nextOrderId = 3;
    state.nextOrderTick = 99999;
    state.scoring.score = 30;
    state.scoring.combo = 3;
    state.tick = 499;
    tickOrders(state, []);
    expect(state.orders).toHaveLength(2);
    state.tick = 500;
    const events: GameEvent[] = [];
    tickOrders(state, events);
    expect(state.orders.map((o) => o.id)).toEqual([2]);
    expect(events).toEqual([{ e: "orderExpired", id: 1, penalty: 10 }]);
    expect(state.scoring.score).toBe(20);
    expect(state.scoring.combo).toBe(1);
    expect(state.scoring.ordersFailed).toBe(1);
  });

  it("caps the penalty at the score", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 10), order(2, "fried-rice", 0, 4800));
    state.nextOrderTick = 99999;
    state.scoring.score = 4;
    state.tick = 10;
    const events: GameEvent[] = [];
    tickOrders(state, events);
    expect(events).toEqual([{ e: "orderExpired", id: 1, penalty: 4 }]);
    expect(state.scoring.score).toBe(0);
  });

  it("spawns a replacement in the same call, after the expiry", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 10));
    state.nextOrderId = 2;
    state.nextOrderTick = 99999;
    state.tick = 10;
    const events: GameEvent[] = [];
    tickOrders(state, events);
    expect(events.map((e) => e.e)).toEqual(["orderExpired", "orderNew"]);
    expect(state.orders.map((o) => o.id)).toEqual([2]);
  });

  it("never exceeds maxActiveOrders over 20000 ticks with no serves", () => {
    const state = newMatch({ slots: [0, 1, 2, 3] });
    const max = state.profile.maxActiveOrders;
    state.nextOrderTick = 181;
    for (let t = 181; t < 20181; t++) {
      state.tick = t;
      tickOrders(state, []);
      expect(state.orders.length).toBeLessThanOrEqual(max);
    }
  });

  it("expires two orders in one call, in list order, each penalty applied in sequence", () => {
    const state = newMatch();
    state.orders.push(
      order(1, "fried-rice", 0, 10),
      order(2, "banh-mi", 0, 10),
      order(3, "fried-rice", 0, 4800),
    );
    state.nextOrderId = 4;
    state.nextOrderTick = 99999;
    state.scoring.score = 15;
    state.tick = 10;
    const events: GameEvent[] = [];
    tickOrders(state, events);
    expect(events).toEqual([
      { e: "orderExpired", id: 1, penalty: 10 },
      { e: "orderExpired", id: 2, penalty: 5 },
    ]);
    expect(state.scoring.score).toBe(0);
    expect(state.scoring.ordersFailed).toBe(2);
    expect(state.orders.map((x) => x.id)).toEqual([3]);
  });
});

describe("rng draws", () => {
  function counted(state: ReturnType<typeof newMatch>): { draws: () => number } {
    const inner = state.rng;
    let n = 0;
    state.rng = {
      next: () => {
        n += 1;
        return inner.next();
      },
      int: (k: number) => Math.floor(state.rng.next() * k),
    };
    return { draws: () => n };
  }

  it("draws once per spawned order", () => {
    const state = newMatch();
    const c = counted(state);
    spawnOrder(state, []);
    expect(c.draws()).toBe(1);
  });

  it("draws nothing on a tick with no spawn", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 4800));
    state.nextOrderTick = 1000;
    state.tick = 500;
    const c = counted(state);
    tickOrders(state, []);
    expect(c.draws()).toBe(0);
  });

  it("draws nothing when the spawn slot is skipped because the list is full", () => {
    const state = newMatch();
    for (let i = 1; i <= state.profile.maxActiveOrders; i++) {
      state.orders.push(order(i, "fried-rice", 0, 4800));
    }
    state.nextOrderTick = 1000;
    state.tick = 1000;
    const c = counted(state);
    tickOrders(state, []);
    expect(c.draws()).toBe(0);
  });

  it("draws nothing on an expiry without a replacement, once when one spawns", () => {
    const state = newMatch();
    state.orders.push(order(1, "fried-rice", 0, 10), order(2, "fried-rice", 0, 4800));
    state.nextOrderTick = 99999;
    state.tick = 10;
    const c = counted(state);
    tickOrders(state, []);
    expect(c.draws()).toBe(0);
    state.orders = [order(3, "fried-rice", 0, 10)];
    tickOrders(state, []);
    expect(c.draws()).toBe(1);
  });
});
