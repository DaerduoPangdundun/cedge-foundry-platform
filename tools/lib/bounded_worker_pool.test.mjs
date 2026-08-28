import assert from "node:assert/strict";
import test from "node:test";
import { boundedConcurrentMap, boundedConcurrency } from "./bounded_worker_pool.mjs";

test("boundedConcurrentMap caps overlap and preserves input order", async () => {
  let active = 0;
  let peak = 0;
  const settled = [];
  const results = await boundedConcurrentMap([4, 3, 2, 1], 2, async (value) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, value * 4));
    active -= 1;
    return value * 10;
  }, async (result, _index, count) => {
    settled.push([result, count]);
  });
  assert.deepEqual(results, [40, 30, 20, 10]);
  assert.equal(peak, 2);
  assert.equal(settled.length, 4);
});

test("boundedConcurrency clamps unsafe batch settings", () => {
  assert.equal(boundedConcurrency(0, 10), 1);
  assert.equal(boundedConcurrency(50, 20), 8);
  assert.equal(boundedConcurrency(4, 2), 2);
});
