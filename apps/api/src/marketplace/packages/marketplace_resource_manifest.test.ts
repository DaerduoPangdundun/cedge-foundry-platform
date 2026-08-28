import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceFunctionResolution,
  MarketplaceInstallation,
  MarketplaceProduct,
} from "#shared/marketplace";
import {
  marketplaceInstallationResourceStates,
  marketplaceProductResourceManifest,
  marketplaceProductResourceManifestIssues,
  marketplaceResourceKey,
} from "./marketplace_resource_manifest.js";
import { preflightMarketplaceProductInstallation } from "../core/marketplace.js";
import { validateMarketplaceProductPackage } from "./marketplace_product_package_validation.js";

test("projects legacy Marketplace content into one typed resource manifest", () => {
  const product = productWithLegacyContent();
  const manifest = marketplaceProductResourceManifest(product);

  assert.deepEqual(
    manifest.resources.map(
      (resource) => `${resource.kind}:${resource.resourceId}`,
    ),
    [
      "ontology_object_type:shipment",
      "action_type:shipment.update",
      "workshop_module:shipment-app",
      "toolbox:shipment-tools",
      "scenario:shipment-scenario",
      "code_template:shipment-template",
      "data_source:shipment-source",
      "function:shipment.calculate",
    ],
  );
  assert.deepEqual(
    manifest.resources.find((resource) => resource.kind === "action_type")
      ?.dependencies,
    [
      marketplaceResourceKey("ontology_object_type", "shipment"),
      marketplaceResourceKey("function", "shipment.calculate"),
    ],
  );

  const issues = marketplaceProductResourceManifestIssues(manifest);
  assert.equal(
    issues.filter((issue) => issue.code === "unsupported_resource").length,
    1,
  );
  assert.equal(
    issues.filter((issue) => issue.code === "metadata_only_resource").length,
    4,
  );
});

test("keeps portable project file resource kinds paired with their source contracts", () => {
  const product = {
    ...productWithLegacyContent(),
    content: {
      ...emptyContent(),
      mediaPackages: [
        {
          mediaId: "shipment-image",
          name: "Shipment image",
          fileName: "shipment.png",
          mimeType: "image/png",
          contentBase64: "aGVsbG8=",
          mediaKind: "image" as const,
        },
      ],
      documentPackages: [
        {
          documentId: "shipment-notes",
          name: "Shipment notes",
          fileName: "shipment.txt",
          mimeType: "text/plain",
          contentBase64: "aGVsbG8=",
        },
      ],
    },
  } satisfies MarketplaceProduct;
  const manifest = marketplaceProductResourceManifest(product);
  assert.equal(
    manifest.resources.find((resource) => resource.kind === "media")?.source
      ?.version,
    "project-media-file-package-v1",
  );
  assert.equal(
    manifest.resources.find((resource) => resource.kind === "document")?.source
      ?.version,
    "project-document-file-package-v1",
  );
  assert.equal(
    marketplaceProductResourceManifestIssues(manifest).some(
      (issue) => issue.severity === "error",
    ),
    false,
  );

  const mismatched = {
    ...manifest,
    resources: manifest.resources.map((resource) =>
      resource.kind === "media"
        ? {
            ...resource,
            source: { version: "project-document-file-package-v1" },
          }
        : resource,
    ),
  };
  assert.equal(
    marketplaceProductResourceManifestIssues(mismatched).some(
      (issue) => issue.code === "invalid_resource_strategy",
    ),
    true,
  );
});

test("requires declared input downstream resources to resolve to governed product outputs", () => {
  const product: MarketplaceProduct = {
    ...productWithLegacyContent(),
    content: {
      ...emptyContent(),
      documentPackages: [
        {
          documentId: "shipment-notes",
          name: "Shipment notes",
          fileName: "shipment.txt",
          mimeType: "text/plain",
          contentBase64: "aGVsbG8=",
        },
      ],
    },
    inputs: [
      {
        id: "shipment-dataset",
        label: "Shipment Dataset",
        type: "project_dataset",
        required: true,
        downstreamResourceKeys: ["document:shipment-notes"],
      },
    ],
  };
  assert.doesNotThrow(() => validateMarketplaceProductPackage(product));
  assert.throws(
    () =>
      validateMarketplaceProductPackage({
        ...product,
        inputs: [
          {
            ...product.inputs[0]!,
            downstreamResourceKeys: ["document:missing"],
          },
        ],
      }),
    /downstream resource 'document:missing' is not a product output/,
  );
});

