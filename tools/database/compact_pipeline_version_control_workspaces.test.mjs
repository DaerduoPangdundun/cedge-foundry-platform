import assert from "node:assert/strict";
import test from "node:test";

import {
  parsePipelineWorkspaceGcArgs,
  pipelineWorkspaceGcCandidateSql
} from "./compact_pipeline_version_control_workspaces.mjs";

test("Pipeline workspace GC is age-gated, bounded, and dry-run by default", () => {
  assert.deepEqual(parsePipelineWorkspaceGcArgs([]), {
    execute: false,
    organizationId: "platform",
    spaceId: "platform-default",
    namespace: "foundry-platform",
    minimumAgeHours: 24,
    batchSize: 100,
    maxBatches: 10
  });
  assert.equal(parsePipelineWorkspaceGcArgs(["--yes"]).execute, true);
  assert.throws(() => parsePipelineWorkspaceGcArgs(["--minimum-age-hours", "0"]), /between 1 and 8760/);
  assert.throws(() => parsePipelineWorkspaceGcArgs(["--batch-size", "501"]), /between 1 and 500/);
});

test("Pipeline workspace GC requires zero immutable revision and branch references", () => {
  const sql = pipelineWorkspaceGcCandidateSql();
  assert.match(sql, /not exists[\s\S]*platform_pipeline_version_control_revisions/);
  assert.match(sql, /not exists[\s\S]*platform_pipeline_version_control_branches/);
  assert.match(sql, /created_at < \$4::timestamptz/);
  assert.match(sql, /limit \$5/);
});
