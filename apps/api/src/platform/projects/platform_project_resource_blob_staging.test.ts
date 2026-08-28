import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformProjectResourceFileBlob } from "./platform_project_resource_file_persistence.js";
import { stageProjectResourceFileBlobsWithStore } from "./platform_project_resource_blob_staging.js";

describe("project resource blob staging", () => {
  it("bounds blob writes and preserves file order and tenant metadata", async () => {
    let active = 0;
    let peak = 0;
    const files = Array.from({ length: 10 }, (_, index): PlatformProjectResourceFileBlob => ({
      projectId: "project-one",
      resourceId: "resource-one",
      fileId: `file-${index}`,
      fileName: `file-${index}.bin`,
      sizeBytes: 1,
      sha256: `${index}`.padStart(64, "0"),
      content: Buffer.from([index]),
      createdAt: "2026-08-13T00:00:00.000Z",
      createdBy: "tester"
    }));
    const store = {
      write: async (input) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, Number(input.content[0]) % 3 === 0 ? 8 : 2));
        active -= 1;
        return {
          backend: "local-fs" as const,
          blobRef: `blob:${input.metadata?.fileId}`,
          metadata: input.metadata ?? {},
          sha256: "0".repeat(64),
          sizeBytes: input.content.byteLength
        };
      }
    } satisfies Pick<PlatformBlobStore, "write">;

    const staged = await stageProjectResourceFileBlobsWithStore(
      store,
      "project-resource-files",
      files,
      { organizationId: "org-one", spaceId: "space-one" }
    );

    assert.equal(peak, 4);
    assert.deepEqual(staged.map(({ fileId }) => fileId), files.map(({ fileId }) => fileId));
    assert.deepEqual(staged[0]?.storage, {
      kind: "blob-ref",
      blobRef: "blob:file-0",
      metadata: {
        projectId: "project-one",
        resourceId: "resource-one",
        fileId: "file-0",
        organizationId: "org-one",
        spaceId: "space-one"
      }
    });
  });
});
