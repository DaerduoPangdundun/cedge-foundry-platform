import { createHash } from "node:crypto";
import { expect, test, vi } from "vitest";
import type { PipelineDeploymentArtifact, PipelineProjectBinding } from "#shared/pipeline";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { publishPipelineMediaSetOutputs } from "./media_set_output.js";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";

const content = Buffer.from("image-bytes");
const binding: PipelineProjectBinding = { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" };
const artifact: PipelineDeploymentArtifact = {
  targetId: "image-output", nodeKind: "localOutput", datasetName: "Clean images", materializedAt: "2026-08-01T00:00:00Z", rowCount: 1, columns: [], rows: [],
  mediaSetOutput: { mediaSetId: "clean-images", title: "Clean images", mediaType: "image", format: "image/png", transactionMode: "transactional" },
  mediaSetItems: [{ fileName: "photo.png", mimeType: "image/png", sizeBytes: content.length, sha256: createHash("sha256").update(content).digest("hex"), contentBase64: content.toString("base64") }],
  provenance: { provider: "test", sourceIds: ["upload-1"], syncIds: [], security: { markings: ["licensed"] }, diagnostics: [] }
};

test("branch deploy returns Media Set evidence without project mutation", async () => {
  const createResource = vi.fn();
  const result = await publishPipelineMediaSetOutputs({ projects: { createResource } as unknown as PlatformProjectService, binding, artifacts: [artifact], actor: "builder", branchName: "feature/media" });
  expect(createResource).not.toHaveBeenCalled();
  expect(result[0]).toMatchObject({ mediaSetId: "clean-images", status: "branchPreview", itemCount: 1 });
});

test("main deploy creates a transactional governed Media Set resource", async () => {
  const missing = Object.assign(new Error("missing"), { status: 404 });
  const createResource = vi.fn(async (_projectId: string, request: Record<string, unknown>) => ({ resource: request, activeView: { transactionId: "tx-media-1" } }));
  const projects = { getResource: vi.fn(async () => { throw missing; }), createResource } as unknown as PlatformProjectService;
  const result = await publishPipelineMediaSetOutputs({ projects, binding, artifacts: [artifact], actor: "builder", branchName: "main" });
  expect(createResource).toHaveBeenCalledWith("project-1", expect.objectContaining({ resourceType: "media-set", metadata: expect.objectContaining({ transactional: true, security: { markings: ["licensed"] } }) }));
  expect(result[0]).toMatchObject({ status: "built", transactionId: "tx-media-1" });
});

test("does not mis-persist Media Set artifacts as tabular Dataset outputs", async () => {
  const createResource = vi.fn();
  const result = await persistPipelineOutputDatasetArtifacts(
    { createResource } as unknown as PlatformProjectService,
    binding,
    [artifact],
    "builder",
    "execution-1"
  );
  expect(createResource).not.toHaveBeenCalled();
  expect(result).toEqual([artifact]);
});
