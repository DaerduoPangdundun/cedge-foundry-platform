import assert from "node:assert/strict";
import { test } from "node:test";
import {
  platformDatasetKernelFixedCollectionDigest,
  platformDatasetKernelFixedValueDigest
} from "./platform_dataset_kernel_fixed_digest.js";

test("Dataset Kernel fixed value digests are canonical and bounded", () => {
  const first = platformDatasetKernelFixedValueDigest("fixture", {
    nested: { b: 2, a: 1 },
    values: ["one", "two"]
  });
  const reordered = platformDatasetKernelFixedValueDigest("fixture", {
    values: ["one", "two"],
    nested: { a: 1, b: 2 }
  });

  assert.equal(first, reordered);
  assert.match(first, /^fixture:fnv1a128:[0-9a-f]{32}$/);
});

test("Dataset Kernel fixed collection digests are order independent", () => {
  const first = platformDatasetKernelFixedCollectionDigest("fixture-set", ["a", "b", "c"]);
  const reordered = platformDatasetKernelFixedCollectionDigest("fixture-set", ["c", "a", "b"]);

  assert.equal(first, reordered);
  assert.match(first, /^fixture-set:fnv1a128:[0-9a-f]{32}$/);
});

test("Dataset Kernel fixed digests reject pathological nesting", () => {
  let value: unknown = "leaf";
  for (let depth = 0; depth < 130; depth += 1) value = [value];
  assert.throws(
    () => platformDatasetKernelFixedValueDigest("fixture", value),
    /exceeds the 128-level nesting limit/
  );
});

test("Dataset Kernel fixed digests reject cyclic values immediately", () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  assert.throws(
    () => platformDatasetKernelFixedValueDigest("fixture", cyclic),
    /cyclic reference/
  );
});
