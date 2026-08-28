import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineWorkspaceState
} from "#shared/pipeline";
import type {
  PlatformProjectResourceRecord
} from "../../platform/projects/platform_project_contract.js";
import { pipelineVersionControlScopedWorkspace } from "./version_control.js";

const resource = {
  projectId: "project-1",
  resourceId: "pipeline-1",
  resourceType: "data-pipeline",
  name: "Pipeline",
  kind: "file",
  icon: "data-lineage",
  status: "active",
  tags: [],
  createdAt: "2026-07-31T00:00:00.000Z",
  createdBy: "tester",
  updatedAt: "2026-07-31T00:00:00.000Z",
  updatedBy: "tester"
} satisfies PlatformProjectResourceRecord;

function workspace(): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceType: "data-pipeline"
    },
    layout: {},
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localOutputs: [],
    datasetOutputSettings: {
      "output-1": {
        schema: { mode: "inherit", columns: [] },
        expectations: [{
          id: "primary-key",
          kind: "primaryKey",
          columnKeys: ["id", "version"]
        }],
        writeMode: {
          mode: "appendOnlyNewRows",
          primaryKeyColumnKeys: ["id"]
        },
        writeFormat: "csv"
      }
    }
  };
}

test("version-control branch snapshots retain dataset output contracts", () => {
  const scoped = pipelineVersionControlScopedWorkspace(resource, workspace());
  const output = scoped.datasetOutputSettings?.["output-1"];

  assert.deepEqual(output?.expectations, [{
    id: "primary-key",
    kind: "primaryKey",
    columnKeys: ["id", "version"],
    enabled: true
  }]);
  assert.deepEqual(output?.writeMode, {
    mode: "appendOnlyNewRows",
    primaryKeyColumnKeys: ["id"]
  });
});

test("version-control branch snapshots normalize malformed output settings", () => {
  const candidate = workspace();
  (candidate.datasetOutputSettings as unknown as Record<string, unknown>).invalid = "not-an-object";

  const scoped = pipelineVersionControlScopedWorkspace(resource, candidate);
  assert.deepEqual(Object.keys(scoped.datasetOutputSettings ?? {}), ["output-1"]);
});
