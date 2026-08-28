import { describe, expect, it } from "vitest";
import type { DataConnectionOperationRecord } from "#shared/data-connection";
import type { DataConnectionSyncScheduleRecord } from "#shared/data-connection";
import { createI18n } from "../../../i18n";
import type { DataConnectionSyncRunRecord } from "../../../shared/types";
import type { OperationRecord, Source, Sync } from "./dataConnectionModel";
import {
  isRunnableSync,
  mergeOperationLog,
  mergePersistedOperationHistory,
  operationFromBackend,
  operationFromRun,
  operationFromSyncSchedule,
  operationFromSyncScheduleDrain,
  operationFromSyncPlan,
  operationHistoryRecords,
  operationLogForSource,
  operationLogForSync,
  operationRecordsFromPayloads,
  mergeSyncSchedules,
  pruneSelectedSyncIds,
  runnableSyncIds,
  selectedRunnableSyncs,
  dataConnectionSyncReadinessSummary,
  syncScheduleBySyncId,
  syncScheduleDue,
  syncScheduleTimeLabel,
  syncPlannerSelection,
  syncPlannerScheduleCadence,
  syncPlannerSyncsForSource,
  syncRunnableBlocker,
  syncPlannerViewState,
  toggleSelectedSyncId
} from "./dataConnectionOperationsModel";

const i18n = createI18n("en-US");
const zhI18n = createI18n("zh-CN");

function makeSource(overrides: Partial<Source> = {}): Source {
  return {
    id: "source-1",
    name: "Windchill source",
    kind: "windchill",
    status: "ready",
    runtime: "live_wrs_client",
    system: "Windchill",
    description: "Source description",
    owner: "platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    },
    ...overrides
  };
}

function makeSync(overrides: Partial<Sync> = {}): Sync {
  return {
    id: "sync-1",
    sourceId: "source-1",
    name: "BOM sync",
    mode: "incremental",
    status: "ready",
    target: "Ontology dataset",
    description: "Sync description",
    schedule: "hourly",
    tools: [],
    blockers: [],
    ...overrides
  };
}

function makeOperation(overrides: Partial<DataConnectionOperationRecord> = {}): DataConnectionOperationRecord {
  return {
    operationId: "operation-1",
    operationType: "test_source",
    targetKind: "source",
    targetId: "source-1",
    targetName: "Windchill source",
    status: "completed",
    detail: "Connection ok",
    diagnostics: [],
    icon: "pulse",
    createdAt: "2026-05-24T01:00:00.000Z",
    finishedAt: "2026-05-24T01:00:01.000Z",
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    },
    ...overrides
  };
}

function makeRun(overrides: Partial<DataConnectionSyncRunRecord> = {}): DataConnectionSyncRunRecord {
  return {
    runId: "run-1",
    syncId: "sync-1",
    syncName: "BOM sync",
    sourceId: "source-1",
    sourceName: "Windchill source",
    status: "completed",
    mode: "incremental",
    target: "Ontology dataset",
    dryRun: true,
    startedAt: "2026-05-24T02:00:00.000Z",
    finishedAt: "2026-05-24T02:00:01.000Z",
    detail: "Run queued",
    blockers: [],
    toolNames: [],
    ...overrides
  };
}

function makeSchedule(overrides: Partial<DataConnectionSyncScheduleRecord> = {}): DataConnectionSyncScheduleRecord {
  return {
    scheduleId: "schedule-1",
    projectId: "demo-manufacturing-ops",
    syncId: "sync-1",
    syncName: "BOM sync",
    sourceId: "source-1",
    sourceName: "Windchill source",
    status: "active",
    schedule: "Every 1 hour",
    intervalMs: 3_600_000,
    nextRunAt: "2026-05-24T03:00:00.000Z",
    dryRun: true,
    createdAt: "2026-05-24T01:00:00.000Z",
    updatedAt: "2026-05-24T01:00:00.000Z",
    diagnostics: [],
    ...overrides
  };
}

function makeOperationRecord(overrides: Partial<OperationRecord> = {}): OperationRecord {
  return {
    id: "record-1",
    title: "Run sync",
    target: "BOM sync",
    status: "completed",
    detail: "Done",
    createdAt: "10:00:00 AM",
    icon: "play",
    ...overrides
  };
}

