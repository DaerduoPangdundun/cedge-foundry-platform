import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncRunRecord,
  DataConnectionSyncScheduleOperationalPolicy,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type { DataConnectionSyncRunPageOptions } from "../storage/data_connection_audit_persistence.js";
import type {
  DataConnectionSyncRunPreparedWrite,
  DataConnectionSyncRunStore
} from "../storage/sync_run_store.js";
import type { DataConnectionConnectorAdapter } from "../connectors/adapter.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  executeDataConnectionMaterializationCommit,
  listDataConnectionSyncRuns,
  listDataConnectionSyncSnapshots,
  runDataConnectionSyncsForRegistry
} from "./runs.js";
import { buildDataConnectionSyncSnapshot } from "./lineage.js";

describe("Data Connection sync run history", () => {
  it("blocks schedule operational policy violations before mirror materialization", async () => {
    const prepared: DataConnectionSyncRunRecord[] = [];
    const store = syncRunStoreForExecution(prepared);
    const response = await runDataConnectionSyncsForRegistry(
      store,
      executionRegistry(),
      { syncIds: ["sync-one"], dryRun: false, transactionType: "append" },
      {
        adapters: [executionAdapter()],
        operationalPolicy: sourceEventTimePolicy()
      }
    );

    assert.equal(response.ok, false);
    assert.deepEqual(response.summary, { requested: 1, completed: 0, blocked: 1, queued: 0, rows: 0 });
    assert.equal(prepared[0]?.status, "blocked");
    assert.match(prepared[0]?.blockers[0] ?? "", /source event-time field/);
    assert.deepEqual(prepared[0]?.artifacts, []);
  });

  it("records abort after a failed atomic commit and preserves the original failure", async () => {
    const phases: string[] = [];
    const commitError = new Error("atomic mirror commit failed");

    await assert.rejects(
      executeDataConnectionMaterializationCommit({
        stage: async () => {
          phases.push("staged");
        },
        commit: async () => {
          phases.push("commit-attempted");
          throw commitError;
        },
        abort: async (error) => {
          assert.equal(error, commitError);
          phases.push("aborted");
        }
      }),
      (error) => error === commitError
    );
    assert.deepEqual(phases, ["staged", "commit-attempted", "aborted"]);
  });

  it("serializes concurrent runs of the same sync behind an advisory lock", async () => {
    const prepared: DataConnectionSyncRunRecord[] = [];
    const store = syncRunStoreForExecution(prepared);
    const persistence = createMemoryPlatformPersistence();
    const slowAdapter = executionAdapter();
    const originalRun = slowAdapter.sync!.run!;
    slowAdapter.sync = {
      run: async (request) => {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 120));
        return originalRun(request);
      }
    };
    const executionOptions = {
      adapters: [slowAdapter],
      mirrorProjection: { persistence },
      lockTimeoutMs: 50
    };
    const request = { syncIds: ["sync-one"], dryRun: true, transactionType: "append" as const };

    const outcomes = await Promise.allSettled([
      runDataConnectionSyncsForRegistry(store, executionRegistry(), request, executionOptions),
      runDataConnectionSyncsForRegistry(store, executionRegistry(), request, executionOptions)
    ]);

    const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const reason = (rejected[0] as PromiseRejectedResult).reason as Error;
    assert.match(String(reason?.message ?? reason), /advisory lock/i);
    assert.equal(prepared.length, 1);
  });

  it("allows a follow-up run once the previous run released the lock", async () => {
    const prepared: DataConnectionSyncRunRecord[] = [];
    const store = syncRunStoreForExecution(prepared);
    const persistence = createMemoryPlatformPersistence();
    const executionOptions = {
      adapters: [executionAdapter()],
      mirrorProjection: { persistence }
    };
    const request = { syncIds: ["sync-one"], dryRun: true, transactionType: "append" as const };

    const first = await runDataConnectionSyncsForRegistry(store, executionRegistry(), request, executionOptions);
    const second = await runDataConnectionSyncsForRegistry(store, executionRegistry(), request, executionOptions);

    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(second.ok, true);
    assert.equal(prepared.length, 2);
  });

  it("runs different syncs concurrently without serializing them", async () => {
    const prepared: DataConnectionSyncRunRecord[] = [];
    const store = syncRunStoreForExecution(prepared);
    const persistence = createMemoryPlatformPersistence();
    const executionOptions = {
      adapters: [executionAdapter()],
      mirrorProjection: { persistence },
      lockTimeoutMs: 50
    };
    const registry = executionRegistry();
    registry.syncs.push({
      id: "sync-two",
      sourceId: "source-one",
      name: "Sync two",
      description: "Sync two",
      mode: "batch",
      target: "Dataset two",
      status: "ready",
      blockers: [],
      tools: [],
      schedule: "manual"
    });

    const outcomes = await Promise.allSettled([
      runDataConnectionSyncsForRegistry(store, registry, { syncIds: ["sync-one"], dryRun: true, transactionType: "append" }, executionOptions),
      runDataConnectionSyncsForRegistry(store, registry, { syncIds: ["sync-two"], dryRun: true, transactionType: "append" }, executionOptions)
    ]);

    assert.equal(outcomes.every((outcome) => outcome.status === "fulfilled"), true);
    assert.equal(prepared.length, 2);
  });

  it("continues after the stable startedAt/runId cursor without repeating the first page", async () => {
    const runs = [
      syncRun("run-4", "2026-07-10T04:00:00.000Z"),
      syncRun("run-3", "2026-07-10T04:00:00.000Z"),
      syncRun("run-2", "2026-07-10T03:00:00.000Z"),
      syncRun("run-1", "2026-07-10T02:00:00.000Z")
    ];
    const requestedPages: DataConnectionSyncRunPageOptions[] = [];
    const store: DataConnectionSyncRunStore = {
      root: "test",
      prepareWrite: () => {
        throw new Error("not used");
      },
      write: async () => {
        throw new Error("not used");
      },
      listRunsPage: async (options = {}) => {
        requestedPages.push(options);
        const limit = options.limit ?? 30;
        const start = options.cursor
          ? runs.findIndex((run) =>
              run.startedAt === options.cursor?.startedAt && run.runId === options.cursor.runId
            ) + 1
          : 0;
        const pageRuns = runs.slice(start, start + limit);
        const last = start + limit < runs.length ? pageRuns.at(-1) : undefined;
        return {
          runs: pageRuns,
          ...(last ? { nextCursor: { startedAt: last.startedAt, runId: last.runId } } : {})
        };
      },
      listSnapshotsPage: async () => ({ total: 0, totalMode: "exact", snapshots: [] })
    };

    const first = await listDataConnectionSyncRuns(store, 2, { projectId: "project-one" });
    const second = await listDataConnectionSyncRuns(store, 2, {
      projectId: "project-one",
      cursor: first.page.nextCursor ?? undefined
    });

    assert.deepEqual(first.items.map((run) => run.runId), ["run-4", "run-3"]);
    assert.deepEqual(first.page, {
      limit: 2,
      nextCursor: { startedAt: "2026-07-10T04:00:00.000Z", runId: "run-3" }
    });
    assert.deepEqual(second.items.map((run) => run.runId), ["run-2", "run-1"]);
    assert.deepEqual(second.page, { limit: 2, nextCursor: null });
    assert.deepEqual(requestedPages, [
      { projectId: "project-one", limit: 2 },
      {
        projectId: "project-one",
        limit: 2,
        cursor: { startedAt: "2026-07-10T04:00:00.000Z", runId: "run-3" }
      }
    ]);
  });

  it("pages persisted snapshots using the database-provided total", async () => {
    const snapshots = [
      syncSnapshot("snapshot-4", "2026-07-10T07:00:00.000Z"),
      syncSnapshot("snapshot-3", "2026-07-10T07:00:00.000Z"),
      syncSnapshot("snapshot-2", "2026-07-10T06:00:00.000Z"),
      syncSnapshot("snapshot-1", "2026-07-10T05:00:00.000Z")
    ];
    const store: DataConnectionSyncRunStore = {
      root: "test",
      prepareWrite: () => {
        throw new Error("not used");
      },
      write: async () => {
        throw new Error("not used");
      },
      listRunsPage: async () => ({ runs: [] }),
      listSnapshotsPage: async (options = {}) => {
        const limit = options.limit ?? 30;
        const start = options.cursor
          ? snapshots.findIndex((snapshot) =>
              snapshot.finishedAt === options.cursor?.finishedAt
                && snapshot.snapshotId === options.cursor.snapshotId
            ) + 1
          : 0;
        const pageSnapshots = snapshots.slice(start, start + limit);
        const last = start + limit < snapshots.length ? pageSnapshots.at(-1) : undefined;
        return {
          total: snapshots.length,
          totalMode: "exact",
          snapshots: pageSnapshots,
          ...(last ? { nextCursor: { finishedAt: last.finishedAt, snapshotId: last.snapshotId } } : {})
        };
      }
    };

    const first = await listDataConnectionSyncSnapshots(store, 2, { projectId: "project-one" });
    assert.equal(first.total, 4);
    assert.deepEqual(first.items.map((snapshot) => snapshot.snapshotId), ["snapshot-4", "snapshot-3"]);
    assert.deepEqual(first.page.nextCursor, {
      finishedAt: "2026-07-10T07:00:00.000Z",
      snapshotId: "snapshot-3"
    });
    assert.ok(first.page.nextCursor);
    const second = await listDataConnectionSyncSnapshots(store, 2, {
      projectId: "project-one",
      cursor: first.page.nextCursor
    });
    assert.equal(second.total, 4);
    assert.deepEqual(second.items.map((snapshot) => snapshot.snapshotId), ["snapshot-2", "snapshot-1"]);
    assert.deepEqual(second.page, { limit: 2, nextCursor: null });
  });
});

