import { describe, expect, it } from "vitest";
import {
  MAP_RUNTIME_QUERY_CONCURRENCY,
  mapMapRuntimeQueries,
  settleMapRuntimeQueries
} from "./mapRuntimeQueryScheduler";

describe("Map runtime query scheduler", () => {
  it("bounds active requests and preserves input order", async () => {
    let active = 0;
    let peak = 0;
    const result = await mapMapRuntimeQueries(
      Array.from({ length: 12 }, (_, index) => index),
      async (value) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return value * 2;
      }
    );

    expect(result).toEqual(Array.from({ length: 12 }, (_, index) => index * 2));
    expect(peak).toBe(MAP_RUNTIME_QUERY_CONCURRENCY);
  });

  it("settles every request without exceeding the shared concurrency budget", async () => {
    let active = 0;
    let peak = 0;
    const result = await settleMapRuntimeQueries(
      Array.from({ length: 10 }, (_, index) => index),
      async (value) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        if (value === 3 || value === 7) throw new Error(`failed-${value}`);
        return value;
      }
    );

    expect(peak).toBe(MAP_RUNTIME_QUERY_CONCURRENCY);
    expect(result.map((entry) => entry.status)).toEqual([
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "rejected",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "rejected",
      "fulfilled",
      "fulfilled"
    ]);
  });

  it("shares one concurrency budget across overlapping runtime batches", async () => {
    let active = 0;
    let peak = 0;
    const runBatch = (offset: number) => mapMapRuntimeQueries(
      Array.from({ length: 9 }, (_, index) => offset + index),
      async (value) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active -= 1;
        return value;
      }
    );

    const [first, second] = await Promise.all([runBatch(0), runBatch(100)]);

    expect(first).toEqual(Array.from({ length: 9 }, (_, index) => index));
    expect(second).toEqual(Array.from({ length: 9 }, (_, index) => 100 + index));
    expect(peak).toBe(MAP_RUNTIME_QUERY_CONCURRENCY);
  });
});
