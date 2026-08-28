import assert from "node:assert/strict";
import test from "node:test";
import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import {
  PIPELINE_INCREMENTAL_SYNC_WINDOW_CONCURRENCY,
  buildPipelineIncrementalWriteWindow,
  pipelineDefaultWriteModeEvidence,
  pipelineIncrementalEvents
} from "./default_write_mode_evidence.js";

function run(overrides: Partial<DataConnectionSyncRunRecord> = {}): DataConnectionSyncRunRecord {
  return {
    runId: "run-append",
    syncId: "sync-parts",
    syncName: "Parts",
    sourceId: "source-windchill",
    sourceName: "Windchill",
    status: "completed",
    mode: "manual",
    transactionType: "append",
    target: "parts",
    dryRun: false,
    rows: 1,
    startedAt: "2026-08-01T00:01:00.000Z",
    finishedAt: "2026-08-01T00:02:00.000Z",
    detail: "complete",
    blockers: [],
    toolNames: [],
    ...overrides
  };
}

function event(overrides: Partial<DataConnectionMirroredDatasetRowEventRecord> = {}): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: "event-1",
    rowId: "row-1",
    mirrorId: "mirror:sync-parts",
    runId: "run-append",
    projectId: "project-1",
    sourceId: "source-windchill",
    sourcePrimaryKey: "part-1",
    operation: "upsert",
    targetDatasetId: "parts",
    contentDigest: "sha256:part-1",
    payload: { id: "part-1" },
    committedAt: "2026-08-01T00:02:00.000Z",
    ingestedAt: "2026-08-01T00:02:01.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "windchill" },
    ...overrides
  };
}

async function windowFor(runs: DataConnectionSyncRunRecord[], events: DataConnectionMirroredDatasetRowEventRecord[]) {
  const dataConnection = {
    listRuns: async () => ({
    ok: true as const,
    kind: "data_connection_sync_runs" as const,
    generatedAt: "2026-08-01T00:03:00.000Z",
    root: "",
    items: runs,
    page: { limit: 200, nextCursor: null }
})
  } as unknown as PlatformDataConnectionService;
  const mirrorDataset = {
    listRows: async () => [],
    listRowsPage: async () => ({ rows: [], limit: 1_000 }),
    listRowEvents: async (_namespace: string, _limit?: number, filters = {}) =>
      events.filter((candidate) => !filters.runId || candidate.runId === filters.runId)
  } satisfies DataConnectionMirrorDatasetPersistence;
  return buildPipelineIncrementalWriteWindow({
    dataConnection,
    mirrorDataset,
    namespace: "test",
    previousBuildAt: "2026-08-01T00:00:00.000Z",
    scope: { projectId: "project-1" },
    syncReadModes: { "sync-parts": "incremental" }
  });
}

test("complete APPEND runs with complete upsert events are eligible", async () => {
  const window = await windowFor([run()], [event()]);
  assert.equal(pipelineDefaultWriteModeEvidence(window, ["sync-parts"], true)?.appendEligible, true);
  assert.deepEqual(pipelineIncrementalEvents(window, "sync-parts")?.map((item) => item.eventId), ["event-1"]);
});

test("snapshot and non-additive event evidence fail closed", async () => {
  const window = await windowFor(
    [run({ transactionType: "snapshot", rows: 2 })],
    [event(), event({ eventId: "event-2", operation: "delete" })]
  );
  const evidence = pipelineDefaultWriteModeEvidence(window, ["sync-parts"], false);
  assert.equal(evidence?.appendEligible, false);
  assert.equal(evidence?.deltaMaterialized, false);
  assert.equal(pipelineIncrementalEvents(window, "sync-parts"), undefined);
});

test("the first build is never eligible for Default append", async () => {
  const dataConnection = { listRuns: async () => { throw new Error("not called"); } } as unknown as PlatformDataConnectionService;
  const window = await buildPipelineIncrementalWriteWindow({
    dataConnection,
    namespace: "test",
    scope: { projectId: "project-1" },
    syncReadModes: { "sync-parts": "incremental" }
  });
  assert.equal(pipelineDefaultWriteModeEvidence(window, ["sync-parts"], false)?.appendEligible, false);
});

test("incremental Sync evidence reads are bounded and retain workspace order", async () => {
  const syncIds = Array.from(
    { length: PIPELINE_INCREMENTAL_SYNC_WINDOW_CONCURRENCY * 3 },
    (_, index) => `sync-${index}`
  );
  let active = 0;
  let peak = 0;
  let reads = 0;
  const dataConnection = {
    listRuns: async () => {
      active += 1;
      reads += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      active -= 1;
      return {
    ok: true as const,
    kind: "data_connection_sync_runs" as const,
    generatedAt: "2026-08-01T00:03:00.000Z",
    root: "",
    items: [],
    page: { limit: 200, nextCursor: null }
};
    }
  } as unknown as PlatformDataConnectionService;
  const mirrorDataset = {
    listRows: async () => [],
    listRowsPage: async () => ({ rows: [], limit: 1_000 }),
    listRowEvents: async () => []
  } satisfies DataConnectionMirrorDatasetPersistence;

  const window = await buildPipelineIncrementalWriteWindow({
    dataConnection,
    mirrorDataset,
    namespace: "test",
    previousBuildAt: "2026-08-01T00:00:00.000Z",
    scope: { projectId: "project-1" },
    syncReadModes: Object.fromEntries(syncIds.map((syncId) => [syncId, "incremental" as const]))
  });

  assert.equal(peak, PIPELINE_INCREMENTAL_SYNC_WINDOW_CONCURRENCY);
  assert.equal(reads, syncIds.length);
  assert.deepEqual([...window.bySyncId.keys()], syncIds);
});
