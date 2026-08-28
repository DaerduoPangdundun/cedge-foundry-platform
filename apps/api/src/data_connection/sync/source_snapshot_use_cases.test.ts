import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import {
  loadVisibleDataConnectionSourcePreview,
  loadVisibleDataConnectionSourceSchema
} from "./source_snapshot_use_cases.js";

describe("data connection source snapshot use cases", () => {
  it("does not load schema snapshots for sources outside the requested scope", async () => {
    let called = false;
    const schema = await loadVisibleDataConnectionSourceSchema({
      registry: registry(),
      sourceId: "other-source",
      scope: {
        projectId: "project-one"
      },
      loadSnapshot: () => {
        called = true;
        return schemaSnapshot("other-source");
      }
    });

    assert.equal(schema, null);
    assert.equal(called, false);
  });

  it("loads connector schema snapshots for visible sources", async () => {
    const schema = await loadVisibleDataConnectionSourceSchema({
      registry: registry(),
      sourceId: "sales-source",
      scope: {
        projectId: "project-one"
      },
      loadSnapshot: () => schemaSnapshot("sales-source")
    });

    assert.equal(schema?.provenance.provider, "connector_snapshot");
    assert.deepEqual(schema?.fields.map((field) => field.name), ["name"]);
  });

  it("returns no source schema when no connector snapshot loader exists", async () => {
    const schema = await loadVisibleDataConnectionSourceSchema({
      registry: registry(),
      sourceId: "sales-source",
      scope: { projectId: "project-one" }
    });

    assert.equal(schema, null);
  });

  it("returns no source preview when the connector has no current snapshot", async () => {
    const preview = await loadVisibleDataConnectionSourcePreview({
      registry: registry(),
      sourceId: "sales-source",
      scope: { projectId: "project-one" },
      loadSnapshot: () => null
    });

    assert.equal(preview, null);
  });

  it("passes preview requests through for visible sources", async () => {
    let received: DataConnectionSourcePreviewRequest | null = null;
    const request: DataConnectionSourcePreviewRequest = {
      fieldNames: ["name"],
      limit: 1
    };
    const preview = await loadVisibleDataConnectionSourcePreview({
      registry: registry(),
      sourceId: "sales-source",
      request,
      scope: {
        projectId: "project-one"
      },
      loadSnapshot: (_sourceId, snapshotRequest) => {
        received = snapshotRequest;
        return previewSnapshot("sales-source");
      }
    });

    assert.equal(received, request);
    assert.equal(preview?.provenance.provider, "connector_snapshot");
    assert.deepEqual(preview?.rows, [["Asset 1"]]);
  });

  it("applies the governed Source security policy to connector schema and preview snapshots", async () => {
    const securedRegistry = registry();
    securedRegistry.sources[0] = {
      ...securedRegistry.sources[0]!,
      security: { policyId: "licensed-source", markings: ["licensed", "source:sales"] }
    };
    const schema = await loadVisibleDataConnectionSourceSchema({
      registry: securedRegistry,
      sourceId: "sales-source",
      scope: { projectId: "project-one" },
      loadSnapshot: () => ({
        ...schemaSnapshot("sales-source"),
        provenance: {
          ...schemaSnapshot("sales-source").provenance,
          security: { markings: ["provider:confirmed"] }
        }
      })
    });
    const preview = await loadVisibleDataConnectionSourcePreview({
      registry: securedRegistry,
      sourceId: "sales-source",
      scope: { projectId: "project-one" },
      loadSnapshot: () => previewSnapshot("sales-source")
    });

    assert.deepEqual(schema?.provenance.security, {
      policyId: "licensed-source",
      markings: ["licensed", "source:sales", "provider:confirmed"]
    });
    assert.deepEqual(preview?.provenance.security, {
      policyId: "licensed-source",
      markings: ["licensed", "source:sales"]
    });
  });

  it("rejects connector snapshot security that conflicts with the governed Source policy", async () => {
    const securedRegistry = registry();
    securedRegistry.sources[0] = {
      ...securedRegistry.sources[0]!,
      security: { policyId: "source-policy", markings: ["licensed"] }
    };

    await assert.rejects(
      () => loadVisibleDataConnectionSourcePreview({
        registry: securedRegistry,
        sourceId: "sales-source",
        scope: { projectId: "project-one" },
        loadSnapshot: () => ({
          ...previewSnapshot("sales-source"),
          provenance: {
            ...previewSnapshot("sales-source").provenance,
            security: { policyId: "other-policy", markings: ["restricted"] }
          }
        })
      }),
      /snapshot security policy conflicts/
    );
  });

  it("preserves a connector-confirmed empty preview instead of substituting sample rows", async () => {
    const preview = await loadVisibleDataConnectionSourcePreview({
      registry: registry(),
      sourceId: "sales-source",
      request: { fieldNames: ["name"], limit: 5 },
      scope: { projectId: "project-one" },
      loadSnapshot: () => ({ ...previewSnapshot("sales-source"), rows: [], rowCount: 0 })
    });

    assert.equal(preview?.rowCount, 0);
    assert.deepEqual(preview?.rows, []);
  });

  it("rejects connector snapshots for a different source instead of falling back to registry data", async () => {
    await assert.rejects(
      async () => await loadVisibleDataConnectionSourcePreview({
        registry: registry(),
        sourceId: "sales-source",
        scope: { projectId: "project-one" },
        loadSnapshot: () => previewSnapshot("other-source")
      }),
      /source mismatch/
    );
  });

  it("rejects schema snapshots without connector-reported evidence timestamps", async () => {
    const snapshot = { ...schemaSnapshot("sales-source") } as unknown as Record<string, unknown>;
    delete snapshot.sampledAt;

    await assert.rejects(
      async () => await loadVisibleDataConnectionSourceSchema({
        registry: registry(),
        sourceId: "sales-source",
        scope: { projectId: "project-one" },
        loadSnapshot: () => snapshot as unknown as DataConnectionSourceSchemaResponse
      }),
      /sampledAt must be a valid timestamp/
    );
  });

  it("rejects previews that omit rows, row count, or masking evidence", async () => {
    for (const [field, message] of [
      ["rows", /rows must be explicitly reported as an array/],
      ["rowCount", /rowCount must be a non-negative integer/],
      ["masked", /masked must be explicitly reported/]
    ] as const) {
      const snapshot = { ...previewSnapshot("sales-source") } as unknown as Record<string, unknown>;
      delete snapshot[field];
      await assert.rejects(
        async () => await loadVisibleDataConnectionSourcePreview({
          registry: registry(),
          sourceId: "sales-source",
          scope: { projectId: "project-one" },
          loadSnapshot: () => snapshot as unknown as DataConnectionSourcePreviewResponse
        }),
        message
      );
    }
  });

  it("rejects fabricated or malformed preview timestamps", async () => {
    const snapshot = {
      ...previewSnapshot("sales-source"),
      generatedAt: "not-a-timestamp"
    };

    await assert.rejects(
      async () => await loadVisibleDataConnectionSourcePreview({
        registry: registry(),
        sourceId: "sales-source",
        scope: { projectId: "project-one" },
        loadSnapshot: () => snapshot
      }),
      /generatedAt must be a valid timestamp/
    );
  });
});

