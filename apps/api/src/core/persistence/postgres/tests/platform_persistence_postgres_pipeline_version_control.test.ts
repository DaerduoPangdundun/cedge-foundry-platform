import assert from "node:assert/strict";
import { test } from "node:test";
import type { PipelineVersionControlState, PipelineWorkspaceState } from "#shared/pipeline";
import { replacePostgresPipelineVersionControlState } from "../domains/platform_persistence_postgres_pipeline_version_control.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";

test("Pipeline version control workspace writes stay within bounded JSONB parameters", async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes("returning state_revision")) return { rows: [{ state_revision: 1 }] };
      if (sql.includes("join platform_pipeline_version_control_workspaces stored")) {
        return { rows: [{ count: jsonRows(params[0]).length }] };
      }
      if (sql.includes(")::int as matching")) {
        return { rows: [{ matching: jsonRows(params[0]).length }] };
      }
      if (sql.includes("select count(*)::int as count from platform_pipeline_version_control_revisions")) {
        return { rows: [{ count: 3 }] };
      }
      if (sql.includes("select count(*)::int as count from platform_pipeline_version_control_branches")) {
        return { rows: [{ count: 1 }] };
      }
      if (sql.includes("select count(*)::int as count from platform_pipeline_version_control_proposals")) {
        return { rows: [{ count: 0 }] };
      }
      return { rows: [] };
    }
  };

  const workspaces = Array.from({ length: 3 }, (_, index) => workspace(index));
  const state: PipelineVersionControlState = {
    version: 1,
    defaultBranch: "main",
    branches: [{
      name: "main",
      globalBranchName: "main",
      status: "active",
      protected: false,
      createdAt: "2026-08-09T00:00:00.000Z",
      createdBy: "builder",
      headRevisionId: "revision-2",
      workspace: workspaces[2]!
    }],
    revisions: workspaces.map((item, index) => ({
      revisionId: `revision-${index}`,
      branchName: "main",
      ...(index ? { parentRevisionId: `revision-${index - 1}` } : {}),
      kind: "workspace_saved" as const,
      createdAt: `2026-08-09T00:00:0${index}.000Z`,
      createdBy: "builder",
      workspace: item
    })),
    proposals: [],
    fallbackBranches: [],
    approvalRequired: false,
    proposalTemplate: ""
  };

  const revision = await replacePostgresPipelineVersionControlState(client as never, {
    kind: "pipeline-version-control.state.replace",
    organizationId: "org-one",
    spaceId: "space-one",
    namespace: "foundry-platform",
    projectId: "project-one",
    resourceId: "pipeline-one",
    expectedStateRevision: 0,
    state,
    updatedAt: "2026-08-09T00:00:03.000Z",
    updatedBy: "builder"
  });

  assert.equal(revision, 1);
  const workspaceInserts = queries.filter((query) =>
    query.sql.includes("insert into platform_pipeline_version_control_workspaces")
  );
  assert.deepEqual(workspaceInserts.map((query) => jsonRows(query.params[0]).length), [2, 1]);
  for (const query of workspaceInserts) {
    assert.ok(Buffer.byteLength(String(query.params[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES);
  }
  const workspaceVerifications = queries.filter((query) =>
    query.sql.includes("join platform_pipeline_version_control_workspaces stored")
  );
  assert.deepEqual(
    workspaceVerifications.map((query) => query.params[0]),
    workspaceInserts.map((query) => query.params[0])
  );
});

function workspace(index: number): PipelineWorkspaceState {
  return {
    version: 1,
    projectBinding: {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline",
      resourceName: `${index}-${"x".repeat(3 * 1024 * 1024)}`
    },
    layout: {},
    dataConnectionInputs: [],
    localUploads: [],
    localTransforms: [],
    localJoins: [],
    localUnions: [],
    localOutputs: []
  };
}

function jsonRows(value: unknown): unknown[] {
  return JSON.parse(String(value)) as unknown[];
}
