import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncRunResponse,
  DataConnectionSyncScheduleRecord
} from "#shared/data-connection";
import {
  DATA_CONNECTION_SYNC_CONTRACT_PROJECT_REQUIRED_DIAGNOSTIC,
  DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC
} from "#shared/data-connection";
import {
  dataConnectionScheduleCadenceOffsets,
  deleteDataConnectionSourceSyncSchedules,
  deleteDataConnectionSyncSchedule,
  drainDataConnectionSyncSchedules,
  listDataConnectionSyncSchedules,
  reconcileDataConnectionSyncScheduleHealth,
  upsertDataConnectionSyncSchedule
} from "./schedules.js";
import type { DataConnectionSyncScheduleStore } from "../storage/sync_schedule_store.js";

describe("Data Connection sync schedules", () => {
  it("blocks active schedules on source health failure and reactivates them after recovery", async () => {
    let current = syncSchedule();
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => current,
      listPage: async () => ({ schedules: [current] }),
      write: async (record) => {
        current = record;
        written.push(record);
      }
    };

    await reconcileDataConnectionSyncScheduleHealth(store, blockedRegistry(), { projectId: "project-one" });
    assert.equal(current.status, "blocked");
    assert.equal(current.blockerKind, "source_health");
    assert.deepEqual(current.diagnostics, ["connection failed", "source health failed"]);

    await reconcileDataConnectionSyncScheduleHealth(store, registry(), { projectId: "project-one" });
    assert.equal(current.status, "active");
    assert.equal(current.blockerKind, undefined);
    assert.deepEqual(current.diagnostics, []);
    assert.equal(written.length, 2);
  });

  it("does not auto-resume paused or DatasetKernel-blocked schedules", async () => {
    const paused = syncSchedule({ scheduleId: "paused", status: "paused" });
    const kernelBlocked = syncSchedule({
      scheduleId: "kernel-blocked",
      status: "blocked",
      blockerKind: "kernel_read",
      diagnostics: ["projection is unavailable"]
    });
    const records = [paused, kernelBlocked];
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId) => records.find((record) => record.scheduleId === scheduleId),
      listPage: async () => ({ schedules: records }),
      write: async (record) => { written.push(record); }
    };

    await reconcileDataConnectionSyncScheduleHealth(store, blockedRegistry(), { projectId: "project-one" });
    await reconcileDataConnectionSyncScheduleHealth(store, registry(), { projectId: "project-one" });

    assert.deepEqual(written, []);
    assert.equal(paused.status, "paused");
    assert.equal(kernelBlocked.status, "blocked");
    assert.equal(kernelBlocked.blockerKind, "kernel_read");
  });

  it("persists DatasetKernel read-plan diagnostics after draining a due schedule", async () => {
    const schedule: DataConnectionSyncScheduleRecord = {
      scheduleId: "schedule-kernel-read",
      projectId: "project-one",
      resourceId: "source-one",
      resourceType: "data-connection-source",
      syncId: "sync-one",
      syncName: "Sync one",
      sourceId: "source-one",
      sourceName: "Source one",
      status: "active",
      schedule: "Every 1 minute",
      intervalMs: 60_000,
      nextRunAt: "2026-06-24T00:00:00.000Z",
      dryRun: false,
      createdAt: "2026-06-24T00:00:00.000Z",
      updatedAt: "2026-06-24T00:00:00.000Z",
      diagnostics: []
    };
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId) => (written[written.length - 1] ?? schedule).scheduleId === scheduleId
        ? written[written.length - 1] ?? schedule
        : undefined,
      listPage: async () => ({ schedules: [written[written.length - 1] ?? schedule] }),
      write: async (record) => {
        written.push(record);
      }
    };

    const response = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      {
        now: "2026-06-24T00:00:00.000Z",
        limit: 1,
        requestedBy: "operator"
      },
      { projectId: "project-one" },
      async (): Promise<DataConnectionSyncRunResponse> => ({
        ok: true,
        kind: "data_connection_sync_run",
        generatedAt: "2026-06-24T00:00:01.000Z",
        root: "runtime",
        summary: { requested: 1, completed: 1, blocked: 0, queued: 0, rows: 1 },
        runs: [{
          runId: "run-one",
          projectId: "project-one",
          resourceId: "source-one",
          resourceType: "data-connection-source",
          syncId: "sync-one",
          syncName: "Sync one",
          sourceId: "source-one",
          sourceName: "Source one",
          status: "completed",
          mode: "incremental",
          target: "Dataset one",
          dryRun: false,
          rows: 1,
          startedAt: "2026-06-24T00:00:00.000Z",
          finishedAt: "2026-06-24T00:00:01.000Z",
          detail: "Mirrored 1 row",
          blockers: [],
          toolNames: []
        }]
      }),
      async () => ({
        kind: "data_connection_dataset_kernel_read_diagnostics",
        planId: "dataset-kernel:read:dataset-one:latest",
        strategy: "governed_active_view",
        datasetId: "dataset-one",
        generatedAt: "2026-06-24T00:00:01.000Z",
        status: "active_view_row_count_mismatch",
        recommendedAction: "repair_projection",
        provider: "data_connection_mirror"
      })
    );

    assert.equal(response.summary.completed, 0);
    assert.equal(response.summary.blocked, 1);
    assert.equal(response.results[0]?.status, "blocked");
    const resultKernelRead = response.results[0]?.kernelRead;
    assert.ok(resultKernelRead);
    assert.equal(resultKernelRead.status, "active_view_row_count_mismatch");
    assert.equal(resultKernelRead.recommendedAction, "repair_projection");
    assert.deepEqual(response.results[0]?.diagnostics, [
      "DatasetKernel read plan active_view_row_count_mismatch recommends repair_projection: repair the Data Connection projection before the schedule is considered healthy."
    ]);
    assert.equal(written[0]?.status, "blocked");
    const writtenKernelRead = written[0]?.kernelRead;
    assert.ok(writtenKernelRead);
    assert.equal(writtenKernelRead.datasetId, "dataset-one");
    assert.deepEqual(written[0]?.diagnostics, response.results[0]?.diagnostics);
  });

  it("summarizes sync schedules from all pages while limiting returned schedule samples", async () => {
    const target = syncSchedule({
      scheduleId: "schedule-hidden-due",
      status: "active",
      nextRunAt: "2026-06-25T00:00:00.000Z"
    });
    const schedules = [
      ...Array.from({ length: 620 }, (_, index) => syncSchedule({
        scheduleId: `schedule-paused-${String(index).padStart(3, "0")}`,
        status: "paused",
        nextRunAt: `2026-06-24T${String(index % 24).padStart(2, "0")}:00:00.000Z`
      })),
      target
    ];
    const sortedSchedules = () => schedules
      .slice()
      .sort((left, right) => left.nextRunAt.localeCompare(right.nextRunAt) || left.scheduleId.localeCompare(right.scheduleId));
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId) => schedules.find((schedule) => schedule.scheduleId === scheduleId),
      listPage: async ({ limit = 30 } = {}) => {
        const pageSchedules = sortedSchedules().slice(0, limit);
        const last = pageSchedules.at(-1);
        return {
          schedules: pageSchedules,
          ...(last && schedules.length > pageSchedules.length
            ? { nextCursor: { nextRunAt: last.nextRunAt, scheduleId: last.scheduleId } }
            : {})
        };
      },
      summarize: async () => ({
        total: 621,
        active: 1,
        paused: 620,
        blocked: 0,
        due: 1,
        nextRunAt: target.nextRunAt
      }),
      write: async () => {}
    };

    const response = await listDataConnectionSyncSchedules(store, 5, {
      projectId: "project-one"
    });

    assert.equal(response.items.length, 5);
    assert.equal(response.page.limit, 5);
    assert.deepEqual(response.page.nextCursor, {
      nextRunAt: response.items[4]?.nextRunAt,
      scheduleId: response.items[4]?.scheduleId
    });
    assert.equal(response.summary.total, 621);
    assert.equal(response.summary.active, 1);
    assert.equal(response.summary.paused, 620);
    assert.equal(response.summary.due, 1);
    assert.equal(response.summary.nextRunAt, target.nextRunAt);
    assert.equal(response.items.some((schedule) => schedule.scheduleId === target.scheduleId), false);
  });

  it("normalizes legacy schedules without a force build field when listing", async () => {
    const legacy = syncSchedule();
    const store: DataConnectionSyncScheduleStore = {
      get: async () => legacy,
      listPage: async () => ({ schedules: [legacy] }),
      summarize: async () => ({ total: 1, active: 1, paused: 0, blocked: 0, due: 1, nextRunAt: legacy.nextRunAt }),
      write: async () => undefined
    };

    const response = await listDataConnectionSyncSchedules(store, 5, {
      projectId: "project-one"
    });

    assert.equal(legacy.forceBuild, undefined);
    assert.equal(response.items[0]?.forceBuild, true);
  });

  it("upserts a schedule by exact id even when it is outside the first schedule page", async () => {
    const target = syncSchedule({
      scheduleId: "schedule-target",
      nextRunAt: "2026-06-25T00:00:00.000Z",
      createdAt: "2026-06-23T00:00:00.000Z",
      lastRunAt: "2026-06-24T00:00:01.000Z",
      lastRunId: "run-existing",
      lastStatus: "completed"
    });
    const schedules = [
      ...Array.from({ length: 620 }, (_, index) => syncSchedule({
        scheduleId: `schedule-early-${String(index).padStart(3, "0")}`,
        nextRunAt: `2026-06-24T${String(index % 24).padStart(2, "0")}:00:00.000Z`
      })),
      target
    ];
    const written: DataConnectionSyncScheduleRecord[] = [];
    let listPageCalls = 0;
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId) => schedules.find((schedule) => schedule.scheduleId === scheduleId),
      listPage: async ({ limit = 30 } = {}) => {
        listPageCalls += 1;
        return {
          schedules: schedules
            .slice()
            .sort((left, right) => left.nextRunAt.localeCompare(right.nextRunAt) || left.scheduleId.localeCompare(right.scheduleId))
            .slice(0, limit)
        };
      },
      write: async (record) => {
        written.push(record);
      }
    };

    const response = await upsertDataConnectionSyncSchedule(store, registry(), {
      scheduleId: target.scheduleId,
      syncId: "sync-one",
      intervalMs: 120_000,
      dryRun: false,
      transactionType: "snapshot"
    }, {
      projectId: "project-one",
      resourceId: "source-one",
      resourceType: "data-connection-source"
    });

    assert.equal(listPageCalls, 0);
    assert.equal(response.schedule.scheduleId, target.scheduleId);
    assert.equal(response.schedule.createdAt, target.createdAt);
    assert.equal(response.schedule.lastRunId, "run-existing");
    assert.equal(response.schedule.lastRunAt, "2026-06-24T00:00:01.000Z");
    assert.equal(response.schedule.lastStatus, "completed");
    assert.equal(response.schedule.transactionType, "snapshot");
    assert.equal(written[0]?.scheduleId, target.scheduleId);
  });

  it("defaults Data Connection schedules to an explicit force build contract", async () => {
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => undefined,
      listPage: async () => ({ schedules: [] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, registry(), {
      syncId: "sync-one",
      intervalMs: 60_000
    }, { projectId: "project-one" });

    assert.equal(response.schedule.forceBuild, true);
    assert.equal(written[0]?.forceBuild, true);
    await assert.rejects(
      upsertDataConnectionSyncSchedule(store, registry(), {
        syncId: "sync-one",
        intervalMs: 60_000,
        forceBuild: false
      }, { projectId: "project-one" }),
      /require forceBuild=true/
    );
  });

  it("blocks project-bound schedules until the sync contract is persisted", async () => {
    const projectBoundRegistry = registry();
    projectBoundRegistry.sources[0]!.projectBindings = [{
      projectId: "project-one",
      resourceId: "source-one",
      resourceType: "data-connection-source",
      origin: "configured_source",
      configurationOwner: "project"
    }];
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => undefined,
      listPage: async () => ({ schedules: [] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, projectBoundRegistry, {
      syncId: "sync-one",
      intervalMs: 60_000
    }, { projectId: "project-one" });

    assert.equal(response.schedule.status, "blocked");
    assert.equal(response.schedule.blockerKind, "configuration");
    assert.deepEqual(response.schedule.diagnostics, [DATA_CONNECTION_SYNC_CONTRACT_PROJECT_REQUIRED_DIAGNOSTIC]);
    assert.equal(written[0]?.status, "blocked");
  });

  it("requires an explicit project scope before creating a configured-source schedule", async () => {
    const projectBoundRegistry = registry();
    projectBoundRegistry.sources[0]!.projectBindings = [{
      projectId: "project-one",
      resourceId: "source-one",
      resourceType: "data-connection-source",
      origin: "configured_source",
      configurationOwner: "project"
    }];
    projectBoundRegistry.syncs[0]!.configuration = {
      version: 1,
      transactionType: "append",
      allowSchemaChanges: false
    };
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => undefined,
      listPage: async () => ({ schedules: [] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, projectBoundRegistry, {
      syncId: "sync-one",
      intervalMs: 60_000
    });

    assert.equal(response.schedule.status, "blocked");
    assert.equal(response.schedule.blockerKind, "configuration");
    assert.deepEqual(response.schedule.diagnostics, [DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC]);
    assert.equal(written[0]?.status, "blocked");
  });

  it("reactivates a configuration-blocked schedule after the project contract is saved", async () => {
    const projectBoundRegistry = registry();
    projectBoundRegistry.sources[0]!.projectBindings = [{
      projectId: "project-one",
      resourceId: "source-one",
      resourceType: "data-connection-source",
      origin: "configured_source",
      configurationOwner: "project"
    }];
    projectBoundRegistry.syncs[0]!.configuration = {
      version: 1,
      transactionType: "append",
      allowSchemaChanges: false
    };
    const existing = syncSchedule({
      status: "blocked",
      blockerKind: "configuration",
      diagnostics: [DATA_CONNECTION_SYNC_CONTRACT_PROJECT_REQUIRED_DIAGNOSTIC]
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => existing,
      listPage: async () => ({ schedules: [existing] }),
      write: async (record) => { written.push(record); }
    };

    await reconcileDataConnectionSyncScheduleHealth(store, projectBoundRegistry, { projectId: "project-one" });

    assert.equal(written[0]?.status, "active");
    assert.equal(written[0]?.blockerKind, undefined);
    assert.deepEqual(written[0]?.diagnostics, []);
  });

  it("does not require a project sync contract for runtime-owned source bindings", async () => {
    const runtimeOwnedRegistry = registry();
    runtimeOwnedRegistry.sources[0]!.projectBindings = [{
      projectId: "project-one",
      resourceId: "saved-object-source",
      resourceType: "data-connection-source",
      origin: "configured_source",
      configurationOwner: "runtime"
    }];
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => undefined,
      listPage: async () => ({ schedules: [] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, runtimeOwnedRegistry, {
      syncId: "sync-one",
      intervalMs: 60_000
    }, { projectId: "project-one" });

    assert.equal(response.schedule.status, "active");
    assert.equal(response.schedule.blockerKind, undefined);
    assert.deepEqual(response.schedule.diagnostics, []);
    assert.equal(written[0]?.status, "active");
  });

  it("reactivates a blocked schedule when an operator rechecks after source recovery", async () => {
    const existing = syncSchedule({
      status: "blocked",
      diagnostics: ["source health is blocked"],
      nextRunAt: "2026-06-25T00:00:00.000Z"
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => existing,
      listPage: async () => ({ schedules: [existing] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, registry(), {
      scheduleId: existing.scheduleId,
      syncId: existing.syncId,
      intervalMs: existing.intervalMs,
      status: "active"
    }, {
      projectId: existing.projectId,
      resourceId: existing.resourceId,
      resourceType: existing.resourceType
    });

    assert.equal(response.schedule.status, "active");
    assert.deepEqual(response.schedule.diagnostics, []);
    assert.equal(written[0]?.status, "active");
  });

  it("keeps an operational-policy circuit blocked when its governed source recheck fails", async () => {
    const existing = syncSchedule({
      status: "blocked",
      blockerKind: "operational_policy",
      consecutiveFailures: 3,
      diagnostics: ["Operational policy circuit opened."]
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => existing,
      listPage: async () => ({ schedules: [existing] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, registry(), {
      scheduleId: existing.scheduleId,
      syncId: existing.syncId,
      intervalMs: existing.intervalMs,
      status: "active"
    }, {
      projectId: existing.projectId,
      resourceId: existing.resourceId,
      resourceType: existing.resourceType
    }, async () => ({
      ok: false,
      diagnostics: ["data_connection.network.dns: source hostname could not be resolved"]
    }));

    assert.equal(response.schedule.status, "blocked");
    assert.equal(response.schedule.blockerKind, "operational_policy");
    assert.equal(response.schedule.consecutiveFailures, 3);
    assert.deepEqual(response.schedule.diagnostics, [
      "data_connection.network.dns: source hostname could not be resolved"
    ]);
    assert.equal(written[0]?.status, "blocked");
  });

  it("resets an operational-policy circuit only after its governed source recheck succeeds", async () => {
    const existing = syncSchedule({
      status: "blocked",
      blockerKind: "operational_policy",
      consecutiveFailures: 3,
      lastFailureAt: "2026-06-24T00:00:01.000Z",
      diagnostics: ["Operational policy circuit opened."]
    });
    const store: DataConnectionSyncScheduleStore = {
      get: async () => existing,
      listPage: async () => ({ schedules: [existing] }),
      write: async () => undefined
    };

    const response = await upsertDataConnectionSyncSchedule(store, registry(), {
      scheduleId: existing.scheduleId,
      syncId: existing.syncId,
      intervalMs: existing.intervalMs,
      status: "active"
    }, {
      projectId: existing.projectId,
      resourceId: existing.resourceId,
      resourceType: existing.resourceType
    }, async () => ({ ok: true, diagnostics: [] }));

    assert.equal(response.schedule.status, "active");
    assert.equal(response.schedule.blockerKind, undefined);
    assert.equal(response.schedule.consecutiveFailures, undefined);
    assert.equal(response.schedule.lastFailureAt, undefined);
    assert.deepEqual(response.schedule.diagnostics, []);
  });

  it("preserves the latest kernel-read outcome when an operator pauses a blocked schedule", async () => {
    const existing = syncSchedule({
      status: "blocked",
      blockerKind: "kernel_read",
      diagnostics: ["repair the Data Connection projection"],
      kernelRead: {
        kind: "data_connection_dataset_kernel_read_diagnostics",
        planId: "dataset-kernel:read:dataset-one:latest",
        strategy: "governed_active_view",
        datasetId: "dataset-one",
        generatedAt: "2026-06-24T00:00:01.000Z",
        status: "active_view_row_count_mismatch",
        recommendedAction: "repair_projection",
        provider: "data_connection_mirror"
      }
    });
    const store: DataConnectionSyncScheduleStore = {
      get: async () => existing,
      listPage: async () => ({ schedules: [existing] }),
      write: async () => undefined
    };

    const response = await upsertDataConnectionSyncSchedule(store, registry(), {
      scheduleId: existing.scheduleId,
      syncId: existing.syncId,
      intervalMs: existing.intervalMs,
      status: "paused"
    }, {
      projectId: existing.projectId,
      resourceId: existing.resourceId,
      resourceType: existing.resourceType
    });

    assert.equal(response.schedule.status, "paused");
    assert.equal(response.schedule.blockerKind, "kernel_read");
    assert.equal(response.schedule.kernelRead?.status, "active_view_row_count_mismatch");
    assert.deepEqual(response.schedule.diagnostics, existing.diagnostics);
  });

  it("removes only an exactly scoped schedule while retaining its identity in the response", async () => {
    const schedule = syncSchedule();
    const removed: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId, filters) => scheduleId === schedule.scheduleId
        && filters?.projectId === schedule.projectId
        && filters?.resourceId === schedule.resourceId
        ? schedule
        : undefined,
      listPage: async () => ({ schedules: [schedule] }),
      write: async () => undefined,
      remove: async (record) => { removed.push(record); }
    };

    const response = await deleteDataConnectionSyncSchedule(store, schedule.scheduleId, {
      projectId: schedule.projectId,
      resourceId: schedule.resourceId,
      resourceType: schedule.resourceType
    });

    assert.equal(response.kind, "data_connection_sync_schedule_deleted");
    assert.equal(response.scheduleId, schedule.scheduleId);
    assert.equal(response.syncId, schedule.syncId);
    assert.deepEqual(removed, [schedule]);
    await assert.rejects(
      deleteDataConnectionSyncSchedule(store, schedule.scheduleId, { projectId: "project-two" }),
      /Unknown Data Connection sync schedule id/
    );
  });

  it("removes every project-scoped schedule owned by a deleted source without touching sibling sources", async () => {
    const first = syncSchedule({ scheduleId: "schedule-source-one-a" });
    const second = syncSchedule({ scheduleId: "schedule-source-one-b" });
    const sibling = syncSchedule({ scheduleId: "schedule-source-two", sourceId: "source-two" });
    const otherProject = syncSchedule({ scheduleId: "schedule-other-project", projectId: "project-two" });
    const removed: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => undefined,
      listPage: async () => ({ schedules: [first, second, sibling, otherProject] }),
      write: async () => undefined,
      remove: async (record) => { removed.push(record); }
    };

    assert.equal(await deleteDataConnectionSourceSyncSchedules(store, "source-one", { projectId: "project-one" }), 2);
    assert.deepEqual(removed.map((schedule) => schedule.scheduleId), [first.scheduleId, second.scheduleId]);
  });

  it("loads due active schedules directly instead of traversing paused history", async () => {
    const target = syncSchedule({
      scheduleId: "schedule-target-due",
      status: "active",
      nextRunAt: "2026-06-25T00:00:00.000Z",
      transactionType: "snapshot"
    });
    const schedules = [
      ...Array.from({ length: 620 }, (_, index) => syncSchedule({
        scheduleId: `schedule-paused-${String(index).padStart(3, "0")}`,
        status: "paused",
        nextRunAt: `2026-06-24T${String(index % 24).padStart(2, "0")}:00:00.000Z`
      })),
      target
    ];
    const written: DataConnectionSyncScheduleRecord[] = [];
    const requestedPages: Array<{ status?: string; dueAtOrBefore?: string }> = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId) => schedules.find((schedule) => schedule.scheduleId === scheduleId),
      listPage: async ({ limit = 30, status, dueAtOrBefore } = {}) => {
        requestedPages.push({ ...(status ? { status } : {}), ...(dueAtOrBefore ? { dueAtOrBefore } : {}) });
        return {
          schedules: schedules
            .filter((schedule) => !status || schedule.status === status)
            .filter((schedule) => !dueAtOrBefore || schedule.nextRunAt <= dueAtOrBefore)
            .sort((left, right) => left.nextRunAt.localeCompare(right.nextRunAt) || left.scheduleId.localeCompare(right.scheduleId))
            .slice(0, limit)
        };
      },
      write: async (record) => {
        written.push(record);
      }
    };

    const response = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      {
        now: "2026-06-25T00:00:00.000Z",
        limit: 1,
        requestedBy: "operator"
      },
      { projectId: "project-one" },
      async (request): Promise<DataConnectionSyncRunResponse> => {
        assert.equal(request.transactionType, "snapshot");
        return {
          ok: true,
          kind: "data_connection_sync_run",
          generatedAt: "2026-06-25T00:00:01.000Z",
          root: "runtime",
          summary: { requested: 1, completed: 1, blocked: 0, queued: 0, rows: 1 },
          runs: [syncRun()]
        };
      }
    );

    assert.equal(response.summary.due, 1);
    assert.equal(response.summary.completed, 1);
    assert.equal(response.results[0]?.scheduleId, target.scheduleId);
    assert.equal(written[0]?.scheduleId, target.scheduleId);
    assert.deepEqual(requestedPages[0], {
      status: "active",
      dueAtOrBefore: "2026-06-25T00:00:00.000Z"
    });
  });

  it("blocks a legacy schedule that explicitly disables force build", async () => {
    const legacy = syncSchedule({
      forceBuild: false,
      nextRunAt: "2026-06-24T00:00:00.000Z"
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => legacy,
      listPage: async () => ({ schedules: [legacy] }),
      write: async (record) => { written.push(record); }
    };

    const response = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-24T00:00:00.000Z", limit: 1 },
      { projectId: "project-one" },
      async () => {
        throw new Error("force-build-disabled schedule must not run");
      }
    );

    assert.equal(response.results[0]?.status, "blocked");
    assert.equal(response.schedules[0]?.blockerKind, "operational_policy");
    assert.match(response.results[0]?.diagnostics[0] ?? "", /require forceBuild=true/);
    assert.equal(written[0]?.status, "blocked");
  });

  it("does not drain a configured-source schedule without an explicit project scope", async () => {
    const projectBoundRegistry = registry();
    projectBoundRegistry.sources[0]!.projectBindings = [{
      projectId: "project-one",
      resourceId: "source-one",
      resourceType: "data-connection-source",
      origin: "configured_source",
      configurationOwner: "project"
    }];
    projectBoundRegistry.syncs[0]!.configuration = {
      version: 1,
      transactionType: "append",
      allowSchemaChanges: false
    };
    const schedule = syncSchedule({ nextRunAt: "2026-06-24T00:00:00.000Z" });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };
    let invoked = false;

    const response = await drainDataConnectionSyncSchedules(
      store,
      projectBoundRegistry,
      { now: "2026-06-24T00:00:00.000Z", limit: 1 },
      {},
      async () => {
        invoked = true;
        throw new Error("configured-source schedule must not run without project scope");
      }
    );

    assert.equal(invoked, false);
    assert.equal(response.results[0]?.status, "blocked");
    assert.equal(written[0]?.status, "blocked");
    assert.equal(written[0]?.blockerKind, "configuration");
    assert.deepEqual(written[0]?.diagnostics, [DATA_CONNECTION_SYNC_PROJECT_SCOPE_REQUIRED_DIAGNOSTIC]);
  });

  it("drains only explicitly requested scoped schedule ids", async () => {
    const windchill = syncSchedule({ scheduleId: "schedule-windchill", nextRunAt: "2026-06-25T00:00:00.000Z" });
    const postgres = syncSchedule({ scheduleId: "schedule-postgres", nextRunAt: "2026-06-25T00:00:00.000Z" });
    const written: DataConnectionSyncScheduleRecord[] = [];
    let runCount = 0;
    const store: DataConnectionSyncScheduleStore = {
      get: async (scheduleId) => [windchill, postgres].find((schedule) => schedule.scheduleId === scheduleId),
      listPage: async () => ({ schedules: [windchill, postgres] }),
      write: async (record) => { written.push(record); }
    };

    const response = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-25T00:00:00.000Z", scheduleIds: [windchill.scheduleId] },
      { projectId: "project-one" },
      async () => {
        runCount += 1;
        return {
          ok: true,
          kind: "data_connection_sync_run",
          generatedAt: "2026-06-25T00:00:01.000Z",
          root: "runtime",
          summary: { requested: 1, completed: 1, blocked: 0, queued: 0, rows: 1 },
          runs: [syncRun()]
        };
      }
    );

    assert.equal(response.summary.due, 1);
    assert.equal(runCount, 1);
    assert.deepEqual(written.map((schedule) => schedule.scheduleId), [windchill.scheduleId]);
    const emptyScope = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-25T00:00:00.000Z", scheduleIds: [] },
      { projectId: "project-one" },
      async () => { throw new Error("empty scoped drain must not execute"); }
    );
    assert.equal(emptyScope.summary.due, 0);
    await assert.rejects(
      drainDataConnectionSyncSchedules(
        store,
        registry(),
        { now: "2026-06-25T00:00:00.000Z", scheduleIds: ["schedule-other-project"] },
        { projectId: "project-one" },
        async () => ({
          ok: true,
          kind: "data_connection_sync_run",
          generatedAt: "2026-06-25T00:00:01.000Z",
          root: "runtime",
          summary: { requested: 0, completed: 0, blocked: 0, queued: 0, rows: 0 },
          runs: []
        })
      ),
      /Unknown scoped Data Connection sync schedule id/
    );
  });

  it("keeps failed execution active while recording an explicit scheduled retry", async () => {
    const schedule = syncSchedule({ nextRunAt: "2026-06-25T00:00:00.000Z" });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };

    const response = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-25T00:00:00.000Z", limit: 1 },
      { projectId: "project-one" },
      async () => { throw new Error("connector temporarily unavailable"); }
    );

    assert.equal(response.ok, false);
    assert.equal(response.results[0]?.status, "blocked");
    assert.equal(written[0]?.status, "active");
    assert.equal(written[0]?.lastStatus, "blocked");
    assert.equal(written[0]?.lastRunAt, "2026-06-25T00:00:00.000Z");
    assert.equal(written[0]?.nextRunAt, "2026-06-25T00:01:00.000Z");
    assert.deepEqual(written[0]?.diagnostics, ["connector temporarily unavailable"]);
  });

  it("rejects unsupported SLA claims and incompatible snapshot semantics", async () => {
    const schedule = syncSchedule();
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async () => undefined
    };
    const policy = operationalPolicy();
    await assert.rejects(
      upsertDataConnectionSyncSchedule(store, registry(), {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        intervalMs: schedule.intervalMs,
        transactionType: "snapshot",
        operationalPolicy: {
          ...policy,
          freshnessObjective: {
            ...policy.freshnessObjective,
            upstreamSlaVerified: true
          }
        }
      }, { projectId: "project-one" }),
      /verified upstream SLA requires/i
    );
    await assert.rejects(
      upsertDataConnectionSyncSchedule(store, registry(), {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        intervalMs: schedule.intervalMs,
        transactionType: "append",
        operationalPolicy: policy
      }, { projectId: "project-one" }),
      /snapshot_polling.*transactionType snapshot/i
    );
    await assert.rejects(
      upsertDataConnectionSyncSchedule(store, registry(), {
        scheduleId: schedule.scheduleId,
        syncId: schedule.syncId,
        intervalMs: schedule.intervalMs,
        transactionType: "snapshot",
        operationalPolicy: {
          ...policy,
          ingestionSemantics: "incremental_polling"
        }
      }, { projectId: "project-one" }),
      /incremental_polling.*transactionType append or update/i
    );
  });

  it("blocks schedules whose requested object scope is not proven ready", async () => {
    const scopedRegistry = registry();
    scopedRegistry.syncs[0] = {
      ...scopedRegistry.syncs[0],
      readiness: {
        requiredObjectRefs: ["entityset:available", "entityset:missing"],
        availableObjectRefs: ["entityset:available"],
        missingObjectRefs: ["entityset:missing"],
        unknownDomains: []
      }
    };
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => undefined,
      listPage: async () => ({ schedules: [] }),
      write: async (record) => { written.push(record); }
    };

    const response = await upsertDataConnectionSyncSchedule(store, scopedRegistry, {
      syncId: "sync-one",
      intervalMs: 60_000,
      objectRefs: ["entityset:missing"]
    }, { projectId: "project-one" });

    assert.equal(response.schedule.status, "blocked");
    assert.equal(response.schedule.blockerKind, "source_health");
    assert.deepEqual(response.schedule.objectRefs, ["entityset:missing"]);
    assert.deepEqual(response.schedule.diagnostics, [
      "Scheduled object scope is not currently ready: entityset:missing."
    ]);
    assert.equal(written[0]?.status, "blocked");
  });

  it("fails a due schedule closed before invoking the connector for an unavailable scope", async () => {
    const scopedRegistry = registry();
    scopedRegistry.syncs[0] = {
      ...scopedRegistry.syncs[0],
      readiness: {
        requiredObjectRefs: ["entityset:available", "entityset:missing"],
        availableObjectRefs: ["entityset:available"],
        missingObjectRefs: ["entityset:missing"],
        unknownDomains: []
      }
    };
    const schedule = syncSchedule({
      objectRefs: ["entityset:missing"],
      nextRunAt: "2026-06-25T00:00:00.000Z"
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };
    let invoked = false;

    const response = await drainDataConnectionSyncSchedules(
      store,
      scopedRegistry,
      { now: "2026-06-25T00:00:00.000Z", limit: 1 },
      { projectId: "project-one" },
      async () => {
        invoked = true;
        throw new Error("connector should not be invoked for an unavailable scope");
      }
    );

    assert.equal(invoked, false);
    assert.equal(response.results[0]?.status, "blocked");
    assert.equal(written[0]?.blockerKind, "source_health");
    assert.deepEqual(written[0]?.diagnostics, [
      "Scheduled object scope is not currently ready: entityset:missing."
    ]);
  });

  it("persists a declared Dataset retention intent without treating it as delete authority", async () => {
    const schedule = syncSchedule({ transactionType: "snapshot", operationalPolicy: operationalPolicy() });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };
    await upsertDataConnectionSyncSchedule(store, registry(), {
      scheduleId: schedule.scheduleId,
      syncId: schedule.syncId,
      intervalMs: schedule.intervalMs,
      transactionType: "snapshot",
      operationalPolicy: {
        ...operationalPolicy(),
        retention: {
          mode: "declared",
          policyId: "policy-dataset-one",
          generationRetentionDays: 30,
          governanceRetentionDays: 365,
          activeGenerationProtection: true,
          archiveRequired: true
        }
      }
    }, { projectId: "project-one" });
    assert.deepEqual(written[0]?.operationalPolicy?.retention, {
      mode: "declared",
      policyId: "policy-dataset-one",
      generationRetentionDays: 30,
      governanceRetentionDays: 365,
      activeGenerationProtection: true,
      archiveRequired: true
    });
  });

  it("enforces execution budgets, exponential backoff, and a fail-closed circuit", async () => {
    const schedule = syncSchedule({
      nextRunAt: "2026-06-25T00:00:00.000Z",
      transactionType: "snapshot",
      operationalPolicy: operationalPolicy(),
      consecutiveFailures: 1,
      lastFailureAt: "2026-06-24T23:59:00.000Z"
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };

    const response = await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-25T00:00:00.000Z", limit: 1 },
      { projectId: "project-one" },
      async (_request, policy) => {
        assert.deepEqual(policy?.executionBudget, {
          maxConnectorCalls: 4,
          maxWallClockMs: 30_000
        });
        throw new Error("connector unavailable");
      }
    );

    assert.equal(response.ok, false);
    assert.equal(written[0]?.status, "blocked");
    assert.equal(written[0]?.blockerKind, "operational_policy");
    assert.equal(written[0]?.consecutiveFailures, 2);
    assert.equal(written[0]?.nextRunAt, "2026-06-25T00:02:00.000Z");
    assert.match(written[0]?.diagnostics.at(-1) ?? "", /circuit opened after 2 consecutive failures/i);
  });

  it("clears operational failure state after a successful retry", async () => {
    const schedule = syncSchedule({
      nextRunAt: "2026-06-25T00:00:00.000Z",
      transactionType: "snapshot",
      operationalPolicy: operationalPolicy(),
      consecutiveFailures: 1,
      lastFailureAt: "2026-06-24T23:59:00.000Z"
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };
    await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-25T00:00:00.000Z", limit: 1 },
      { projectId: "project-one" },
      async () => ({
        ok: true,
        kind: "data_connection_sync_run",
        generatedAt: "2026-06-25T00:00:01.000Z",
        root: "runtime",
        summary: { requested: 1, completed: 1, blocked: 0, queued: 0, rows: 1 },
        runs: [syncRun()]
      })
    );
    assert.equal(written[0]?.status, "active");
    assert.equal(written[0]?.consecutiveFailures, undefined);
    assert.equal(written[0]?.lastFailureAt, undefined);
    assert.equal(written[0]?.nextRunAt, "2026-06-25T00:01:00.000Z");
  });

  it("preserves the original cadence phase after a delayed successful drain", async () => {
    const schedule = syncSchedule({
      nextRunAt: "2026-06-25T00:00:20.000Z",
      intervalMs: 60_000
    });
    const written: DataConnectionSyncScheduleRecord[] = [];
    const store: DataConnectionSyncScheduleStore = {
      get: async () => schedule,
      listPage: async () => ({ schedules: [schedule] }),
      write: async (record) => { written.push(record); }
    };

    await drainDataConnectionSyncSchedules(
      store,
      registry(),
      { now: "2026-06-25T00:00:50.000Z", limit: 1 },
      { projectId: "project-one" },
      async () => ({
        ok: true,
        kind: "data_connection_sync_run",
        generatedAt: "2026-06-25T00:00:51.000Z",
        root: "runtime",
        summary: { requested: 1, completed: 1, blocked: 0, queued: 0, rows: 1 },
        runs: [syncRun()]
      })
    );

    assert.equal(written[0]?.nextRunAt, "2026-06-25T00:01:20.000Z");
  });

  it("assigns bounded stable offsets only to schedules with an exact cadence collision", () => {
    const offsets = dataConnectionScheduleCadenceOffsets([
      syncSchedule({ scheduleId: "schedule-c", nextRunAt: "2026-06-25T00:00:00.000Z", intervalMs: 600_000 }),
      syncSchedule({ scheduleId: "schedule-a", nextRunAt: "2026-06-25T00:00:00.000Z", intervalMs: 600_000 }),
      syncSchedule({ scheduleId: "schedule-b", nextRunAt: "2026-06-25T00:00:00.000Z", intervalMs: 600_000 }),
      syncSchedule({ scheduleId: "schedule-independent", nextRunAt: "2026-06-25T00:00:01.000Z", intervalMs: 600_000 })
    ]);

    assert.deepEqual(
      ["schedule-a", "schedule-b", "schedule-c"].map((scheduleId) => offsets.get(scheduleId)),
      [0, 30_000, 60_000]
    );
    assert.equal(offsets.get("schedule-independent"), 0);
  });
});

