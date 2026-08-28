// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";
import {
  mapPerformanceSnapshot,
  measureMapPerformance,
  resetMapPerformanceForTests
} from "./mapPerformance";

describe("Map performance diagnostics", () => {
  beforeEach(() => resetMapPerformanceForTests());

  it("publishes bounded stage details to Performance API and live diagnostics", async () => {
    const result = await measureMapPerformance(
      "catalog",
      { operation: "ontology_catalog" },
      async () => ({ count: 12 }),
      (value) => ({ objectTypeCount: value.count })
    );

    expect(result).toEqual({ count: 12 });
    expect(mapPerformanceSnapshot()).toEqual([
      expect.objectContaining({
        name: "foundry.map.catalog",
        stage: "catalog",
        status: "completed",
        details: {
          operation: "ontology_catalog",
          objectTypeCount: 12
        }
      })
    ]);
    expect(window.__FOUNDRY_MAP_PERFORMANCE__).toHaveLength(1);
  });

  it("records failed stages without swallowing the original error", async () => {
    await expect(measureMapPerformance(
      "function",
      { operation: "style" },
      async () => {
        throw new Error("Function failed");
      }
    )).rejects.toThrow("Function failed");

    expect(mapPerformanceSnapshot()[0]).toEqual(expect.objectContaining({
      stage: "function",
      status: "failed"
    }));
  });
});