function syncRun(runId: string, startedAt: string): DataConnectionSyncRunRecord {
  return {
    runId,
    projectId: "project-one",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceName: "Source one",
    status: "completed",
    mode: "manual",
    target: "Dataset one",
    dryRun: false,
    startedAt,
    finishedAt: startedAt,
    detail: "completed",
    blockers: [],
    toolNames: []
  };
}

function syncSnapshot(snapshotId: string, finishedAt: string): DataConnectionSyncSnapshot {
  return {
    snapshotId,
    projectId: "project-one",
    runId: `run-${snapshotId}`,
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceInstanceId: "source-instance-one",
    status: "completed",
    mode: "manual",
    target: "Dataset one",
    dryRun: false,
    rows: 1,
    startedAt: finishedAt,
    finishedAt,
    ontologyDataSources: [],
    toolNames: [],
    blockers: [],
    schemaDigest: "schema-one",
    contentDigest: `content-${snapshotId}`,
    providerVersion: "test",
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-instance-one"
    }
  };
}

function syncRunStoreForExecution(prepared: DataConnectionSyncRunRecord[]): DataConnectionSyncRunStore {
  return {
    root: "test",
    prepareWrite: (registry, run): DataConnectionSyncRunPreparedWrite => {
      prepared.push(run);
      return { snapshot: buildDataConnectionSyncSnapshot(registry, run), operations: [] };
    },
    write: async (registry, run) => buildDataConnectionSyncSnapshot(registry, run),
    listRunsPage: async () => ({ runs: [] }),
    listSnapshotsPage: async () => ({ total: 0, totalMode: "exact", snapshots: [] })
  };
}

function executionRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-08-02T00:00:00.000Z",
    version: "test",
    sources: [{
      id: "source-one",
      name: "Source one",
      kind: "test-source",
      runtime: "connector",
      system: "test",
      status: "generally_available",
      configured: true,
      health: { status: "ready", summary: "ready", diagnostics: [] }
    }],
    syncs: [{
      id: "sync-one",
      sourceId: "source-one",
      name: "Sync one",
      mode: "batch",
      target: "Dataset one",
      status: "ready",
      blockers: [],
      tools: [],
      schedule: "manual"
    }],
    governance: { credentialStorage: "test", writebackPolicy: "test", audit: [] },
    capabilities: [],
    gaps: [],
    nextActions: []
  } as unknown as DataConnectionRegistryResponse;
}

function executionAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: {
      id: "test-connector",
      sourceTypeId: "test-source",
      name: "Test connector",
      vendor: "test",
      family: "test",
      protocol: "test",
      version: "1",
      status: "generally_available",
      capabilities: ["run_sync"],
      operations: ["runSync"],
      auth: { mode: "none", secretRefRequired: false, fields: [] },
      runtime: { placement: "api_adapter", adapterId: "test-connector" },
      tags: [],
      governance: { dataClassification: [], networkPolicy: "test", writebackPolicy: "test", auditEvents: [] }
    },
    capabilityContracts: [{
      kind: "cdc_sync",
      availability: "available",
      operations: ["runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["stream"],
      transactionTypes: ["append"]
    }],
    catalog: () => ({ sourceTypes: [], sources: [], syncs: [], agents: [], webhooks: [], governance: { credentialStorage: "test", writebackPolicy: "test", audit: [] } }),
    sync: {
      run: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-08-02T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "vendor-run",
          syncId: "sync-one",
          syncName: "Sync one",
          sourceId: "source-one",
          sourceName: "Source one",
          status: "completed",
          mode: "batch",
          transactionType: "append",
          target: "Dataset one",
          dryRun: request.dryRun ?? false,
          rows: 1,
          startedAt: "2026-08-02T00:00:00.000Z",
          finishedAt: "2026-08-02T00:00:01.000Z",
          detail: "completed",
          blockers: [],
          toolNames: [],
          artifacts: [{
            artifactId: "artifact-one",
            kind: "change_events",
            name: "Changes",
            fields: [{ name: "Name", type: "TEXT", origin: "test", linked: 0 }],
            rows: [["part"]],
            rowCount: 1,
            truncated: false,
            generatedAt: "2026-08-02T00:00:01.000Z"
          }]
        }]
      })
    }
  };
}

function sourceEventTimePolicy(): DataConnectionSyncScheduleOperationalPolicy {
  return {
    ingestionSemantics: "incremental_polling",
    eventTime: { mode: "source_event_time", field: "Modified At", maxLatenessSeconds: 30 },
    freshnessObjective: { kind: "internal_slo", maxDataAgeSeconds: 300, upstreamSlaVerified: false },
    executionBudget: { maxConnectorCalls: 1, maxWallClockMs: 30_000 },
    failurePolicy: { maxConsecutiveFailures: 2, initialBackoffMs: 60_000, maxBackoffMs: 300_000 }
  };
}
