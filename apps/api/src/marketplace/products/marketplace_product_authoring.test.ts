import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse,
} from "#shared/actions";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type {
  MarketplacePipelinePackage,
  MarketplaceProduct,
  MarketplaceVertexGraphPackage,
} from "#shared/marketplace";
import type { FoundryConfigDraftCreateRequest, FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { SimulationScenario } from "#shared/simulation";
import { createVertexGraphDocument } from "#shared/vertex";
import {
  normalizeWorkshopDraftPayload,
  type WorkshopPublishedAppRecord,
} from "#shared/workshop";
import { listCodeRepositoryTemplates } from "../../code/repositories/repository_templates.js";
import type {
  PlatformFoundryConfigService,
  PlatformWorkshopService,
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { marketplaceProjectFileAuthoringOptions } from "./marketplace_project_file_authoring.js";
import {
  marketplaceProductAuthoringOptions,
  marketplaceProductResourceOutputOptions,
  previewMarketplaceProduct,
} from "./marketplace_product_authoring.js";

describe("Marketplace product authoring", () => {
  it("authors a portable Pipeline package as an installable product output", () => {
    const packaged = pipelinePackage();
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        pipelinePackages: [packaged],
      },
      [],
      undefined,
      undefined,
    );

    assert.equal(preview.validation.ok, true, preview.validation.issues.join(" "));
    assert.deepEqual(preview.product.content.pipelinePackages, [packaged]);
    assert.deepEqual(
      preview.product.resourceManifest?.resources.map((resource) => ({
        kind: resource.kind,
        resourceId: resource.resourceId,
        strategy: resource.strategy,
      })),
      [{
        kind: "data_pipeline",
        resourceId: "quality-seed-pipeline",
        strategy: "pipeline_project_resource_registry",
      }],
    );
  });

  it("refreshes strict source-folder outputs through the full authoring service", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "marketplace-strict-folder-"));
    try {
      let resourceUpdatedAt = "2026-08-14T00:00:00.000Z";
      const projectResources = {
        listResources: async () => ({
          ok: true,
          kind: "platform_project_resources",
          generatedAt: resourceUpdatedAt,
          total: 2,
          items: [
            {
              resourceId: "source",
              projectId: "project-quality",
              name: "Source",
              kind: "folder",
              resourceType: "folder",
              status: "active",
              icon: "folder-close",
              createdAt: "2026-08-14T00:00:00.000Z",
              createdBy: "author",
              updatedAt: resourceUpdatedAt,
              updatedBy: "author",
              tags: [],
            },
            {
              resourceId: "quality-app",
              projectId: "project-quality",
              name: "Quality app",
              kind: "link",
              resourceType: "workshop",
              status: "active",
              icon: "application",
              createdAt: "2026-08-14T00:00:00.000Z",
              createdBy: "author",
              updatedAt: resourceUpdatedAt,
              updatedBy: "author",
              tags: [],
              metadata: { parentFolderId: "source" },
            },
          ],
          page: { limit: 100, nextCursor: null }}),
      } as unknown as PlatformProjectService;
      const workshop = {
        listPublishedApps: async () => [publishedApplication()],
      } as unknown as PlatformWorkshopService;
      const service = createMarketplaceService(
        appRoot,
        {
          stores: [{
            storeId: "local",
            projectId: "project-quality",
            name: "Local",
            description: "Local store",
            kind: "local",
            owner: "owner",
            tags: [],
            mavenGroup: "com.palantirfoundry.acme.operations.local",
            updatedAt: "2026-08-14T00:00:00.000Z",
          }],
          products: [],
        },
        { namespace: "strict-folder-authoring-test" },
        createMemoryPlatformPersistence(),
        {
          actions: actionRegistry,
          ontology: ontologyRegistry,
          projectResources,
          workshop,
        },
      );
      const access = marketplaceTestProjectAccess("preview strict folder product");
      const body = {
        ...request(),
        workshopAppIds: ["forged-manual-selection"],
        sourceFolderTracking: { mode: "strict" as const, folderId: "source" },
      };
      const first = await service.previewProduct(body, { projectId: "project-quality" }, access);
      assert.equal(first.validation.ok, true, first.validation.issues.join(" "));
      assert.deepEqual(first.product.content.workshopModules, ["quality-app"]);
      assert.equal(first.product.devops?.folderTracking, "strict");
      assert.equal(first.product.devops?.sourceFolder?.folderId, "source");
      assert.deepEqual(first.product.devops?.sourceFolder?.discoveredResourceIds, ["quality-app"]);
      assert.equal(first.product.devops?.mavenCoordinate?.artifactId, "quality-product");

      const tracked = await service.previewProduct({
        ...request(),
        sourceFolderTracking: { mode: "tracked", folderId: "source" },
      }, { projectId: "project-quality" }, access);
      assert.equal(tracked.validation.ok, true, tracked.validation.issues.join(" "));
      assert.equal(tracked.product.devops?.folderTracking, "loose");
      assert.equal(tracked.product.devops?.sourceFolder?.folderId, "source");
      assert.deepEqual(tracked.product.content.workshopModules, ["quality-app"]);

      resourceUpdatedAt = "2026-08-14T01:00:00.000Z";
      const refreshed = await service.previewProduct(body, { projectId: "project-quality" }, access);
      assert.notEqual(
        refreshed.product.devops?.sourceFolder?.snapshotDigest,
        first.product.devops?.sourceFolder?.snapshotDigest,
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("derives the Maven coordinate from store governance and rejects forged strict tracking", () => {
    const store = {
      storeId: "local",
      projectId: "project-quality",
      name: "Local",
      description: "Local store",
      kind: "local" as const,
      owner: "owner",
      tags: [],
      mavenGroup: "com.palantirfoundry.acme.operations.local",
      updatedAt: "2026-08-14T00:00:00.000Z",
    };
    const preview = previewMarketplaceProduct(
      request(),
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      store,
    );
    assert.equal(preview.validation.ok, true, preview.validation.issues.join(" "));
    assert.deepEqual(preview.product.devops, {
      folderTracking: "loose",
      mavenCoordinate: {
        groupId: "com.palantirfoundry.acme.operations.local",
        artifactId: "quality-product",
      },
    });

    const forged = previewMarketplaceProduct(
      {
        ...request(),
        devops: {
          folderTracking: "strict",
          mavenCoordinate: { groupId: "com.attacker.fake", artifactId: "different" },
        },
      },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      store,
    );
    assert.equal(forged.validation.ok, false);
    assert.match(forged.validation.issues.join(" "), /Strict folder tracking requires/u);
    assert.match(forged.validation.issues.join(" "), /must be derived/u);
    assert.equal(forged.product.devops?.folderTracking, "loose");
  });

  it("rejects a new draft that reuses an existing product version coordinate", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "marketplace-duplicate-version-"));
    try {
      const store = {
        storeId: "local",
        projectId: "project-quality",
        name: "Local",
        description: "Local store",
        kind: "local" as const,
        owner: "owner",
        tags: [],
        updatedAt: "2026-08-14T00:00:00.000Z",
      };
      const product = previewMarketplaceProduct(
        request(),
        [publishedApplication()],
        actionRegistry(),
        ontologyRegistry(),
      ).product;
      const service = createMarketplaceService(
        appRoot,
        {
          stores: [store],
          products: [product],
          productVersions: [{
            productId: product.productId,
            version: product.version,
            releaseChannel: product.releaseChannel,
            status: "available",
            publishedAt: product.updatedAt,
            product,
          }],
        },
        { namespace: "duplicate-product-version-test" },
        createMemoryPlatformPersistence(),
        {
          actions: actionRegistry,
          ontology: ontologyRegistry,
          workshop: { listPublishedApps: async () => [publishedApplication()] } as unknown as PlatformWorkshopService,
        },
      );
      const preview = await service.previewProduct(
        request(),
        { projectId: "project-quality" },
        marketplaceTestProjectAccess("preview duplicate product version"),
      );
      assert.equal(preview.validation.ok, false);
      assert.match(preview.validation.issues.join(" "), /already exists/u);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("accepts only the official hierarchical product release channels", () => {
    const preview = previewMarketplaceProduct(
      { ...request(), releaseChannel: "beta" },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );
    assert.equal(preview.validation.ok, false);
    assert.match(preview.validation.issues.join(" "), /Release, Pre-Stable, or Stable/u);

    const invalidVersion = previewMarketplaceProduct(
      { ...request(), version: "next" },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );
    assert.equal(invalidVersion.validation.ok, false);
    assert.match(invalidVersion.validation.issues.join(" "), /semantic versioning/u);
  });

  it("offers and packages governed Vertex graphs with typed Ontology inputs", () => {
    const packaged = vertexGraphPackage();
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      ontologyRegistry(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      packaged ? [packaged] : [],
    );
    assert.deepEqual(
      options.vertexGraphs?.map((option) => option.id),
      ["inspection-network"],
    );

    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        vertexGraphs: ["inspection-network"],
      },
      [],
      undefined,
      ontologyRegistry(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [packaged],
    );

    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.equal(
      preview.product.content.vertexGraphPackages?.[0]?.graphId,
      "inspection-network",
    );
    assert.deepEqual(
      preview.product.inputs.map((input) => input.id),
      ["ontology-object:Inspection"],
    );
    assert.equal(
      preview.product.resourceManifest?.resources.some(
        (resource) =>
          resource.kind === "vertex_graph" &&
          resource.strategy === "vertex_graph_registry",
      ),
      true,
    );
  });

  it("gives legacy or duplicated Workshop app IDs stable distinct module identities", () => {
    const first = {
      ...publishedApplication(),
      draftId: "readiness-draft",
      appId: "workshop",
      title: "Readiness",
    };
    const second = {
      ...publishedApplication(),
      draftId: "statistics-draft",
      appId: "workshop",
      title: "Statistics",
    };

    assert.deepEqual(
      marketplaceProductAuthoringOptions([first, second]).map(
        (application) => application.appId,
      ),
      ["workshop:readiness-draft", "workshop:statistics-draft"],
    );
  });

  it("uses a published Workshop application as the parent of selected Actions", () => {
    const preview = previewMarketplaceProduct(
      request(),
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );

    assert.equal(preview.validation.ok, true);
    assert.equal(preview.product.installationMode, "singleton");
    assert.deepEqual(preview.product.content.workshopModules, ["quality-app"]);
    assert.deepEqual(
      preview.product.content.actionTypes[0]?.dependencies.workshopModuleIds,
      ["quality-app"],
    );
    assert.deepEqual(preview.dependencies.ontologyObjectTypeIds, [
      "Inspection",
    ]);
    assert.equal(
      preview.product.content.ontologyObjects[0]?.datasourceMode,
      "batch",
    );
    assert.deepEqual(preview.product.content.toolboxes, []);
    assert.deepEqual(preview.product.inputs, [
      {
        id: "data-source:inspection-batch",
        label: "Datasource for inspection-batch",
        type: "data_source",
        required: true,
        description:
          "Select a ready datasource in the target project and review its column mappings.",
        dataSourceDependency: {
          sourceDataSourceId: "inspection-batch",
          objectMappings: [
            {
              objectTypeId: "Inspection",
              sourceMappingId: "inspection-source-mapping",
              columns: [
                {
                  propertyId: "inspectionId",
                  propertyType: "string",
                  sourceField: "inspection_id",
                  sourceType: "string",
                  nullable: false,
                },
              ],
            },
          ],
        },
      },
    ]);
  });

  it("preserves preset authoring on inferred inputs and refreshes source values", () => {
    const initial = previewMarketplaceProduct(
      request(),
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );
    const inferredInput = initial.product.inputs[0]!;
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        inputs: [{
          ...inferredInput,
          presetPolicy: {
            method: "source",
            presets: [{ id: "source", label: "Source datasource", value: "stale" }],
            defaultPresetId: "source",
            allowCustomValues: false,
          },
        }],
      },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );

    assert.equal(preview.validation.ok, true, preview.validation.issues.join(" "));
    assert.deepEqual(preview.product.inputs[0]?.presetPolicy, {
      method: "source",
      presets: [{
        id: "source",
        label: "Source datasource",
        value: "inspection-batch",
        locator: { kind: "resource_id", value: "inspection-batch" },
      }],
      defaultPresetId: "source",
      allowCustomValues: false,
    });
  });

  it("promotes selected Action toolbox requirements into governed Marketplace outputs", () => {
    const action = actionRegistry();
    action.actionTypes[0]!.requiredToolboxes = [
      "platform.core",
      "platform.core",
    ];
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        manualActionTypeIds: ["review_inspection"],
      },
      [],
      action,
      ontologyRegistry(),
    );

    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.deepEqual(preview.product.content.toolboxes, ["platform.core"]);
    assert.equal(
      preview.product.resourceManifest?.resources.some(
        (resource) =>
          resource.kind === "toolbox" &&
          resource.resourceId === "platform.core",
      ),
      true,
    );
  });

  it("packages a manually selected Action without requiring a Workshop application", () => {
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        manualActionTypeIds: ["review_inspection"],
      },
      [],
      actionRegistry(),
      ontologyRegistry(),
    );

    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.deepEqual(preview.product.content.workshopModules, []);
    assert.deepEqual(
      preview.product.content.actionTypes[0]?.dependencies.workshopModuleIds,
      [],
    );
  });

  it("externalizes a selected Action dependency as a typed Ontology input", () => {
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        externalOntologyObjectTypeIds: ["Inspection"],
      },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );

    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.deepEqual(preview.product.content.ontologyObjects, []);
    assert.deepEqual(preview.dependencies.externalOntologyObjectTypeIds, [
      "Inspection",
    ]);
    assert.deepEqual(preview.product.inputs, [
      {
        id: "ontology-object:Inspection",
        label: "Ontology object type for Inspection",
        type: "ontology_object",
        required: true,
        description:
          "Select a compatible Ontology object type in the target project.",
        ontologyObjectDependency: {
          sourceObjectTypeId: "Inspection",
          requiredProperties: [{ id: "inspectionId", type: "string" }],
        },
      },
    ]);
  });

  it("fails closed when an Action is not referenced by the selected application", () => {
    const preview = previewMarketplaceProduct(
      { ...request(), actionTypeIds: ["unrelated_action"] },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
    );

    assert.equal(preview.validation.ok, false);
    assert.match(
      preview.validation.issues.join(" "),
      /not referenced by a selected Workshop application/,
    );
    assert.match(
      preview.validation.issues.join(" "),
      /not found in the active registry/,
    );
  });

  it("fails authoring when a packaged source field lacks source-mapping evidence", () => {
    const ontology = ontologyRegistry();
    ontology.sourceMappings[0]!.fields = [];
    const preview = previewMarketplaceProduct(
      request(),
      [publishedApplication()],
      actionRegistry(),
      ontology,
    );

    assert.equal(preview.validation.ok, false);
    assert.match(
      preview.validation.issues.join(" "),
      /source field 'inspection_id' is not evidenced/,
    );
  });

  it("exports portable definitions without weakening package validation", () => {
    const scopedAction = {
      ...actionType(),
      projectId: "project-quality",
      resourceId: "action-resource",
      resourceType: "action_type",
      projectBinding: {
        projectId: "project-quality",
        source: "foundry_config",
      },
    };
    const scopedOntology = ontologyRegistry();
    scopedOntology.objectTypes = scopedOntology.objectTypes.map(
      (objectType) => ({
        ...objectType,
        projectId: "project-quality",
        resourceId: `object-${objectType.id}`,
        resourceType: "ontology_object_type",
        projectBinding: {
          projectId: "project-quality",
          source: "foundry_config",
        },
      }),
    );

    const preview = previewMarketplaceProduct(
      request(),
      [publishedApplication()],
      { ...actionRegistry(), actionTypes: [scopedAction] },
      scopedOntology,
    );

    assert.equal(preview.validation.ok, true);
    assert.equal(
      preview.product.content.actionTypes[0]?.definition.projectId,
      undefined,
    );
    assert.equal(
      preview.product.content.actionTypes[0]?.definition.projectBinding,
      undefined,
    );
    assert.equal(
      preview.product.content.ontologyObjects[0]?.definition.projectId,
      undefined,
    );
    assert.equal(
      preview.product.content.ontologyObjects[0]?.definition.projectBinding,
      undefined,
    );
    assert.equal(scopedAction.projectId, "project-quality");
    assert.equal(scopedOntology.objectTypes[0]?.projectId, "project-quality");
  });

  it("carries a portable model resource through authoring and validates its package boundary", () => {
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        resourceManifest: {
          schemaVersion: 1,
          resources: [
            {
              kind: "model",
              resourceId: "quality-chat",
              label: "Quality Chat",
              required: true,
              strategy: "model_resource_registry",
              dependencies: [],
              model: {
                id: "quality-chat",
                kind: "chat",
                displayName: "Quality Chat",
                provider: "openai_compatible",
                model: "quality-chat-v1",
                capabilities: ["chat", "tools"],
              },
            },
          ],
        },
      },
      [publishedApplication()],
      actionRegistry(),
      ontologyRegistry(),
      modelResourceRegistry(),
    );

    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.equal(
      preview.product.resourceManifest?.resources.some(
        (resource) =>
          resource.kind === "model" && resource.resourceId === "quality-chat",
      ),
      true,
    );
  });

  it("allows a model-only product without unrelated Action or Ontology registries", () => {
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        actionTypeIds: [],
        manualActionTypeIds: [],
        ontologyObjectTypeIds: [],
        resourceManifest: {
          schemaVersion: 1,
          resources: [
            {
              kind: "model",
              resourceId: "quality-chat",
              label: "Quality Chat",
              required: true,
              strategy: "model_resource_registry",
              dependencies: [],
              model: {
                id: "quality-chat",
                kind: "chat",
                displayName: "Quality Chat",
                provider: "openai_compatible",
                model: "quality-chat-v1",
                capabilities: ["chat"],
              },
            },
          ],
        },
      },
      [],
      undefined,
      undefined,
      modelResourceRegistry(),
    );

    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.equal(preview.product.content.actionTypes.length, 0);
    assert.equal(preview.product.content.ontologyObjects.length, 0);
  });

  it("offers portable published Agents and Chatbots without project bindings", () => {
    const standardAgent = publishedAgent("agent-quality", "standard");
    const chatbot = publishedAgent("chatbot-quality", "assist");
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      undefined,
      [standardAgent, chatbot],
    );
    assert.deepEqual(
      options.agents?.map((option) => option.id),
      ["agent-quality"],
    );
    assert.deepEqual(
      options.chatbots?.map((option) => option.id),
      ["chatbot-quality"],
    );
    assert.equal(
      (
        options.agents?.[0]?.agent as unknown as
          Record<string, unknown> | undefined
      )?.projectId,
      undefined,
    );

    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        resourceManifest: {
          schemaVersion: 1,
          resources: [
            {
              kind: "chatbot",
              resourceId: "chatbot-quality",
              label: "Quality chatbot",
              required: true,
              strategy: "agent_draft_registry",
              dependencies: [],
              agent: options.chatbots![0]!.agent!,
            },
          ],
        },
      },
      [],
      undefined,
      undefined,
      undefined,
      [chatbot],
    );
    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
  });

  it("does not offer unsupported Data Connection sources as product outputs", () => {
    const registry = dataConnectionRegistryWithObjects();
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      undefined,
      undefined,
      registry,
    );
    assert.equal(options.dataSources, undefined);
    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        dataSources: [registry.sources[0]!.id],
      },
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      registry,
    );
    assert.equal(preview.validation.ok, false);
    assert.match(
      preview.validation.issues.join(" "),
      /Data Connection source outputs are not supported/,
    );
  });

  it("offers portable Simulation scenarios and strips source-project bindings", () => {
    const scenario = simulationScenario();
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [scenario],
    );
    const option = options.scenarios?.[0];
    assert.ok(option?.scenario);
    assert.equal(option.kind, "scenario");

    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        scenarios: [option.id],
      },
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [scenario],
    );
    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.deepEqual(preview.product.content.scenarios, []);
    assert.deepEqual(preview.product.content.scenarioPackages, [
      option.scenario,
    ]);
    assert.equal(
      preview.product.resourceManifest?.resources.find(
        (resource) => resource.kind === "scenario",
      )?.strategy,
      "simulation_scenario_registry",
    );
    assert.equal("projectId" in option.scenario, false);
    assert.equal(option.scenario.parameters.__marketplace, undefined);
  });

  it("offers governed Code repository templates and packages their registry contract", () => {
    const template = listCodeRepositoryTemplates().find(
      (candidate) => candidate.templateId === "function-typescript",
    );
    assert.ok(template);
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [template],
    );
    const option = options.codeTemplates?.[0];
    assert.ok(option?.codeTemplate);
    assert.equal(option.kind, "code_template");

    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        codeTemplates: [option.id],
      },
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [template],
    );
    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.deepEqual(preview.product.content.codeTemplates, []);
    assert.deepEqual(preview.product.content.codeTemplatePackages, [
      option.codeTemplate,
    ]);
    assert.equal(
      preview.product.resourceManifest?.resources.find(
        (resource) => resource.kind === "code_template",
      )?.strategy,
      "code_repository_template_registry",
    );
  });

  it("offers active project repositories as source-code outputs", () => {
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [
        {
          repoId: "application-source",
          name: "Application source",
          description: "Source-only Marketplace output",
          branch: "master",
          root: "postgres://application-source",
          managed: true,
          provider: "postgres",
          kind: "application",
          status: "active",
          languages: ["typescript"],
          capabilities: ["file read/write"],
          updatedAt: "2026-08-13T00:00:00.000Z",
          projectId: "project-quality",
        },
      ],
    );
    assert.equal(options.codeTemplates?.[0]?.id, "application-source");
    assert.equal(options.codeTemplates?.[0]?.sourceCode, true);
    assert.equal(options.codeTemplates?.[0]?.codeTemplate, undefined);
  });

  it("offers portable project media and document files as governed outputs", () => {
    const media = {
      mediaId: "media-port-readiness",
      name: "Port readiness diagram",
      fileName: "port-readiness.png",
      mimeType: "image/png",
      mediaKind: "image" as const,
      contentBase64: "aGVsbG8=",
    };
    const document = {
      documentId: "document-port-readiness",
      name: "Port readiness notes",
      fileName: "port-readiness.txt",
      mimeType: "text/plain",
      contentBase64: "aGVsbG8=",
    };
    const options = marketplaceProductResourceOutputOptions(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [media],
      [document],
    );
    const mediaOption = options.media?.[0];
    const documentOption = options.documents?.[0];
    assert.ok(mediaOption?.media);
    assert.ok(documentOption?.document);
    assert.equal(mediaOption.kind, "media");
    assert.equal(documentOption.kind, "document");

    const preview = previewMarketplaceProduct(
      {
        ...request(),
        workshopAppIds: [],
        media: [media.mediaId],
        documents: [document.documentId],
      },
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [media],
      [document],
    );
    assert.equal(
      preview.validation.ok,
      true,
      preview.validation.issues.join(" "),
    );
    assert.deepEqual(preview.product.content.media, []);
    assert.deepEqual(preview.product.content.documents, []);
    assert.deepEqual(preview.product.content.mediaPackages, [media]);
    assert.deepEqual(preview.product.content.documentPackages, [document]);
    assert.equal(
      preview.product.resourceManifest?.resources.find(
        (resource) => resource.kind === "media",
      )?.strategy,
      "project_resource_file_registry",
    );
    assert.equal(
      preview.product.resourceManifest?.resources.find(
        (resource) => resource.kind === "document",
      )?.strategy,
      "project_resource_file_registry",
    );
  });

  it("discovers governed project files beyond the first bounded resource page", async () => {
    const seenCursors: Array<string | undefined> = [];
    const projects = {
      listResources: async (_projectId: string, options: { cursor?: string }) => {
        seenCursors.push(options.cursor);
        if (!options.cursor) {
          return {
            ok: true,
            kind: "platform_project_resources",
            generatedAt: "2026-08-14T00:00:00.000Z",
            total: 201,
            page: { limit: 100, nextCursor: "page-2" },
            items: [],
          };
        }
        return {
          ok: true,
          kind: "platform_project_resources",
          generatedAt: "2026-08-14T00:00:00.000Z",
          total: 201,
          items: [{
            resourceId: "late-file-resource",
            projectId: "project-quality",
            name: "Late evidence",
            kind: "file",
            resourceType: "file",
            status: "active",
            icon: "document",
            createdAt: "2026-08-14T00:00:00.000Z",
            createdBy: "author",
            updatedAt: "2026-08-14T00:00:00.000Z",
            updatedBy: "author",
            tags: [],
          }],
          page: { limit: 100, nextCursor: null }};
      },
      listResourceFiles: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-08-14T00:00:00.000Z",
    total: 1,
    items: [{
            fileId: "evidence-file",
            fileName: "evidence.txt",
            mimeType: "text/plain",
            sizeBytes: 12,
        }],
    page: { limit: 500, nextCursor: null }
}),
    } as unknown as PlatformProjectService;

    const options = await marketplaceProjectFileAuthoringOptions(
      projects,
      "project-quality",
      {},
      marketplaceTestProjectAccess("list paginated project files"),
    );
    assert.deepEqual(seenCursors, [undefined, "page-2"]);
    assert.equal(options.documentPackages[0]?.documentId, "late-file-resource:evidence-file");
  });

  it("stores authoring output as a review draft and exposes only published product drafts", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "marketplace-authoring-"));
    try {
      const authored = previewMarketplaceProduct(
        request(),
        [publishedApplication()],
        actionRegistry(),
        ontologyRegistry(),
      ).product;
      let createdPayload: Record<string, unknown> | undefined;
      let publishedListOptions: Record<string, unknown> | undefined;
      const publishedDraft = {
        draftId: "published-marketplace-product",
        kind: "workspace",
        title: "Published quality product",
        status: "published",
        createdAt: "2026-07-28T00:00:00.000Z",
        updatedAt: "2026-07-28T00:00:00.000Z",
        createdBy: "author",
        projectId: "project-quality",
        payload: { marketplaceProduct: authored },
        notes: [],
      } as const;
      const foundryConfig = {
        forTenant: () => foundryConfig,
        listPublishedDrafts: async (options: Record<string, unknown>) => {
          publishedListOptions = options;
          return [publishedDraft];
        },
        createDraft: async (body: { payload?: unknown }) => {
          createdPayload = body.payload as Record<string, unknown>;
          return {
            draft: {
              ...publishedDraft,
              draftId: "marketplace-product-review",
              status: "draft",
              payload: createdPayload,
            },
          };
        },
      } as unknown as PlatformFoundryConfigService;
      const workshop = {
        listPublishedApps: async () => [publishedApplication()],
      } as unknown as PlatformWorkshopService;
      const service = createMarketplaceService(
        appRoot,
        {
          stores: [
            {
              storeId: "local",
              projectId: "project-quality",
              name: "Local",
              description: "Local store",
              kind: "local",
              owner: "platform",
              tags: [],
              requireApprovalForNewVersions: true,
              updatedAt: "2026-07-28T00:00:00.000Z",
            },
          ],
          products: [],
        },
        { namespace: "marketplace-authoring-test" },
        createMemoryPlatformPersistence(),
        {
          actions: actionRegistry,
          ontology: ontologyRegistry,
          foundryConfig,
          workshop,
          tenant: {
            organizationId: "org-marketplace-authoring",
            spaceId: "space-marketplace-authoring",
          },
        },
      );

      assert.equal(
        (await service.product("quality-product")).name,
        "Quality Product",
      );
      const targetCatalog = await service.catalog({
        projectId: "project-target",
      });
      assert.equal(
        targetCatalog.products.some(
          (product) => product.productId === "quality-product",
        ),
        true,
      );
      assert.equal(publishedListOptions?.projectId, undefined);
      assert.deepEqual(publishedListOptions?.payloadKeys, [
        "marketplaceProduct",
        "marketplaceStore",
        "marketplaceRemoteStorePolicy",
        "marketplaceProductVersionPolicy",
        "marketplaceProductLifecyclePolicy",
        "marketplaceAutoUpgradePolicy",
      ]);
      const draft = await service.createProductDraft(
        { ...request(), version: "1.0.1", createdBy: "author" },
        { projectId: "project-quality" },
      );
      assert.equal(draft.draft.status, "draft");
      assert.deepEqual(
        (
          createdPayload?.marketplaceProduct as {
            content: { workshopModules: string[] };
          }
        ).content.workshopModules,
        ["quality-app"],
      );
      assert.deepEqual(createdPayload?.marketplaceProductPublicationPolicy, {
        schemaVersion: "marketplace-product-publication-policy/v1",
        storeId: "local",
        requireSeparateApprover: true,
      });
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("persists and publishes a multi-product draft group through Foundry Config in dependency order", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "marketplace-draft-group-"));
    try {
      const drafts: FoundryConfigDraftRecord[] = [];
      const publishCalls: string[] = [];
      const foundryConfig = {
        forTenant: () => foundryConfig,
        listPublishedDrafts: async () => [],
        listDrafts: async (options: {
          projectId?: string;
          resourceId?: string;
          resourceType?: string;
        }) => drafts.filter((draft) =>
          (!options.projectId || draft.projectId === options.projectId)
          && (!options.resourceId || draft.resourceId === options.resourceId)
          && (!options.resourceType || draft.resourceType === options.resourceType)
        ),
        createDrafts: async (bodies: readonly FoundryConfigDraftCreateRequest[]) => {
          const created = bodies.map((body, index) => ({
            draftId: `group-draft-${index + 1}`,
            kind: body.kind ?? "workspace",
            title: body.title ?? "Product draft",
            status: "draft",
            revision: 1,
            createdAt: "2026-08-14T00:00:00.000Z",
            updatedAt: "2026-08-14T00:00:00.000Z",
            createdBy: body.createdBy ?? "author",
            projectId: body.projectId,
            resourceId: body.resourceId,
            resourceType: body.resourceType,
            payload: body.payload,
            notes: body.notes ?? [],
          } as FoundryConfigDraftRecord));
          drafts.push(...created);
          return { drafts: created };
        },
        publishDraft: async (draftId: string) => {
          publishCalls.push(draftId);
          const index = drafts.findIndex((draft) => draft.draftId === draftId);
          const published = {
            ...drafts[index]!,
            status: "published" as const,
            publishedAt: "2026-08-14T01:00:00.000Z",
            publishedBy: "release-owner",
          };
          drafts[index] = published;
          return { draft: published };
        },
      } as unknown as PlatformFoundryConfigService;
      const workshop = {
        listPublishedApps: async () => [publishedApplication()],
      } as unknown as PlatformWorkshopService;
      const service = createMarketplaceService(
        appRoot,
        {
          stores: [{
            storeId: "local",
            projectId: "project-quality",
            name: "Local",
            description: "Local store",
            kind: "local",
            owner: "platform",
            tags: [],
            updatedAt: "2026-08-14T00:00:00.000Z",
          }],
          products: [],
        },
        { namespace: "marketplace-draft-group-test" },
        createMemoryPlatformPersistence(),
        {
          actions: actionRegistry,
          ontology: ontologyRegistry,
          foundryConfig,
          workshop,
          modelResources: {
            registry: async () => modelResourceRegistry(),
          } as never,
        },
      );
      const created = await service.createProductDraftGroup!({
        groupId: "quality-suite",
        storeId: "local",
        title: "Quality suite",
        createdBy: "author",
        products: [
          {
            ...request(),
            productId: "quality-application",
            name: "Quality Application",
            version: "2.0.0",
            inputs: [{
              id: "quality-model",
              label: "Quality model",
              type: "marketplace_resource" as const,
              required: true,
              resourceDependency: {
                sourceResourceKey: "model:quality-chat",
                requiredKind: "model" as const,
              },
            }],
          },
          {
            ...request(),
            productId: "quality-model",
            name: "Quality Model",
            version: "2.0.0",
            workshopAppIds: [],
            resourceManifest: {
              schemaVersion: 1 as const,
              resources: [{
                kind: "model" as const,
                resourceId: "quality-chat",
                label: "Quality Chat",
                required: true,
                strategy: "model_resource_registry" as const,
                dependencies: [],
                model: {
                  id: "quality-chat",
                  kind: "chat" as const,
                  displayName: "Quality Chat",
                  provider: "openai_compatible" as const,
                  model: "quality-chat-v1",
                  capabilities: ["chat" as const],
                },
              }],
            },
          },
        ],
      }, { projectId: "project-quality" });
      assert.equal(created.drafts.length, 2);
      assert.deepEqual(created.group.publishOrder, ["quality-model", "quality-application"]);
      assert.equal(created.drafts.every((draft) => draft.resourceId === "quality-suite"), true);
      assert.equal((await service.productDraftGroups!({ projectId: "project-quality" })).groups.length, 1);

      const published = await service.publishProductDraftGroup!(
        "quality-suite",
        { actor: "release-owner", changeTicket: "REL-42" },
        { projectId: "project-quality" },
      );
      assert.equal(published.ok, true);
      assert.equal(published.group.status, "published");
      assert.deepEqual(publishCalls, ["group-draft-1", "group-draft-2"]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("resolves authoring Actions from the exact tenant and project scope", async () => {
    const appRoot = await mkdtemp(
      join(tmpdir(), "marketplace-scoped-actions-"),
    );
    try {
      let resolvedScope: unknown;
      let ontologyScope: unknown;
      const workshop = {
        listPublishedApps: async () => [publishedApplication()],
      } as unknown as PlatformWorkshopService;
      const service = createMarketplaceService(
        appRoot,
        { stores: [], products: [] },
        { namespace: "marketplace-scoped-actions-test" },
        createMemoryPlatformPersistence(),
        {
          tenant: {
            organizationId: "organization-one",
            spaceId: "space-one",
          },
          actions: () =>
            ({ actionTypes: [] }) as unknown as ActionTypeRegistryResponse,
          actionRegistryForScope: async (scope) => {
            resolvedScope = scope;
            return actionRegistry();
          },
          ontologyRegistryForScope: async (scope) => {
            ontologyScope = scope;
            return ontologyRegistry();
          },
          ontology: ontologyRegistry,
          workshop,
        },
      );

      const preview = await service.previewProduct(request(), {
        projectId: "project-quality",
      });

      assert.equal(preview.validation.ok, true);
      assert.deepEqual(resolvedScope, {
        organizationId: "organization-one",
        spaceId: "space-one",
        projectId: "project-quality",
      });
      assert.deepEqual(ontologyScope, resolvedScope);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("packages cross-store links only from the downstream store configuration", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "marketplace-cross-store-authoring-"));
    try {
      const upstream: MarketplaceProduct = {
        productId: "inspection-ontology",
        storeId: "shared-store",
        name: "Inspection ontology",
        summary: "Inspection ontology",
        description: "Inspection ontology",
        category: "Ontology",
        version: "1.0.0",
        releaseChannel: "stable",
        icon: "diagram-tree",
        tags: [],
        updatedAt: "2026-08-14T00:00:00.000Z",
        builder: "test",
        content: {
          ontologyObjects: [{
            definition: ontologyRegistry().objectTypes[0]!,
            datasourceMode: "batch",
          }],
          actionTypes: [],
          toolboxes: [],
          scenarios: [],
          codeTemplates: [],
          dataSources: [],
        },
        resourceManifest: {
          schemaVersion: 1,
          resources: [{
            kind: "model",
            resourceId: "inspection-model",
            label: "Inspection model",
            required: true,
            strategy: "unsupported",
            dependencies: [],
          }],
        },
        inputs: [],
        changelog: [],
      };
      const service = createMarketplaceService(
        appRoot,
        {
          stores: [
            {
              storeId: "application-store",
              projectId: "project-quality",
              name: "Applications",
              description: "Applications",
              kind: "local",
              owner: "owner",
              tags: [],
              linkedStoreIds: ["shared-store"],
              updatedAt: "2026-08-14T00:00:00.000Z",
            },
            {
              storeId: "shared-store",
              projectId: "shared-project",
              name: "Shared",
              description: "Shared",
              kind: "local",
              owner: "owner",
              tags: [],
              updatedAt: "2026-08-14T00:00:00.000Z",
            },
          ],
          products: [upstream],
        },
        { namespace: "marketplace-cross-store-authoring-test" },
        createMemoryPlatformPersistence(),
        {
          actions: actionRegistry,
          ontology: ontologyRegistry,
          workshop: {
            listPublishedApps: async () => [publishedApplication()],
          } as unknown as PlatformWorkshopService,
        },
      );
      const preview = await service.previewProduct(
        {
          ...request(),
          storeId: "application-store",
          inputs: [{
            id: "inspection-model-input",
            label: "Inspection model",
            type: "marketplace_resource",
            required: true,
            resourceDependency: {
              sourceResourceKey: "model:inspection-model",
              requiredKind: "model",
            },
          }],
        },
        { projectId: "project-quality" },
      );
      assert.equal(preview.validation.ok, true);
      assert.deepEqual(preview.product.linkedProducts?.map((link) => ({
        source: link.source,
        upstreamProductId: link.upstreamProductId,
        upstreamStoreId: link.upstreamStoreId,
      })), [{
        source: "cross_store",
        upstreamProductId: "inspection-ontology",
        upstreamStoreId: "shared-store",
      }]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function request() {
  return {
    productId: "quality-product",
    storeId: "local",
    name: "Quality Product",
    summary: "Quality workflow",
    description: "Quality workflow application",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "singleton" as const,
    icon: "applications",
    tags: ["quality"],
    builder: "Foundry DevOps",
    workshopAppIds: ["quality-app"],
  };
}

function pipelinePackage(): MarketplacePipelinePackage {
  return {
    pipelineId: "quality-seed-pipeline",
    name: "Quality seed pipeline",
    workspace: {
      version: 1,
      layout: { pipelineStarted: true, localDeploymentStatus: "idle" },
      localUploads: [],
      localTransforms: [],
      localJoins: [],
      localOutputs: [],
    },
  };
}

function vertexGraphPackage(): MarketplaceVertexGraphPackage {
  const document = createVertexGraphDocument(
    "inspection-network",
    "Inspection network",
  );
  document.graph.layers = [
    {
      id: "inspections",
      name: "Inspections",
      objectTypeId: "Inspection",
      savedObjectSetId: "inspection-set",
      display: "node",
      colorMode: "object-type",
      color: "#2d72d2",
      badgePropertyIds: [],
    },
  ];
  return {
    graphId: "inspection-network",
    title: "Inspection network",
    document,
    objectSets: [
      {
        objectSetId: "inspection-set",
        name: "Inspections",
        query: { objectTypeId: "Inspection" },
      },
    ],
  };
}

function simulationScenario(): SimulationScenario {
  return {
    scenarioId: "yard-throughput",
    name: "Yard throughput",
    description: "Evaluate yard throughput assumptions.",
    profile: "throughput",
    status: "active",
    ontologyVersion: "ontology-v1",
    rulePackId: "yard-rules-v1",
    allowedActionTypeIds: ["review_inspection"],
    parameters: {
      horizonMinutes: 120,
      deterministicSeed: "yard-seed",
    },
    isolation: {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "none",
    },
    projectId: "project-quality",
    resourceId: "yard-scenario-resource",
    resourceType: "runtime-simulation-scenario",
    createdBy: "author",
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
  };
}

function dataConnectionRegistryWithObjects(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-08-07T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0,
    },
    sources: [
      {
        id: "source-shipments-rest",
        name: "Shipments REST",
        kind: "rest-api",
        status: "ready",
        runtime: "external_http",
        system: "Shipment API",
        description: "Shipment API source",
        owner: "platform",
        authMode: "none",
        ontologyDataSources: [],
        capabilities: ["source_exploration"],
        syncIds: [],
        agentIds: [],
        webhookIds: [],
        objectRefs: ["rest:shipments"],
        health: { configured: true, diagnostics: [] },
      },
    ],
    sourceInstances: [],
    sourceTypes: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "memory://data-connection",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] },
    },
    governance: {
      credentialStorage: "platform-secret-store",
      writebackPolicy: "read-only",
      audit: [],
    },
    gaps: [],
    nextActions: [],
  };
}

function modelResourceRegistry(): PlatformModelResourceRegistryResponse {
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt: "2026-08-07T00:00:00.000Z",
    assets: [
      {
        assetId: "quality-chat",
        displayName: "Quality Chat",
        kind: "chat",
        provider: "openai_compatible",
        providerModel: "quality-chat-v1",
        capabilities: ["chat", "tools"],
        status: "enabled",
        scope: { type: "organization", id: "org-quality" },
        source: { kind: "aip_control", id: "aip-control" },
        updatedAt: "2026-08-07T00:00:00.000Z",
      },
    ],
    endpoints: [],
    bindings: [],
    vectorIndexes: [],
    objectProjection: {
      generatedAt: "2026-08-07T00:00:00.000Z",
      records: [],
    },
  };
}

