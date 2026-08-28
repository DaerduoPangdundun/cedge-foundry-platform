// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { createI18n } from "../../../../i18n";
import { useDataConnectionOperationsController } from "./useDataConnectionOperationsController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dataConnectionClientMock = vi.hoisted(() => ({
  decideDataConnectionWriteBackProposal: vi.fn(),
  deleteDataConnectionSyncSchedule: vi.fn(),
  drainDataConnectionSyncSchedules: vi.fn(),
  drainDataConnectionWriteBackProjectionWorker: vi.fn(),
  drainDataConnectionWriteBackProposals: vi.fn(),
  executeDataConnectionWriteBackProposal: vi.fn(),
  loadDataConnectionOperationHistory: vi.fn(),
  loadDataConnectionSyncSchedules: vi.fn(),
  loadDataConnectionWriteBackProposals: vi.fn(),
  reconcileDataConnectionWriteBackProposalRevision: vi.fn(),
  requestDataConnectionOperation: vi.fn(),
  requestDataConnectionSyncPlan: vi.fn(),
  requestDataConnectionSyncRun: vi.fn(),
  requestDataConnectionWriteBackPlan: vi.fn(),
  upsertDataConnectionSyncSchedule: vi.fn()
}));

const sourceLiveSyncConfigurationMock = vi.hoisted(() => ({
  sourceLiveSyncConfigurationSnapshot: vi.fn(),
  writeSourceLiveSyncConfiguration: vi.fn()
}));

vi.mock("../services/dataConnectionClient", () => dataConnectionClientMock);
vi.mock("../services/sourceLiveSyncConfigurationResource", () => sourceLiveSyncConfigurationMock);

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  dataConnectionClientMock.requestDataConnectionOperation.mockReset();
  sourceLiveSyncConfigurationMock.sourceLiveSyncConfigurationSnapshot.mockReset();
  sourceLiveSyncConfigurationMock.writeSourceLiveSyncConfiguration.mockReset();
  dataConnectionClientMock.loadDataConnectionOperationHistory.mockResolvedValue({ operations: [], runs: [] });
  dataConnectionClientMock.loadDataConnectionSyncSchedules.mockResolvedValue({
    ok: true,
    kind: "data_connection_sync_schedules",
    generatedAt: "2026-07-08T00:00:00.000Z",
    items: [],
    page: { limit: 30, nextCursor: null }
});
  dataConnectionClientMock.loadDataConnectionWriteBackProposals.mockResolvedValue({
    ok: true,
    kind: "data_connection_writeback_proposals",
    generatedAt: "2026-07-08T00:00:00.000Z",
    proposals: [],
    summary: emptyWriteBackProposalSummary()
  });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