function syncSchedule(overrides: Partial<DataConnectionSyncScheduleRecord> = {}): DataConnectionSyncScheduleRecord {
  return {
    scheduleId: "schedule-sync-one",
    projectId: "project-one",
    resourceId: "source-one",
    resourceType: "data-connection-source",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceName: "Source one",
    status: "active",
    schedule: "Every 1 minute",
    intervalMs: 60_000,
    nextRunAt: "2026-06-24T00:00:00.000Z",
    dryRun: false,
    createdAt: "2026-06-24T00:00:00.000Z",
    updatedAt: "2026-06-24T00:00:00.000Z",
    diagnostics: [],
    ...overrides
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-24T00:00:00.000Z",
    version: "test",
    sources: [{
      id: "source-one",
      name: "Source one",
      kind: "local_store",
      runtime: "local_store",
      system: "local",
      status: "ready",
      configured: true,
      health: { status: "ready", summary: "ready", diagnostics: [] }
    }],
    syncs: [{
      id: "sync-one",
      sourceId: "source-one",
      name: "Sync one",
      status: "ready",
      mode: "incremental",
      target: "Dataset one",
      schedule: "manual",
      blockers: [],
      toolNames: []
    }],
    governance: {
      credentialStorage: "test",
      writebackPolicy: "test",
      audit: []
    },
    capabilities: [],
    gaps: [],
    nextActions: []
  } as unknown as DataConnectionRegistryResponse;
}

