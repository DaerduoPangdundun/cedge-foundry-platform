import assert from "node:assert/strict";
import test from "node:test";

import type { PipelineVersionControlState } from "../../packages/shared/src/pipeline.js";
import {
  migrationProjection,
  parsePipelineVersionControlMigrationArgs
} from "./migrate_pipeline_version_control_state.js";

test("pipeline version-control migration is bounded and dry-run by default", () => {
  assert.deepEqual(parsePipelineVersionControlMigrationArgs([]), {
    execute: false,
    organizationId: "platform",
    spaceId: "platform-default",
    namespace: "foundry-platform",
    batchSize: 100,
    maxResources: 10_000
  });
  assert.equal(parsePipelineVersionControlMigrationArgs(["--yes"]).execute, true);
  assert.throws(
    () => parsePipelineVersionControlMigrationArgs(["--batch-size", "501"]),
    /between 1 and 500/
  );
});

test("pipeline version-control migration projection proves content-addressed de-duplication", () => {
  const state = stateFixture();
  const projection = migrationProjection(state);
  assert.equal(projection.revisionCount, 2);
  assert.equal(projection.uniqueWorkspaceCount, 1);
  assert.ok(projection.uniqueWorkspaceBytes < projection.embeddedStateBytes);
});

function stateFixture(): PipelineVersionControlState {
  const workspace = {
    version: 1 as const,
    projectBinding: {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline",
      resourceName: "Pipeline one"
    },
    layout: {},
    dataConnectionInputs: [],
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [],
    localOutputs: []
  };
  return {
    version: 1,
    defaultBranch: "main",
    branches: [{
      name: "main",
      globalBranchName: "main",
      status: "active",
      protected: false,
      createdAt: "2026-08-07T00:00:00.000Z",
      createdBy: "builder",
      headRevisionId: "revision-two",
      workspace
    }],
    revisions: [{
      revisionId: "revision-one",
      branchName: "main",
      kind: "workspace_saved",
      createdAt: "2026-08-07T00:00:00.000Z",
      createdBy: "builder",
      workspace
    }, {
      revisionId: "revision-two",
      branchName: "main",
      parentRevisionId: "revision-one",
      kind: "workspace_saved",
      createdAt: "2026-08-07T00:01:00.000Z",
      createdBy: "builder",
      workspace: structuredClone(workspace)
    }],
    proposals: [],
    fallbackBranches: [],
    approvalRequired: false,
    proposalTemplate: ""
  };
}
