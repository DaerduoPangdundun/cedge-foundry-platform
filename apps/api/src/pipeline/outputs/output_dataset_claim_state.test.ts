import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineDeploymentArtifact, PipelineWorkspaceState } from "#shared/pipeline";
import { pipelineWorkspaceAfterDatasetClaims } from "./output_dataset_claim_state.js";

test("successful ownership evidence consumes the one-time workspace claim", () => {
  const overwriteDataset = {
    resourceId: "dataset-existing",
    claimId: "claim-1",
    status: "requested" as const,
    requestedAt: "2026-08-01T00:00:00.000Z",
    expectedUpdatedAt: "revision-7"
  };
  const workspace = {
    version: 1,
    projectBinding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    datasetOutputSettings: { "output-1": { overwriteDataset } }
  } satisfies PipelineWorkspaceState;
  const artifact = {
    targetId: "output-1",
    datasetTarget: { ...overwriteDataset, status: "claimed", claimedAt: "2026-08-01T00:01:00.000Z" }
  } as PipelineDeploymentArtifact;
  const updated = pipelineWorkspaceAfterDatasetClaims(workspace, [artifact]);
  assert.equal(updated.datasetOutputSettings?.["output-1"]?.overwriteDataset?.status, "claimed");
  assert.equal(updated.datasetOutputSettings?.["output-1"]?.overwriteDataset?.claimedAt, "2026-08-01T00:01:00.000Z");
});