function publishedAgent(
  agentId: string,
  agentType: "standard" | "assist",
): PlatformAgentDraftRecord {
  return {
    agentId,
    name: agentType === "assist" ? "Quality chatbot" : "Quality agent",
    description: "Portable quality assistant",
    agentType,
    status: "published",
    projectId: "source-project",
    resourceId: `${agentId}-resource`,
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "source-project",
      resourceId: `${agentId}-resource`,
      resourceType: "runtime-agent",
    },
    locationPath: "/Foundry Platform/Agents",
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    createdBy: "author",
    updatedBy: "author",
    version: 2,
    model: "quality-model",
    temperature: 0,
    instructions: "Review quality signals.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true,
    },
    publishSettings: {
      function: { enabled: false },
    },
  };
}

function actionRegistry(): ActionTypeRegistryResponse {
  return {
    actionTypes: [actionType()],
  } as ActionTypeRegistryResponse;
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [
      {
        id: "Inspection",
        label: "Inspection",
        description: "Inspection",
        category: "Quality",
        primaryKey: "inspectionId",
        displayField: "name",
        dataSources: ["inspection-batch"],
        properties: [
          {
            id: "inspectionId",
            label: "Inspection ID",
            type: "string",
            sourceField: "inspection_id",
          },
        ],
        tools: [],
      },
    ],
    dataSources: [
      {
        id: "inspection-batch",
        label: "Inspection batch",
        kind: "dataset",
        status: "ready",
        description: "Batch datasource",
        evidence: [],
      },
    ],
    sourceMappings: [
      {
        id: "inspection-source-mapping",
        label: "Inspection source mapping",
        description: "Inspection source mapping",
        sourceId: "inspection-source",
        artifactId: "inspection-artifact",
        entityId: "inspection-entity",
        dataSourceId: "inspection-batch",
        fieldFingerprint: "inspection-fields-v1",
        status: "ready",
        targetObjectTypeId: "Inspection",
        fields: [
          {
            sourceField: "inspection_id",
            sourceType: "string",
            targetPropertyId: "inspectionId",
            nullable: false,
          },
        ],
        evidence: [],
      },
    ],
  } as unknown as OntologyRegistryResponse;
}

