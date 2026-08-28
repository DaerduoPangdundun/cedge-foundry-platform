import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import {
  createLatestConnectorHealthEvidenceAccumulator,
  latestConnectorHealthEvidence,
  projectConnectorHealthEvidence
} from "./connector_health_evidence_projection.js";

describe("connector health evidence projection", () => {
  it("reduces paged operation history without retaining every historical operation", () => {
    const accumulator = createLatestConnectorHealthEvidenceAccumulator();
    accumulator.add([
      operation("older", "2026-07-12T00:00:00.000Z", "blocked", []),
      operation("newer", "2026-07-12T01:00:00.000Z", "partial", ["entityset:ProdMgmt/Parts"])
    ]);
    accumulator.add([
      operation("oldest", "2026-07-11T00:00:00.000Z", "blocked", [])
    ]);

    const evidence = accumulator.values();
    assert.equal(evidence.length, 1);
    assert.equal(evidence[0]?.checkedAt, "2026-07-12T01:00:00.000Z");
  });

  it("restores the latest persisted connector readiness onto project-scoped sources and syncs", () => {
    const evidence = latestConnectorHealthEvidence([
      operation("older", "2026-07-12T00:00:00.000Z", "blocked", []),
      operation("newer", "2026-07-12T01:00:00.000Z", "partial", ["entityset:ProdMgmt/Parts"])
    ]);
    const projected = projectConnectorHealthEvidence(registry(), evidence);

    assert.equal(projected.sources[0]?.status, "ready");
    assert.equal(projected.sources[0]?.health.lastCheckedAt, "2026-07-12T01:00:00.000Z");
    assert.equal(projected.syncs[0]?.status, "partial");
    assert.deepEqual(projected.syncs[0]?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.deepEqual(projected.syncs[0]?.readiness?.missingObjectRefs, ["entityset:ProdMgmt/PartUses"]);
    assert.equal(projected.agents[0]?.status, "ready");
    assert.deepEqual(projected.summary, {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 0,
      ready: 2,
      partial: 1,
      blocked: 0,
      planned: 0
    });
  });

  it("does not project evidence onto another connection of the same source type", () => {
    const input = registry();
    input.sources.push({
      ...input.sources[0]!,
      id: "other-project-source",
      name: "Other Windchill",
      syncIds: ["other-project-sync"],
      agentIds: []
    });
    input.syncs.push({
      ...input.syncs[0]!,
      id: "other-project-sync",
      sourceId: "other-project-source",
      connectorSourceId: "source-windchill-secondary"
    });

    const projected = projectConnectorHealthEvidence(input, latestConnectorHealthEvidence([
      operation("tested", "2026-07-12T01:00:00.000Z", "partial", ["entityset:ProdMgmt/Parts"])
    ]));

    assert.equal(projected.sources[0]?.status, "ready");
    assert.equal(projected.sources[1]?.status, "partial");
    assert.equal(projected.syncs[1]?.status, "blocked");
  });

  it("projects a failed test as blocked and a newer successful test as recovered", () => {
    const failed = operation("failed", "2026-07-12T01:00:00.000Z", "blocked", []);
    failed.connectorHealthEvidence!.source = {
      status: "blocked",
      configured: true,
      summary: "Connection refused",
      diagnostics: ["Connection refused"]
    };
    failed.connectorHealthEvidence!.agents = [{
      agentId: "agent-windchill-wrs",
      status: "blocked",
      diagnostics: ["Connection refused"]
    }];

    const blocked = projectConnectorHealthEvidence(registry(), latestConnectorHealthEvidence([failed]));
    assert.equal(blocked.sources[0]?.status, "blocked");
    assert.equal(blocked.syncs[0]?.status, "blocked");
    assert.equal(blocked.agents[0]?.status, "blocked");

    const recovered = projectConnectorHealthEvidence(registry(), latestConnectorHealthEvidence([
      failed,
      operation("recovered", "2026-07-12T02:00:00.000Z", "partial", ["entityset:ProdMgmt/Parts"])
    ]));
    assert.equal(recovered.sources[0]?.status, "ready");
    assert.equal(recovered.syncs[0]?.status, "partial");
    assert.equal(recovered.agents[0]?.status, "ready");
  });

  it("uses project-instance evidence for connector syncs whose catalog alias points at the base source", () => {
    const projectOperation = operation("project-instance", "2026-07-12T03:00:00.000Z", "partial", [
      "entityset:ProdMgmt/Parts"
    ]);
    projectOperation.connectorHealthEvidence!.connectorSourceId = "project-source";

    const projected = projectConnectorHealthEvidence(registry(), latestConnectorHealthEvidence([projectOperation]));

    assert.equal(projected.sources[0]?.status, "ready");
    assert.equal(projected.syncs[0]?.status, "partial");
    assert.deepEqual(projected.syncs[0]?.objectRefs, ["entityset:ProdMgmt/Parts"]);
  });

  it("matches namespaced project connector sync aliases to the raw evidence sync id", () => {
    const input = registry();
    input.syncs[0]!.connectorSyncId = "source-windchill-wrs-core:sync-windchill-parts-bom";
    const projectOperation = operation("project-instance", "2026-07-12T03:00:00.000Z", "partial", [
      "entityset:ProdMgmt/Parts"
    ]);
    projectOperation.connectorHealthEvidence!.connectorSourceId = "project-source";

    const projected = projectConnectorHealthEvidence(input, latestConnectorHealthEvidence([projectOperation]));

    assert.equal(projected.syncs[0]?.status, "partial");
    assert.deepEqual(projected.syncs[0]?.objectRefs, ["entityset:ProdMgmt/Parts"]);
  });
});

function operation(
  operationId: string,
  finishedAt: string,
  syncStatus: "partial" | "blocked",
  objectRefs: string[]
): DataConnectionOperationRecord {
  return {
    operationId,
    projectId: "project-one",
    operationType: "test_source",
    targetKind: "source",
    targetId: "project-source",
    targetName: "Windchill",
    sourceId: "project-source",
    status: "completed",
    detail: "Connected",
    diagnostics: [],
    icon: "pulse",
    createdAt: finishedAt,
    finishedAt,
    connectorHealthEvidence: {
      checkedAt: finishedAt,
      sourceTypeId: "windchill-wrs",
      connectorSourceId: "source-windchill-wrs-core",
      source: {
        status: "ready",
        configured: true,
        summary: "Connected",
        diagnostics: []
      },
      syncs: [{
        syncId: "sync-windchill-parts-bom",
        status: syncStatus,
        objectRefs,
        blockers: syncStatus === "blocked" ? ["No verified objects"] : [],
        readiness: {
          requiredObjectRefs: ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses"],
          availableObjectRefs: objectRefs,
          missingObjectRefs: objectRefs.length ? ["entityset:ProdMgmt/PartUses"] : ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses"],
          unknownDomains: objectRefs.length ? [] : ["ProdMgmt"]
        }
      }],
      agents: [{ agentId: "agent-windchill-wrs", status: "ready", diagnostics: [] }]
    },
    provenance: {
      provider: "data_connection_operation",
      registryVersion: "test",
      configurationMode: "configured_overlay"
    }
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-12T02:00:00.000Z",
    version: "test",
    summary: { sources: 1, syncs: 1, agents: 1, webhooks: 0, ready: 0, partial: 1, blocked: 2, planned: 0 },
    sources: [{
      id: "project-source",
      name: "Windchill",
      kind: "windchill-wrs",
      status: "partial",
      runtime: "live_wrs_client",
      system: "PTC Windchill",
      description: "test",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["project-sync"],
      agentIds: ["project-source:agent-windchill-wrs"],
      webhookIds: [],
      health: { configured: true, summary: "Not checked", diagnostics: [] }
    }],
    sourceInstances: [],
    syncs: [{
      id: "project-sync",
      connectorSyncId: "sync-windchill-parts-bom",
      connectorSourceId: "source-windchill-wrs-core",
      sourceId: "project-source",
      name: "Parts",
      mode: "batch",
      status: "blocked",
      target: "Parts",
      description: "Parts snapshot",
      schedule: "On demand",
      blockers: ["Not checked"],
      tools: []
    }],
    agents: [{
      id: "project-source:agent-windchill-wrs",
      sourceId: "project-source",
      name: "Windchill client",
      runtime: "wrs_client",
      status: "blocked",
      host: "windchill",
      capabilities: [],
      diagnostics: ["Not checked"]
    }],
    webhooks: [],
    gaps: [],
    nextActions: [],
    configuration: { configured: true, root: "test", mode: "configured_overlay", files: [], validation: { ok: true, errors: [], warnings: [] } },
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] }
  };
}
