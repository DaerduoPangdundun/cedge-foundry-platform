import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionSourceMirrorRunRecord
} from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createDataConnectionSourceMirrorStore,
  dataConnectionMirrorSchemaSnapshotsResponse,
  dataConnectionSourceMirrorCheckpointFromRun,
  dataConnectionSourceMirrorCheckpointsResponse,
  dataConnectionSourceMirrorGovernanceResponse,
  dataConnectionSourceMirrorGovernanceSummary,
  dataConnectionSourceMirrorFromRun,
  dataConnectionSourceMirrorHealthResponse,
  dataConnectionSourceMirrorHealthSummary,
  dataConnectionSourceMirrorRunsResponse,
  dataConnectionSourceMirrorsResponse
} from "./source_mirror_store.js";

describe("Data Connection source mirror store", () => {
  it("persists mirror state, history, checkpoints, and events in the calling tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "source-mirror-tenants" },
      persistence
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await store.writeRun(sourceMirrorRunRecord({ sourceName: "Tenant A" }), tenantA);
    await store.writeRun(sourceMirrorRunRecord({ sourceName: "Tenant B" }), tenantB);

    assert.deepEqual(
      (await store.listRunsPage({ ...tenantA, projectId: "demo-project", limit: 10 })).runs.map((run) => run.sourceName),
      ["Tenant A"]
    );
    assert.deepEqual(
      (await store.listRunsPage({ ...tenantB, projectId: "demo-project", limit: 10 })).runs.map((run) => run.sourceName),
      ["Tenant B"]
    );
    assert.deepEqual((await store.listRunsPage({ projectId: "demo-project", limit: 10 })).runs, []);
    assert.equal((await store.listMirrors(10, { ...tenantA, projectId: "demo-project" })).length, 1);
    assert.equal((await store.listCheckpointsPage({ ...tenantA, projectId: "demo-project", limit: 10 })).checkpoints.length, 1);
    assert.equal((await persistence.listEvents?.({
      namespace: "source-mirror-tenants",
      area: "data-connection",
      ...tenantA,
      eventTypes: ["data_connection.source_mirror_run.recorded"]
    }))?.length, 1);
    assert.deepEqual(await persistence.listEvents?.({
      namespace: "source-mirror-tenants",
      area: "data-connection",
      eventTypes: ["data_connection.source_mirror_run.recorded"]
    }), []);
  });

  it("persists worker checkpoint updates in the calling tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "source-mirror-checkpoint-tenants" },
      persistence
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const checkpoint = dataConnectionSourceMirrorCheckpointFromRun(sourceMirrorRunRecord());

    await store.writeCheckpoint({ ...checkpoint, status: "ready" }, tenantA);
    await store.writeCheckpoint({ ...checkpoint, status: "paused" }, tenantB);

    assert.equal((await store.getCheckpoint(checkpoint.checkpointId, tenantA))?.status, "ready");
    assert.equal((await store.getCheckpoint(checkpoint.checkpointId, tenantB))?.status, "paused");
    assert.equal(await store.getCheckpoint(checkpoint.checkpointId), undefined);
  });

  it("rejects unbounded source mirror summaries before fallback list reads", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await assert.rejects(
      () => store.health({}),
      /source mirror health summary requires bounded scope or global=true/
    );
    await assert.rejects(
      () => store.governance({ sourceInstanceId: "source-one:instance" }),
      /source mirror governance summary requires bounded scope or global=true/
    );

    const health = await store.health({ global: true });
    assert.equal(health.kind, "data_connection_source_mirror_health");
  });

  it("marks mirror health critical immediately when its recurring sync schedule circuit is open", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "source-mirror-schedule-health";
    const store = createDataConnectionSourceMirrorStore({ storage: { namespace }, persistence });
    await store.writeRun(sourceMirrorRunRecord({
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      finishedAt: "2026-08-01T00:00:00.000Z"
    }));
    await persistence.writeBatch([{
      kind: "data-connection.sync-schedule.upsert",
      namespace,
      schedule: {
        scheduleId: "schedule-source-postgres-demo",
        projectId: "demo-project",
        syncId: "sync-support-requests",
        syncName: "Support requests",
        sourceId: "source-postgres-demo",
        sourceName: "Postgres demo",
        status: "blocked",
        schedule: "Every hour",
        intervalMs: 60 * 60 * 1000,
        nextRunAt: "2026-08-01T01:00:00.000Z",
        lastRunAt: "2026-08-01T00:00:00.000Z",
        lastStatus: "blocked",
        dryRun: false,
        consecutiveFailures: 3,
        lastFailureAt: "2026-08-01T00:00:00.000Z",
        blockerKind: "operational_policy",
        diagnostics: ["Circuit opened after three failures."],
        createdAt: "2026-07-31T00:00:00.000Z",
        updatedAt: "2026-08-01T00:00:00.000Z"
      }
    }]);

    const health = await store.health({
      projectId: "demo-project",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      staleAfterSeconds: 90 * 24 * 60 * 60
    });

    assert.equal(health.health.status, "critical");
    assert.equal(health.health.reasons.includes("sync_schedule_circuit_open"), true);
    assert.deepEqual(health.summary.syncSchedules, {
      total: 1,
      active: 0,
      paused: 0,
      blocked: 1,
      due: 0,
      maxConsecutiveFailures: 3,
      latestRunAt: "2026-08-01T00:00:00.000Z",
      latestFailureAt: "2026-08-01T00:00:00.000Z"
    });
  });

  it("does not alert on-demand mirrors solely because their last run is old", () => {
    const mirror = dataConnectionSourceMirrorFromRun(sourceMirrorRunRecord({
      finishedAt: "2026-06-20T00:00:00.000Z"
    }));
    const summary = dataConnectionSourceMirrorHealthSummary(
      [mirror],
      [],
      [],
      {
        staleAfterSeconds: 60,
        now: new Date("2026-06-20T01:00:00.000Z")
      }
    );
    const health = dataConnectionSourceMirrorHealthResponse({
      ...summary,
      syncSchedules: {
        total: 0,
        active: 0,
        paused: 0,
        blocked: 0,
        due: 0,
        maxConsecutiveFailures: 0
      }
    }, 60);

    assert.equal(health.summary.staleMirrors, 1);
    assert.equal(health.health.status, "healthy");
    assert.deepEqual(health.health.reasons, ["on_demand_mirrors"]);
  });

  it("keeps stale mirrors as an attention signal when an active cadence exists", () => {
    const mirror = dataConnectionSourceMirrorFromRun(sourceMirrorRunRecord({
      finishedAt: "2026-06-20T00:00:00.000Z"
    }));
    const summary = dataConnectionSourceMirrorHealthSummary(
      [mirror],
      [],
      [],
      {
        staleAfterSeconds: 60,
        now: new Date("2026-06-20T01:00:00.000Z")
      }
    );
    const health = dataConnectionSourceMirrorHealthResponse({
      ...summary,
      syncSchedules: {
        total: 1,
        active: 1,
        paused: 0,
        blocked: 0,
        due: 0,
        maxConsecutiveFailures: 0
      }
    }, 60);

    assert.equal(health.health.status, "attention");
    assert.deepEqual(health.health.reasons, ["stale_mirrors"]);
  });

  it("records worker-owned source mirror runs as current state and durable history", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    const response = await store.writeRun(sourceMirrorRunRecord({
      status: "completed",
      checkpointBefore: "cursor-1",
      checkpointAfter: "cursor-2",
      watermark: "2026-06-20T00:03:00.000Z",
      rowsMirrored: 1200,
      bytesMirrored: 2048,
      changesInserted: 900,
      changesUpdated: 250,
      changesDeleted: 50,
      finishedAt: "2026-06-20T00:04:00.000Z"
    }));

    const mirrors = await store.listMirrors(10, { projectId: "demo-project" });
    const runs = (await store.listRunsPage({ limit: 10, projectId: "demo-project" })).runs;
    const checkpoints = (await store.listCheckpointsPage({ limit: 10, projectId: "demo-project" })).checkpoints;

    assert.equal(response.ok, true);
    assert.equal(response.mirror.status, "healthy");
    assert.equal(response.mirror.checkpoint, "cursor-2");
    assert.equal(response.checkpoint?.status, "ready");
    assert.equal(response.checkpoint?.checkpoint, "cursor-2");
    assert.equal(response.mirror.lastSuccessfulRunId, "mirror-run-demo");
    assert.equal(response.mirror.lastSuccessfulRunAt, "2026-06-20T00:04:00.000Z");
    assert.deepEqual(mirrors.map((mirror) => mirror.mirrorId), ["source-mirror-demo"]);
    assert.deepEqual(runs.map((run) => run.runId), ["mirror-run-demo"]);
    assert.deepEqual(checkpoints.map((checkpoint) => checkpoint.checkpointId), ["source-mirror-checkpoint:source-mirror-demo"]);
    assert.equal(runs[0]?.changesDeleted, 50);
  });

  it("pages source mirror run history while summarizing the full run inventory", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence
    });
    const runs = [
      sourceMirrorRunRecord({ runId: "mirror-run-4", startedAt: "2026-07-10T08:00:00.000Z", rowsMirrored: 4 }),
      sourceMirrorRunRecord({ runId: "mirror-run-3", startedAt: "2026-07-10T08:00:00.000Z", rowsMirrored: 3 }),
      sourceMirrorRunRecord({ runId: "mirror-run-2", startedAt: "2026-07-10T07:00:00.000Z", rowsMirrored: 2 }),
      sourceMirrorRunRecord({ runId: "mirror-run-1", startedAt: "2026-07-10T06:00:00.000Z", rowsMirrored: 1 })
    ];
    for (const run of runs) await store.writeRun(run);

    const first = await store.listRunsPage({ projectId: "demo-project", limit: 2 });
    assert.deepEqual(first.runs.map((run) => run.runId), ["mirror-run-4", "mirror-run-3"]);
    assert.deepEqual(first.nextCursor, {
      startedAt: "2026-07-10T08:00:00.000Z",
      runId: "mirror-run-3"
    });
    const second = await store.listRunsPage({
      projectId: "demo-project",
      limit: 2,
      cursor: first.nextCursor
    });
    assert.deepEqual(second.runs.map((run) => run.runId), ["mirror-run-2", "mirror-run-1"]);
    const summary = await store.summarizeRuns({ projectId: "demo-project" });
    const response = dataConnectionSourceMirrorRunsResponse(first.runs, {
      limit: 2,
      nextCursor: first.nextCursor
    }, summary);
    assert.equal(response.summary.total, 4);
    assert.equal(response.summary.rowsMirrored, 10);
  });

  it("summarizes source mirror runs without traversing history pages", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    let pageReads = 0;
    audit.listSourceMirrorRunsPage = async () => {
      pageReads += 1;
      throw new Error("history pages must not be read for a summary");
    };
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    const summary = await store.summarizeRuns({ projectId: "demo-project" });
    assert.equal(summary.total, 0);
    assert.equal(pageReads, 0);
  });

  it("derives failed and canceled mirror state without hiding terminal history", () => {
    const failed = dataConnectionSourceMirrorFromRun(sourceMirrorRunRecord({
      runId: "mirror-run-failed",
      status: "failed",
      errorCode: "source.timeout",
      errorMessage: "Source timed out.",
      finishedAt: "2026-06-20T00:05:00.000Z"
    }));
    const canceled = dataConnectionSourceMirrorFromRun(sourceMirrorRunRecord({
      runId: "mirror-run-canceled",
      status: "canceled",
      finishedAt: "2026-06-20T00:06:00.000Z"
    }));

    assert.equal(failed.status, "failed");
    assert.equal(failed.lastFailedRunId, "mirror-run-failed");
    assert.equal(failed.lastError, "Source timed out.");
    assert.equal(canceled.status, "paused");
    assert.equal(canceled.lastRunId, "mirror-run-canceled");

    const failedCheckpoint = dataConnectionSourceMirrorCheckpointFromRun(sourceMirrorRunRecord({
      runId: "mirror-run-failed",
      status: "failed",
      checkpointBefore: "cursor-restore",
      errorCode: "source.timeout",
      errorMessage: "Source timed out.",
      finishedAt: "2026-06-20T00:05:00.000Z"
    }));
    assert.equal(failedCheckpoint.status, "replay_required");
    assert.equal(failedCheckpoint.replayFromCheckpoint, "cursor-restore");
    assert.equal(failedCheckpoint.replayReason, "Source timed out.");
  });

  it("records changed schema governance as a durable snapshot and review", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await store.writeRun(sourceMirrorRunRecord({
      provenance: {
        provider: "source_mirror",
        registryVersion: "test",
        sourceSystem: "postgres",
        schemaGovernance: {
          schemaDigest: "sha256:schema-two",
          fieldFingerprint: "fingerprint-two",
          artifacts: [{
            artifactId: "artifact:support_requests",
            name: "Support requests",
            fieldCount: 2,
            fields: [
              { name: "id", type: "TEXT" },
              { name: "priority", type: "TEXT" }
            ]
          }],
          publication: {
            mode: "auto_published_projection",
            reviewState: "schema_changed_review_recommended",
            reason: "Schema fingerprint changed."
          },
          change: {
            status: "changed",
            changedAt: "2026-06-20T00:01:00.000Z",
            previousFieldFingerprint: "fingerprint-one",
            previousSchemaDigest: "sha256:schema-one",
            addedFields: ["artifact:support_requests.priority"],
            removedFields: [],
            changedFields: []
          },
          evidence: ["Mirror source-mirror-demo"]
        }
      }
    }));

    const snapshots = await store.listSchemaSnapshots(10, {
      projectId: "demo-project",
      sourceId: "source-postgres-demo",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema-two",
      fieldFingerprint: "fingerprint-two",
      changeStatus: "changed"
    });
    const reviews = (await persistence.dataConnectionAudit?.listMirrorSchemaReviewsPage("runtime-one", {
      limit: 10,
      projectId: "demo-project"
    }))?.reviews;
    const governance = await store.governance({
      projectId: "demo-project",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      schemaDigest: "sha256:schema-two"
    });
    const snapshotResponse = dataConnectionMirrorSchemaSnapshotsResponse(snapshots);

    assert.equal(snapshots.length, 1);
    assert.equal(snapshots[0]?.snapshotId, "mirror-schema-snapshot:mirror-run-demo");
    assert.equal(snapshots[0]?.previousFieldFingerprint, "fingerprint-one");
    assert.equal(snapshots[0]?.artifactCount, 1);
    assert.equal(snapshots[0]?.fieldCount, 2);
    assert.equal(snapshotResponse.summary.changed, 1);
    assert.equal(snapshotResponse.summary.artifactCount, 1);
    assert.equal(snapshotResponse.summary.fieldCount, 2);
    assert.equal(reviews?.length, 1);
    assert.equal(reviews?.[0]?.status, "pending");
    assert.equal(reviews?.[0]?.previousFieldFingerprint, "fingerprint-one");
    assert.deepEqual(reviews?.[0]?.change.addedFields, ["artifact:support_requests.priority"]);
    assert.equal(governance.kind, "data_connection_source_mirror_governance");
    assert.equal(governance.health.status, "attention");
    assert.equal(governance.kernel.contractVersion, "2026-06-22");
    assert.equal(governance.kernel.mirror.health.status, "attention");
    assert.equal(governance.kernel.mirror.adapters?.[0]?.provider, "data_connection_source_mirror");
    assert.equal(governance.kernel.mirror.adapters?.[0]?.module, "platform_mirror_kernel_data_connection");
    assert.equal(governance.kernel.mirror.schemaGovernance.changedSnapshots, 1);
    assert.equal(governance.summary.schemaReviews.pending, 1);
    assert.equal(governance.summary.schemaReviews.changed, 1);
    assert.equal(governance.summary.schemaSnapshots.total, 1);
    assert.equal(governance.summary.schemaSnapshots.changed, 1);
    assert.equal(governance.summary.schemaSnapshots.fieldCount, 2);
  });

  it("fails closed when aggregate summaries are unavailable without scanning record pages", async () => {
    const persistence = createMemoryPlatformPersistence();
    let mirrorPageReads = 0;
    const auditWithoutSummaries = {
      ...persistence.dataConnectionAudit!,
      summarizeSourceMirrorHealth: undefined,
      summarizeSourceMirrorGovernance: undefined,
      async listSourceMirrorsPage(...args: Parameters<NonNullable<typeof persistence.dataConnectionAudit>["listSourceMirrorsPage"]>) {
        mirrorPageReads += 1;
        return persistence.dataConnectionAudit!.listSourceMirrorsPage(...args);
      }
    } as unknown as NonNullable<typeof persistence.dataConnectionAudit>;
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence: {
        ...persistence,
        dataConnectionAudit: auditWithoutSummaries
      }
    });

    await assert.rejects(
      () => store.health({ projectId: "demo-project" }),
      /source mirror health aggregate is unavailable/
    );
    await assert.rejects(
      () => store.governance({ projectId: "demo-project" }),
      /source mirror governance aggregate is unavailable/
    );
    assert.equal(mirrorPageReads, 0);
  });

  it("filters current mirrors and run history by operational mirror dimensions", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime-one" },
      persistence
    });

    await store.writeRun(sourceMirrorRunRecord({
      runId: "mirror-run-matching",
      mirrorId: "source-mirror-matching",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      status: "completed",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema",
      finishedAt: "2026-06-20T00:04:00.000Z"
    }));
    await store.writeRun(sourceMirrorRunRecord({
      runId: "mirror-run-other",
      mirrorId: "source-mirror-other",
      sourceId: "source-rest-other",
      sourceInstanceId: "source-rest-other:instance",
      status: "failed",
      mode: "snapshot",
      targetDatasetId: "dataset:rest-other",
      targetObjectTypeId: "objectType:Other",
      schemaDigest: "sha256:other",
      finishedAt: "2026-06-20T00:05:00.000Z"
    }));

    const mirrors = await store.listMirrors(10, {
      projectId: "demo-project",
      mirrorId: "source-mirror-matching",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      status: "healthy",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema"
    });
    const runs = (await store.listRunsPage({
      limit: 10,
      projectId: "demo-project",
      runId: "mirror-run-matching",
      mirrorId: "source-mirror-matching",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      status: "completed",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema"
    })).runs;
    const checkpoint = await store.getCheckpoint("source-mirror-checkpoint:source-mirror-matching", {
      projectId: "demo-project",
      mirrorId: "source-mirror-matching",
      sourceId: "source-postgres-demo",
      sourceInstanceId: "source-postgres-demo:instance",
      status: "ready",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-demo",
      targetObjectTypeId: "objectType:SupportRequest",
      schemaDigest: "sha256:schema"
    });
    const mismatched = await store.listMirrors(10, {
      projectId: "demo-project",
      sourceId: "source-postgres-demo",
      status: "failed"
    });

    assert.deepEqual(mirrors.map((mirror) => mirror.mirrorId), ["source-mirror-matching"]);
    assert.deepEqual(runs.map((run) => run.runId), ["mirror-run-matching"]);
    assert.equal(checkpoint?.checkpointId, "source-mirror-checkpoint:source-mirror-matching");
    assert.deepEqual(mismatched, []);
  });

  it("summarizes mirror lag and run counters for operator views", () => {
    const completed = sourceMirrorRunRecord({
      rowsMirrored: 7,
      bytesMirrored: 70,
      finishedAt: "2026-06-20T00:04:00.000Z"
    });
    const failed = sourceMirrorRunRecord({
      runId: "mirror-run-failed",
      status: "failed",
      rowsMirrored: 3,
      bytesMirrored: 30,
      finishedAt: "2026-06-20T00:06:00.000Z"
    });
    const mirror = {
      ...dataConnectionSourceMirrorFromRun(completed),
      lagSeconds: 42
    };
    const checkpoint = dataConnectionSourceMirrorCheckpointFromRun(completed);

    const mirrors = dataConnectionSourceMirrorsResponse([mirror]);
    const runs = dataConnectionSourceMirrorRunsResponse([completed, failed]);
    const checkpoints = dataConnectionSourceMirrorCheckpointsResponse([checkpoint, dataConnectionSourceMirrorCheckpointFromRun(failed)]);
    const healthSummary = dataConnectionSourceMirrorHealthSummary(
      [mirror, dataConnectionSourceMirrorFromRun(failed)],
      [
        checkpoint,
        {
          ...dataConnectionSourceMirrorCheckpointFromRun(failed),
          leaseExpiresAt: "2026-06-20T00:05:30.000Z"
        }
      ],
      [mirrorSchemaReviewRecord()],
      {
        staleAfterSeconds: 60,
        now: new Date("2026-06-20T00:07:00.000Z")
      }
    );
    const health = dataConnectionSourceMirrorHealthResponse(healthSummary, 60);
    const governance = dataConnectionSourceMirrorGovernanceResponse(
      dataConnectionSourceMirrorGovernanceSummary(healthSummary, [mirrorSchemaReviewRecord()], []),
      60
    );

    assert.equal(mirrors.summary.total, 1);
    assert.equal(mirrors.summary.healthy, 1);
    assert.equal(mirrors.summary.maxLagSeconds, 42);
    assert.equal(runs.summary.total, 2);
    assert.equal(runs.summary.failed, 1);
    assert.equal(runs.summary.rowsMirrored, 10);
    assert.equal(runs.summary.bytesMirrored, 100);
    assert.equal(runs.summary.latestFinishedAt, "2026-06-20T00:06:00.000Z");
    assert.equal(checkpoints.summary.total, 2);
    assert.equal(checkpoints.summary.ready, 1);
    assert.equal(checkpoints.summary.replayRequired, 1);
    assert.equal(checkpoints.summary.due, 1);
    assert.equal(health.summary.failedMirrors, 1);
    assert.equal(health.summary.staleMirrors, 2);
    assert.equal(health.summary.checkpoints.replayRequired, 1);
    assert.equal(health.summary.checkpoints.due, 1);
    assert.equal(health.summary.schemaReviews.pending, 1);
    assert.equal(health.health.status, "critical");
    assert.equal(health.health.reasons.includes("failed_mirrors"), true);
    assert.equal(governance.summary.schemaReviews.total, 1);
    assert.equal(governance.summary.schemaReviews.pending, 1);
    assert.equal(governance.health.status, "critical");
  });

  it("publishes retry, circuit, and lease metrics for operator views", () => {
    const base = dataConnectionSourceMirrorCheckpointFromRun(sourceMirrorRunRecord());
    const summary = dataConnectionSourceMirrorHealthSummary(
      [],
      [{
        ...base,
        checkpointId: "checkpoint-retry-waiting",
        status: "replay_required",
        nextRunAt: "2026-06-20T00:10:00.000Z",
        consecutiveFailures: 2
      }, {
        ...base,
        checkpointId: "checkpoint-circuit-open",
        status: "blocked",
        consecutiveFailures: 5
      }, {
        ...base,
        checkpointId: "checkpoint-active-lease",
        status: "running",
        leaseOwner: "worker-one",
        leaseExpiresAt: "2026-06-20T00:08:00.000Z"
      }, {
        ...base,
        checkpointId: "checkpoint-expired-lease",
        status: "running",
        leaseOwner: "worker-two",
        leaseExpiresAt: "2026-06-20T00:06:00.000Z"
      }],
      [],
      { now: new Date("2026-06-20T00:07:00.000Z") }
    );
    const health = dataConnectionSourceMirrorHealthResponse(summary);

    assert.equal(summary.checkpoints.retryDue, 0);
    assert.equal(summary.checkpoints.retryWaiting, 1);
    assert.equal(summary.checkpoints.circuitOpen, 1);
    assert.equal(summary.checkpoints.activeLeases, 1);
    assert.equal(summary.checkpoints.expiredLeases, 1);
    assert.equal(summary.checkpoints.maxConsecutiveFailures, 5);
    assert.equal(health.health.status, "critical");
    assert.equal(health.health.reasons.includes("checkpoint_circuit_open"), true);
    assert.equal(health.health.reasons.includes("expired_checkpoint_leases"), true);
  });
});

