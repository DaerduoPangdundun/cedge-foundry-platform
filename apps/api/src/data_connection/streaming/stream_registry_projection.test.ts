import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionStreamDefinitionRecord
} from "#shared/data-connection";
import { applyDataConnectionStreamDefinitions } from "./stream_registry_projection.js";

describe("Data Connection Stream registry projection", () => {
  it("projects persisted Stream definitions as first-class Streaming Syncs", () => {
    const result = applyDataConnectionStreamDefinitions(registry(), [
      definition({ status: "running" })
    ]);

    const sync = result.syncs.find((item) => item.id === "streaming-sync");
    assert.equal(sync?.mode, "streaming");
    assert.equal(sync?.transactionType, "append");
    assert.equal(sync?.status, "ready");
    assert.deepEqual(sync?.materializationTarget, {
      kind: "stream",
      resourceId: "stream-resource",
      displayName: "Orders stream",
      projectId: "project-one"
    });
    assert.deepEqual(result.sources[0]?.syncIds, ["streaming-sync"]);
    assert.equal(result.summary.syncs, 1);
    assert.equal(result.summary.ready, 2);
  });

  it("fails closed instead of replacing an existing Sync identity", () => {
    const base = registry();
    base.syncs.push({
      id: "streaming-sync",
      sourceId: "redis-source",
      name: "Existing sync",
      mode: "batch",
      status: "ready",
      target: "Dataset",
      description: "Existing registry Sync.",
      schedule: "On demand",
      tools: [],
      blockers: []
    });

    const result = applyDataConnectionStreamDefinitions(base, [definition()]);

    assert.equal(result.syncs.length, 1);
    assert.equal(result.syncs[0]?.mode, "batch");
    assert.equal(result.gaps.some((gap) => gap.includes("conflicts with an existing registry Sync id")), true);
    assert.deepEqual(result.sources[0]?.syncIds, []);
  });

  it("does not expose a Stream whose source is unavailable in the scoped registry", () => {
    const result = applyDataConnectionStreamDefinitions(registry(), [
      definition({ sourceId: "cross-project-source" })
    ]);

    assert.equal(result.syncs.length, 0);
    assert.equal(result.gaps.some((gap) => gap.includes("references unavailable source")), true);
  });
});

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    version: "test",
    generatedAt: "2026-07-28T00:00:00.000Z",
    sources: [{
      id: "redis-source",
      name: "Redis",
      kind: "redis",
      status: "ready",
      runtime: "redis_client",
      system: "Redis",
      description: "Redis source",
      owner: "tester",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: ["Streaming syncs"],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      objectRefs: [],
      health: {
        configured: true,
        summary: "Ready",
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: [],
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
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: [],
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    }
  };
}

function definition(
  overrides: Partial<DataConnectionStreamDefinitionRecord> = {}
): DataConnectionStreamDefinitionRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "stream-resource",
    sourceId: "redis-source",
    syncId: "streaming-sync",
    sourceBinding: {
      kind: "redis_stream",
      streamKey: "orders",
      consumerGroup: "foundry"
    },
    name: "Orders stream",
    status: "configured",
    partitionCount: 1,
    compression: "zstd",
    schemaMode: "explicit",
    schemaDigest: "digest",
    schema: [{ name: "orderId", type: "string", nullable: false }],
    hotRetentionSeconds: 3600,
    createdAt: "2026-07-28T00:00:00.000Z",
    updatedAt: "2026-07-28T00:00:00.000Z",
    ...overrides
  };
}
