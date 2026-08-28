import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import { planDataConnectionSyncRunsForRegistry } from "./sync_run_planner.js";

const GENERATED_AT = "2026-06-01T00:00:00.000Z";

describe("data connection sync run planner", () => {
  it("plans scoped sync runs and materialized snapshots without touching storage", () => {
    const plan = planDataConnectionSyncRunsForRegistry(registry(), {
      syncIds: ["sales-sync", "sales-sync", " "],
      dryRun: false,
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline",
      branchName: "feature/orders",
      objectRefs: ["table:public.sales", "table:public.sales"]
    }, plannerOptions(["run-one"]));

    assert.deepEqual(plan.summary, {
      requested: 1,
      completed: 1,
      blocked: 0,
      queued: 0,
      rows: 7
    });
    assert.equal(plan.runs[0]?.runId, "run-one");
    assert.equal(plan.runs[0]?.syncId, "sales-sync");
    assert.equal(plan.runs[0]?.sourceInstanceId, "source-instance:sales-source");
    assert.equal(plan.runs[0]?.snapshotId, "sync-snapshot:run-one");
    assert.equal(plan.runs[0]?.dryRun, false);
    assert.equal(plan.runs[0]?.projectId, "project-one");
    assert.equal(plan.runs[0]?.branchName, "feature/orders");
    assert.deepEqual(plan.runs[0]?.objectRefs, ["table:public.sales"]);
    assert.equal(plan.snapshots[0]?.snapshotId, "sync-snapshot:run-one");
    assert.equal(plan.snapshots[0]?.projectId, "project-one");
    assert.equal(plan.snapshots[0]?.branchName, "feature/orders");
    assert.deepEqual(plan.snapshots[0]?.objectRefs, ["table:public.sales"]);
  });

  it("plans blocked records for unknown syncs and orphaned source references", () => {
    const plan = planDataConnectionSyncRunsForRegistry(registry(), {
      syncIds: ["missing-sync", "orphan-sync"],
      dryRun: true
    }, plannerOptions(["run-one", "run-two"]));

    assert.deepEqual(plan.summary, {
      requested: 2,
      completed: 0,
      blocked: 2,
      queued: 0,
      rows: 0
    });
    assert.equal(plan.runs[0]?.runId, "run-one");
    assert.equal(plan.runs[0]?.status, "blocked");
    assert.equal(plan.runs[0]?.detail, "Unknown Data Connection sync id: missing-sync");
    assert.equal(plan.runs[1]?.runId, "run-two");
    assert.equal(plan.runs[1]?.status, "blocked");
    assert.equal(plan.runs[1]?.detail, "Sync orphan-sync references unknown source: missing-source");
  });

  it("records requested append transaction type on sync runs and snapshots", () => {
    const plan = planDataConnectionSyncRunsForRegistry(registry(), {
      syncIds: ["sales-sync"],
      dryRun: false,
      transactionType: "append",
      executionScope: {
        kind: "pipeline_job_group",
        jobGroupId: "output-1:default",
        jobGroupName: "Default group",
        outputId: "output-1",
        outputName: "Sales output",
        syncIds: ["sales-sync"]
      }
    }, plannerOptions(["run-append"]));

    assert.equal(plan.runs[0]?.transactionType, "append");
    assert.equal(plan.runs[0]?.executionScope?.jobGroupId, "output-1:default");
    assert.equal(plan.snapshots[0]?.transactionType, "append");
    assert.equal(plan.snapshots[0]?.executionScope?.outputName, "Sales output");
  });

  it("returns an empty plan for blank sync requests", () => {
    const plan = planDataConnectionSyncRunsForRegistry(registry(), {
      syncIds: ["", " "]
    }, plannerOptions([]));

    assert.deepEqual(plan.runs, []);
    assert.deepEqual(plan.snapshots, []);
    assert.deepEqual(plan.summary, {
      requested: 0,
      completed: 0,
      blocked: 0,
      queued: 0,
      rows: 0
    });
  });
});

function plannerOptions(ids: string[]) {
  let index = 0;
  return {
    now: () => GENERATED_AT,
    randomId: () => ids[index++] ?? `run-${index}`
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: GENERATED_AT,
    version: "test",
    summary: {
      sources: 1,
      syncs: 2,
      agents: 0,
      webhooks: 0,
      ready: 2,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [
      source("sales-source")
    ],
    sourceInstances: [],
    syncs: [
      sync("sales-sync", "sales-source", 7),
      sync("orphan-sync", "missing-source", 0)
    ],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function source(id: string): DataConnectionRegistryResponse["sources"][number] {
  return {
    id,
    name: id,
    kind: "local_store",
    status: "ready",
    runtime: "local_store",
    system: "test",
    description: id,
    owner: "test",
    authMode: "none",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [`${id}-sync`],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

function sync(
  id: string,
  sourceId: string,
  rows: number
): DataConnectionRegistryResponse["syncs"][number] {
  return {
    id,
    sourceId,
    name: id,
    mode: "manual",
    status: "ready",
    target: "object-store",
    description: id,
    schedule: "manual",
    tools: [],
    blockers: [],
    rows
  };
}
