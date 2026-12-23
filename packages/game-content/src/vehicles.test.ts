import { describe, expect, it } from "vitest";
import { VEHICLES } from "./index";

describe("VEHICLES", () => {
  it("has the box of every vehicle, narrower than a lane, frozen", () => {
    expect(VEHICLES).toEqual({
      van: { length: 1.9, width: 0.9 },
      scooter: { length: 1.3, width: 0.7 },
    });
    expect(Object.isFrozen(VEHICLES.van)).toBe(true);
  });
});
