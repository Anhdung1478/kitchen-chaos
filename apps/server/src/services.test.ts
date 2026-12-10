import { describe, expect, it } from "vitest";
import { createServices, disposeServices } from "./services";
import { createUnitTestDeps } from "./testing/deps";

describe("disposeServices", () => {
  it("runs every disposer once, last registered first, and empties the list", () => {
    const services = createServices(createUnitTestDeps());
    const calls: string[] = [];
    services.disposers.push(() => calls.push("first"));
    services.disposers.push(() => calls.push("second"));
    disposeServices(services);
    expect(calls).toEqual(["second", "first"]);
    expect(services.disposers).toEqual([]);
    disposeServices(services);
    expect(calls).toEqual(["second", "first"]);
  });

  it("keeps going past a throwing disposer and reports the failure as an AggregateError", () => {
    const services = createServices(createUnitTestDeps());
    const calls: string[] = [];
    const failure = new Error("stop failed");
    services.disposers.push(() => calls.push("first"));
    services.disposers.push(() => {
      throw failure;
    });
    services.disposers.push(() => calls.push("third"));

    let thrown: unknown;
    try {
      disposeServices(services);
    } catch (error) {
      thrown = error;
    }
    expect(calls).toEqual(["third", "first"]);
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([failure]);
    expect(services.disposers).toEqual([]);
  });
});