function actionType(): ActionTypeDefinition {
  return {
    id: "review_inspection",
    version: "1.0.0",
    title: "Review Inspection",
    description: "Review an inspection.",
    operation: "review_inspection",
    objectTypes: ["Inspection"],
    ontology: {
      primaryObjectType: "Inspection",
      affectedObjectTypes: ["Inspection"],
      effectObjectTypes: ["Inspection"],
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [],
    validationRules: [],
    effects: [
      {
        id: "review",
        kind: "update",
        target: "Inspection",
        targetObjectTypeId: "Inspection",
        description: "Review inspection",
      },
    ],
    requiredToolboxes: [],
    authorization: { approvalGroups: ["quality-reviewers"] },
    guardrails: [],
  };
}

function publishedApplication(): WorkshopPublishedAppRecord {
  return {
    draftId: "quality-app-draft",
    appId: "quality-app",
    projectId: "project-quality",
    title: "Quality application",
    purpose: "Review inspections",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "quality-app",
      name: "Quality application",
      description: "Review inspections",
      variables: [],
      widgets: [
        {
          id: "review-form",
          kind: "actionForm",
          name: "Review",
          inputs: {},
          outputs: {},
          configuration: { actionTypeId: "review_inspection" },
        },
      ],
      layout: {
        pages: [
          {
            id: "main",
            title: "Main",
            externalId: "main",
            root: {
              id: "main:root",
              kind: "container",
              direction: "columns",
              children: [
                {
                  id: "review-form:slot",
                  kind: "widget",
                  widgetId: "review-form",
                },
              ],
            },
          },
        ],
        overlays: [],
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system",
      },
    }),
    publishedAt: "2026-07-28T00:00:00.000Z",
    publishedBy: "author",
    draftVersion: 1,
    version: 1,
    notes: "Published",
  } as unknown as WorkshopPublishedAppRecord;
}
