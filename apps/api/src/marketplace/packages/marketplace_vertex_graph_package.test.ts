import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketplaceVertexGraphPackage } from "#shared/marketplace";
import { createVertexGraphDocument } from "#shared/vertex";
import {
  marketplaceVertexGraphPackageIssues,
  portableMarketplaceVertexObjectSetQuery
} from "./marketplace_vertex_graph_package.js";

describe("Marketplace portable Vertex graph package", () => {
  it("accepts a declarative graph and strips every target-owned query field", () => {
    const packaged = vertexPackage();

    assert.deepEqual(marketplaceVertexGraphPackageIssues(packaged), []);
    assert.deepEqual(portableMarketplaceVertexObjectSetQuery({
      objectTypeId: "Asset",
      query: "active",
      projectId: "source-project",
      resourceId: "source-resource",
      resourceType: "runtime-vertex-graph",
      scope: "project",
      limit: 25,
      cursor: "source-cursor"
    }), {
      objectTypeId: "Asset",
      query: "active"
    });
  });

  it("fails closed for source-project bindings, undeclared ObjectSets, and derivations", () => {
    const projectBound = vertexPackage();
    projectBound.objectSets[0]!.query.projectId = "source-project";
    assert.equal(
      marketplaceVertexGraphPackageIssues(projectBound).some((issue) =>
        issue.includes("target-owned")
      ),
      true
    );

    const missing = vertexPackage();
    missing.document.graph.layers[0]!.savedObjectSetId = "missing-set";
    assert.equal(
      marketplaceVertexGraphPackageIssues(missing).some((issue) =>
        issue.includes("references missing ObjectSet")
      ),
      true
    );

    const derived = vertexPackage();
    derived.objectSets[0]!.derivation = {
      kind: "link_targets",
      sourceObjectSetId: "set-assets",
      linkTypeIds: ["AssetDependsOn"],
      targetObjectTypeId: "Asset"
    };
    assert.equal(
      marketplaceVertexGraphPackageIssues(derived).some((issue) =>
        issue.includes("derivation is not portable")
      ),
      true
    );
  });
});

function vertexPackage(): MarketplaceVertexGraphPackage {
  const document = createVertexGraphDocument("asset-network", "Asset network");
  document.graph.layers = [{
    id: "assets",
    name: "Assets",
    objectTypeId: "Asset",
    savedObjectSetId: "set-assets",
    display: "node",
    colorMode: "object-type",
    color: "#2d72d2",
    badgePropertyIds: []
  }];
  return {
    graphId: "asset-network",
    title: "Asset network",
    document,
    objectSets: [{
      objectSetId: "set-assets",
      name: "Active assets",
      query: { objectTypeId: "Asset", query: "active" }
    }]
  };
}
