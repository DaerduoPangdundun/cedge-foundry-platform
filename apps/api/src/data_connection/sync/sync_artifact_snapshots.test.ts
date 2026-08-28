import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import {
  sourcePreviewFromSyncArtifacts,
  sourceSchemaFromSyncArtifacts,
  syncPreviewFromSyncArtifacts
} from "./sync_artifact_snapshots.js";

describe("sync artifact source snapshots", () => {
  it("builds actionable source schema from the latest sample artifact", () => {
    const schema = sourceSchemaFromSyncArtifacts(registry(), "source-windchill-wrs-core", [
      snapshot("old", "2026-06-12T00:00:00.000Z", [["OLD-1", "Old"]]),
      snapshot("new", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]])
    ]);

    assert.equal(schema?.provenance.provider, "connector_snapshot");
    assert.equal(schema?.provenance.actionable, true);
    assert.equal(schema?.provenance.snapshotId, "snapshot-new");
    assert.deepEqual(schema?.fields.map((field) => field.name), ["Number", "Name"]);
    assert.equal(schema?.rowCount, 1);
  });

  it("selects a sample artifact matching requested preview fields", () => {
    const preview = sourcePreviewFromSyncArtifacts(registry(), "source-windchill-wrs-core", [
      {
        ...snapshot("mixed", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]]),
        artifacts: [
          sampleArtifact("parts", "entityset:ProdMgmt/Parts", [["P-1000", "Brake Assembly"]]),
          sampleArtifact("uses", "entityset:ProdMgmt/PartUses", [["ASM-1000", "PART-2000", "2"]], ["Parent Part", "Child Part", "Quantity"])
        ]
      }
    ], {
      fieldNames: ["Parent Part", "Quantity"],
      limit: 1
    });

    assert.equal(preview?.provenance.provider, "connector_snapshot");
    assert.equal(preview?.provenance.snapshotId, "snapshot-mixed");
    assert.deepEqual(preview?.fields.map((field) => field.name), ["Parent Part", "Quantity"]);
    assert.deepEqual(preview?.rows, [["ASM-1000", "2"]]);
    assert.equal(preview?.rowCount, 1);
  });

  it("builds sync previews only from artifacts owned by the requested sync id", () => {
    const preview = syncPreviewFromSyncArtifacts(registry(), "sync-windchill-parts-bom", [
      {
        ...snapshot("coverage", "2026-06-14T00:00:00.000Z", [["DataAdmin", "Containers"]]),
        syncId: "sync-windchill-wrs-coverage",
        syncName: "Windchill WRS coverage preview",
        artifacts: [sampleArtifact("coverage", "source-windchill-wrs-core", [["DataAdmin", "Containers"]], ["Domain", "Entity Sets"], "sync-windchill-wrs-coverage")]
      },
      {
        ...snapshot("parts", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]]),
        artifacts: [
          {
            ...sampleArtifact("coverage", "source-windchill-wrs-core", [["DataAdmin", "Containers"]], ["Domain", "Entity Sets"]),
            artifactId: "windchill:sync-windchill-wrs-coverage:source-windchill-wrs-core:sample",
            metadata: { syncId: "sync-windchill-wrs-coverage" }
          },
          sampleArtifact("parts", "entityset:ProdMgmt/Parts", [["P-1000", "Brake Assembly"]]),
          sampleArtifact("uses", "entityset:ProdMgmt/PartUses", [["ASM-1000", "PART-2000", "2"]], ["Parent Part", "Child Part", "Quantity"])
        ]
      }
    ], {
      fieldNames: ["Parent Part", "Child Part"],
      limit: 1
    });

    assert.equal(preview?.sourceName, "Windchill parts and BOM");
    assert.equal(preview?.provenance.snapshotId, "snapshot-parts");
    assert.deepEqual(preview?.fields.map((field) => field.name), ["Parent Part", "Child Part"]);
    assert.deepEqual(preview?.rows, [["ASM-1000", "PART-2000"]]);
    assert.ok(preview?.provenance.diagnostics?.some((item) => item.includes("Sync sync-windchill-parts-bom has 2 tabular artifact")));
  });

  it("rejects single-artifact snapshots when the artifact explicitly belongs to another sync", () => {
    const preview = syncPreviewFromSyncArtifacts(registry(), "sync-windchill-parts-bom", [
      {
        ...snapshot("coverage", "2026-06-14T00:00:00.000Z", [["DataAdmin", "Containers"]]),
        artifacts: [{
          ...sampleArtifact("coverage", "source-windchill-wrs-core", [["DataAdmin", "Containers"]], ["Domain", "Entity Sets"]),
          artifactId: "windchill:sync-windchill-wrs-coverage:source-windchill-wrs-core:sample",
          metadata: { syncId: "sync-windchill-wrs-coverage" }
        }]
      }
    ]);

    assert.equal(preview, null);
  });

  it("rejects artifacts without explicit sync ownership", () => {
    const unowned = sampleArtifact("parts", "entityset:ProdMgmt/Parts", [["P-1000", "Brake Assembly"]]);
    delete unowned.metadata;
    const preview = syncPreviewFromSyncArtifacts(registry(), "sync-windchill-parts-bom", [{
      ...snapshot("parts", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]]),
      artifacts: [unowned]
    }]);

    assert.equal(preview, null);
  });

  it("maps project-scoped virtual sync ids back to base snapshots while preserving object scope", () => {
    const virtualSyncId = "data-connection-project-one-windchill-wrs-entityset:prodmgmt-parts:sync-windchill-parts-bom";
    const scopedRegistry = {
      ...registry(),
      summary: {
        ...registry().summary,
        syncs: 2,
        ready: 3
      },
      syncs: [
        ...registry().syncs,
        {
          ...registry().syncs[0],
          id: virtualSyncId,
          name: "Project scoped Parts",
          target: "WTPart snapshots / Windchill/servlet/odata/ProdMgmt/Parts",
          objectRefs: ["entityset:ProdMgmt/Parts"]
        }
      ]
    };

    const preview = syncPreviewFromSyncArtifacts(scopedRegistry, virtualSyncId, [
      {
        ...snapshot("parts", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]]),
        artifacts: [
          {
            ...sampleArtifact("parts", "entityset:ProdMgmt/Parts", [["P-1000", "Brake Assembly"]]),
            artifactId: "windchill:sync-windchill-parts-bom:ProdMgmt/Parts:sample"
          },
          {
            ...sampleArtifact("uses", "entityset:ProdMgmt/PartUses", [["ASM-1000", "PART-2000", "2"]], ["Parent Part", "Child Part", "Quantity"]),
            artifactId: "windchill:sync-windchill-parts-bom:ProdMgmt/PartUses:sample"
          }
        ]
      }
    ]);

    assert.equal(preview?.sourceName, "Project scoped Parts");
    assert.equal(preview?.provenance.snapshotId, "snapshot-parts");
    assert.deepEqual(preview?.fields.map((field) => field.name), ["Number", "Name"]);
    assert.deepEqual(preview?.rows, [["P-1000", "Brake Assembly"]]);
  });

  it("returns a complete governed snapshot when a pipeline requests more than 50 rows", () => {
    const rows = Array.from({ length: 77 }, (_, index) => [`P-${index + 1}`, `Part ${index + 1}`]);
    const preview = syncPreviewFromSyncArtifacts(registry(), "sync-windchill-parts-bom", [
      snapshot("complete", "2026-06-13T00:00:00.000Z", rows)
    ], { limit: 1_000 });

    assert.equal(preview?.rowCount, 77);
    assert.equal(preview?.rows.length, 77);
    assert.equal(preview?.provenance.actionable, true);
  });

  it("defaults interactive previews to the official first 20 rows", () => {
    const rows = Array.from({ length: 25 }, (_, index) => [`P-${index + 1}`, `Part ${index + 1}`]);
    const preview = sourcePreviewFromSyncArtifacts(registry(), "source-windchill-wrs-core", [
      snapshot("default-preview", "2026-06-13T00:00:00.000Z", rows)
    ]);

    assert.equal(preview?.rows.length, 20);
    assert.equal(preview?.rowCount, 25);
  });

  it("applies the persisted timestamp-without-timezone contract to sync previews", () => {
    const configuredRegistry = registry();
    configuredRegistry.syncs[0]!.configuration = {
      version: 1,
      transactionType: "snapshot",
      allowSchemaChanges: false,
      timestampWithoutTimezone: {
        mode: "long",
        timezone: "Asia/Shanghai"
      }
    };
    const configuredSnapshot = snapshot("timestamp", "2026-06-13T00:00:00.000Z", [["2026-08-02 09:10:11", "A"]]);
    configuredSnapshot.artifacts = [{
      ...sampleArtifact("timestamp", "entityset:ProdMgmt/Parts", [["2026-08-02 09:10:11", "A"]], ["event_time", "Name"]),
      fields: [
        { name: "event_time", type: "TIMESTAMP WITHOUT TIME ZONE", origin: "PostgreSQL", linked: 1 },
        { name: "Name", type: "CHAR", origin: "PostgreSQL", linked: 1 }
      ]
    }];

    const preview = syncPreviewFromSyncArtifacts(configuredRegistry, "sync-windchill-parts-bom", [configuredSnapshot]);

    assert.deepEqual(preview?.rows, [["1785633011000", "A"]]);
    assert.equal(preview?.fields[0]?.type, "long");
  });

  it("carries governed Source security through schema, source preview, and sync preview snapshots", () => {
    const securedRegistry = registry();
    securedRegistry.sources[0] = {
      ...securedRegistry.sources[0]!,
      security: {
        policyId: "licensed-source-policy",
        markings: ["licensed", "source:windchill"]
      }
    };
    const securedSnapshot = {
      ...snapshot("secured", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]]),
      security: { markings: ["provider:confirmed"] }
    };

    const schema = sourceSchemaFromSyncArtifacts(securedRegistry, "source-windchill-wrs-core", [securedSnapshot]);
    const sourcePreview = sourcePreviewFromSyncArtifacts(securedRegistry, "source-windchill-wrs-core", [securedSnapshot]);
    const syncPreview = syncPreviewFromSyncArtifacts(securedRegistry, "sync-windchill-parts-bom", [securedSnapshot]);

    for (const security of [
      schema?.provenance.security,
      sourcePreview?.provenance.security,
      syncPreview?.provenance.security
    ]) {
      assert.deepEqual(security, {
        policyId: "licensed-source-policy",
        markings: ["licensed", "source:windchill", "provider:confirmed"]
      });
    }
  });

  it("rejects sync artifact security policies that conflict with the governed Source", () => {
    const securedRegistry = registry();
    securedRegistry.sources[0] = {
      ...securedRegistry.sources[0]!,
      security: { policyId: "source-policy", markings: ["licensed"] }
    };
    const conflictingSnapshot = {
      ...snapshot("conflict", "2026-06-13T00:00:00.000Z", [["P-1000", "Brake Assembly"]]),
      security: { policyId: "artifact-policy", markings: ["restricted"] }
    };

    assert.throws(
      () => syncPreviewFromSyncArtifacts(securedRegistry, "sync-windchill-parts-bom", [conflictingSnapshot]),
      /sync artifact security policy conflicts/
    );
  });
});

