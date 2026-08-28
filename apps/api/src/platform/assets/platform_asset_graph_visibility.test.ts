import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAssetGraphNode, PlatformAssetGraphResponse } from "#shared/asset-graph";
import { summarizePlatformAssetGraph } from "./platform_asset_graph_core.js";
import { applyPlatformAssetGraphVisibility } from "./platform_asset_graph_visibility.js";

describe("platform asset graph visibility", () => {
  it("does not let operator principals read restricted graph nodes by default", () => {
    const operatorGraph = applyPlatformAssetGraphVisibility(graph(), {
      mode: "internal",
      principal: { id: "operator-user", roles: ["operator"] }
    });
    assert.deepEqual(nodeIds(operatorGraph), ["frontend_section:public-section", "runtime_capability:runtime-capability"]);
    assert.equal(operatorGraph.provenance.visibility?.hiddenByLevel.restricted, 1);

    const securityGraph = applyPlatformAssetGraphVisibility(graph(), {
      mode: "internal",
      principal: { id: "security-user", roles: ["security"] }
    });
    assert.deepEqual(nodeIds(securityGraph), ["frontend_section:public-section", "runtime_capability:runtime-capability"]);

    const legacyAdminGraph = applyPlatformAssetGraphVisibility(graph(), {
      mode: "internal",
      principal: { id: "legacy-admin", roles: ["admin", "platform-admin"] }
    });
    assert.deepEqual(nodeIds(legacyAdminGraph), ["frontend_section:public-section", "runtime_capability:runtime-capability"]);

    const permittedGraph = applyPlatformAssetGraphVisibility(graph(), {
      mode: "internal",
      principal: { id: "asset-reader", permissions: ["asset-graph:read:restricted"] }
    });
    assert.deepEqual(nodeIds(permittedGraph), ["frontend_section:public-section", "runtime_capability:runtime-capability", "data_connection_source:credentialed-source"]);
  });
});

function nodeIds(graph: PlatformAssetGraphResponse): string[] {
  return graph.nodes.map((node) => node.id);
}

function graph(): PlatformAssetGraphResponse {
  const nodes: PlatformAssetGraphNode[] = [
    {
      id: "frontend_section:public-section",
      sourceId: "public-section",
      source: "platform.asset-graph",
      kind: "frontend_section",
      label: "Public section"
    },
    {
      id: "runtime_capability:runtime-capability",
      sourceId: "runtime-capability",
      source: "platform.asset-graph",
      kind: "runtime_capability",
      label: "Runtime capability"
    },
    {
      id: "data_connection_source:credentialed-source",
      sourceId: "credentialed-source",
      source: "platform.asset-graph",
      kind: "data_connection_source",
      label: "Credentialed source",
      metadata: { authMode: "oauth2" }
    }
  ];
  return {
    ok: true,
    kind: "platform_asset_graph",
    generatedAt: "2026-06-16T00:00:00.000Z",
    nodes,
    edges: [],
    summary: summarizePlatformAssetGraph(nodes, []),
    provenance: {
      source: "platform.asset-graph",
      runtimeId: "test-runtime",
      diagnostics: []
    }
  };
}
