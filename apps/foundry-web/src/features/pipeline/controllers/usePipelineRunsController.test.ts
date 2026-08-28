import { describe, expect, it } from "vitest";
import {
  mergePipelineSyncRunResponses,
  pipelineRunSyncBatches,
  pipelineRunSyncSelection,
  pipelineRunStrategySummary,
  runnablePipelineSyncIds
} from "./usePipelineRunsController";
import { pipelineJobGroupExecutionScope as buildOutputJobGroupExecutionScope } from "./pipelineBuilderOutputsViewModel";
import { pipelineSyncTransactionType } from "../domain/pipelineSyncReadModeModel";
import type { Source, Sync } from "../core/pipelineTypes";

function sync(id: string, status: Sync["status"] = "ready"): Sync {
  return {
    id,
    sourceId: "source",
    name: id,
    target: id,
    mode: "incremental",
    schedule: "manual",
    status,
    description: "Test sync",
    lastRunAt: "2026-06-03T00:00:00.000Z",
    rows: 10,
    tools: [],
    blockers: []
  };
}

describe("usePipelineRunsController", () => {
  it("filters blocked syncs out of the runnable set", () => {
    expect(runnablePipelineSyncIds([
      sync("ready"),
      sync("blocked", "blocked"),
      sync("partial", "partial")
    ])).toEqual(["ready"]);
  });

  it("blocks refresh when source health evidence is stale or readiness objects are missing", () => {
    const now = Date.parse("2026-07-30T00:00:00.000Z");
    const sources: Source[] = [{
      id: "source",
      name: "Windchill",
      kind: "windchill-wrs",
      status: "ready",
      runtime: "external_http",
      system: "PTC Windchill",
      description: "Windchill",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["stale", "missing"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        lastCheckedAt: "2026-07-22T00:00:00.000Z",
        diagnostics: []
      }
    }];
    const missing = sync("missing");
    missing.readiness = {
      requiredObjectRefs: ["entityset:ProdMgmt/Parts"],
      availableObjectRefs: [],
      missingObjectRefs: ["entityset:ProdMgmt/Parts"],
      unknownDomains: []
    };

    expect(runnablePipelineSyncIds([sync("stale"), missing], sources, now)).toEqual([]);
  });

  it("prefers selected runnable syncs, then active sync, and never runs unselected syncs", () => {
    const runnableSyncIds = ["a", "b", "c", "d"];

    expect(pipelineRunSyncSelection({
      activeSyncId: "a",
      runnableSyncIds,
      selectedSyncIds: ["blocked", "b"]
    })).toEqual(["b"]);
    expect(pipelineRunSyncSelection({
      activeSyncId: "c",
      runnableSyncIds,
      selectedSyncIds: []
    })).toEqual(["c"]);
    expect(pipelineRunSyncSelection({
      activeSyncId: null,
      runnableSyncIds,
      selectedSyncIds: []
    })).toEqual([]);
  });

  it("maps sync read modes to Data Connection transaction batches", () => {
    expect(pipelineSyncTransactionType()).toBe("snapshot");
    expect(pipelineSyncTransactionType("snapshot")).toBe("snapshot");
    expect(pipelineSyncTransactionType("incremental")).toBe("append");

    expect(pipelineRunSyncBatches(["a", "b", "c"], {
      b: "incremental"
    })).toEqual([
      { syncIds: ["a", "c"], transactionType: "snapshot" },
      { syncIds: ["b"], transactionType: "append" }
    ]);
    expect(pipelineRunSyncBatches(["fallback"], undefined as never)).toEqual([
      { syncIds: ["fallback"], transactionType: "snapshot" }
    ]);
  });

  it("summarizes the run strategy from the same selection that will execute", () => {
    expect(pipelineRunStrategySummary({
      activeSyncId: "active",
      runnableSyncIds: ["active", "selected"],
      selectedSyncIds: [],
      syncReadModes: { active: "incremental" }
    })).toEqual({
      incremental: 1,
      snapshot: 0,
      syncIds: ["active"],
      total: 1
    });

    expect(pipelineRunStrategySummary({
      activeSyncId: "active",
      runnableSyncIds: ["active", "selected", "other"],
      selectedSyncIds: ["selected", "other"],
      syncReadModes: { selected: "incremental" }
    })).toEqual({
      incremental: 1,
      snapshot: 1,
      syncIds: ["selected", "other"],
      total: 2
    });
  });

  it("builds output job group execution scope for run requests", () => {
    expect(buildOutputJobGroupExecutionScope({
      id: "output-1",
      kind: "output",
      label: "Orders output"
    } as never, ["sync-1"], "Default group")).toEqual({
      kind: "pipeline_job_group",
      jobGroupId: "output-1:default",
      jobGroupName: "Default group",
      outputId: "output-1",
      outputName: "Orders output",
      outputIds: ["output-1"],
      outputNames: ["Orders output"],
      syncIds: ["sync-1"]
    });
  });

  it("merges split sync run responses for the runs table and notice summary", () => {
    const merged = mergePipelineSyncRunResponses([
      response(["a"], { requested: 1, completed: 1, blocked: 0, queued: 0, rows: 2 }),
      response(["b"], { requested: 1, completed: 0, blocked: 1, queued: 0, rows: 0 })
    ]);

    expect(merged.runs.map((run) => run.syncId)).toEqual(["a", "b"]);
    expect(merged.summary).toEqual({
      requested: 2,
      completed: 1,
      blocked: 1,
      queued: 0,
      rows: 2
    });
  });
});

function response(
  syncIds: string[],
  summary: { requested: number; completed: number; blocked: number; queued: number; rows: number }
) {
  return {
    ok: true,
    kind: "data_connection_sync_run" as const,
    generatedAt: "2026-06-29T00:00:00.000Z",
    root: "/Demo",
    runs: syncIds.map((syncId) => ({
      runId: `run-${syncId}`,
      syncId,
      syncName: syncId,
      sourceId: "source",
      sourceName: "Source",
      status: "completed" as const,
      mode: "batch" as const,
      dryRun: true,
      transactionType: "snapshot" as const,
      startedAt: "2026-06-29T00:00:00.000Z",
      finishedAt: "2026-06-29T00:00:01.000Z",
      rows: 1,
      target: syncId,
      detail: "Completed.",
      blockers: [],
      toolNames: []
    })),
    summary
  };
}