function mirrorSchemaReviewRecord(
  overrides: Partial<DataConnectionMirrorSchemaReviewRecord> = {}
): DataConnectionMirrorSchemaReviewRecord {
  return {
    reviewId: "mirror-schema-review-demo",
    mirrorId: "source-mirror-demo",
    runId: "mirror-run-demo",
    projectId: "demo-project",
    resourceId: "source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceName: "PostgreSQL demo",
    sourceInstanceId: "source-postgres-demo:instance",
    schemaDigest: "sha256:schema-two",
    previousSchemaDigest: "sha256:schema",
    fieldFingerprint: "fingerprint-two",
    previousFieldFingerprint: "fingerprint-one",
    change: {
      status: "changed",
      changedAt: "2026-06-20T00:03:00.000Z",
      previousFieldFingerprint: "fingerprint-one",
      previousSchemaDigest: "sha256:schema",
      addedFields: ["artifact:support_requests.priority"],
      removedFields: [],
      changedFields: []
    },
    status: "pending",
    requestedAt: "2026-06-20T00:03:00.000Z",
    evidence: ["schema changed"],
    provenance: {
      provider: "source_mirror_schema_review",
      sourceSystem: "postgres",
      registryVersion: "test"
    },
    ...overrides
  };
}

function sourceMirrorRunRecord(
  overrides: Partial<DataConnectionSourceMirrorRunRecord> = {}
): DataConnectionSourceMirrorRunRecord {
  return {
    runId: "mirror-run-demo",
    mirrorId: "source-mirror-demo",
    projectId: "demo-project",
    resourceId: "source-resource",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceName: "PostgreSQL demo",
    sourceInstanceId: "source-postgres-demo:instance",
    mode: "incremental",
    status: "completed",
    targetDatasetId: "dataset:postgres-demo",
    targetObjectTypeId: "objectType:SupportRequest",
    checkpointBefore: "cursor-0",
    checkpointAfter: "cursor-1",
    watermark: "2026-06-20T00:02:00.000Z",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    startedAt: "2026-06-20T00:00:00.000Z",
    finishedAt: "2026-06-20T00:01:00.000Z",
    rowsMirrored: 1,
    bytesMirrored: 10,
    changesInserted: 1,
    changesUpdated: 0,
    changesDeleted: 0,
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    },
    ...overrides
  };
}