describe("useDataConnectionOperationsController", () => {
  it("waits for project context before loading project-scoped operation state", async () => {
    renderHook(() => useDataConnectionOperationsController({
      currentProjectId: null,
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map()
    }));

    await flushEffects();

    expect(dataConnectionClientMock.loadDataConnectionOperationHistory).not.toHaveBeenCalled();
    expect(dataConnectionClientMock.loadDataConnectionSyncSchedules).not.toHaveBeenCalled();
    expect(dataConnectionClientMock.loadDataConnectionWriteBackProposals).not.toHaveBeenCalled();
  });

  it("loads operation state after project context is available", async () => {
    renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map()
    }));

    await flushEffects();

    expect(dataConnectionClientMock.loadDataConnectionOperationHistory).toHaveBeenCalledWith("project-demo-3149a44b");
    expect(dataConnectionClientMock.loadDataConnectionSyncSchedules).toHaveBeenCalledWith("project-demo-3149a44b", 100);
    expect(dataConnectionClientMock.loadDataConnectionWriteBackProposals).toHaveBeenCalledWith("project-demo-3149a44b", 20);
  });

  it("surfaces persisted operation history failures instead of replacing them with an empty log", async () => {
    dataConnectionClientMock.loadDataConnectionOperationHistory.mockRejectedValue(new Error("Persisted operation history unavailable"));
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map()
    }));

    await flushEffects();

    expect(hook.current.operationError).toBe("Persisted operation history unavailable");
    expect(hook.current.operationLog).toEqual([]);
  });

  it("shows request failures separately without fabricating an operation record", async () => {
    dataConnectionClientMock.requestDataConnectionOperation.mockRejectedValue(new Error("Connector runtime unavailable"));
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map()
    }));
    await flushEffects();

    act(() => hook.current.validateConfig());
    await flushEffects();

    expect(hook.current.operationError).toBe("Connector runtime unavailable");
    expect(hook.current.operationLog).toEqual([]);
    act(() => hook.current.clearOperationError());
    expect(hook.current.operationError).toBeNull();
  });

  it("refreshes the registry after a source test succeeds", async () => {
    const onDataConnectionChanged = vi.fn();
    dataConnectionClientMock.requestDataConnectionOperation.mockResolvedValue({
      ok: true,
      kind: "data_connection_operation_response",
      operation: {
        operationId: "operation-test-source",
        operationType: "test_source",
        targetId: "source-windchill-wrs-core",
        targetName: "Windchill WRS/OData",
        status: "completed",
        detail: "Connected.",
        createdAt: "2026-07-08T00:00:00.000Z",
        icon: "pulse"
      }
    });
    const source = {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData"
    };
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      onDataConnectionChanged,
      sourceMap: new Map()
    }));

    await flushEffects();
    await act(async () => {
      await hook.current.testSource(source as never);
    });

    expect(dataConnectionClientMock.requestDataConnectionOperation).toHaveBeenCalledWith({
      operationType: "test_source",
      projectId: "project-demo-3149a44b",
      targetId: "source-windchill-wrs-core"
    });
    expect(hook.current.operationError).toBeNull();
    expect(onDataConnectionChanged).toHaveBeenCalledTimes(1);
  });

  it("persists a project-scoped sync contract before refreshing the registry", async () => {
    const onDataConnectionChanged = vi.fn();
    const source = {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData"
    };
    const sync = {
      id: "sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      sourceId: source.id,
      target: "ontology/windchill",
      objectRefs: ["Part", "Part", "  "],
      transactionType: "snapshot"
    };
    const persisted = {
      version: 1,
      allowSchemaChanges: false,
      objectRefs: ["Part"],
      planDiagnostics: [],
      savedAt: "2026-07-08T00:00:00.000Z",
      sourceId: source.id,
      sourceName: source.name,
      syncId: sync.id,
      syncName: sync.name,
      target: sync.target,
      transactionType: "append" as const,
      maximumDurationMs: 90_000
    };
    sourceLiveSyncConfigurationMock.sourceLiveSyncConfigurationSnapshot.mockReturnValue(persisted);
    sourceLiveSyncConfigurationMock.writeSourceLiveSyncConfiguration.mockResolvedValue(null);
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      onDataConnectionChanged,
      sourceMap: new Map([[source.id, source as never]]) as never
    }));

    await flushEffects();
    await act(async () => {
      await hook.current.saveSyncConfiguration(sync as never, {
        version: 1,
        transactionType: "append",
        maximumDurationMs: 90_000,
        allowSchemaChanges: false
      });
    });

    expect(sourceLiveSyncConfigurationMock.sourceLiveSyncConfigurationSnapshot).toHaveBeenCalledWith(expect.objectContaining({
      objectRefs: ["Part", "Part", "  "],
      sourceId: source.id,
      sourceName: source.name,
      syncId: sync.id,
      transactionType: "append",
      maximumDurationMs: 90_000
    }));
    expect(sourceLiveSyncConfigurationMock.writeSourceLiveSyncConfiguration).toHaveBeenCalledWith({
      projectId: "project-demo-3149a44b",
      configuration: persisted
    });
    expect(onDataConnectionChanged).toHaveBeenCalledTimes(1);
  });

  it("tracks source connection tests while the backend request is pending", async () => {
    let resolveOperation: ((value: unknown) => void) | null = null;
    dataConnectionClientMock.requestDataConnectionOperation.mockImplementationOnce(() => new Promise((resolve) => {
      resolveOperation = resolve;
    }));
    const source = {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData"
    };
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map()
    }));

    await flushEffects();
    await act(async () => {
      hook.current.testSource(source as never);
      await Promise.resolve();
    });
    expect(hook.current.operationPending("test_source", source.id)).toBe(true);

    await act(async () => {
      resolveOperation?.({
        ok: true,
        kind: "data_connection_operation_response",
        operation: {
          operationId: "operation-test-source-pending",
          operationType: "test_source",
          targetId: source.id,
          targetName: source.name,
          status: "completed",
          detail: "Connected.",
          createdAt: "2026-07-08T00:00:00.000Z",
          icon: "pulse"
        }
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(hook.current.operationPending("test_source", source.id)).toBe(false);
  });

  it("tracks the exact sync ids that are running", async () => {
    const sync = {
      id: "sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      sourceId: "source-windchill-wrs-core",
      status: "ready",
      mode: "incremental",
      schedule: "on_demand",
      target: "ontology/windchill",
      description: "Read-only planner preflight",
      blockers: [],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      tools: []
    } satisfies DataConnectionRegistryResponse["syncs"][number];
    const source = {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      status: "ready",
      health: { configured: true, diagnostics: [] }
    };
    let releasePlan: () => void = () => undefined;
    dataConnectionClientMock.requestDataConnectionSyncPlan.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        releasePlan = () => resolve();
      });
      return {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-07-10T00:00:00.000Z",
        connectorId: "windchill-wrs",
        sourceTypeId: "windchill-wrs",
        operation: "planSync",
        diagnostics: [],
        plans: [{
          syncId: sync.id,
          sourceId: source.id,
          name: sync.name,
          mode: "incremental",
          transactionType: "append",
          target: sync.target,
          objectRefs: sync.objectRefs,
          blockers: []
        }]
      };
    });
    let releaseRun: () => void = () => undefined;
    dataConnectionClientMock.requestDataConnectionSyncRun.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        releaseRun = () => resolve();
      });
      return {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-07-10T00:00:01.000Z",
        connectorId: "windchill-wrs",
        sourceTypeId: "windchill-wrs",
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "run-windchill-parts",
          syncId: sync.id,
          syncName: sync.name,
          sourceId: source.id,
          sourceName: source.name,
          status: "completed",
          mode: "incremental",
          transactionType: "append",
          target: sync.target,
          dryRun: false,
          rows: 0,
          startedAt: "2026-07-10T00:00:00.000Z",
          finishedAt: "2026-07-10T00:00:01.000Z",
          detail: "No new rows after the checkpoint.",
          blockers: [],
          toolNames: []
        }]
      };
    });
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map([[source.id, source as never]])
    }));

    await flushEffects();
    let runPromise: Promise<boolean> | undefined;
    act(() => {
      runPromise = hook.current.runSync(sync as never);
    });

    expect(hook.current.syncRunPending).toBe(true);
    expect([...hook.current.syncRunPendingIds]).toEqual([sync.id]);
    expect(hook.current.syncRunProgressById.get(sync.id)).toEqual({
      stage: "planning",
      step: 1,
      totalSteps: 2
    });

    await act(async () => {
      releasePlan();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(hook.current.syncRunPending).toBe(true);
    expect(hook.current.syncRunProgressById.get(sync.id)).toEqual({
      stage: "running",
      step: 2,
      totalSteps: 2
    });

    await act(async () => {
      releaseRun();
      await runPromise;
    });

    expect(hook.current.syncRunPending).toBe(false);
    expect([...hook.current.syncRunPendingIds]).toEqual([]);
    expect(hook.current.syncRunProgressById.size).toBe(0);
    expect(dataConnectionClientMock.requestDataConnectionSyncRun).toHaveBeenCalledWith(
      [sync.id],
      "project-demo-3149a44b",
      [],
      undefined,
      { dryRun: false }
    );
  });

  it("runs planner preflight selections as dry runs", async () => {
    const sync = {
      id: "sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      description: "WTPart and product structure snapshots",
      sourceId: "source-windchill-wrs-core",
      status: "ready",
      mode: "incremental",
      schedule: "on_demand",
      target: "ontology/windchill",
      blockers: [],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      tools: []
    } satisfies DataConnectionRegistryResponse["syncs"][number];
    const source = {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      status: "ready",
      syncIds: [sync.id],
      health: { configured: true, diagnostics: [] }
    };
    const derivedSync = {
      ...sync,
      id: "sync-windchill-parts-bom-derived-output",
      name: "Windchill parts derived output"
    };
    dataConnectionClientMock.requestDataConnectionSyncPlan.mockResolvedValue({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-07-10T00:00:00.000Z",
      connectorId: "windchill-wrs",
      sourceTypeId: "windchill-wrs",
      operation: "planSync",
      diagnostics: [],
      plans: [{
        syncId: sync.id,
        sourceId: source.id,
        name: sync.name,
        mode: "incremental",
        transactionType: "append",
        target: sync.target,
        objectRefs: sync.objectRefs,
        blockers: []
      }]
    });
    dataConnectionClientMock.requestDataConnectionSyncRun.mockResolvedValue({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-07-10T00:00:01.000Z",
      connectorId: "windchill-wrs",
      sourceTypeId: "windchill-wrs",
      operation: "runSync",
      diagnostics: [],
      runs: [{
        runId: "dry-run-windchill-parts",
        syncId: sync.id,
        syncName: sync.name,
        sourceId: source.id,
        sourceName: source.name,
        status: "completed",
        mode: "incremental",
        transactionType: "append",
        target: sync.target,
        dryRun: true,
        rows: 0,
        startedAt: "2026-07-10T00:00:00.000Z",
        finishedAt: "2026-07-10T00:00:01.000Z",
        detail: "Dry-run preflight completed.",
        blockers: [],
        toolNames: []
      }]
    });
    const registry: DataConnectionRegistryResponse = {
      ...emptyRegistry(),
      syncs: [sync, derivedSync]
    };
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: registry,
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map([[source.id, source as never]])
    }));

    await flushEffects();
    act(() => hook.current.openSyncPlanner(source.id));
    expect(hook.current.syncPlannerVisibleSyncs.map((candidate) => candidate.id)).toEqual([sync.id]);
    expect(hook.current.syncPlannerCounts.selected).toBe(1);
    await act(async () => {
      await hook.current.runSelectedSyncs();
    });

    expect(dataConnectionClientMock.requestDataConnectionSyncRun).toHaveBeenCalledWith(
      [sync.id],
      "project-demo-3149a44b",
      [],
      undefined,
      { dryRun: true }
    );
  });

  it("reactivates paused schedules when selected hourly again", async () => {
    const sync = {
      id: "sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      description: "WTPart and product structure snapshots",
      sourceId: "source-windchill-wrs-core",
      status: "ready",
      mode: "incremental",
      schedule: "on_demand",
      target: "ontology/windchill",
      blockers: [],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      tools: []
    } satisfies DataConnectionRegistryResponse["syncs"][number];
    const source = {
      id: sync.sourceId,
      name: "Windchill WRS/OData",
      status: "ready",
      syncIds: [sync.id],
      health: { configured: true, diagnostics: [] }
    };
    const pausedSchedule = {
      scheduleId: "schedule-parts-hourly",
      projectId: "project-demo-3149a44b",
      syncId: sync.id,
      syncName: sync.name,
      sourceId: source.id,
      sourceName: source.name,
      status: "paused" as const,
      schedule: "Every 1 hour",
      intervalMs: 3_600_000,
      nextRunAt: "2020-01-01T00:00:00.000Z",
      dryRun: false,
      objectRefs: sync.objectRefs,
      createdAt: "2020-01-01T00:00:00.000Z",
      updatedAt: "2020-01-01T00:00:00.000Z",
      diagnostics: []
    };
    dataConnectionClientMock.loadDataConnectionSyncSchedules.mockResolvedValue({
    ok: true,
    kind: "data_connection_sync_schedules",
    generatedAt: "2026-07-11T00:00:00.000Z",
    items: [pausedSchedule],
    page: { limit: 100, nextCursor: null }
});
    dataConnectionClientMock.upsertDataConnectionSyncSchedule.mockImplementation(async (_projectId, request) => ({
      ok: true,
      kind: "data_connection_sync_schedule",
      generatedAt: "2026-07-11T00:00:01.000Z",
      schedule: {
        ...pausedSchedule,
        ...request,
        status: "active",
        updatedAt: "2026-07-11T00:00:01.000Z"
      }
    }));
    dataConnectionClientMock.deleteDataConnectionSyncSchedule.mockResolvedValue({
      ok: true,
      kind: "data_connection_sync_schedule_deleted",
      generatedAt: "2026-07-11T00:00:02.000Z",
      scheduleId: pausedSchedule.scheduleId,
      syncId: sync.id
    });
    const registry: DataConnectionRegistryResponse = {
      ...emptyRegistry(),
      syncs: [sync]
    };
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: registry,
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map([[source.id, source as never]])
    }));

    await flushEffects();
    act(() => hook.current.openSyncPlanner(source.id));
    expect(hook.current.syncScheduleIntervalMs).toBe(pausedSchedule.intervalMs);
    expect(hook.current.syncScheduleIntervalMixed).toBe(false);
    act(() => hook.current.setSyncScheduleIntervalMs(15 * 60 * 1000));
    await act(async () => {
      await hook.current.scheduleSelectedSyncs();
    });

    expect(dataConnectionClientMock.upsertDataConnectionSyncSchedule).toHaveBeenCalledWith(
      "project-demo-3149a44b",
      expect.objectContaining({
        scheduleId: pausedSchedule.scheduleId,
        syncId: sync.id,
        intervalMs: 15 * 60 * 1000,
        status: "active"
      })
    );
    const request = dataConnectionClientMock.upsertDataConnectionSyncSchedule.mock.calls.at(-1)?.[1];
    expect(request?.nextRunAt).not.toBe(pausedSchedule.nextRunAt);

    const persistedSchedule = hook.current.syncScheduleBySyncId.get(sync.id);
    expect(persistedSchedule).toBeTruthy();
    await act(async () => {
      await hook.current.removeSyncSchedule(persistedSchedule!);
    });
    expect(dataConnectionClientMock.deleteDataConnectionSyncSchedule).toHaveBeenCalledWith(
      "project-demo-3149a44b",
      pausedSchedule.scheduleId
    );
    expect(hook.current.syncScheduleBySyncId.has(sync.id)).toBe(false);
  });

  it("persists an advanced runtime policy through the project-scoped schedule API", async () => {
    const sync = {
      id: "sync-windchill-parts-bom",
      name: "Windchill parts and BOM",
      description: "WTPart and product structure snapshots",
      sourceId: "source-windchill-wrs-core",
      status: "ready",
      mode: "incremental",
      schedule: "on_demand",
      target: "ontology/windchill",
      blockers: [],
      objectRefs: ["entityset:ProdMgmt/Parts"],
      tools: []
    } satisfies DataConnectionRegistryResponse["syncs"][number];
    const schedule = {
      scheduleId: "schedule-parts-hourly",
      projectId: "project-demo-3149a44b",
      syncId: sync.id,
      syncName: sync.name,
      sourceId: sync.sourceId,
      sourceName: "Windchill WRS/OData",
      status: "active" as const,
      schedule: "Every 1 hour",
      intervalMs: 3_600_000,
      nextRunAt: "2099-01-01T00:00:00.000Z",
      dryRun: false,
      forceBuild: true,
      objectRefs: sync.objectRefs,
      createdAt: "2026-07-11T00:00:00.000Z",
      updatedAt: "2026-07-11T00:00:00.000Z",
      diagnostics: []
    };
    const policy = {
      ingestionSemantics: "incremental_polling" as const,
      eventTime: { mode: "processing_time" as const },
      freshnessObjective: {
        kind: "internal_slo" as const,
        maxDataAgeSeconds: 7200,
        upstreamSlaVerified: false
      },
      executionBudget: {
        maxConnectorCalls: 1000,
        maxWallClockMs: 900000
      },
      failurePolicy: {
        maxConsecutiveFailures: 3,
        initialBackoffMs: 30000,
        maxBackoffMs: 900000
      }
    };
    dataConnectionClientMock.loadDataConnectionSyncSchedules.mockResolvedValue({
    ok: true,
    kind: "data_connection_sync_schedules",
    generatedAt: "2026-07-11T00:00:00.000Z",
    items: [schedule],
    page: { limit: 100, nextCursor: null }
});
    dataConnectionClientMock.upsertDataConnectionSyncSchedule.mockImplementation(async (_projectId, request) => ({
      ok: true,
      kind: "data_connection_sync_schedule",
      generatedAt: "2026-07-11T00:00:01.000Z",
      schedule: {
        ...schedule,
        ...request,
        updatedAt: "2026-07-11T00:00:01.000Z"
      }
    }));
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: {
        ...emptyRegistry(),
        syncs: [sync]
      },
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      sourceMap: new Map() as never
    }));

    await flushEffects();
    await act(async () => {
      await hook.current.saveSyncSchedulePolicy(schedule, policy);
    });

    expect(dataConnectionClientMock.upsertDataConnectionSyncSchedule).toHaveBeenCalledWith(
      "project-demo-3149a44b",
      expect.objectContaining({
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        operationalPolicy: policy,
        forceBuild: true
      })
    );
    expect(hook.current.syncScheduleBySyncId.get(sync.id)?.operationalPolicy).toEqual(policy);
  });

  it("refreshes the registry after draining due sync schedules that produce runs", async () => {
    const onDataConnectionChanged = vi.fn();
    dataConnectionClientMock.drainDataConnectionSyncSchedules.mockResolvedValue({
      ok: true,
      kind: "data_connection_sync_schedule_drain",
      generatedAt: "2026-07-08T00:00:00.000Z",
      schedules: [],
      runs: [{
        runId: "run-windchill-parts",
        syncId: "sync-windchill-parts-bom",
        syncName: "Windchill parts and BOM",
        sourceId: "source-windchill-wrs-core",
        sourceName: "Windchill WRS/OData",
        status: "completed",
        mode: "incremental",
        transactionType: "append",
        target: "ontology/windchill",
        dryRun: false,
        rows: 3,
        startedAt: "2026-07-08T00:00:00.000Z",
        finishedAt: "2026-07-08T00:00:01.000Z",
        detail: "Windchill WRS sync materialized 3 rows into governed mirror artifacts.",
        blockers: [],
        toolNames: []
      }],
      results: [{
        scheduleId: "schedule-windchill-parts",
        syncId: "sync-windchill-parts-bom",
        status: "completed",
        runId: "run-windchill-parts",
        diagnostics: []
      }],
      summary: {
        due: 1,
        drained: 1,
        completed: 1,
        blocked: 0,
        skipped: 0,
        rows: 3
      }
    });
    const hook = renderHook(() => useDataConnectionOperationsController({
      currentProjectId: "project-demo-3149a44b",
      dataConnection: emptyRegistry(),
      dataConnectionTitle: "Data Connection",
      i18n: createI18n("en-US"),
      onDataConnectionChanged,
      sourceMap: new Map()
    }));

    await flushEffects();
    await act(async () => {
      await hook.current.drainDueSyncSchedules();
    });

    expect(dataConnectionClientMock.drainDataConnectionSyncSchedules).toHaveBeenCalledWith({
      dryRun: false,
      limit: 10,
      projectId: "project-demo-3149a44b",
      scheduleIds: []
    });
    expect(onDataConnectionChanged).toHaveBeenCalledTimes(1);
  });
});

function renderHook<T>(render: () => T): HookResult<T> {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  const result: { current?: T } = {};
  act(() => {
    root.render(<HookHarness render={render} result={result} />);
  });
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  const hook = {
    get current() {
      if (result.current === undefined) throw new Error("Hook did not render.");
      return result.current;
    },
    unmount
  };
  mountedHooks.push(hook);
  return hook;
}

function HookHarness<T>({
  render,
  result
}: {
  render: () => T;
  result: { current?: T };
}) {
  result.current = render();
  return null;
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function emptyRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-08T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 0,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 0,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sourceInstances: [],
    sourceTypes: [],
    sources: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: false,
      root: "",
      mode: "configuration_required",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "",
      writebackPolicy: "",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function emptyWriteBackProposalSummary() {
  return {
    approved: 0,
    editedResolutions: 0,
    executed: 0,
    failed: 0,
    fieldConflicts: 0,
    rejected: 0,
    review: 0,
    runnable: 0,
    waitingRetry: 0,
    total: 0
  };
}
