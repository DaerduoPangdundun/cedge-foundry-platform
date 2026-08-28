import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  MarketplaceActionTypePackage,
  MarketplaceCatalogSeed,
  MarketplaceFunctionResolution,
  MarketplaceInstallRequest,
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { listFoundryConfigDrafts } from "../../platform/foundry-config/foundry_config.js";
import {
  installMarketplaceProduct,
  listMarketplaceInstallations,
  preflightMarketplaceProductInstallation
} from "../core/marketplace.js";
import {
  preflightMarketplaceInstallation,
  rewriteMarketplaceActionTypesForFunctions
} from "./marketplace_installation_preflight.js";

describe("Marketplace datasource installation preflight", () => {
  it("rewrites a portable Ontology link endpoint from a typed target process binding", () => {
    const targetRegistry = registry();
    targetRegistry.objectTypes = [{
      id: "PortCall",
      label: "Port call",
      description: "Port call process",
      category: "Maritime",
      primaryKey: "portCallId",
      displayField: "portCallId",
      dataSources: [],
      properties: [
        { id: "portCallId", label: "Port call ID", type: "string", required: true },
        { id: "state", label: "State", type: "string", required: true }
      ],
      tools: []
    }];
    const portable: MarketplaceProduct = {
      ...product(),
      productId: "standard-process-log",
      content: {
        ...product().content,
        ontologyObjects: [],
        ontologyLinks: [{
          definition: {
            id: "process-log-to-process",
            label: "Process Log to Process",
            from: "StandardProcessLog",
            to: "ProcessObject",
            cardinality: "many_to_one",
            joinMethod: "property",
            sourceProperty: "processId",
            targetProperty: "portCallId",
            description: "Each log row belongs to one process Object.",
            dataSources: [],
            resolverTools: [],
            implemented: true
          }
        }],
        dataSources: []
      },
      inputs: [{
        id: "processObject",
        label: "Process Object",
        type: "ontology_object",
        required: true,
        ontologyObjectDependency: {
          sourceObjectTypeId: "ProcessObject",
          requiredProperties: [{ id: "state", type: "string" }]
        }
      }]
    };
    const result = preflightMarketplaceInstallation(
      portable,
      "project-target",
      installRequest({ inputValues: { processObject: "PortCall" } }),
      targetRegistry
    );
    assert.equal(result.response.status, "ready");
    assert.equal(result.ontologyLinks[0]?.definition.from, "StandardProcessLog");
    assert.equal(result.ontologyLinks[0]?.definition.to, "PortCall");
  });

  it("blocks missing bindings and unknown target datasources", () => {
    const missing = preflightMarketplaceInstallation(
      product(),
      "project-target",
      installRequest({ dataSourceBindings: {} }),
      registry()
    );
    assert.equal(missing.response.status, "blocked");
    assert.deepEqual(
      missing.response.issues.map((issue) => issue.code),
      ["missing_data_source_binding"]
    );
    assert.deepEqual(missing.response.dataSourceOptions, [{
      inputId: "data-source:source-inspections",
      candidates: [{
        dataSourceId: "target-inspections",
        label: "Target inspections",
        status: "ready",
        sourceMappingIds: ["target-mapping"]
      }]
    }]);

    const unknown = preflightMarketplaceInstallation(
      product(),
      "project-target",
      installRequest({
        dataSourceBindings: {
          "data-source:source-inspections": {
            dataSourceId: "does-not-exist"
          }
        }
      }),
      registry()
    );
    assert.deepEqual(
      unknown.response.issues.map((issue) => issue.code),
      ["target_data_source_not_found"]
    );
  });

  it("blocks missing columns and physical type conflicts", () => {
    const missingColumn = preflightMarketplaceInstallation(
      product(),
      "project-target",
      installRequest({
        dataSourceBindings: {
          "data-source:source-inspections": {
            dataSourceId: "target-inspections",
            sourceMappingId: "target-mapping",
            columnMappings: { inspection_id: "missing_id" }
          }
        }
      }),
      registry()
    );
    assert.deepEqual(
      missingColumn.response.issues.map((issue) => issue.code),
      ["target_column_not_found"]
    );

    const conflictRegistry = registry();
    conflictRegistry.sourceMappings[0]!.fields[0]!.sourceType = "timestamp";
    const conflict = preflightMarketplaceInstallation(
      product(),
      "project-target",
      installRequest(),
      conflictRegistry
    );
    assert.deepEqual(
      conflict.response.issues.map((issue) => issue.code),
      ["target_column_type_conflict"]
    );
  });

  it("rewrites datasource and column identities only from approved target bindings", () => {
    const targetRegistry = registry();
    targetRegistry.sourceMappings[0]!.status = "mapped";
    const result = preflightMarketplaceInstallation(
      product(),
      "project-target",
      installRequest(),
      targetRegistry
    );

    assert.equal(result.response.status, "ready");
    assert.deepEqual(
      result.ontologyObjects[0]?.definition.dataSources,
      ["target-inspections"]
    );
    assert.equal(
      result.ontologyObjects[0]?.definition.properties[0]?.sourceField,
      "target_inspection_id"
    );
    assert.equal(
      result.ontologyObjects[0]?.definition.sourceBlueprint?.projectId,
      undefined
    );
    assert.deepEqual(result.response.dataSourceResolutions[0]?.objectMappings[0]?.columns, [{
      propertyId: "inspectionId",
      propertyType: "string",
      packagedSourceField: "inspection_id",
      targetSourceField: "target_inspection_id",
      targetSourceType: "string"
    }]);
  });

  it("performs zero installation or draft writes when preflight is blocked", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "marketplace-preflight-zero-write-"));
    const persistence = createMemoryPlatformPersistence();
    const badRegistry = registry();
    badRegistry.sourceMappings[0]!.fields = [];
    try {
      await assert.rejects(
        installMarketplaceProduct(
          appRoot,
          catalog(),
          installRequest(),
          {},
          persistence,
          { projectId: "project-target" },
          { ontologyRegistryForScope: async () => badRegistry }
        ),
        /preflight failed.*no column/
      );
      assert.deepEqual(
        await listMarketplaceInstallations(
          appRoot,
          {},
          persistence,
          { projectId: "project-target" }
        ),
        []
      );
      assert.deepEqual(
        await listFoundryConfigDrafts(
          appRoot,
          { limit: 20, projectId: "project-target" },
          {},
          persistence
        ),
        []
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("resolves the Ontology independently for each target project", async () => {
    const scopes: string[] = [];
    const context = {
      ontologyRegistryForScope: async (scope: { projectId?: string }) => {
        scopes.push(scope.projectId ?? "");
        return registry();
      }
    };
    const first = await preflightMarketplaceProductInstallation(
      catalog(),
      installRequest({ projectId: "project-one" }),
      { projectId: "project-one" },
      context
    );
    const second = await preflightMarketplaceProductInstallation(
      catalog(),
      installRequest({ projectId: "project-two" }),
      { projectId: "project-two" },
      context
    );

    assert.equal(first.status, "ready");
    assert.equal(second.status, "ready");
    assert.deepEqual(scopes, ["project-one", "project-two"]);
  });

  it("rewrites every portable Action Function reference to the installed identity and version", () => {
    const packaged: MarketplaceActionTypePackage = {
      definition: {
        id: "inspection-action",
        version: "1.0.0",
        title: "Inspection action",
        description: "Call a packaged Function",
        operation: "update",
        objectTypes: ["Inspection"],
        ontology: {
          primaryObjectType: "Inspection",
          affectedObjectTypes: ["Inspection"],
          effectObjectTypes: ["Inspection"]
        },
        riskLevel: "medium",
        executionMode: "executor_v0",
        approvalRequired: true,
        realWriteEnvironmentFlag: "TEST",
        parameters: [],
        validationRules: [],
        effects: [
          {
            id: "call-function",
            kind: "function",
            target: "Inspection",
            targetObjectTypeId: "Inspection",
            description: "Call Function",
            function: {
              functionId: "packaged.function",
              version: "1.0.0",
              autoUpgrade: false,
              inputMappings: [],
              provenanceObjectTypeIds: []
            }
          },
          {
            id: "call-webhook",
            kind: "webhook",
            target: "Inspection",
            targetObjectTypeId: "Inspection",
            description: "Call webhook",
            webhook: {
              webhookId: "inspection-webhook",
              mode: "side_effect",
              inputMappings: [],
              inputFunctionId: "packaged.function"
            }
          },
          {
            id: "notify",
            kind: "notify",
            target: "Inspection",
            targetObjectTypeId: "Inspection",
            description: "Notify",
            notification: {
              contentFunctionId: "packaged.function",
              recipients: [{
                source: "function",
                functionId: "packaged.function"
              }]
            }
          }
        ],
        requiredToolboxes: [],
        guardrails: []
      },
      dependencies: {
        ontologyObjectTypeIds: ["Inspection"],
        interfaceIds: [],
        structTypeIds: [],
        functionIds: ["packaged.function"],
        scheduleRids: [],
        workshopModuleIds: []
      }
    };
    const resolution: MarketplaceFunctionResolution = {
      packagedFunctionId: "packaged.function",
      installedFunctionId: "installed.function.v2",
      version: "2.0.0",
      versionMode: "deduplication",
      artifactSha256: "a".repeat(64),
      customAliases: {},
      sourceAliases: {}
    };

    const [rewritten] = rewriteMarketplaceActionTypesForFunctions(
      [packaged],
      [resolution]
    );

    assert.equal(
      rewritten?.definition.effects[0]?.function?.functionId,
      "installed.function.v2"
    );
    assert.equal(rewritten?.definition.effects[0]?.function?.version, "2.0.0");
    assert.equal(
      rewritten?.definition.effects[1]?.webhook?.inputFunctionId,
      "installed.function.v2"
    );
    assert.equal(
      rewritten?.definition.effects[2]?.notification?.contentFunctionId,
      "installed.function.v2"
    );
    assert.equal(
      rewritten?.definition.effects[2]?.notification?.recipients[0]?.functionId,
      "installed.function.v2"
    );
    assert.deepEqual(rewritten?.dependencies.functionIds, ["installed.function.v2"]);
    assert.equal(packaged.definition.effects[0]?.function?.functionId, "packaged.function");
  });

  it("requires a usable upstream resource state and accepts a planned batch upstream", async () => {
    const { catalog: resourceCatalog, upstream, downstream } = resourceDependencyCatalog();
    const request: MarketplaceInstallRequest = {
      productId: downstream.productId,
      projectId: "project-target",
      installedBy: "tester",
      inputValues: { "model-input": "model:shipment-chat" }
    };
    const installation: MarketplaceInstallation = {
      installationId: "model-installation",
      productId: upstream.productId,
      productName: upstream.name,
      version: upstream.version,
      projectId: "project-target",
      projectName: "Target",
      status: "installed",
      installedAt: "2026-08-07T00:00:00.000Z",
      installedBy: "tester",
      inputValues: {},
      generatedDraftIds: [],
      resourceStates: [{
        resourceKey: "model:shipment-chat",
        kind: "model",
        resourceId: "shipment-chat",
        status: "pending"
      }]
    };

    await assert.rejects(
      () => preflightMarketplaceProductInstallation(
        resourceCatalog,
        request,
        { projectId: "project-target" },
        {},
        [installation]
      ),
      /must map to an installed governed upstream output/
    );

    installation.resourceStates = [{
      resourceKey: "model:shipment-chat",
      kind: "model",
      resourceId: "shipment-chat",
      status: "registered"
    }];
    const installed = await preflightMarketplaceProductInstallation(
      resourceCatalog,
      request,
      { projectId: "project-target" },
      {},
      [installation]
    );
    assert.equal(installed.status, "ready");

    const planned = await preflightMarketplaceProductInstallation(
      resourceCatalog,
      request,
      { projectId: "project-target" },
      {},
      [],
      [],
      [upstream]
    );
    assert.equal(planned.status, "ready");
  });
});

function catalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      name: "Local",
      description: "Local",
      kind: "local",
      owner: "platform",
      tags: [],
      updatedAt: "2026-07-28T00:00:00.000Z"
    }],
    products: [product()]
  };
}

