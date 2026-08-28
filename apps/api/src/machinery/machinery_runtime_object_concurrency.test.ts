import { describe, expect, it } from "vitest";
import type { PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import {
  MACHINERY_RUNTIME_OBJECT_OPERATION_CONCURRENCY,
  machineryRuntimeObjectService,
} from "./machinery_runtime_object_concurrency.js";

describe("Machinery runtime Object service concurrency", () => {
  it("shares one bounded lane across concurrent runtime requests", async () => {
    let active = 0;
    let maximumActive = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const objects = {
      aggregate: async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await gate;
        active -= 1;
        return { buckets: [], totalObjects: 0 };
      },
    } as unknown as PlatformObjectService;

    const firstRequest = machineryRuntimeObjectService(objects);
    const secondRequest = machineryRuntimeObjectService(objects);
    expect(secondRequest).toBe(firstRequest);

    const requests = Array.from({ length: 12 }, () => firstRequest.aggregate!({
      objectTypeId: "PortCall",
      metric: { operation: "count" },
    }));
    await Promise.resolve();

    expect(active).toBe(MACHINERY_RUNTIME_OBJECT_OPERATION_CONCURRENCY);
    release();
    await Promise.all(requests);
    expect(maximumActive).toBe(MACHINERY_RUNTIME_OBJECT_OPERATION_CONCURRENCY);
  });
});
