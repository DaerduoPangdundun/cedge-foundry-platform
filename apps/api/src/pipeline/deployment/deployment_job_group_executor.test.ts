import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { materializePipelineJobGroupOutputs } from "./deployment_job_group_executor.js";

describe("Pipeline deployment job group executor", () => {
  it("bounds materialization fanout and preserves output order", async () => {
    let active = 0;
    let peak = 0;
    const outputIds = Array.from({ length: 17 }, (_, index) => `output-${index}`);

    const artifacts = await materializePipelineJobGroupOutputs(outputIds, async (outputId, index) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, index % 3 === 0 ? 8 : 2));
      active -= 1;
      return { outputId, index };
    });

    assert.equal(peak, 4);
    assert.deepEqual(artifacts, outputIds.map((outputId, index) => ({ outputId, index })));
  });
});
