import assert from "node:assert/strict";
import test from "node:test";

import {
  canceledJob,
  isOldEnough,
  parseMaterializationHistoryArgs,
  sourceSnapshotId
} from "./reconcile_foundry_platform_materialization_history.js";
import type { PlatformMaterializationJobRecord } from "../../apps/api/src/core/persistence/platform_materialization_persistence.js";

const job: PlatformMaterializationJobRecord = {
  jobId: "job-one",
  materializationId: "object-index:retention",
  kind: "object_index_compaction",
  status: "queued",
  target: { kind: "projection", projectionId: "object-index" },
  trigger: "retention",
  requestedAt: "2026-08-01T00:00:00.000Z",
  queuedAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  diagnostics: ["sourceSnapshotId=snapshot-one"]
};

test("history reconciliation is dry-run by default and requires distinct namespaces", () => {
  assert.equal(parseMaterializationHistoryArgs([]).execute, false);
  assert.equal(parseMaterializationHistoryArgs(["--yes"]).execute, true);
  assert.throws(() => parseMaterializationHistoryArgs([
    "--legacy-namespace", "same", "--current-namespace", "same"
  ]));
});

test("candidate helpers require explicit source evidence and age", () => {
  assert.equal(sourceSnapshotId(job), "snapshot-one");
  assert.equal(isOldEnough(job, new Date("2026-08-02T00:00:00.000Z"), 24), true);
  assert.equal(isOldEnough(job, new Date("2026-08-01T23:59:59.000Z"), 24), false);
});

test("canceled jobs preserve identity and audit diagnostics while dropping stale leases", () => {
  const running = {
    ...job,
    status: "running" as const,
    workerId: "worker-one",
    leaseToken: "lease-one",
    leaseUntil: "2026-08-01T00:01:00.000Z"
  };
  const canceled = canceledJob(running, "2026-08-07T00:00:00.000Z", "expired lease");
  assert.equal(canceled.jobId, running.jobId);
  assert.equal(canceled.status, "canceled");
  assert.equal(canceled.workerId, undefined);
  assert.equal(canceled.leaseToken, undefined);
  assert.match(canceled.diagnostics?.join("\n") ?? "", /canceledBy=materialization-history-reconciler/);
});