test("projects a portable Pipeline package into the governed Pipeline registry strategy", () => {
  const product = {
    ...productWithLegacyContent(),
    content: {
      ...emptyContent(),
      pipelinePackages: [
        {
          pipelineId: "standard-process-log",
          name: "Standard Process Log",
          workspace: {
            version: 1 as const,
            layout: {},
            localUploads: [],
            localTransforms: [],
            localJoins: [],
            localOutputs: [],
          },
        },
      ],
    },
  } satisfies MarketplaceProduct;
  const manifest = marketplaceProductResourceManifest(product);
  const pipeline = manifest.resources.find(
    (resource) => resource.kind === "data_pipeline",
  );
  assert.equal(pipeline?.strategy, "pipeline_project_resource_registry");
  assert.equal(pipeline?.source?.version, "pipeline-workspace-package-v1");
  assert.equal(
    marketplaceProductResourceManifestIssues(manifest).some(
      (issue) => issue.severity === "error",
    ),
    false,
  );
});

test("rejects a Vertex output without its portable package source", () => {
  const product = productWithLegacyContent();
  product.content = emptyContent();
  product.resourceManifest = {
    schemaVersion: 1,
    resources: [
      {
        kind: "vertex_graph",
        resourceId: "graph-one",
        label: "Graph one",
        required: true,
        strategy: "vertex_graph_registry",
        dependencies: [],
      },
    ],
  };

  assert.equal(
    marketplaceProductResourceManifestIssues(
      marketplaceProductResourceManifest(product),
    ).some(
      (issue) =>
        issue.code === "invalid_resource_strategy" &&
        issue.message.includes("portable Vertex graph package source"),
    ),
    true,
  );
});

test("requires Marketplace toolbox outputs to exist in the active runtime registry", async () => {
  const product = {
    ...productWithLegacyContent(),
    productId: "toolbox-product",
    content: {
      ...emptyContent(),
      toolboxes: ["shipment-tools"],
    },
  } satisfies MarketplaceProduct;
  const request = {
    idempotencyKey: "toolbox-preflight-0001",
    productId: product.productId,
    version: product.version,
    projectId: "project-toolbox",
    installedBy: "tester",
  };

  const unavailable = await preflightMarketplaceProductInstallation(
    { stores: [], products: [product] },
    request,
    { projectId: request.projectId },
    {} as never,
  );
  assert.equal(
    unavailable.issues.some(
      (issue) => issue.code === "toolbox_registry_unavailable",
    ),
    true,
  );

  const missing = await preflightMarketplaceProductInstallation(
    { stores: [], products: [product] },
    { ...request, idempotencyKey: "toolbox-preflight-0002" },
    { projectId: request.projectId },
    { tools: { listToolboxes: () => [] } } as never,
  );
  assert.equal(
    missing.issues.some((issue) => issue.code === "toolbox_not_found"),
    true,
  );

  const ready = await preflightMarketplaceProductInstallation(
    { stores: [], products: [product] },
    { ...request, idempotencyKey: "toolbox-preflight-0003" },
    { projectId: request.projectId },
    { tools: { listToolboxes: () => [{ id: "shipment-tools" }] } } as never,
  );
  assert.equal(ready.ok, true, ready.issues.join(" "));
});

test("derives toolbox outputs from legacy Action definitions", () => {
  const product = productWithLegacyContent();
  product.content.actionTypes = [
    {
      definition: {
        id: "shipment-review",
        version: "1.0.0",
        title: "Shipment review",
        description: "Review shipments.",
        operation: "review_shipment",
        objectTypes: [],
        ontology: {
          primaryObjectType: "",
          affectedObjectTypes: [],
          effectObjectTypes: [],
        },
        riskLevel: "low",
        executionMode: "proposal_only",
        approvalRequired: false,
        realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
        parameters: [],
        validationRules: [],
        effects: [],
        requiredToolboxes: ["shipment-tools"],
        guardrails: [],
      },
      dependencies: {
        ontologyObjectTypeIds: [],
        interfaceIds: [],
        structTypeIds: [],
        functionIds: [],
        scheduleRids: [],
        workshopModuleIds: [],
      },
    } as never,
  ];

  const manifest = marketplaceProductResourceManifest(product);
  assert.equal(
    manifest.resources.some(
      (resource) =>
        resource.kind === "toolbox" && resource.resourceId === "shipment-tools",
    ),
    true,
  );
});

