import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import type { PipelineLocalOutputRecord, PipelineWorkspaceState } from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { materializePipelineMediaSetArtifact } from "./media_set_deployment_artifact.js";

const content = Buffer.from("png-content");
const sha256 = createHash("sha256").update(content).digest("hex");
const output: PipelineLocalOutputRecord = {
  id: "local-output:local-upload:upload-1:0",
  sourceNodeId: "local-upload:upload-1:0",
  targetName: "Clean images",
  createdAt: "2026-08-01T00:00:00Z",
  preview: { kind: "unstructured", fileName: "photo.png", mimeType: "image/png", sizeBytes: content.length, columns: [], rows: [], rowCount: 1, datasetName: "photo" },
  mediaSetOutput: { mediaSetId: "clean-images", title: "Clean images", mediaType: "image", format: "image/png", transactionMode: "transactional" }
};
const workspace = { localUploads: [{ resourceId: "upload-1", resourceName: "Upload", uploadedAt: "2026-08-01T00:00:00Z", files: [output.preview] }] } as PipelineWorkspaceState;

function projects() {
  return {
    getResource: async () => ({ resource: { resourceId: "upload-1", metadata: { security: { markings: ["licensed"] } } } }),
    listResourceFiles: async () => ({
      items: [{ fileId: "file-1", fileName: "photo.png", mimeType: "image/png", sizeBytes: content.length, sha256 }],
      page: { limit: 100, nextCursor: null },
    }),
    readResourceFile: async () => ({ content })
  } as unknown as PlatformProjectService;
}

test("materializes a verified unstructured project file as a governed media artifact", async () => {
  const artifact = await materializePipelineMediaSetArtifact({ access: { actor: "builder" }, materializedAt: "2026-08-01T01:00:00Z", output, projectId: "project-1", projects: projects(), workspace });
  expect(artifact.mediaSetItems?.[0]).toMatchObject({ fileName: "photo.png", mimeType: "image/png", sha256 });
  expect(artifact.provenance.security.markings).toEqual(["licensed"]);
});

test("rejects a declared format that does not match the source bytes contract", async () => {
  await expect(materializePipelineMediaSetArtifact({
    access: { actor: "builder" }, materializedAt: "2026-08-01T01:00:00Z", projectId: "project-1", projects: projects(), workspace,
    output: { ...output, mediaSetOutput: { ...output.mediaSetOutput!, format: "image/jpeg" } }
  })).rejects.toThrow(/does not match source MIME type/);
});
