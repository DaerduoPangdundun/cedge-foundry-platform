import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import { persistPipelineOutputDatasetArtifacts } from "./output_dataset_persistence.js";
import {
  outputWriteTestArtifact,
  outputWriteTestBinding,
  outputWriteTestService
} from "./output_dataset_write_mode_test_support.js";

test("a confirmed overwrite claims and replaces the selected existing Dataset", async () => {
  const state = outputWriteTestService({ allowReplace: true });
  const existing: PlatformProjectResourceRecord = {
    projectId: "project-1",
    resourceId: "dataset-existing",
    name: "Legacy Parts",
    kind: "file",
    resourceType: "dataset",
    status: "active",
    icon: "panel-table",
    createdAt: "",
    createdBy: "legacy-owner",
    updatedAt: "revision-existing",
    updatedBy: "legacy-owner",
    tags: ["dataset"],
    metadata: { source: "legacy" }
  };
  state.resources.set(existing.resourceId, existing);
  state.files.set(existing.resourceId, [{
    fileId: "legacy-file",
    fileName: "legacy.csv",
    content: Buffer.from("ID,Value\nOLD,legacy\n")
  }]);
  const artifact = outputWriteTestArtifact([["A", "claimed"]], {
    writeMode: "default",
    datasetTarget: {
      resourceId: existing.resourceId,
      claimId: "claim-1",
      status: "requested",
      requestedAt: "2026-08-01T00:00:00.000Z",
      expectedUpdatedAt: existing.updatedAt
    }
  });

  const [persisted] = await persistPipelineOutputDatasetArtifacts(
    state.api,
    outputWriteTestBinding,
    [artifact],
    "builder",
    "execution-claim"
  );

  assert.equal(persisted?.datasetResourceId, existing.resourceId);
  assert.equal(persisted?.datasetTarget?.status, "claimed");
  assert.equal(persisted?.outputContract?.writeResult?.transactionType, "SNAPSHOT");
  assert.equal(state.authorizeCount(), 1);
  assert.equal(state.replaceCount(), 1);
  assert.equal(state.files.get(existing.resourceId)?.length, 1);
  assert.equal(state.files.get(existing.resourceId)?.[0]?.content.toString("utf8"), "ID,Value\nA,claimed\n");
  assert.equal(state.resources.get(existing.resourceId)?.metadata?.pipelineOutputKey, "pipeline-1:output-1");
});