function blockedRegistry(): DataConnectionRegistryResponse {
  const blocked = registry();
  blocked.sources[0]!.status = "blocked";
  blocked.sources[0]!.health = {
    configured: true,
    summary: "connection failed",
    diagnostics: ["connection failed"]
  };
  blocked.syncs[0]!.status = "blocked";
  blocked.syncs[0]!.blockers = ["source health failed"];
  return blocked;
}

function syncRun(): DataConnectionSyncRunResponse["runs"][number] {
  return {
    runId: "run-one",
    projectId: "project-one",
    resourceId: "source-one",
    resourceType: "data-connection-source",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceName: "Source one",
    status: "completed",
    mode: "incremental",
    target: "Dataset one",
    dryRun: false,
    rows: 1,
    startedAt: "2026-06-25T00:00:00.000Z",
    finishedAt: "2026-06-25T00:00:01.000Z",
    detail: "Mirrored 1 row",
    blockers: [],
    toolNames: []
  };
}

function operationalPolicy(): NonNullable<DataConnectionSyncScheduleRecord["operationalPolicy"]> {
  return {
    ingestionSemantics: "snapshot_polling",
    eventTime: { mode: "processing_time" },
    freshnessObjective: {
      kind: "internal_slo",
      maxDataAgeSeconds: 120,
      upstreamSlaVerified: false
    },
    executionBudget: {
      maxConnectorCalls: 4,
      maxWallClockMs: 30_000
    },
    failurePolicy: {
      maxConsecutiveFailures: 2,
      initialBackoffMs: 60_000,
      maxBackoffMs: 300_000
    }
  };
}
