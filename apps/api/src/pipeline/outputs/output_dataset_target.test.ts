import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import type { PlatformProjectResourceRecord, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { preparePipelineOutputDatasetTarget } from "./output_dataset_target.js";

const existing: PlatformProjectResourceRecord = {
  projectId: "project-1",
  resourceId: "dataset-existing",
  name: "Existing Dataset",
  kind: "file",
  resourceType: "dataset",
  status: "active",
  icon: "panel-table",
  createdAt: "2026-07-01T00:00:00.000Z",
  createdBy: "owner",
  updatedAt: "revision-7",
  updatedBy: "owner",
  tags: ["dataset"],
  metadata: { source: "manual" }
};

function artifact(status: "requested" | "claimed" = "requested"): PipelineDeploymentArtifact {
  return {
    targetId: "output-1",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: 1,
    columns: [{ key: "id", label: "ID", type: "String" }],
    rows: [["part-1"]],
    datasetTarget: {
      resourceId: existing.resourceId,
      claimId: "claim-1",
      status,
      requestedAt: "2026-08-01T00:00:00.000Z",
      expectedUpdatedAt: existing.updatedAt,
      ...(status === "claimed" ? { claimedAt: "2026-08-01T00:01:00.000Z" } : {})
    },
    provenance: { provider: "test", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
  };
}

function service(authorizations: string[]): PlatformProjectService {
  return {
    authorizeResource: async (_projectId, resourceId, action) => {
      authorizations.push(`${resourceId}:${action}`);
      return { ok: true, kind: "platform_project_resource", generatedAt: "", resource: existing };
    }
  } as PlatformProjectService;
}

test("a fresh overwrite request requires update authorization and records the previous owner", async () => {
  const authorizations: string[] = [];
  const result = await preparePipelineOutputDatasetTarget({
    projects: service(authorizations),
    binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
    artifact: artifact(),
    existing: { ...existing, metadata: { pipelineOutputKey: "another-pipeline:output" } },
    actor: "builder",
    accessOptions: { organizationId: "org-1" },
    dataBranchName: "main",
    ownershipKey: "pipeline-1:output-1",
    ownershipMetadataKey: "pipelineOutputKey"
  });
  assert.deepEqual(authorizations, ["dataset-existing:update"]);
  assert.equal(result.claimRequested, true);
  assert.equal(result.artifact.datasetTarget?.status, "claimed");
  assert.equal(result.artifact.datasetTarget?.previousOwnershipKey, "another-pipeline:output");
});

test("a stale overwrite confirmation fails closed", async () => {
  await assert.rejects(
    preparePipelineOutputDatasetTarget({
      projects: service([]),
      binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      artifact: artifact(),
      existing: { ...existing, updatedAt: "revision-8" },
      actor: "builder",
      accessOptions: {},
      dataBranchName: "main",
      ownershipKey: "pipeline-1:output-1",
      ownershipMetadataKey: "pipelineOutputKey"
    }),
    (error: unknown) => (error as { status?: number }).status === 409
  );
});

test("a consumed claim cannot be reused when target ownership evidence changed", async () => {
  await assert.rejects(
    preparePipelineOutputDatasetTarget({
      projects: service([]),
      binding: { projectId: "project-1", resourceId: "pipeline-1", resourceType: "data-pipeline" },
      artifact: artifact("claimed"),
      existing,
      actor: "builder",
      accessOptions: {},
      dataBranchName: "main",
      ownershipKey: "pipeline-1:output-1",
      ownershipMetadataKey: "pipelineOutputKey"
    }),
    (error: unknown) => (error as { status?: number }).status === 409
  );
});
