import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createOntologyResourcesDeleteDraft,
  listFoundryConfigDrafts
} from "../../platform/foundry-config/foundry_config.js";
import { installMarketplaceProduct } from "../core/marketplace.js";
import {
  marketplaceOntologyLinkPackageIssues
} from "./marketplace_ontology_link_package.js";
import { marketplaceProductResourceManifest } from "./marketplace_resource_manifest.js";

test("installs a portable Ontology link as a governed target-project draft", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-ontology-link-"));
  const persistence = createMemoryPlatformPersistence();
  const product = linkProduct();
  product.resourceManifest = marketplaceProductResourceManifest(product);
  try {
    assert.deepEqual(
      marketplaceOntologyLinkPackageIssues(product.content.ontologyLinks![0]!),
      []
    );
    const response = await installMarketplaceProduct(
      appRoot,
      { stores: [], products: [product] },
      {
        idempotencyKey: "ontology-link-install-0001",
        productId: product.productId,
        version: product.version,
        projectId: "project-maritime",
        installedBy: "installer",
        activationMode: "draft_only",
        inputValues: {
          processLogObject: "PortCallProcessLog",
          processObject: "PortCall"
        }
      },
      {},
      persistence,
      { projectId: "project-maritime" },
      { ontologyRegistryForScope: async () => registry() }
    );
    assert.equal(response.installation.status, "installed");
    const linkState = response.installation.resourceStates?.find((state) => state.kind === "ontology_link");
    assert.equal(linkState?.status, "materialized");
    assert.ok(linkState?.generatedDraftId);
    const drafts = await listFoundryConfigDrafts(
      appRoot,
      { projectId: "project-maritime", limit: 20 },
      {},
      persistence
    );
    const linkDraft = drafts.find((draft) => draft.kind === "ontology");
    assert.ok(linkDraft);
    assert.equal(linkDraft.payload.marketplace && (linkDraft.payload.marketplace as Record<string, unknown>).installationId, response.installation.installationId);
    assert.deepEqual((linkDraft.payload.links as Array<Record<string, unknown>>)[0], {
      ...product.content.ontologyLinks![0]!.definition,
      from: "PortCallProcessLog",
      to: "PortCall",
      projectId: "project-maritime"
    });
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("creates a governed deletion draft for a Marketplace-owned Ontology link", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-ontology-link-delete-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    const active = registry();
    active.links = [{
      ...linkProduct().content.ontologyLinks![0]!.definition,
      from: "PortCallProcessLog",
      to: "PortCall",
      projectId: "project-maritime"
    }];
    const { draft } = await createOntologyResourcesDeleteDraft(
      appRoot,
      {
        objectTypeIds: [],
        actionTypeIds: [],
        linkTypeIds: ["process-log-to-process"],
        projectId: "project-maritime",
        createdBy: "reviewer"
      },
      {},
      persistence,
      { ontology: () => active, actions: () => ({ actionTypes: [] } as never) }
    );
    assert.equal(draft.kind, "ontology");
    const deletedLinks = draft.payload.links as Array<Record<string, unknown>>;
    assert.deepEqual(deletedLinks.map(({ deletedAt: _deletedAt, ...link }) => link), [{
      id: "process-log-to-process",
      operation: "delete",
      deleted: true,
      deletedBy: "reviewer"
    }]);
    assert.ok(
      Math.abs(Date.parse(String(deletedLinks[0]?.deletedAt)) - Date.parse(draft.createdAt)) < 1_000,
      "the governed deletion time should be recorded with the draft creation time",
    );
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function linkProduct(): MarketplaceProduct {
  return {
    productId: "machinery-process-log-link",
    storeId: "local",
    name: "Machinery Process Log Link",
    summary: "Link a Process Log to its process Object",
    description: "Link a Process Log to its process Object",
    category: "Machinery",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "flows",
    tags: ["machinery"],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "Platform Machinery",
    content: {
      ontologyObjects: [],
      ontologyLinks: [{
        definition: {
          id: "process-log-to-process",
          label: "Process Log to Process",
          from: "ProcessLogObject",
          to: "ProcessObject",
          cardinality: "many_to_one",
          joinMethod: "property",
          sourceProperty: "processId",
          targetProperty: "portCallId",
          description: "Each Process Log event belongs to one process Object.",
          dataSources: [],
          resolverTools: [],
          implemented: true
        }
      }],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [
      {
        id: "processLogObject",
        label: "Process Log Object",
        type: "ontology_object",
        required: true,
        ontologyObjectDependency: {
          sourceObjectTypeId: "ProcessLogObject",
          requiredProperties: [{ id: "processId", type: "string" }]
        }
      },
      {
        id: "processObject",
        label: "Process Object",
        type: "ontology_object",
        required: true,
        ontologyObjectDependency: {
          sourceObjectTypeId: "ProcessObject",
          requiredProperties: [{ id: "portCallId", type: "string" }]
        }
      }
    ],
    changelog: []
  };
}

function registry(): OntologyRegistryResponse {
  const objectType = (id: string, properties: Array<{ id: string; type: "string" }>) => ({
    id,
    label: id,
    description: id,
    category: "Maritime",
    primaryKey: properties[0]!.id,
    displayField: properties[0]!.id,
    dataSources: [],
    properties: properties.map((property) => ({ ...property, label: property.id, required: true })),
    tools: []
  });
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-08-13T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 2,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [
      objectType("PortCallProcessLog", [{ id: "logId", type: "string" }, { id: "processId", type: "string" }]),
      objectType("PortCall", [{ id: "portCallId", type: "string" }])
    ],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  } as OntologyRegistryResponse;
}
