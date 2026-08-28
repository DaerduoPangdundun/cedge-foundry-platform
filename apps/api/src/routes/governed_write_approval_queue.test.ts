import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapGovernedApprovalQueue } from "./governed_write_approval_queue.js";

describe("governed approval queue projection", () => {
  it("bounds authority resolution and preserves proposal order", async () => {
    let active = 0;
    let peak = 0;
    const proposals = Array.from({ length: 100 }, (_, index) => `proposal-${index}`);

    const governed = await mapGovernedApprovalQueue(proposals, async (proposal, index) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, index % 3 === 0 ? 6 : 2));
      active -= 1;
      return { proposal, index };
    });

    assert.equal(peak, 8);
    assert.deepEqual(governed, proposals.map((proposal, index) => ({ proposal, index })));
  });
});
