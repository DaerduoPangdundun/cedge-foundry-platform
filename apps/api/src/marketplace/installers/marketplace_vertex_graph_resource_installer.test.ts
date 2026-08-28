import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketplaceProduct, MarketplaceVertexGraphPackage } from "#shared/marketplace";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectSetSaveRequest
} from "#shared/objects";
import { createVertexGraphDocument } from "#shared/vertex";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_object_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { prepareMarketplaceVertexGraphResourceInstallation } from "./marketplace_vertex_graph_resource_installer.js";

describe("Marketplace Vertex graph resource installer", () => {
  it("plans the graph resource and every Saved ObjectSet in one write batch", async () => {
    const projectOperation = operation("project-resource");
    const objectSetOperation = operation("saved-object-set");
    let createdResource: Record<string, unknown> | undefined;
    let plannedObjectSet: PlatformObjectSetSaveRequest | undefined;
    let plannedAccess: PlatformObjectSetAccessRequest | undefined;
    const projects = {
      async getResource() {
        const error = new Error("not found") as Error & { status: number };
        error.status = 404;
        throw error;
      },
      async getResourceCreateOperations(_projectId: string, request: Record<string, unknown>) {
        createdResource = request;
        return { resource: {}, operations: [projectOperation] };
      }
    } as unknown as PlatformProjectService;
    const objects = {
      async getSavedObjectSet() {
        return null;
      },
      async planSavedObjectSetInstallation(
        request: PlatformObjectSetSaveRequest,
        access?: PlatformObjectSetAccessRequest
      ) {
        plannedObjectSet = request;
        plannedAccess = access;
        return { objectSet: {}, operations: [objectSetOperation] };
      }
    } as unknown as Pick<PlatformObjectService,
      "getSavedObjectSet" | "planSavedObjectSetInstallation"
    >;

    const result = await prepareMarketplaceVertexGraphResourceInstallation(
      product(vertexPackage()),
      "installation-one",
      "target-project",
      "user-one",
      {},
      {} as PlatformPersistenceService,
      { organizationId: "org-one", spaceId: "space-one" },
      {
        vertexProjects: projects,
        vertexObjects: objects,
        projectAccess: {
          actor: "user-one",
          actorGroups: ["graph-editors"],
          actorPermissions: ["platform.admin"]
        }
      }
    );

    assert.deepEqual(result.operations, [projectOperation, objectSetOperation]);
    assert.equal(createdResource?.projectId, undefined);
    assert.equal(createdResource?.resourceType, "runtime-vertex-graph");
    assert.equal(createdResource?.section, "vertex");
    assert.match(String(createdResource?.resourceId), /^marketplace-vertex-/);
    const metadata = createdResource?.metadata as Record<string, unknown>;
    const content = metadata.content as MarketplaceVertexGraphPackage["document"];
    assert.equal(content.graph.graphId, createdResource?.resourceId);
    assert.notEqual(content.graph.layers[0]?.savedObjectSetId, "set-assets");
    assert.equal(plannedObjectSet?.projectId, "target-project");
    assert.equal(plannedObjectSet?.resourceId, createdResource?.resourceId);
    assert.equal(plannedObjectSet?.query.projectId, "target-project");
    assert.equal(plannedObjectSet?.query.resourceId, createdResource?.resourceId);
    assert.ok(plannedAccess?.principal);
    assert.deepEqual(plannedAccess.principal.groups, ["graph-editors"]);
    assert.deepEqual(plannedAccess.principal.permissions, ["platform.admin"]);
    assert.equal([...result.resourceStates.values()][0]?.status, "materialized");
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

function product(packaged: MarketplaceVertexGraphPackage): MarketplaceProduct {
  return {
    productId: "vertex-product",
    storeId: "store-one",
    name: "Vertex product",
    summary: "Portable graph",
    description: "Portable graph",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "graph",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "user-one",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      vertexGraphPackages: [packaged],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [],
    changelog: []
  };
}

function operation(id: string): PlatformPersistenceWriteOperation {
  return { kind: id } as unknown as PlatformPersistenceWriteOperation;
}