function registry(): DataConnectionRegistryResponse {
  const generatedAt = "2026-06-01T00:00:00.000Z";
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt,
    version: "test",
    summary: {
      sources: 2,
      syncs: 2,
      agents: 0,
      webhooks: 0,
      ready: 4,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [
      source("sales-source", ["dataset:project-one:resource-sales"]),
      source("other-source", ["dataset:project-two:resource-sales"])
    ],
    sourceInstances: [],
    syncs: [
      sync("sales-sync", "sales-source"),
      sync("other-sync", "other-source")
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

function source(id: string, ontologyDataSources: string[]): DataConnectionRegistryResponse["sources"][number] {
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
    ontologyDataSources,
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

function sync(id: string, sourceId: string): DataConnectionRegistryResponse["syncs"][number] {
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
    blockers: []
  };
}

function schemaSnapshot(sourceId: string): DataConnectionSourceSchemaResponse {
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt: "2026-06-01T00:00:00.000Z",
    sourceId,
    sourceName: sourceId,
    sampledAt: "2026-06-01T00:00:00.000Z",
    fields: [{
      name: "name",
      type: "string",
      origin: "provider",
      linked: 1,
      nullable: false
    }],
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      syncIds: [],
      ontologyDataSources: []
    }
  };
}

function previewSnapshot(sourceId: string): DataConnectionSourcePreviewResponse {
  return {
    ...schemaSnapshot(sourceId),
    kind: "data_connection_source_preview",
    rows: [["Asset 1"]],
    rowCount: 1,
    masked: false,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      syncIds: [],
      ontologyDataSources: []
    }
  };
}
