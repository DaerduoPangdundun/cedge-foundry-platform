import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import { pipelineSourceHandoffGraph } from "./pipelineSourceHandoffGraph";

describe("pipelineSourceHandoffGraph", () => {
  it("builds a visible source, sync, and output graph from a Data Connection source handoff", () => {
    const graph = pipelineSourceHandoffGraph(registry(), "source-one");

    expect(graph?.summary).toMatchObject({
      sources: 1,
      syncs: 2,
      outputs: 2
    });
    expect(graph?.nodes.map((node) => node.id)).toEqual([
      "source:source-one",
      "sync:sync-parts",
      "sync:sync-documents",
      "output:Parts",
      "output:Documents"
    ]);
    expect(graph?.edges).toHaveLength(4);
    expect(graph?.nodes.find((node) => node.id === "sync:sync-parts")?.previewRequest).toEqual({
      nodeKind: "sync",
      syncId: "sync-parts",
      limit: 500
    });
  });

  it("returns null when the handoff source is not in the registry", () => {
    expect(pipelineSourceHandoffGraph(registry(), "missing-source")).toBeNull();
  });

  it("excludes same-source materializations that are not declared by the source", () => {
    const scopedRegistry = registry();
    scopedRegistry.syncs.push(sync("materialized-parts", "Materialized Parts"));

    const graph = pipelineSourceHandoffGraph(scopedRegistry, "source-one");

    expect(graph?.summary.syncs).toBe(2);
    expect(graph?.nodes.some((node) => node.id === "sync:materialized-parts")).toBe(false);
  });

  it("includes project-scoped syncs listed by the source even when lineage points at the base connector source", () => {
    const graph = pipelineSourceHandoffGraph({
      ...registry(),
      sources: registry().sources.map((source) => ({
        ...source,
        syncIds: [...source.syncIds, "saved-parts:sync-parts"]
      })),
      syncs: [
        ...registry().syncs,
        {
          ...sync("saved-parts:sync-parts", "Saved Parts"),
          sourceId: "source-base-connector"
        }
      ]
    }, "source-one");

    expect(graph?.nodes.map((node) => node.id)).toContain("sync:saved-parts:sync-parts");
    expect(graph?.summary.syncs).toBe(3);
  });
});

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-01T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 2,
      agents: 0,
      webhooks: 0,
      ready: 3,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-one",
      name: "Windchill",
      kind: "windchill-wrs",
      status: "ready",
      runtime: "live_wrs_client",
      system: "PTC Windchill",
      description: "Windchill source",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-parts", "sync-documents"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        lastCheckedAt: "2026-06-01T00:00:00.000Z",
        summary: "Connected",
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [
      sync("sync-parts", "Parts"),
      sync("sync-documents", "Documents")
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

function sync(id: string, target: string): DataConnectionRegistryResponse["syncs"][number] {
  return {
    id,
    sourceId: "source-one",
    name: id,
    mode: "batch",
    status: "ready",
    target,
    description: id,
    schedule: "On demand",
    rows: 12,
    tools: [],
    blockers: []
  };
}