test("requires the governed Agent draft strategy and portable definition", () => {
  const product = {
    ...productWithLegacyContent(),
    resourceManifest: {
      schemaVersion: 1 as const,
      resources: [
        {
          kind: "agent" as const,
          resourceId: "shipment-agent",
          label: "Shipment agent",
          required: true,
          strategy: "agent_draft_registry" as const,
          dependencies: [],
          agent: {
            id: "shipment-agent",
            agentType: "standard" as const,
            displayName: "Shipment agent",
            description: "Shipment operations assistant",
            model: "shipment-model",
            instructions: "Review shipment status.",
          },
        },
      ],
    },
  };
  const mergedManifest = marketplaceProductResourceManifest(product);
  assert.equal(
    mergedManifest.resources.some(
      (resource) => resource.kind === "ontology_object_type",
    ),
    true,
  );
  assert.equal(
    mergedManifest.resources.some((resource) => resource.kind === "agent"),
    true,
  );
  const issues = marketplaceProductResourceManifestIssues(
    product.resourceManifest,
  );
  assert.equal(
    issues.some((issue) => issue.code === "unsupported_resource"),
    false,
  );
  assert.equal(
    issues.some((issue) => issue.code === "invalid_agent_definition"),
    false,
  );
});

test("fails closed on duplicate, unknown, and cyclic output dependencies", () => {
  const manifest = {
    schemaVersion: 1 as const,
    resources: [
      {
        kind: "agent" as const,
        resourceId: "agent-a",
        label: "Agent A",
        required: true,
        strategy: "unsupported" as const,
        dependencies: ["agent:agent-b"],
      },
      {
        kind: "agent" as const,
        resourceId: "agent-a",
        label: "Agent A duplicate",
        required: true,
        strategy: "unsupported" as const,
        dependencies: [],
      },
      {
        kind: "workshop_module" as const,
        resourceId: "module-a",
        label: "Module A",
        required: true,
        strategy: "metadata_only" as const,
        dependencies: ["missing:output", "workshop_module:module-b"],
      },
      {
        kind: "workshop_module" as const,
        resourceId: "module-b",
        label: "Module B",
        required: true,
        strategy: "metadata_only" as const,
        dependencies: ["workshop_module:module-a"],
      },
    ],
  };
  const issues = marketplaceProductResourceManifestIssues(manifest);
  assert.equal(
    issues.some((issue) => issue.code === "duplicate_resource"),
    true,
  );
  assert.equal(
    issues.some((issue) => issue.code === "unknown_resource_dependency"),
    true,
  );
  assert.equal(
    issues.some((issue) => issue.code === "cyclic_resource_dependency"),
    true,
  );
});

test("records materialization state separately from the installation manifest", () => {
  const product = productWithLegacyContent();
  const functionResolution: MarketplaceFunctionResolution = {
    packagedFunctionId: "shipment.calculate",
    installedFunctionId: "shipment.calculate.v1",
    version: "1.0.0",
    versionMode: "stable",
    artifactSha256: "a".repeat(64),
    customAliases: {},
    sourceAliases: {},
  };
  const states = marketplaceInstallationResourceStates(
    product,
    ["draft-object", "draft-action", "draft-manifest"],
    [functionResolution],
    {
      status: "active",
      capabilityIds: [],
      reason: "Runtime plugin active.",
      configuredPluginIds: [],
      loadedPluginIds: [],
    },
  );

  assert.equal(
    states.find(
      (state) => state.resourceKey === "ontology_object_type:shipment",
    )?.status,
    "materialized",
  );
  assert.equal(
    states.find(
      (state) => state.resourceKey === "ontology_object_type:shipment",
    )?.generatedDraftId,
    "draft-object",
  );
  assert.equal(
    states.find((state) => state.resourceKey === "action_type:shipment.update")
      ?.generatedDraftId,
    "draft-action",
  );
  assert.equal(
    states.find((state) => state.resourceKey === "function:shipment.calculate")
      ?.status,
    "resolved",
  );
  assert.equal(
    states.find((state) => state.resourceKey === "workshop_module:shipment-app")
      ?.status,
    "metadata_only",
  );
});

