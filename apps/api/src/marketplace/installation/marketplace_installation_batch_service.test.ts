import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  emptyTargetRegistry,
  linkedBatchCatalog
} from "./marketplace_installation_batch.test_support.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { writeInstallations } from "../core/marketplace_installation_repository.js";

test("creates one audited server batch for linked products across target projects before review", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-linked-batch-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const service = createMarketplaceService(
      appRoot,
      linkedBatchCatalog(),
      {},
      persistence,
      { ontologyRegistryForScope: async () => emptyTargetRegistry() }
    );
    const request = {
      idempotencyKey: "linked-batch-install-0001",
      projectId: "project-application",
      projectName: "Application target",
      items: [{
        productId: "inspection-application",
        projectId: "project-application",
        projectName: "Application target",
        installedBy: "tester",
        inputValues: { "ontology-object:Inspection": "Inspection" }
      }, {
        productId: "inspection-ontology",
        projectId: "project-ontology",
        projectName: "Ontology target",
        installedBy: "tester",
        dataSourceBindings: {
          "data-source:source-inspections": {
            dataSourceId: "target-inspections",
            sourceMappingId: "target-mapping",
            columnMappings: {
              inspection_id: "target_inspection_id"
            }
          }
        }
      }]
    };
    const projectAccess = {
      byProjectId: {
        "project-application": marketplaceTestProjectAccess(),
        "project-ontology": marketplaceTestProjectAccess(),
      },
    };

    await assert.rejects(
      service.preflightBatch!(request, { projectId: "project-application" }),
      /was not supplied by a trusted server boundary/
    );

    const preflight = await service.preflightBatch!(request, {
      projectId: "project-application"
    }, projectAccess);
    assert.equal(preflight.status, "ready");
    assert.deepEqual(preflight.projectIds, ["project-ontology", "project-application"]);
    assert.deepEqual(preflight.productIds, [
      "inspection-ontology",
      "inspection-application"
    ]);
    assert.deepEqual(preflight.dependencyGraph?.edges.map((edge) => ({
      downstreamProductId: edge.downstreamProductId,
      upstreamProductId: edge.upstreamProductId,
      resolution: edge.resolution,
      objectMappingCount: edge.objectMappingCount
    })), [{
      downstreamProductId: "inspection-application",
      upstreamProductId: "inspection-ontology",
      resolution: "batch",
      objectMappingCount: 1
    }]);

    const response = await service.installBatch!(request, {
      projectId: "project-application"
    }, projectAccess);
    assert.equal(response.batch.status, "awaiting_review");
    assert.deepEqual(response.batch.projectIds, ["project-ontology", "project-application"]);
    assert.equal(response.batch.dependencyGraph?.edges.length, 1);
    assert.equal(response.batch.installations.length, 2);
    assert.deepEqual(
      response.batch.installations.map((installation) => ({
        batchId: installation.batch?.batchId,
        position: installation.batch?.position,
        total: installation.batch?.total,
        phase: installation.job?.phase,
        projectId: installation.projectId,
      })),
      [{
        batchId: response.batch.batchId,
        position: 1,
        total: 2,
        phase: "awaiting_review",
        projectId: "project-ontology",
      }, {
        batchId: response.batch.batchId,
        position: 2,
        total: 2,
        phase: "awaiting_review",
        projectId: "project-application",
      }]
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("preflights installable resource dependencies from earlier batch products", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-resource-batch-preflight-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const service = createMarketplaceService(
      appRoot,
      resourceBatchCatalog(),
      {},
      persistence
    );
    const response = await service.preflightBatch!({
      projectId: "project-target",
      items: [{
        productId: "runtime-consumer",
        installedBy: "tester",
        inputValues: { "runtime-input": "runtime_plugin:shipment-runtime" }
      }, {
        productId: "runtime-provider",
        installedBy: "tester"
      }]
    }, { projectId: "project-target" }, marketplaceTestProjectAccess());

    assert.equal(response.status, "ready");
    assert.deepEqual(response.productIds, ["runtime-provider", "runtime-consumer"]);
    assert.deepEqual(response.items.map((item) => item.status), ["ready", "ready"]);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("persists a verified external linked-product reference from another project", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-external-reference-"));
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-external", spaceId: "space-external" };
  try {
    const catalog = linkedBatchCatalog();
    const upstream = catalog.products.find((product) => product.productId === "inspection-ontology")!;
    const existing: MarketplaceInstallation = {
      installationId: "installation-external-ontology",
      productId: upstream.productId,
      productName: upstream.name,
      version: upstream.version,
      productSnapshot: upstream,
      projectId: "project-upstream",
      projectName: "Upstream",
      status: "installed",
      installedAt: "2026-08-14T00:00:00.000Z",
      installedBy: "tester",
      inputValues: {},
      generatedDraftIds: [],
    };
    await writeInstallations([existing], {}, persistence, [], tenant);
    const registry = emptyTargetRegistry();
    registry.objectTypes = upstream.content.ontologyObjects.map((packaged) => packaged.definition);
    const service = createMarketplaceService(appRoot, catalog, {}, persistence, {
      ontologyRegistryForScope: async () => registry,
    });
    const availability = await service.linkedInstallationCandidates!(
      "inspection-application",
      "1.0.0",
      ["project-upstream"],
      tenant,
    );
    assert.equal(availability.linkedProducts[0]?.candidates[0]?.status, "compatible");
    assert.equal(
      availability.linkedProducts[0]?.candidates[0]?.installation.installationId,
      existing.installationId,
    );
    const request = {
      idempotencyKey: "external-reference-batch-0001",
      projectId: "project-downstream",
      projectName: "Downstream",
      items: [{
        productId: "inspection-application",
        projectId: "project-downstream",
        projectName: "Downstream",
        installedBy: "tester",
        inputValues: { "ontology-object:Inspection": "Inspection" },
        linkedProductReferences: [{
          upstreamProductId: upstream.productId,
          upstreamStoreId: upstream.storeId,
          installationId: existing.installationId,
          projectId: existing.projectId,
        }],
      }],
    };
    const access = {
      byProjectId: {
        "project-downstream": marketplaceTestProjectAccess(),
        "project-upstream": marketplaceTestProjectAccess(),
      },
    };

    await assert.rejects(
      service.preflightBatch!(request, {
        ...tenant,
        projectId: "project-downstream",
      }, {
        byProjectId: {
          "project-downstream": marketplaceTestProjectAccess(),
        },
      }),
      /was not supplied by a trusted server boundary/,
    );

    const preflight = await service.preflightBatch!(request, {
      ...tenant,
      projectId: "project-downstream",
    }, access);
    assert.equal(preflight.status, "ready");
    assert.equal(preflight.dependencyGraph?.edges[0]?.sourceProjectId, "project-upstream");

    const result = await service.installBatch!(request, {
      ...tenant,
      projectId: "project-downstream",
    }, access);
    assert.equal(result.batch.status, "awaiting_review");
    assert.deepEqual(result.batch.installations[0]?.linkedProductReferences, [{
      upstreamProductId: upstream.productId,
      upstreamStoreId: upstream.storeId,
      installationId: existing.installationId,
      projectId: existing.projectId,
    }]);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("blocks an oversized linked installation job before creating batch state", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-entity-limit-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const base = linkedBatchCatalog().products[0]!;
    const oversized: MarketplaceProduct = {
      ...base,
      productId: "oversized-ontology",
      name: "Oversized Ontology",
      summary: "Oversized Ontology",
      description: "Oversized Ontology",
      inputs: [],
      linkedProducts: [],
      content: {
        ...base.content,
        ontologyObjects: Array.from({ length: 501 }, (_, index) => ({
          definition: {
            ...base.content.ontologyObjects[0]!.definition,
            id: `OversizedObject${index}`,
            label: `Oversized Object ${index}`,
            primaryKey: "id",
            displayField: "id",
            dataSources: [],
            properties: [{ id: "id", label: "ID", type: "string" as const }],
          },
          datasourceMode: "none" as const,
        })),
      },
    };
    const service = createMarketplaceService(
      appRoot,
      { stores: linkedBatchCatalog().stores, products: [oversized] },
      {},
      persistence,
      { ontologyRegistryForScope: async () => emptyTargetRegistry() },
    );
    const request = {
      idempotencyKey: "oversized-ontology-job-0001",
      projectId: "project-target",
      projectName: "Target",
      items: [{ productId: oversized.productId, installedBy: "tester" }],
    };
    const access = marketplaceTestProjectAccess();

    const preflight = await service.preflightBatch!(
      request,
      { projectId: "project-target" },
      access,
    );
    assert.equal(preflight.status, "blocked");
    assert.equal(preflight.ok, false);
    assert.deepEqual(preflight.items, []);
    assert.deepEqual(preflight.ontologyEntityBudget?.counts.object_type, 501);
    assert.match(preflight.issues?.[0]?.message ?? "", /501 Object Types.*limit is 500/);

    await assert.rejects(
      service.installBatch!(request, { projectId: "project-target" }, access),
      /501 Object Types.*limit is 500/,
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function resourceBatchCatalog(): MarketplaceCatalogSeed {
  const base = linkedBatchCatalog().products[0]!;
  const upstream: MarketplaceProduct = {
    ...base,
    productId: "runtime-provider",
    name: "Runtime Provider",
    summary: "Runtime Provider",
    description: "Runtime Provider",
    inputs: [],
    content: {
      ...base.content,
      ontologyObjects: [],
      actionTypes: [],
      dataSources: []
    },
    runtimePlugin: {
      pluginId: "shipment-runtime",
      module: "./shipment-runtime.mjs",
      exportName: "createPlugin"
    }
  };
  const downstream: MarketplaceProduct = {
    ...base,
    productId: "runtime-consumer",
    name: "Runtime Consumer",
    summary: "Runtime Consumer",
    description: "Runtime Consumer",
    inputs: [{
      id: "runtime-input",
      label: "Runtime",
      type: "marketplace_resource",
      required: true,
      resourceDependency: {
        sourceResourceKey: "runtime_plugin:shipment-runtime",
        requiredKind: "runtime_plugin"
      }
    }],
    content: {
      ...base.content,
      ontologyObjects: [],
      actionTypes: [],
      dataSources: []
    },
    linkedProducts: [{
      source: "same_store",
      upstreamProductId: upstream.productId,
      upstreamProductName: upstream.name,
      upstreamStoreId: upstream.storeId,
      versionRange: "^1.0.0",
      required: true,
      mappings: [],
      resourceMappings: [{
        inputId: "runtime-input",
        sourceResourceKey: "runtime_plugin:shipment-runtime",
        upstreamResourceKey: "runtime_plugin:shipment-runtime"
      }]
    }]
  };
  return {
    stores: linkedBatchCatalog().stores,
    products: [upstream, downstream]
  };
}
