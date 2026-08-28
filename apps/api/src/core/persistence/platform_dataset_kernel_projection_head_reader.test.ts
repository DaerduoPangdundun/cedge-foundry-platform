import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { visitAllPlatformDatasetKernelProjectionHeadPages } from "./platform_dataset_kernel_projection_head_reader.js";

describe("DatasetKernel projection head reader", () => {
  it("fails closed when the projection-head cursor does not advance", async () => {
    await assert.rejects(
      visitAllPlatformDatasetKernelProjectionHeadPages(
        {
          listLatestPage: async () => ({
            items: [],
            nextCursor: "dataset-stalled"
          })
        },
        { namespace: "runtime-one", limit: 1000 },
        () => undefined
      ),
      /projection head pagination cursor did not advance/
    );
  });
});