function resourceDependencyCatalog(): {
  catalog: MarketplaceCatalogSeed;
  upstream: MarketplaceProduct;
  downstream: MarketplaceProduct;
} {
  const base = product();
  const upstream: MarketplaceProduct = {
    ...base,
    productId: "model-provider",
    name: "Model Provider",
    summary: "Model Provider",
    description: "Model Provider",
    inputs: [],
    content: {
      ...base.content,
      ontologyObjects: [],
      actionTypes: [],
      dataSources: []
    },
    resourceManifest: {
      schemaVersion: 1,
      resources: [{
        kind: "model",
        resourceId: "shipment-chat",
        label: "Shipment Chat",
        required: true,
        strategy: "model_resource_registry",
        dependencies: [],
        model: {
          id: "shipment-chat",
          kind: "chat",
          displayName: "Shipment Chat",
          provider: "openai_compatible",
          model: "shipment-chat-v1",
          capabilities: ["chat"]
        }
      }]
    }
  };
  const downstream: MarketplaceProduct = {
    ...base,
    productId: "model-consumer",
    name: "Model Consumer",
    summary: "Model Consumer",
    description: "Model Consumer",
    inputs: [{
      id: "model-input",
      label: "Model",
      type: "marketplace_resource",
      required: true,
      resourceDependency: {
        sourceResourceKey: "model:shipment-chat",
        requiredKind: "model"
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
        inputId: "model-input",
        sourceResourceKey: "model:shipment-chat",
        upstreamResourceKey: "model:shipment-chat"
      }]
    }]
  };
  return {
    catalog: {
      stores: catalog().stores,
      products: [upstream, downstream]
    },
    upstream,
    downstream
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "inspection-product",
    storeId: "local",
    name: "Inspection Product",
    summary: "Inspection",
    description: "Inspection",
    category: "Ontology",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-07-28T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [{
        datasourceMode: "batch",
        definition: {
          id: "Inspection",
          label: "Inspection",
          description: "Inspection",
          category: "Quality",
          primaryKey: "inspectionId",
          displayField: "inspectionId",
          dataSources: ["source-inspections"],
          properties: [{
            id: "inspectionId",
            label: "Inspection ID",
            type: "string",
            required: true,
            sourceField: "inspection_id"
          }],
          tools: [],
          sourceBlueprint: {
            kind: "batch",
            projectId: "source-project"
          }
        }
      }],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "data-source:source-inspections",
      label: "Inspection datasource",
      type: "data_source",
      required: true,
      dataSourceDependency: {
        sourceDataSourceId: "source-inspections",
        objectMappings: [{
          objectTypeId: "Inspection",
          sourceMappingId: "source-mapping",
          columns: [{
            propertyId: "inspectionId",
            propertyType: "string",
            sourceField: "inspection_id",
            sourceType: "string",
            nullable: false
          }]
        }]
      }
    }],
    changelog: []
  };
}

