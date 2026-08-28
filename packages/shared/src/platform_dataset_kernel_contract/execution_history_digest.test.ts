import assert from "node:assert/strict";
import test from "node:test";
import {
  createPlatformDatasetKernelLogicRunHistoryDigestAccumulatorFromContentDigest,
  platformDatasetKernelLogicRunHistoryContentDigestFromEntries
} from "../platform_dataset_kernel.js";

test("Logic history summaries keep a fixed digest for large entry sets", () => {
  const runEntries = Array.from({ length: 50_000 }, (_, index) =>
    `run-${index}:function-${index % 100}:completed:2026-08-10T00:00:00.000Z`
  );
  const evalRunEntries = Array.from({ length: 25_000 }, (_, index) =>
    `eval-${index}:suite-${index % 20}:function-${index % 100}:passing`
  );

  const forward = platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
    runEntries,
    evalRunEntries
  });
  const reversed = platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
    runEntries: [...runEntries].reverse(),
    evalRunEntries: [...evalRunEntries].reverse()
  });
  const changed = platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
    runEntries: [...runEntries.slice(0, -1), `${runEntries.at(-1)}:changed`],
    evalRunEntries
  });

  assert.equal(forward, reversed);
  assert.notEqual(forward, changed);
  assert.ok(forward.length < 256);
  assert.match(forward, /^lr:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}\|le:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}$/);

  const incremental = createPlatformDatasetKernelLogicRunHistoryDigestAccumulatorFromContentDigest(forward);
  assert.ok(incremental);
  incremental.removeRunEntry(runEntries.at(-1)!);
  incremental.addRunEntry(`${runEntries.at(-1)}:changed`);
  assert.equal(incremental.contentDigest(), changed);
});

test("Logic history summaries preserve explicit empty identities", () => {
  assert.equal(
    platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
      runEntries: [],
      evalRunEntries: []
    }),
    "logic-runs:empty|logic-eval-runs:empty"
  );
});
