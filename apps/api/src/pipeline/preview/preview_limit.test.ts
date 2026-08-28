import assert from "node:assert/strict";
import test from "node:test";
import { pipelinePreviewRowLimit } from "./preview_limit.js";

test("Pipeline Builder previews default to the official 500-row ceiling", () => {
  assert.equal(pipelinePreviewRowLimit(undefined), 500);
  assert.equal(pipelinePreviewRowLimit(Number.NaN), 500);
  assert.equal(pipelinePreviewRowLimit(800), 500);
  assert.equal(pipelinePreviewRowLimit(85), 85);
  assert.equal(pipelinePreviewRowLimit(0), 1);
});