function installRequest(
  overrides: Partial<MarketplaceInstallRequest> = {}
): MarketplaceInstallRequest {
  return {
    idempotencyKey: "preflight-install-request-0001",
    productId: "inspection-product",
    projectId: "project-target",
    installedBy: "preflight-test",
    activationMode: "draft_only",
    dataSourceBindings: {
      "data-source:source-inspections": {
        dataSourceId: "target-inspections",
        sourceMappingId: "target-mapping",
        columnMappings: {
          inspection_id: "target_inspection_id"
        }
      }
    },
    ...overrides
  };
}

function registry(): OntologyRegistryResponse {
  return {
    dataSources: [{
      id: "target-inspections",
      label: "Target inspections",
      kind: "dataset",
      status: "ready",
      description: "Target inspections",
      evidence: []
    }],
    sourceMappings: [{
      id: "target-mapping",
      label: "Target mapping",
      description: "Target mapping",
      sourceId: "target-source",
      artifactId: "target-artifact",
      entityId: "target-entity",
      dataSourceId: "target-inspections",
      fieldFingerprint: "target-v1",
      status: "ready",
      targetObjectTypeId: "Inspection",
      fields: [{
        sourceField: "target_inspection_id",
        sourceType: "string",
        targetPropertyId: "inspectionId",
        nullable: false
      }],
      evidence: []
    }]
  } as unknown as OntologyRegistryResponse;
}