test("single-product preflight only accepts an installed governed resource output", async () => {
  const upstream = productWithLegacyContent();
  upstream.productId = "runtime-provider";
  upstream.content = emptyContent();
  upstream.resourceManifest = {
    schemaVersion: 1,
    resources: [
      {
        kind: "runtime_plugin",
        resourceId: "shipment-runtime",
        label: "Shipment runtime",
        required: true,
        strategy: "runtime_plugin_registry",
        dependencies: [],
      },
    ],
  };
  const downstream = productWithLegacyContent();
  downstream.productId = "runtime-consumer";
  downstream.content = emptyContent();
  downstream.inputs = [
    {
      id: "runtime-input",
      label: "Runtime",
      type: "marketplace_resource",
      required: true,
      resourceDependency: {
        sourceResourceKey: "runtime_plugin:shipment-runtime",
        requiredKind: "runtime_plugin",
      },
    },
  ];
  downstream.linkedProducts = [
    {
      source: "same_store",
      upstreamProductId: upstream.productId,
      upstreamProductName: upstream.name,
      upstreamStoreId: upstream.storeId,
      versionRange: "^1.0.0",
      mappings: [],
      resourceMappings: [
        {
          inputId: "runtime-input",
          sourceResourceKey: "runtime_plugin:shipment-runtime",
          upstreamResourceKey: "runtime_plugin:shipment-runtime",
        },
      ],
    },
  ];
  const existing: MarketplaceInstallation = {
    installationId: "runtime-provider-installation",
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
    resourceStates: [
      {
        resourceKey: "runtime_plugin:shipment-runtime",
        kind: "runtime_plugin",
        resourceId: "shipment-runtime",
        status: "registered",
      },
    ],
  };
  const catalog = { stores: [], products: [upstream, downstream] };

  const ready = await preflightMarketplaceProductInstallation(
    catalog,
    {
      productId: downstream.productId,
      projectId: "project-target",
      inputValues: { "runtime-input": "runtime_plugin:shipment-runtime" },
    },
    {},
    {},
    [existing],
  );
  assert.equal(ready.ok, true);

  await assert.rejects(
    preflightMarketplaceProductInstallation(
      catalog,
      {
        productId: downstream.productId,
        projectId: "project-target",
        inputValues: { "runtime-input": "runtime_plugin:forged" },
      },
      {},
      {},
      [existing],
    ),
    /installed governed upstream output/,
  );
});

test("does not treat metadata-only upstream content as a governed resource input", async () => {
  const upstream = productWithLegacyContent();
  upstream.productId = "metadata-provider";
  upstream.content = emptyContent();
  upstream.resourceManifest = {
    schemaVersion: 1,
    resources: [
      {
        kind: "scenario",
        resourceId: "shipment-scenario",
        label: "Shipment scenario",
        required: true,
        strategy: "metadata_only",
        dependencies: [],
      },
    ],
  };
  const downstream = productWithLegacyContent();
  downstream.productId = "metadata-consumer";
  downstream.content = emptyContent();
  downstream.inputs = [
    {
      id: "scenario-input",
      label: "Scenario",
      type: "marketplace_resource",
      required: true,
      resourceDependency: {
        sourceResourceKey: "scenario:shipment-scenario",
        requiredKind: "scenario",
      },
    },
  ];
  downstream.linkedProducts = [
    {
      source: "same_store",
      upstreamProductId: upstream.productId,
      upstreamProductName: upstream.name,
      upstreamStoreId: upstream.storeId,
      versionRange: "^1.0.0",
      mappings: [],
      resourceMappings: [
        {
          inputId: "scenario-input",
          sourceResourceKey: "scenario:shipment-scenario",
          upstreamResourceKey: "scenario:shipment-scenario",
        },
      ],
    },
  ];

  await assert.rejects(
    preflightMarketplaceProductInstallation(
      { stores: [], products: [upstream, downstream] },
      {
        productId: downstream.productId,
        projectId: "project-target",
        inputValues: { "scenario-input": "scenario:shipment-scenario" },
      },
      {},
      {},
      [
        {
          installationId: "metadata-provider-installation",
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
        },
      ],
    ),
    /installed governed upstream output/,
  );
});

function productWithLegacyContent(): MarketplaceProduct {
  return {
    productId: "shipment-product",
    storeId: "store",
    name: "Shipment product",
    summary: "Shipment product",
    description: "Shipment product",
    category: "operations",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "box",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [
        {
          datasourceMode: "batch",
          definition: {
            id: "shipment",
            label: "Shipment",
            description: "Shipment",
            properties: [],
            dataSources: [],
          },
        } as never,
      ],
      actionTypes: [
        {
          definition: {
            id: "shipment.update",
            title: "Update shipment",
          },
          dependencies: {
            ontologyObjectTypeIds: ["shipment"],
            interfaceIds: [],
            structTypeIds: [],
            functionIds: ["shipment.calculate"],
            scheduleRids: [],
            workshopModuleIds: [],
          },
        } as never,
      ],
      workshopModules: ["shipment-app"],
      toolboxes: ["shipment-tools"],
      scenarios: ["shipment-scenario"],
      codeTemplates: ["shipment-template"],
      dataSources: ["shipment-source"],
      functions: [
        {
          definition: { id: "shipment.calculate", title: "Calculate shipment" },
        } as never,
      ],
    },
    inputs: [],
    changelog: [],
  };
}

function emptyContent(): MarketplaceProduct["content"] {
  return {
    ontologyObjects: [],
    actionTypes: [],
    toolboxes: [],
    scenarios: [],
    codeTemplates: [],
    dataSources: [],
  };
}
