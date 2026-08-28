import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSync,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import {
  dataConnectionRunWithMaterialization,
  dataConnectionSyncMaterializationTarget
} from "./materialization.js";

describe("Data Connection typed materialization", () => {
  it("selects the real mirror dataset target only when the source runtime contract supports it", () => {
    const unboundSync = sync();
    delete unboundSync.materializationTarget;
    assert.deepEqual(
      dataConnectionSyncMaterializationTarget(registry(), unboundSync),
      { kind: "mirror_dataset", displayName: "Orders mirror" }
    );
    assert.deepEqual(
      dataConnectionSyncMaterializationTarget({
        ...registry(),
        sourceTypes: []
      }, unboundSync),
      { kind: "connector_snapshot", displayName: "Orders mirror" }
    );
  });

  it("projects completed and blocked runs into explicit transaction phases", () => {
    const completed = dataConnectionRunWithMaterialization(registry(), run(), "2026-07-28T01:00:02.000Z");
    const blocked = dataConnectionRunWithMaterialization(registry(), {
      ...run(),
      status: "blocked",
      blockers: ["schema validation failed"]
    }, "2026-07-28T01:00:03.000Z");

    assert.equal(completed.materializationTarget?.kind, "mirror_dataset");
    assert.deepEqual(completed.materialization, {
      transactionId: "data-connection:materialization:run-orders",
      versionId: "data-connection:dataset-version:run-orders",
      phase: "committed",
      target: { kind: "mirror_dataset", displayName: "Orders mirror" },
      targets: [{ kind: "mirror_dataset", displayName: "Orders mirror" }],
      stagingExpiresAt: "2026-07-29T01:00:02.000Z",
      stagedAt: "2026-07-28T01:00:02.000Z",
      validatedAt: "2026-07-28T01:00:02.000Z",
      committedAt: "2026-07-28T01:00:02.000Z",
      diagnostics: []
    });
    assert.equal(blocked.materialization?.phase, "aborted");
    assert.deepEqual(blocked.materialization?.diagnostics, ["schema validation failed"]);
  });

  it("promotes project-scoped mirror outputs to concrete first-class Dataset targets", () => {
    const projectRun: DataConnectionSyncRunRecord = {
      ...run(),
      projectId: "project-one",
      artifacts: [{
        artifactId: "parts",
        kind: "snapshot_table",
        name: "Parts",
        entityRef: "entityset:Parts",
        generatedAt: "2026-07-28T01:00:01.000Z"
      }, {
        artifactId: "documents",
        kind: "snapshot_table",
        name: "Documents",
        entityRef: "entityset:Documents",
        generatedAt: "2026-07-28T01:00:01.000Z"
      }]
    };

    const materialized = dataConnectionRunWithMaterialization(
      registry(),
      projectRun,
      "2026-07-28T01:00:02.000Z"
    );

    assert.equal(materialized.materializationTargets?.length, 2);
    assert.deepEqual(
      materialized.materializationTargets?.map((target) => target.kind),
      ["dataset", "dataset"]
    );
    assert.equal(new Set(
      materialized.materializationTargets?.map((target) => target.resourceId)
    ).size, 2);
    assert.equal(materialized.materializationTarget?.projectId, "project-one");
    assert.match(materialized.materializationTarget?.path ?? "", /^project-dataset:\/\/project-one\//);
    assert.deepEqual(
      materialized.materialization?.targets,
      materialized.materializationTargets
    );
  });
});

function sync(): DataConnectionSync {
  return {
    id: "sync-orders",
    sourceId: "source-postgres",
    name: "Orders",
    mode: "batch",
    status: "ready",
    target: "Orders mirror",
    description: "test",
    schedule: "manual",
    tools: [],
    blockers: [],
    materializationTarget: {
      kind: "mirror_dataset",
      displayName: "Orders mirror"
    }
  };
}

function run(): DataConnectionSyncRunRecord {
  return {
    runId: "run-orders",
    syncId: "sync-orders",
    syncName: "Orders",
    sourceId: "source-postgres",
    sourceName: "PostgreSQL",
    status: "completed",
    mode: "batch",
    target: "Orders mirror",
    dryRun: false,
    startedAt: "2026-07-28T01:00:00.000Z",
    finishedAt: "2026-07-28T01:00:01.000Z",
    detail: "completed",
    blockers: [],
    toolNames: []
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 2,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    sourceTypes: [{
      id: "postgresql",
      name: "PostgreSQL",
      family: "database",
      status: "generally_available",
      description: "test",
      icon: "database",
      capabilities: ["Batch sync"],
      capabilityContracts: [{
        kind: "batch_sync",
        availability: "available",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["connector_snapshot", "mirror_dataset"]
      }],
      workerSupport: ["foundry_worker"],
      setupRequirements: []
    }],
    sources: [{
      id: "source-postgres",
      name: "PostgreSQL",
      description: "Test PostgreSQL source",
      kind: "postgresql",
      status: "ready",
      runtime: "postgres_client",
      system: "postgres",
      owner: "test",
      authMode: "basic",
      capabilities: [],
      syncIds: ["sync-orders"],
      agentIds: [],
      webhookIds: [],
      ontologyDataSources: [],
      health: { configured: true, diagnostics: [] }
    }],
    sourceInstances: [],
    syncs: [sync()],
    agents: [],
    webhooks: [],
    governance: {
      credentialStorage: "test",
      writebackPolicy: "dry-run",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}
