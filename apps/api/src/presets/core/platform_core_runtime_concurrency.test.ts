import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY,
  PLATFORM_CORE_DETAIL_FANOUT_CONCURRENCY,
  mapPlatformCoreCatalogFanout,
  mapPlatformCoreDetailFanout,
  settlePlatformCoreCatalogFanout
} from "./platform_core_runtime_concurrency.js";

describe("Platform Core runtime concurrency", () => {
  it("bounds catalog fanout, preserves order, and isolates failures", async () => {
    let active = 0;
    let peak = 0;
    const results = await settlePlatformCoreCatalogFanout(
      Array.from({ length: 12 }, (_, index) => index),
      async (value) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        if (value === 5) throw new Error("project-five failed");
        return value * 2;
      }
    );

    assert.equal(peak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY);
    assert.deepEqual(results.map((result) => result.status), [
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "rejected",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled"
    ]);
    assert.equal(results[6]?.status === "fulfilled" ? results[6].value : null, 12);
  });

  it("keeps detail expansion below the catalog request budget", async () => {
    let active = 0;
    let peak = 0;
    const results = await mapPlatformCoreDetailFanout(
      Array.from({ length: 9 }, (_, index) => index),
      async (value) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return value;
      }
    );

    assert.deepEqual(results, Array.from({ length: 9 }, (_, index) => index));
    assert.equal(peak, PLATFORM_CORE_DETAIL_FANOUT_CONCURRENCY);
  });

  it("does not share one queue across independent tenant calls", async () => {
    let firstActive = 0;
    let secondActive = 0;
    let combinedPeak = 0;
    const run = (tenant: "first" | "second") => mapPlatformCoreCatalogFanout(
      Array.from({ length: 8 }, (_, index) => index),
      async (value) => {
        if (tenant === "first") firstActive += 1;
        else secondActive += 1;
        combinedPeak = Math.max(combinedPeak, firstActive + secondActive);
        await new Promise((resolve) => setTimeout(resolve, 2));
        if (tenant === "first") firstActive -= 1;
        else secondActive -= 1;
        return value;
      }
    );

    await Promise.all([run("first"), run("second")]);

    assert.equal(combinedPeak, PLATFORM_CORE_CATALOG_FANOUT_CONCURRENCY * 2);
  });
});