function sampleArtifact(
  id: string,
  entityRef: string,
  rows: string[][],
  fieldNames = ["Number", "Name"],
  syncId = "sync-windchill-parts-bom"
): NonNullable<DataConnectionSyncSnapshot["artifacts"]>[number] {
  return {
    artifactId: `artifact-${id}`,
    kind: "sample_table",
    name: id,
    entityRef,
    fields: fieldNames.map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill WRS/OData",
      linked: 4
    })),
    rows,
    rowCount: rows.length,
    truncated: false,
    generatedAt: "2026-06-13T00:00:00.000Z",
    metadata: { syncId }
  };
}

function snapshot(id: string, finishedAt: string, rows: string[][]): DataConnectionSyncSnapshot {
  return {
    snapshotId: `snapshot-${id}`,
    runId: `run-${id}`,
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts and BOM",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-instance:source-windchill-wrs-core",
    status: "completed",
    mode: "batch",
    target: "Windchill parts",
    dryRun: true,
    rows: rows.length,
    startedAt: finishedAt,
    finishedAt,
    ontologyDataSources: ["ontology/windchill"],
    toolNames: ["windchill.parts"],
    blockers: [],
    artifacts: [sampleArtifact(id, "entityset:ProdMgmt/Parts", rows)],
    schemaDigest: `schema-${id}`,
    contentDigest: `content-${id}`,
    providerVersion: `test:${id}`,
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-instance:source-windchill-wrs-core"
    }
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
      objectRefs: ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses"],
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
