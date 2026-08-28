import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mapMarketplaceReadLookups,
  MARKETPLACE_READ_LOOKUP_CONCURRENCY
} from "./marketplace_read_concurrency.js";

test("marketplace read lookups are bounded and preserve input order", async () => {
  const items = Array.from({ length: 24 }, (_, index) => index);
  let activeLookups = 0;
  let peakLookups = 0;

  const results = await mapMarketplaceReadLookups(items, async (item) => {
    activeLookups += 1;
    peakLookups = Math.max(peakLookups, activeLookups);
    await Promise.resolve();
    activeLookups -= 1;
    return `result-${item}`;
  });

  assert.equal(peakLookups, MARKETPLACE_READ_LOOKUP_CONCURRENCY);
  assert.deepEqual(results, items.map((item) => `result-${item}`));
});
