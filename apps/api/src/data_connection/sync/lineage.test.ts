import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import { buildDataConnectionSyncSnapshot } from "./lineage.js";

describe("data connection lineage", () => {
  it("materializes sync artifacts into snapshots and digests their contents", () => {
    const baseRun = syncRun([["P-1000", "Brake Assembly"]]);
    const snapshot = buildDataConnectionSyncSnapshot(registry(), baseRun);
    const changedSnapshot = buildDataConnectionSyncSnapshot(registry(), syncRun([["P-2000", "Brake Pedal"]]));

    assert.equal(snapshot.artifacts?.length, 1);
    assert.equal(snapshot.artifacts?.[0]?.artifactId, "windchill:parts:sample");
    assert.deepEqual(snapshot.artifacts?.[0]?.rows, [["P-1000", "Brake Assembly"]]);
    assert.equal(snapshot.artifacts?.[0]?.rows, baseRun.artifacts?.[0]?.rows);
    assert.deepEqual(snapshot.security, registry().sources[0]?.security);
    assert.deepEqual(snapshot.artifacts?.[0]?.security, registry().sources[0]?.security);
    assert.notEqual(snapshot.contentDigest, changedSnapshot.contentDigest);
  });

  it("uses sync cursors as snapshot source cursors", () => {
    const snapshot = buildDataConnectionSyncSnapshot(registry(), syncRun([["P-1000", "Brake Assembly"]], {
      sourceCursor: "2026-07-05T16:52:00.000Z",
      checkpointBefore: "2026-07-05T16:42:22.228Z",
      checkpointAfter: "2026-07-05T16:52:00.000Z"
    }));
    const fallback = buildDataConnectionSyncSnapshot(registry(), syncRun([["P-1000", "Brake Assembly"]]));

    assert.equal(snapshot.sourceCursor, "2026-07-05T16:52:00.000Z");
    assert.equal(fallback.sourceCursor, "2026-06-13T00:00:01.000Z");
    assert.notEqual(snapshot.contentDigest, fallback.contentDigest);
  });

  it("preserves the exact object scope in snapshot lineage and its digest", () => {
    const scoped = buildDataConnectionSyncSnapshot(registry(), syncRun([["P-1000", "Brake Assembly"]], {
      objectRefs: ["entityset:ProdMgmt/Parts"]
    }));
    const otherScope = buildDataConnectionSyncSnapshot(registry(), syncRun([["P-1000", "Brake Assembly"]], {
      objectRefs: ["entityset:ProdMgmt/SupplierParts"]
    }));

    assert.deepEqual(scoped.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.notEqual(scoped.contentDigest, otherScope.contentDigest);
  });
});

function syncRun(
  rows: string[][],
  overrides: Partial<DataConnectionSyncRunRecord> = {}
): DataConnectionSyncRunRecord {
  return {
    runId: "run-windchill-parts",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts and BOM",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    status: "completed",
    mode: "batch",
    target: "Windchill parts",
    dryRun: true,
    rows: rows.length,
    startedAt: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
    detail: "sampled",
    blockers: [],
    toolNames: ["windchill.parts"],
    artifacts: [{
      artifactId: "windchill:parts:sample",
      kind: "sample_table",
      name: "Parts sample",
      entityRef: "entityset:ProdMgmt/Parts",
      fields: [
        { name: "Number", type: "CHAR", origin: "Windchill WRS/OData", linked: 4 },
        { name: "Name", type: "TEXT", origin: "Windchill WRS/OData", linked: 4 }
      ],
      rows,
      rowCount: rows.length,
      truncated: false,
      generatedAt: "2026-06-13T00:00:01.000Z"
    }],
    ...overrides
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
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
    sources: [{
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      kind: "external_api",
      status: "ready",
      runtime: "live_wrs_client",
      system: "windchill",
      description: "Windchill",
      owner: "engineering",
      authMode: "basic",
      ontologyDataSources: ["ontology/windchill"],
      capabilities: [],
      syncIds: ["sync-windchill-parts-bom"],
      agentIds: [],
      webhookIds: [],
      security: {
        policyId: "policy:windchill-engineering",
        markings: ["engineering", "plm"],
        read: { actors: [], groups: ["engineering-readers"] },
        operate: { actors: [], groups: ["plm-operators"] }
      },
      health: {
        configured: true,
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-windchill-parts-bom",
      sourceId: "source-windchill-wrs-core",
      name: "Windchill parts and BOM",
      mode: "manual",
      status: "ready",
      target: "Windchill parts",
      description: "Parts",
      schedule: "manual",
      tools: ["windchill.parts"],
      blockers: []
    }],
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
