import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse, DataConnectionSyncRunRecord } from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionSyncRunStore, dataConnectionSyncRunAuditRecord } from "./sync_run_store.js";

describe("Data Connection sync run store", () => {
  it("persists runs, snapshots, and events in the calling tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSyncRunStore({
      appRoot: process.cwd(),
      storage: { namespace: "sync-run-tenants" },
      persistence
    });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await store.write(registry(), run("Tenant A"), tenantA);
    await store.write(registry(), run("Tenant B"), tenantB);

    assert.deepEqual(
      (await store.listRunsPage({ ...tenantA, limit: 10 })).runs.map((record) => record.detail),
      ["Tenant A"]
    );
    assert.deepEqual(
      (await store.listRunsPage({ ...tenantB, limit: 10 })).runs.map((record) => record.detail),
      ["Tenant B"]
    );
    assert.deepEqual((await store.listRunsPage({ limit: 10 })).runs, []);
    assert.equal((await persistence.listEvents?.({
      namespace: "sync-run-tenants",
      area: "data-connection",
      ...tenantA,
      limit: 10
    }))?.length, 2);
    assert.equal((await persistence.listEvents?.({
      namespace: "sync-run-tenants",
      area: "data-connection",
      ...tenantB,
      limit: 10
    }))?.length, 2);
    assert.deepEqual(await persistence.listEvents?.({
      namespace: "sync-run-tenants",
      area: "data-connection",
      limit: 10
    }), []);
  });

  it("persists validated and committed lifecycle evidence in the same tenant batch", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSyncRunStore({
      appRoot: process.cwd(),
      storage: { namespace: "sync-run-lifecycle" },
      persistence
    });
    const tenant = { organizationId: "org-a", spaceId: "space-a" };
    const completed = run("committed");
    completed.materializationTarget = { kind: "mirror_dataset", displayName: completed.target };
    completed.materialization = {
      transactionId: "data-connection:materialization:shared-run",
      versionId: "data-connection:dataset-version:shared-run",
      phase: "committed",
      target: completed.materializationTarget,
      targets: [completed.materializationTarget],
      stagedAt: completed.finishedAt,
      validatedAt: completed.finishedAt,
      committedAt: completed.finishedAt,
      diagnostics: []
    };

    const snapshot = await store.write(registry(), completed, tenant);
    const events = await persistence.listEvents?.({
      namespace: "sync-run-lifecycle",
      area: "data-connection",
      ...tenant,
      limit: 10
    });
    assert.equal(snapshot.materializationTarget?.kind, "mirror_dataset");
    assert.equal(snapshot.materialization?.phase, "committed");
    assert.equal(events?.find((event) =>
      event.eventType === "data_connection.materialization.committed"
    )?.payload.versionId, completed.materialization.versionId);
    assert.deepEqual(events?.map((event) => event.eventType).sort(), [
      "data_connection.materialization.committed",
      "data_connection.materialization.validated",
      "data_connection.sync_run.created",
      "data_connection.sync_snapshot.materialized"
    ]);
  });

  it("persists run history as an audit summary while the durable snapshot keeps artifacts", async () => {
    const completed = run("artifact summary");
    completed.artifacts = [{
      artifactId: "artifact-one",
      kind: "snapshot_table",
      name: "Rows",
      rows: [["A", "1"]],
      rowCount: 1,
      generatedAt: completed.finishedAt
    }];
    const summary = dataConnectionSyncRunAuditRecord(completed);
    assert.equal(summary.artifacts, undefined);
    assert.equal(completed.artifacts?.[0]?.rows?.[0]?.[0], "A");

    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSyncRunStore({
      appRoot: process.cwd(),
      persistence
    });
    const snapshot = await store.write(registry(), completed);
    const storedRun = (await store.listRunsPage({ limit: 10 })).runs[0];
    assert.equal(storedRun?.artifacts, undefined);
    assert.deepEqual(snapshot.artifacts?.[0]?.rows, [["A", "1"]]);
  });
});

function run(detail: string): DataConnectionSyncRunRecord {
  return {
    runId: "shared-run",
    projectId: "project-one",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceName: "Source one",
    status: "completed",
    mode: "manual",
    target: "dataset-one",
    dryRun: false,
    startedAt: "2026-07-23T00:00:00.000Z",
    finishedAt: "2026-07-23T00:00:01.000Z",
    detail,
    blockers: [],
    toolNames: []
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-23T00:00:00.000Z",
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
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    sources: [],
    sourceInstances: [],
    syncs: [],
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
