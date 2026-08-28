import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapWithConcurrency, settleMapWithConcurrency } from "./platform_concurrency.js";

describe("platform concurrency limits", () => {
  it("bounds active work while preserving input order", async () => {
    let active = 0;
    let maximumActive = 0;
    const results = await mapWithConcurrency([5, 4, 3, 2, 1], 2, async (value) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, value));
      active -= 1;
      return value * 10;
    });

    assert.equal(maximumActive, 2);
    assert.deepEqual(results, [50, 40, 30, 20, 10]);
  });

  it("normalizes invalid concurrency and propagates mapper failures", async () => {
    let active = 0;
    let maximumActive = 0;
    await assert.rejects(
      mapWithConcurrency([1, 2, 3], Number.POSITIVE_INFINITY, async (value) => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        try {
          if (value === 2) throw new Error("mapped read failed");
          return value;
        } finally {
          active -= 1;
        }
      }),
      /mapped read failed/
    );
    assert.equal(maximumActive, 1);
  });

  it("settles every item without exceeding the requested concurrency", async () => {
    let active = 0;
    let maximumActive = 0;
    const visited: number[] = [];
    const results = await settleMapWithConcurrency([5, 4, 3, 2, 1], 2, async (value) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, value));
        visited.push(value);
        if (value === 3) throw new Error("isolated read failure");
        return value * 10;
      } finally {
        active -= 1;
      }
    });

    assert.equal(maximumActive, 2);
    assert.deepEqual(visited.sort((left, right) => left - right), [1, 2, 3, 4, 5]);
    assert.deepEqual(results.map((result) => result.status), [
      "fulfilled",
      "fulfilled",
      "rejected",
      "fulfilled",
      "fulfilled"
    ]);
    assert.deepEqual(results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []), [50, 40, 20, 10]);
    assert.match(String(results[2]?.status === "rejected" ? results[2].reason : ""), /isolated read failure/);
  });
});