describe("dataConnectionOperationsModel", () => {
  it("formats entity-set and navigation readiness refs as customer-facing paths", () => {
    const summary = dataConnectionSyncReadinessSummary(makeSync({
      status: "partial",
      readiness: {
        requiredObjectRefs: ["entityset:ProdMgmt/Parts", "navigation:ProdMgmt/Uses"],
        availableObjectRefs: ["entityset:ProdMgmt/Parts", "navigation:ProdMgmt/Uses"],
        missingObjectRefs: [],
        unknownDomains: []
      }
    }), zhI18n);

    expect(summary).toContain("ProdMgmt/Parts");
    expect(summary).toContain("ProdMgmt/Uses");
    expect(summary).not.toContain("entityset:");
    expect(summary).not.toContain("navigation:");
  });

  it("reports structured readiness for blocked syncs instead of treating them as checkpoint gaps", () => {
    const summary = dataConnectionSyncReadinessSummary(makeSync({
      status: "blocked",
      blockers: ["Required Windchill WRS entity sets are unavailable."],
      readiness: {
        requiredObjectRefs: ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses"],
        availableObjectRefs: ["entityset:ProdMgmt/Parts"],
        missingObjectRefs: ["entityset:ProdMgmt/PartUses"],
        unknownDomains: []
      }
    }), zhI18n);

    expect(summary).toContain("ProdMgmt/Parts");
    expect(summary).toContain("ProdMgmt/PartUses");
    expect(summary).not.toContain("entityset:");
    expect(summary).not.toContain("Required Windchill");
  });

  it("computes runnable sync ids and planner visible list/counts", () => {
    const ready = makeSync({ id: "ready-sync", name: "BOM sync", sourceId: "windchill" });
    const planned = makeSync({ id: "planned-sync", name: "Change notices", sourceId: "erp", status: "planned" });
    const blocked = makeSync({
      id: "blocked-sync",
      name: "ERP backfill",
      sourceId: "erp",
      status: "blocked",
      blockers: ["Credential missing"]
    });
    const sourceBlocked = makeSync({
      id: "source-blocked-sync",
      name: "Redis mirror",
      sourceId: "redis",
      status: "ready"
    });
    const sourceUnconfigured = makeSync({
      id: "source-unconfigured-sync",
      name: "Manufacturing seed",
      sourceId: "seed",
      status: "partial"
    });
    const syncs = [ready, planned, blocked, sourceBlocked, sourceUnconfigured];
    const sourceMap = new Map([
      ["windchill", makeSource({ id: "windchill", name: "Windchill production" })],
      ["erp", makeSource({ id: "erp", name: "ERP mirror" })],
      ["redis", makeSource({ id: "redis", name: "Redis cache", status: "blocked" })],
      ["seed", makeSource({ id: "seed", name: "Manufacturing seed", status: "partial", health: { configured: false, summary: "Manufacturing seed file is missing.", diagnostics: [] } })]
    ]);

    expect([...runnableSyncIds(syncs)]).toEqual(["ready-sync", "planned-sync", "source-blocked-sync", "source-unconfigured-sync"]);
    expect([...runnableSyncIds(syncs, sourceMap)]).toEqual(["ready-sync", "planned-sync"]);
    expect(isRunnableSync(ready)).toBe(true);
    expect(isRunnableSync(planned)).toBe(true);
    expect(isRunnableSync({ ...ready, id: "streaming-sync", mode: "streaming" })).toBe(false);
    expect(isRunnableSync(blocked)).toBe(false);
    expect(isRunnableSync(sourceBlocked, sourceMap.get(sourceBlocked.sourceId))).toBe(false);
    expect(isRunnableSync(sourceUnconfigured, sourceMap.get(sourceUnconfigured.sourceId))).toBe(false);
    expect(syncRunnableBlocker(sourceUnconfigured, sourceMap.get(sourceUnconfigured.sourceId))).toBe("Manufacturing seed file is missing.");

    const view = syncPlannerViewState({
      syncs,
      sourceMap,
      selectedSyncIds: new Set(["ready-sync", "blocked-sync", "missing-sync"]),
      query: "erp credential"
    });

    expect(view.visibleSyncs.map((sync) => sync.id)).toEqual(["blocked-sync"]);
    expect(view.counts).toEqual({
      selected: 1,
      runnable: 2,
      blocked: 3,
      total: 5,
      visible: 1
    });
  });

  it("keeps selected sync state limited to runnable syncs", () => {
    const ready = makeSync({ id: "ready-sync" });
    const planned = makeSync({ id: "planned-sync", status: "planned" });
    const blocked = makeSync({ id: "blocked-sync", status: "blocked" });
    const sourceBlocked = makeSync({ id: "source-blocked-sync", sourceId: "redis", status: "ready" });
    const sourceUnconfigured = makeSync({ id: "source-unconfigured-sync", sourceId: "seed", status: "partial" });
    const syncs = [ready, planned, blocked, sourceBlocked, sourceUnconfigured];
    const sourceMap = new Map([
      ["redis", makeSource({ id: "redis", status: "blocked" })],
      ["seed", makeSource({ id: "seed", status: "partial", health: { configured: false, summary: "Manufacturing seed file is missing.", diagnostics: [] } })]
    ]);
    const runnable = runnableSyncIds(syncs, sourceMap);
    const validCurrent = new Set(["ready-sync"]);

    expect(pruneSelectedSyncIds(validCurrent, runnable)).toBe(validCurrent);
    expect([...syncPlannerSelection(new Set(["blocked-sync", "stale-sync"]), runnable)]).toEqual([]);
    expect([...syncPlannerSelection(new Set(["ready-sync", "blocked-sync"]), runnable)]).toEqual(["ready-sync"]);
    expect([...syncPlannerSelection(new Set(), new Set(["ready-sync"]))]).toEqual(["ready-sync"]);
    expect([...toggleSelectedSyncId(new Set(["ready-sync"]), ready)]).toEqual([]);
    expect([...toggleSelectedSyncId(new Set(["ready-sync"]), planned)]).toEqual(["ready-sync", "planned-sync"]);
    expect(toggleSelectedSyncId(validCurrent, blocked)).toBe(validCurrent);
    expect(toggleSelectedSyncId(validCurrent, sourceBlocked, sourceMap.get(sourceBlocked.sourceId))).toBe(validCurrent);
    expect(toggleSelectedSyncId(validCurrent, sourceUnconfigured, sourceMap.get(sourceUnconfigured.sourceId))).toBe(validCurrent);
    expect(selectedRunnableSyncs(syncs, new Set(["blocked-sync", "planned-sync", "source-blocked-sync", "source-unconfigured-sync"]), sourceMap)).toEqual([planned]);
  });

  it("hydrates a saved cadence and detects mixed selected schedules", () => {
    const schedules = new Map([
      ["sync-15m", makeSchedule({ syncId: "sync-15m", intervalMs: 15 * 60 * 1000 })],
      ["sync-6h", makeSchedule({ syncId: "sync-6h", intervalMs: 6 * 60 * 60 * 1000 })]
    ]);

    expect(syncPlannerScheduleCadence(new Set(["sync-15m"]), schedules)).toEqual({
      intervalMs: 15 * 60 * 1000,
      mixed: false
    });
    expect(syncPlannerScheduleCadence(new Set(["sync-15m", "sync-6h"]), schedules)).toEqual({
      intervalMs: 60 * 60 * 1000,
      mixed: true
    });
    expect(syncPlannerScheduleCadence(new Set(["unscheduled"]), schedules)).toEqual({
      intervalMs: 60 * 60 * 1000,
      mixed: false
    });
  });

  it("uses a source's declared sync ids instead of mixing connector profiles with materialized projections", () => {
    const profile = makeSync({
      id: "sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      sourceId: "source-windchill"
    });
    const materialized = makeSync({
      id: "project-demo:sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      sourceId: "source-windchill"
    });
    const source = makeSource({
      id: "source-windchill",
      syncIds: [profile.id]
    });

    expect(syncPlannerSyncsForSource([profile, materialized], source)).toEqual([profile]);
    expect(syncPlannerSyncsForSource([profile, materialized], makeSource({
      id: "source-windchill",
      syncIds: []
    }))).toEqual([profile, materialized]);
  });

  it("merges operation history by raw timestamps and trims to the requested limit", () => {
    const oldOperation = makeOperation({
      operationId: "operation-old",
      targetName: "Old source",
      createdAt: "2026-05-24T01:00:00.000Z"
    });
    const midOperation = makeOperation({
      operationId: "operation-mid",
      operationType: "validate_config",
      targetKind: "configuration",
      targetId: "configuration",
      targetName: "Configuration",
      createdAt: "2026-05-24T02:00:00.000Z"
    });
    const olderRun = makeRun({
      runId: "run-older",
      syncName: "Older sync",
      startedAt: "2026-05-24T01:30:00.000Z"
    });
    const newestRun = makeRun({
      runId: "run-newest",
      syncName: "Newest sync",
      status: "queued",
      startedAt: "2026-05-24T03:00:00.000Z"
    });

    const records = operationHistoryRecords([oldOperation, midOperation], [olderRun, newestRun], i18n, 3);

    expect(records.map((record) => record.id)).toEqual(["run-newest", "operation-mid", "run-older"]);
    expect(records[0]).toMatchObject({
      title: "Sync preflight",
      target: "Newest sync",
      status: "queued",
      detail: "Run queued No data was imported or written.",
      icon: "time",
      badge: "Dry run"
    });
    expect(records[1]).toMatchObject({
      title: "Validate config",
      target: "Configuration"
    });
  });

  it("scopes object-level source activity through explicit connector sync ownership", () => {
    const source = makeSource({
      id: "virtual-parts-source",
      objectRefs: ["source-windchill-wrs-core"]
    });
    const sync = makeSync({
      id: "virtual-parts-source:sync-windchill-parts-bom",
      sourceId: source.id,
      connectorSourceId: "source-windchill-wrs-core",
      connectorSyncId: "sync-windchill-parts-bom"
    });
    const operations: OperationRecord[] = [
      makeOperationRecord({
        id: "parts-run",
        scope: { kind: "sync", syncId: "sync-windchill-parts-bom" }
      }),
      makeOperationRecord({
        id: "coverage-run",
        scope: { kind: "sync", syncId: "sync-windchill-wrs-coverage" }
      }),
      makeOperationRecord({
        id: "projected-containers-run",
        scope: {
          kind: "sync",
          syncId: "projected-source:sync-windchill-data-admin-metadata",
          sourceId: "source-windchill-wrs-core"
        }
      }),
      makeOperationRecord({
        id: "virtual-source-test",
        scope: { kind: "source", sourceId: source.id }
      }),
      makeOperationRecord({
        id: "base-source-test",
        scope: { kind: "source", sourceId: "source-windchill-wrs-core" }
      }),
      makeOperationRecord({ id: "unscoped-project-operation" })
    ];

    expect(operationLogForSource(operations, source, [sync]).map((operation) => operation.id)).toEqual([
      "parts-run",
      "projected-containers-run",
      "virtual-source-test",
      "base-source-test"
    ]);
    expect(operationLogForSync(operations, sync).map((operation) => operation.id)).toEqual(["parts-run"]);
  });

  it("labels dry-run sync records as preflight and does not imply import", () => {
    const dryRunRecord = operationFromRun(makeRun({
      rows: 42,
      detail: "Dry-run sync plan recorded; no external source mutation was performed."
    }), i18n);
    const liveRunRecord = operationFromRun(makeRun({
      runId: "run-live",
      dryRun: false,
      detail: "On-demand sync run record created.",
      objectRefs: ["entityset:DataAdmin/Containers", "table:public.platform_admin_contact_requests"]
    }), i18n);

    expect(dryRunRecord).toMatchObject({
      title: "Sync preflight",
      detail: "42 rows covered by the preflight. No data was imported or written.",
      icon: "clipboard",
      badge: "Dry run"
    });
    expect(liveRunRecord).toMatchObject({
      title: "Sync run",
      detail: "On-demand sync run record created. Sync scope: DataAdmin/Containers, public.platform_admin_contact_requests",
      icon: "play"
    });
    expect(liveRunRecord.scope).toEqual({
      kind: "sync",
      syncId: "sync-1",
      sourceId: "source-1"
    });
    expect(liveRunRecord.badge).toBeUndefined();
  });

  it("preserves unique run blockers as visible diagnostics", () => {
    const record = operationFromRun(makeRun({
      dryRun: false,
      status: "blocked",
      detail: "Primary key validation failed.",
      blockers: [
        "Primary key validation failed.",
        "Duplicate key vesselParticulars.mmsiNumber=563123456.",
        "Duplicate key vesselParticulars.mmsiNumber=563123456."
      ]
    }), i18n);

    expect(record.status).toBe("blocked");
    expect(record.diagnostics).toEqual([
      "Duplicate key vesselParticulars.mmsiNumber=563123456."
    ]);
  });

  it("localizes Windchill incremental sync run outcomes", () => {
    const noChangeRun = operationFromRun(makeRun({
      dryRun: false,
      rows: 0,
      detail: "Windchill WRS incremental sync completed with no new rows after the checkpoint; the existing mirror remains unchanged."
    }), zhI18n);
    const legacyNoChangeRun = operationFromRun(makeRun({
      dryRun: false,
      rows: 0,
      detail: "Windchill WRS sync completed with no materialized rows for the selected object references."
    }), zhI18n);
    const mirroredRun = operationFromRun(makeRun({
      dryRun: false,
      rows: 25,
      detail: "Windchill WRS sync materialized 25 rows into governed mirror artifacts."
    }), zhI18n);
    const incrementalUpsertRun = operationFromRun(makeRun({
      dryRun: false,
      rows: 3,
      detail: "Windchill WRS materialized 3 incremental upserts; insert/update attribution and delete capture are unavailable from modified-field polling."
    }), zhI18n);

    expect(noChangeRun.detail).toBe("检查点之后没有新的 Windchill 行；现有镜像保持不变。");
    expect(legacyNoChangeRun.detail).toBe("检查点之后没有新的 Windchill 行；现有镜像保持不变。");
    expect(mirroredRun.detail).toBe("25 行 Windchill 数据已写入受治理镜像。");
    expect(incrementalUpsertRun.detail).toBe(zhI18n.t("dataConnection.operationWindchillIncrementalUpserts", { count: 3 }));
  });

  it("localizes PostgreSQL snapshot run names and outcomes", () => {
    const record = operationFromRun(makeRun({
      dryRun: false,
      syncName: "PostgreSQL Runtime Closure table snapshot",
      detail: "Materialized 1 PostgreSQL table snapshot(s).",
      objectRefs: ["table:public.platform_admin_contact_requests"]
    }), zhI18n);

    expect(record.target).toBe("PostgreSQL Runtime Closure \u8868\u5feb\u7167");
    expect(record.detail).toBe("\u5df2\u5c06 1 \u5f20 PostgreSQL \u8868\u5feb\u7167\u5199\u5165\u53d7\u6cbb\u7406\u955c\u50cf\u3002 \u540c\u6b65\u8303\u56f4: public.platform_admin_contact_requests");
  });

  it("localizes unsupported incremental connector outcomes", () => {
    const postgres = operationFromRun(makeRun({
      dryRun: false,
      status: "blocked",
      rows: 0,
      detail: "PostgreSQL incremental transactions are unavailable because the instance adapter publishes full table snapshots and does not provide a reliable change cursor."
    }), zhI18n);
    const windchill = operationFromRun(makeRun({
      dryRun: false,
      status: "blocked",
      rows: 0,
      detail: "Windchill APPEND is unavailable because the configured WRS runtime does not provide reliable LastModified cursor semantics."
    }), zhI18n);

    expect(postgres.detail).toBe(zhI18n.t("dataConnection.operationPostgresIncrementalUnsupported"));
    expect(windchill.detail).toBe(zhI18n.t("dataConnection.operationWindchillAppendUnsupported"));
  });

  it("labels governed writeback operation records as proposals", () => {
    const record = operationFromBackend(makeOperation({
      operationId: "writeback-1",
      operationType: "writeback_records",
      targetKind: "connector_object",
      targetId: "tracker:4322",
      targetName: "Requirements",
      detail: "Proposal dcwb-1 is dry run ready.",
      icon: "clipboard",
      writeBackProposal: {
        proposalId: "dcwb-1",
        status: "dry_run_ready",
        executionMode: "dry_run",
        approvalRequired: true
      }
    }), i18n);

    expect(record).toMatchObject({
      title: "Governed writeback",
      target: "Requirements",
      badge: "Proposal: dry run ready",
      icon: "clipboard"
    });
  });

  it("summarizes connector sync planning warnings and blockers as operation records", () => {
    const warningRecord = operationFromSyncPlan({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:00:00.000Z",
      connectorId: "platform.windchill",
      sourceTypeId: "windchill-wrs",
      operation: "planSync",
      diagnostics: [{
        severity: "warning",
        code: "windchill.profile_entity_set_missing",
        target: "ProdMgmt/PartUses",
        message: "ProdMgmt/PartUses is not listed in live Windchill WRS metadata for Windchill parts and BOM."
      }],
      plans: [{
        syncId: "sync-windchill-parts-bom",
        sourceId: "source-windchill-wrs-core",
        name: "Windchill parts and BOM",
        mode: "manual",
        target: "Windchill parts",
        objectRefs: ["entityset:ProdMgmt/Parts"],
        blockers: []
      }]
    }, i18n);
    const blockedRecord = operationFromSyncPlan({
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:00:01.000Z",
      connectorId: "platform.windchill",
      sourceTypeId: "windchill-wrs",
      operation: "planSync",
      diagnostics: [],
      plans: [{
        syncId: "sync-windchill-parts-bom",
        sourceId: "source-windchill-wrs-core",
        name: "Windchill parts and BOM",
        mode: "manual",
        target: "Windchill parts",
        objectRefs: ["entityset:ProdMgmt/Parts"],
        blockers: ["No profiled Windchill entity sets are listed in live WRS metadata for Windchill parts and BOM."]
      }]
    }, i18n);

    expect(warningRecord).toMatchObject({
      title: "Sync preflight",
      target: "Windchill parts and BOM",
      status: "completed",
      icon: "info-sign",
      badge: "Dry run"
    });
    expect(warningRecord?.detail).toContain("ProdMgmt/PartUses");
    expect(blockedRecord).toMatchObject({
      title: "Sync preflight",
      target: "Windchill parts and BOM",
      status: "blocked",
      icon: "error"
    });
    expect(blockedRecord?.detail).toContain("No profiled Windchill entity sets");
  });

  it("maps, merges, and labels backend-owned sync schedules", () => {
    const active = makeSchedule({
      scheduleId: "schedule-active",
      syncId: "sync-1",
      nextRunAt: "2026-05-24T03:00:00.000Z",
      updatedAt: "2026-05-24T01:00:00.000Z"
    });
    const paused = makeSchedule({
      scheduleId: "schedule-paused",
      syncId: "sync-1",
      status: "paused",
      nextRunAt: "2026-05-24T02:00:00.000Z",
      updatedAt: "2026-05-24T01:30:00.000Z"
    });
    const other = makeSchedule({
      scheduleId: "schedule-other",
      syncId: "sync-2",
      syncName: "Change notice sync",
      nextRunAt: "2026-05-24T04:00:00.000Z"
    });
    const updated = makeSchedule({
      scheduleId: "schedule-active",
      syncId: "sync-1",
      nextRunAt: "2026-05-24T05:00:00.000Z",
      updatedAt: "2026-05-24T02:00:00.000Z",
      lastRunAt: "2026-05-24T04:00:00.000Z",
      lastRunId: "run-1",
      lastStatus: "completed"
    });

    const bySync = syncScheduleBySyncId([paused, other, active]);
    const merged = mergeSyncSchedules([paused, active], [updated, other]);

    expect(bySync.get("sync-1")?.scheduleId).toBe("schedule-active");
    expect(syncScheduleDue(active, new Date("2026-05-24T03:00:01.000Z"))).toBe(true);
    expect(syncScheduleDue(paused, new Date("2026-05-24T03:00:01.000Z"))).toBe(false);
    expect(merged.map((schedule) => schedule.scheduleId)).toEqual(["schedule-other", "schedule-active", "schedule-paused"]);
    expect(merged.find((schedule) => schedule.scheduleId === "schedule-active")?.lastRunId).toBe("run-1");
    expect(syncScheduleTimeLabel("2026-05-24T03:00:00.000Z", "en-US")).toContain("May");

    const record = operationFromSyncSchedule(updated, i18n);
    expect(record).toMatchObject({
      title: "Schedule sync",
      target: "BOM sync",
      status: "completed",
      icon: "time",
      badge: "Dry-run schedule"
    });
    expect(record.detail).toContain("Every 1 hour");
  });

  it("summarizes backend sync schedule drains as operation records", () => {
    const emptyDrain = operationFromSyncScheduleDrain({
      ok: true,
      kind: "data_connection_sync_schedule_drain",
      generatedAt: "2026-05-24T03:00:00.000Z",
      schedules: [],
      runs: [],
      results: [],
      summary: {
        due: 0,
        drained: 0,
        completed: 0,
        blocked: 0,
        skipped: 0,
        rows: 0
      }
    }, i18n);
    const blockedDrain = operationFromSyncScheduleDrain({
      ok: false,
      kind: "data_connection_sync_schedule_drain",
      generatedAt: "2026-05-24T03:01:00.000Z",
      schedules: [makeSchedule({ status: "blocked" })],
      runs: [],
      results: [{
        scheduleId: "schedule-1",
        syncId: "sync-1",
        status: "blocked",
        diagnostics: ["Credential missing"]
      }],
      summary: {
        due: 1,
        drained: 1,
        completed: 0,
        blocked: 1,
        skipped: 0,
        rows: 0
      }
    }, i18n);

    expect(emptyDrain).toMatchObject({
      title: "Schedule sync",
      target: "Run due schedules",
      status: "completed",
      detail: "No schedules are due."
    });
    expect(blockedDrain).toMatchObject({
      status: "blocked",
      icon: "error"
    });
    expect(blockedDrain.detail).toContain("1 schedule(s) drained");
  });

  it("preserves backend operation facts without frontend replacement text", () => {
    const sourceOperation = makeOperation({
      targetName: "PostgreSQL Node client",
      detail: "Using FOUNDRY_DATABASE_URL as a local development source fallback."
    });
    const record = operationFromBackend(sourceOperation, i18n);

    expect(record.target).toBe(sourceOperation.targetName);
    expect(record.detail).toBe(sourceOperation.detail);
  });

  it("preserves unique backend diagnostics that add detail to a failed operation", () => {
    const record = operationFromBackend(makeOperation({
      status: "blocked",
      detail: "REST API connection test failed.",
      diagnostics: [
        "HTTP 429 Too Many Requests. Retry after 10 seconds.",
        "HTTP 429 Too Many Requests. Retry after 10 seconds.",
        "REST API connection test failed.",
        ""
      ]
    }), i18n);

    expect(record.diagnostics).toEqual(["HTTP 429 Too Many Requests. Retry after 10 seconds."]);
  });

  it("prepends and trims operation records created from backend-derived payloads", () => {
    const payload = {
      title: "Run sync",
      target: "Configure syncs",
      detail: "No syncs selected",
      status: "blocked" as const,
      icon: "disable"
    };

    expect(payload).toEqual({
      title: "Run sync",
      target: "Configure syncs",
      status: "blocked",
      detail: "No syncs selected",
      icon: "disable"
    });
    const incoming = operationRecordsFromPayloads([payload], "10:30:00 AM", "seed");
    const current = [
      makeOperationRecord({ id: "current-1" }),
      makeOperationRecord({ id: "current-2" }),
      makeOperationRecord({ id: "current-3" })
    ];
    const merged = mergeOperationLog(current, incoming, 3);

    expect(incoming[0]).toMatchObject({
      id: "seed-0-Configure syncs",
      createdAt: "10:30:00 AM",
      status: "blocked"
    });
    expect(merged.map((record) => record.id)).toEqual(["seed-0-Configure syncs", "current-1", "current-2"]);
  });

  it("merges persisted history behind live records without duplicate run ids", () => {
    const live = [
      makeOperationRecord({ id: "run-live", detail: "Live response" }),
      makeOperationRecord({ id: "run-shared", detail: "Live shared response" })
    ];
    const persisted = [
      makeOperationRecord({ id: "run-shared", detail: "Persisted shared response" }),
      makeOperationRecord({ id: "run-history", detail: "Persisted history" })
    ];

    const merged = mergePersistedOperationHistory(live, persisted);

    expect(merged.map((record) => record.id)).toEqual(["run-live", "run-shared", "run-history"]);
    expect(merged[1]?.detail).toBe("Live shared response");
  });
});
