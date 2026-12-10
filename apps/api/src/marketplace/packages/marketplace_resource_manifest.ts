import type {
  MarketplaceFunctionResolution,
  MarketplaceInstallationResourceState,
  MarketplaceProduct,
  MarketplaceProductResource,
  MarketplaceProductResourceIssue,
  MarketplaceProductResourceManifest,
  MarketplaceResourceInstallStrategy,
  MarketplaceResourceKind,
  MarketplaceActivationStatus,
  MarketplaceRuntimeActivation
} from "#shared/marketplace";
import { marketplaceScenarioPackages } from "./marketplace_scenario_package.js";
import { normalizeAgentOutputContract } from "../../platform/agents/models/platform_agent_model.js";
import {
  MARKETPLACE_CODE_TEMPLATE_REGISTRY_VERSION,
  MARKETPLACE_CODE_TEMPLATE_SOURCE_VERSION,
  marketplaceCodeTemplatePackages
} from "./marketplace_code_template_package.js";
import {
  MARKETPLACE_DOCUMENT_PACKAGE_SOURCE_VERSION,
  MARKETPLACE_MEDIA_PACKAGE_SOURCE_VERSION,
  marketplaceDocumentPackages,
  marketplaceMediaPackages
} from "./marketplace_project_file_package.js";
import { marketplaceVertexGraphPackages } from "./marketplace_vertex_graph_package.js";
import { marketplaceOntologyLinkPackages } from "./marketplace_ontology_link_package.js";
import {
  MARKETPLACE_PIPELINE_PACKAGE_SOURCE_VERSION,
  marketplacePipelinePackages
} from "./marketplace_pipeline_package.js";

const RESOURCE_KINDS: readonly MarketplaceResourceKind[] = [
  "ontology_object_type",
  "ontology_link",
  "action_type",
  "workshop_module",
  "toolbox",
  "scenario",
  "vertex_graph",
  "code_template",
  "data_source",
  "function",
  "runtime_plugin",
  "agent",
  "chatbot",
  "model",
  "media",
  "document",
  "data_pipeline",
  "developer_application"
];

/**
 * The capability registry is deliberately explicit. A resource cannot claim a
 * materialization strategy merely by changing a product payload; the strategy
 * must be enabled here when its governed installer exists.
 */
const RESOURCE_STRATEGIES: Record<MarketplaceResourceKind, MarketplaceResourceInstallStrategy> = {
  ontology_object_type: "foundry_config_draft",
  ontology_link: "foundry_config_draft",
  action_type: "foundry_config_draft",
  workshop_module: "metadata_only",
  toolbox: "metadata_only",
  scenario: "metadata_only",
  vertex_graph: "vertex_graph_registry",
  code_template: "metadata_only",
  // Official Foundry Marketplace does not support Data Connection sources as outputs.
  data_source: "unsupported",
  function: "function_resolution",
  runtime_plugin: "runtime_plugin_registry",
  agent: "agent_draft_registry",
  chatbot: "agent_draft_registry",
  model: "model_resource_registry",
  media: "unsupported",
  document: "unsupported",
  data_pipeline: "pipeline_project_resource_registry",
  developer_application: "developer_application_registry"
};

export function marketplaceResourceKey(kind: MarketplaceResourceKind, resourceId: string): string {
  return `${kind}:${resourceId.trim()}`;
}

export function marketplaceResourceInstallStrategy(
  kind: MarketplaceResourceKind
): MarketplaceResourceInstallStrategy {
  return RESOURCE_STRATEGIES[kind];
}

/**
 * Returns the canonical v1 product resource manifest. Existing products that
 * only have legacy content arrays are projected into the same contract so the
 * installer and future AIP resource adapters do not need separate branches.
 */
export function marketplaceProductResourceManifest(
  product: MarketplaceProduct
): MarketplaceProductResourceManifest {
  if (product.resourceManifest) {
    const legacyResources = marketplaceProductResourceManifest({
      ...product,
      resourceManifest: undefined
    }).resources;
    const explicitKeys = new Set(product.resourceManifest.resources.map((resource) =>
      marketplaceResourceKey(resource.kind, resource.resourceId)
    ));
    return {
      schemaVersion: product.resourceManifest.schemaVersion,
      resources: [
        ...legacyResources.filter((resource) =>
          !explicitKeys.has(marketplaceResourceKey(resource.kind, resource.resourceId))
        ),
        ...product.resourceManifest.resources
      ].map((resource) => ({
        ...resource,
        dependencies: [...resource.dependencies],
        ...(resource.source ? { source: { ...resource.source } } : {})
      }))
    };
  }

  const resources: MarketplaceProductResource[] = [];
  const add = (
    kind: MarketplaceResourceKind,
    resourceId: string,
    label: string,
    dependencies: string[] = [],
    options: {
      strategy?: MarketplaceResourceInstallStrategy;
      source?: MarketplaceProductResource["source"];
    } = {}
  ): void => {
    resources.push({
      kind,
      resourceId: resourceId.trim(),
      label: label.trim() || resourceId.trim(),
      required: true,
      strategy: options.strategy ?? marketplaceResourceInstallStrategy(kind),
      dependencies: uniqueStrings(dependencies),
      ...(options.source ? { source: { ...options.source } } : {})
    });
  };

  for (const packaged of product.content.ontologyObjects) {
    const resourceId = stringValue(packaged.definition?.id);
    add(
      "ontology_object_type",
      resourceId,
      localizedText(packaged.definition?.label, resourceId)
    );
  }
  for (const packaged of marketplaceOntologyLinkPackages(product.content)) {
    const definition = packaged.definition;
    add(
      "ontology_link",
      definition.id,
      localizedText(definition.label, definition.id),
      [
        marketplaceResourceKey("ontology_object_type", definition.from),
        marketplaceResourceKey("ontology_object_type", definition.to)
      ]
    );
  }
  for (const packaged of product.content.actionTypes) {
    const resourceId = stringValue(packaged.definition?.id);
    const dependencies = [
      ...packaged.dependencies.ontologyObjectTypeIds.map((id) => marketplaceResourceKey("ontology_object_type", id)),
      ...packaged.dependencies.functionIds.map((id) => marketplaceResourceKey("function", id)),
      ...packaged.dependencies.workshopModuleIds.map((id) => marketplaceResourceKey("workshop_module", id))
    ];
    add("action_type", resourceId, stringValue(packaged.definition?.title) || resourceId, dependencies);
  }
  const packagedWorkshopModuleIds = new Set(
    (product.content.workshopModulePackages ?? []).map((packaged) => packaged.moduleId)
  );
  const packagedDataSourceIds = new Set(
    (product.content.dataSourcePackages ?? []).map((packaged) => packaged.dataSourceId)
  );
  const packagedScenarioIds = new Set(
    marketplaceScenarioPackages(product.content).map((packaged) => packaged.scenarioId)
  );
  const packagedCodeTemplateIds = new Set(
    marketplaceCodeTemplatePackages(product.content).map((packaged) => packaged.templateId)
  );
  const packagedMediaIds = new Set(
    marketplaceMediaPackages(product.content).map((packaged) => packaged.mediaId)
  );
  const packagedDocumentIds = new Set(
    marketplaceDocumentPackages(product.content).map((packaged) => packaged.documentId)
  );
  const requiredToolboxIds = new Set(product.content.toolboxes);
  for (const packaged of product.content.actionTypes) {
    for (const toolboxId of packaged.definition.requiredToolboxes ?? []) {
      if (toolboxId.trim()) requiredToolboxIds.add(toolboxId.trim());
    }
  }
  for (const moduleId of product.content.workshopModules ?? []) {
    if (packagedWorkshopModuleIds.has(moduleId)) continue;
    add("workshop_module", moduleId, moduleId);
  }
  for (const packaged of product.content.workshopModulePackages ?? []) {
    add(
      "workshop_module",
      packaged.moduleId,
      packaged.title,
      [],
      {
        strategy: "workshop_draft_registry",
        source: { version: "workshop-draft-package-v1" }
      }
    );
  }
  for (const toolboxId of requiredToolboxIds) {
    add("toolbox", toolboxId, toolboxId);
  }
  for (const scenarioId of product.content.scenarios) {
    if (packagedScenarioIds.has(scenarioId)) continue;
    add("scenario", scenarioId, scenarioId);
  }
  for (const packaged of marketplaceScenarioPackages(product.content)) {
    add(
      "scenario",
      packaged.scenarioId,
      packaged.name,
      [],
      {
        strategy: "simulation_scenario_registry",
        source: { version: "simulation-scenario-package-v1" }
      }
    );
  }
  for (const packaged of marketplaceVertexGraphPackages(product.content)) {
    const objectTypeDependencies = packaged.objectSets.flatMap((objectSet) =>
      objectSet.query.objectTypeId
        ? [marketplaceResourceKey("ontology_object_type", objectSet.query.objectTypeId)]
        : []
    );
    const actionDependencies = [
      packaged.document.graph,
      ...packaged.document.revisions.map((revision) => revision.graph)
    ].flatMap((graph) => graph.scenario?.actionSteps.map((step) =>
      marketplaceResourceKey("action_type", step.actionTypeId)
    ) ?? []);
    add(
      "vertex_graph",
      packaged.graphId,
      packaged.title,
      [...objectTypeDependencies, ...actionDependencies],
      {
        strategy: "vertex_graph_registry",
        source: { version: "vertex-graph-package-v1" }
      }
    );
  }
  for (const codeTemplateId of product.content.codeTemplates) {
    if (packagedCodeTemplateIds.has(codeTemplateId)) continue;
    add("code_template", codeTemplateId, codeTemplateId);
  }
  for (const packaged of marketplaceCodeTemplatePackages(product.content)) {
    add(
      "code_template",
      packaged.templateId,
      packaged.name,
      [],
      {
        strategy: "code_repository_template_registry",
        source: {
          version: packaged.source
            ? MARKETPLACE_CODE_TEMPLATE_SOURCE_VERSION
            : MARKETPLACE_CODE_TEMPLATE_REGISTRY_VERSION
        }
      }
    );
  }
  for (const mediaId of product.content.media ?? []) {
    if (packagedMediaIds.has(mediaId)) continue;
    add("media", mediaId, mediaId);
  }
  for (const packaged of marketplaceMediaPackages(product.content)) {
    add(
      "media",
      packaged.mediaId,
      packaged.name,
      [],
      {
        strategy: "project_resource_file_registry",
        source: { version: MARKETPLACE_MEDIA_PACKAGE_SOURCE_VERSION }
      }
    );
  }
  for (const documentId of product.content.documents ?? []) {
    if (packagedDocumentIds.has(documentId)) continue;
    add("document", documentId, documentId);
  }
  for (const packaged of marketplaceDocumentPackages(product.content)) {
    add(
      "document",
      packaged.documentId,
      packaged.name,
      [],
      {
        strategy: "project_resource_file_registry",
        source: { version: MARKETPLACE_DOCUMENT_PACKAGE_SOURCE_VERSION }
      }
    );
  }
  for (const packaged of marketplacePipelinePackages(product.content)) {
    add(
      "data_pipeline",
      packaged.pipelineId,
      packaged.name,
      [],
      {
        strategy: "pipeline_project_resource_registry",
        source: { version: MARKETPLACE_PIPELINE_PACKAGE_SOURCE_VERSION }
      }
    );
  }
  for (const packaged of product.content.developerApplicationPackages ?? []) {
    add(
      "developer_application",
      packaged.applicationId,
      packaged.package.application.displayName,
      [],
      {
        strategy: "developer_application_registry",
        source: { version: "developer-application-package-v1" }
      }
    );
  }
  for (const dataSourceId of product.content.dataSources) {
    if (packagedDataSourceIds.has(dataSourceId)) continue;
    add("data_source", dataSourceId, dataSourceId);
  }
  for (const packaged of product.content.dataSourcePackages ?? []) {
    add(
      "data_source",
      packaged.dataSourceId,
      packaged.name,
      [],
      {
        strategy: "unsupported",
        source: { version: "data-connection-source-package-v1" }
      }
    );
  }
  for (const packaged of product.content.functions ?? []) {
    const resourceId = stringValue(packaged.definition?.id);
    add("function", resourceId, localizedText(packaged.definition?.title, resourceId));
  }
  if (product.runtimePlugin) {
    add("runtime_plugin", product.runtimePlugin.pluginId, product.runtimePlugin.pluginId);
  }

  // Dependencies that are not product outputs are inputs or external references;
  // keep the manifest focused on the installable output graph.
  const outputKeys = new Set(resources.map((resource) =>
    marketplaceResourceKey(resource.kind, resource.resourceId)
  ));
  return {
    schemaVersion: 1,
    resources: resources.map((resource) => ({
      ...resource,
      dependencies: resource.dependencies.filter((dependency) => outputKeys.has(dependency))
    }))
  };
}

export function marketplaceProductResourceManifestIssues(
  manifest: MarketplaceProductResourceManifest
): MarketplaceProductResourceIssue[] {
  const issues: MarketplaceProductResourceIssue[] = [];
  if (manifest.schemaVersion !== 1) {
    issues.push({
      code: "invalid_manifest_schema",
      severity: "error",
      message: `Marketplace resource manifest schema '${String(manifest.schemaVersion)}' is not supported.`
    });
  }

  const keys = new Set<string>();
  for (const resource of manifest.resources) {
    const resourceId = stringValue(resource.resourceId);
    const resourceKey = resourceId ? marketplaceResourceKey(resource.kind, resourceId) : undefined;
    if (!resourceId) {
      issues.push({
        code: "missing_resource_id",
        severity: "error",
        resourceKey,
        message: `Marketplace ${String(resource.kind)} resource is missing its resource id.`
      });
      continue;
    }
    if (keys.has(resourceKey!)) {
      issues.push({
        code: "duplicate_resource",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' is declared more than once.`
      });
      continue;
    }
    keys.add(resourceKey!);

    const expectedStrategy = RESOURCE_STRATEGIES[resource.kind];
    if (!expectedStrategy || !RESOURCE_KINDS.includes(resource.kind)) {
      issues.push({
        code: "invalid_resource_strategy",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' uses an unknown resource kind.`
      });
      continue;
    }
    const isPackagedWorkshopModule = resource.kind === "workshop_module"
      && resource.strategy === "workshop_draft_registry"
      && resource.source?.version === "workshop-draft-package-v1";
    const isPackagedScenario = resource.kind === "scenario"
      && resource.strategy === "simulation_scenario_registry"
      && resource.source?.version === "simulation-scenario-package-v1";
    const isPackagedVertexGraph = resource.kind === "vertex_graph"
      && resource.strategy === "vertex_graph_registry"
      && resource.source?.version === "vertex-graph-package-v1";
    const isPackagedCodeTemplate = resource.kind === "code_template"
      && resource.strategy === "code_repository_template_registry"
      && (
        resource.source?.version === MARKETPLACE_CODE_TEMPLATE_REGISTRY_VERSION
        || resource.source?.version === MARKETPLACE_CODE_TEMPLATE_SOURCE_VERSION
      );
    const isPackagedProjectFile = (resource.kind === "media" || resource.kind === "document")
      && resource.strategy === "project_resource_file_registry"
      && ((resource.kind === "media"
        && resource.source?.version === MARKETPLACE_MEDIA_PACKAGE_SOURCE_VERSION)
        || (resource.kind === "document"
          && resource.source?.version === MARKETPLACE_DOCUMENT_PACKAGE_SOURCE_VERSION));
    const isPackagedPipeline = resource.kind === "data_pipeline"
      && resource.strategy === "pipeline_project_resource_registry"
      && resource.source?.version === MARKETPLACE_PIPELINE_PACKAGE_SOURCE_VERSION;
    const isPackagedDeveloperApplication = resource.kind === "developer_application"
      && resource.strategy === "developer_application_registry"
      && resource.source?.version === "developer-application-package-v1";
    if (resource.kind === "vertex_graph" && !isPackagedVertexGraph) {
      issues.push({
        code: "invalid_resource_strategy",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' must carry a portable Vertex graph package source.`
      });
    } else if (resource.kind === "data_pipeline" && !isPackagedPipeline) {
      issues.push({
        code: "invalid_resource_strategy",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' must carry a portable Pipeline workspace package source.`
      });
    } else if (resource.strategy !== expectedStrategy && !isPackagedWorkshopModule && !isPackagedScenario && !isPackagedCodeTemplate && !isPackagedProjectFile && !isPackagedPipeline) {
      issues.push({
        code: "invalid_resource_strategy",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' must use strategy '${expectedStrategy}', not '${resource.strategy}'.`
      });
    }
    if (resource.kind === "developer_application" && !isPackagedDeveloperApplication) {
      issues.push({
        code: "invalid_resource_strategy",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' must carry a portable Developer Application package source.`
      });
    }
    if (resource.kind === "model") {
      issues.push(...marketplaceModelResourceIssues(resource, resourceKey!));
    } else if (resource.model !== undefined) {
      issues.push({
        code: "invalid_model_definition",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' carries model metadata but is not a model resource.`
      });
    }
    if (resource.kind === "agent" || resource.kind === "chatbot") {
      issues.push(...marketplaceAgentResourceIssues(resource, resourceKey!));
    } else if (resource.agent !== undefined) {
      issues.push({
        code: "invalid_agent_definition",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' carries Agent metadata but is not an Agent or Chatbot resource.`
      });
    }
    if (resource.strategy === "unsupported") {
      issues.push({
        code: "unsupported_resource",
        severity: "error",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' has no governed installer yet.`
      });
    } else if (resource.strategy === "metadata_only") {
      issues.push({
        code: "metadata_only_resource",
        severity: "warning",
        resourceKey,
        message: `Marketplace resource '${resourceKey}' is carried as metadata only and is not materialized by the installer yet.`
      });
    }
  }

  for (const resource of manifest.resources) {
    const resourceId = stringValue(resource.resourceId);
    if (!resourceId) continue;
    const resourceKey = marketplaceResourceKey(resource.kind, resourceId);
    for (const dependency of resource.dependencies) {
      if (!keys.has(dependency)) {
        issues.push({
          code: "unknown_resource_dependency",
          severity: "error",
          resourceKey,
          message: `Marketplace resource '${resourceKey}' depends on unknown output '${dependency}'.`
        });
      }
    }
  }

  const resourcesByKey = new Map(
    manifest.resources
      .filter((resource) => stringValue(resource.resourceId))
      .map((resource) => [marketplaceResourceKey(resource.kind, resource.resourceId), resource])
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (resourceKey: string): void => {
    if (visited.has(resourceKey)) return;
    if (visiting.has(resourceKey)) {
      issues.push({
        code: "cyclic_resource_dependency",
        severity: "error",
        resourceKey,
        message: `Marketplace resource dependency graph contains a cycle at '${resourceKey}'.`
      });
      return;
    }
    const resource = resourcesByKey.get(resourceKey);
    if (!resource) return;
    visiting.add(resourceKey);
    for (const dependency of resource.dependencies) visit(dependency);
    visiting.delete(resourceKey);
    visited.add(resourceKey);
  };
  for (const resourceKey of resourcesByKey.keys()) visit(resourceKey);

  return issues;
}

export function marketplaceInstallationResourceStates(
  product: MarketplaceProduct,
  generatedDraftIds: string[],
  functionResolutions: MarketplaceFunctionResolution[],
  runtimeActivation?: MarketplaceRuntimeActivation,
  failedDraftIds: readonly string[] = [],
  modelResourceStates?: ReadonlyMap<string, {
    status: "registered" | "failed" | "pending";
    reason?: string;
  }>,
  agentResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  workshopResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  functionResourceStates?: ReadonlyMap<string, {
    status: "resolved" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  activationStatus?: MarketplaceActivationStatus,
  dataSourceResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  scenarioResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  vertexGraphResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  codeTemplateResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  projectFileResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  pipelineResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>,
  developerApplicationResourceStates?: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>
): MarketplaceInstallationResourceState[] {
  const manifest = marketplaceProductResourceManifest(product);
  const functionById = new Map(functionResolutions.map((resolution) => [resolution.packagedFunctionId, resolution]));
  const failedDraftIdSet = new Set(failedDraftIds);
  let draftIndex = 0;

  return manifest.resources.map((resource) => {
    const resourceKey = marketplaceResourceKey(resource.kind, resource.resourceId);
    if (resource.strategy === "foundry_config_draft") {
      const generatedDraftId = generatedDraftIds[draftIndex++];
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: generatedDraftId
          ? failedDraftIdSet.has(generatedDraftId) ? "failed" : "materialized"
          : "failed",
        ...(generatedDraftId ? { generatedDraftId } : {}),
        ...(!generatedDraftId
          ? { reason: "No generated Foundry Config draft was recorded for this output." }
          : failedDraftIdSet.has(generatedDraftId)
            ? { reason: "The governed output draft was rejected." }
            : {})
      };
    }
    if (resource.strategy === "function_resolution") {
      const materialization = functionResourceStates?.get(resourceKey);
      if (materialization) {
        return {
          resourceKey,
          kind: resource.kind,
          resourceId: resource.resourceId,
          status: materialization.status,
          ...(materialization.resolvedResourceId
            ? { resolvedResourceId: materialization.resolvedResourceId }
            : {}),
          ...(materialization.reason ? { reason: materialization.reason } : {})
        };
      }
      const resolution = functionById.get(resource.resourceId);
      const deferred = activationStatus && activationStatus !== "active";
      const deferredStatus = activationStatus === "failed" ? "failed" as const : "pending" as const;
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: resolution ? deferred ? deferredStatus : "resolved" : "failed",
        ...(resolution ? { resolvedResourceId: resolution.installedFunctionId } : {}),
        ...(!resolution
          ? { reason: "The packaged function did not produce an installation resolution." }
          : deferred
            ? { reason: activationStatus === "failed"
              ? "Function materialization was not applied because the governed Marketplace installation failed."
              : "Function materialization waits for governed Marketplace output review or runtime activation." }
            : {})
      };
    }
    if (resource.strategy === "model_resource_registry") {
      const registration = modelResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: registration?.status ?? (upstreamFailure ? "failed" : "pending"),
        reason: registration?.reason
          ?? (upstreamFailure
            ? "Model registration was not applied because the governed Marketplace installation failed."
            : "Model registration waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "agent_draft_registry") {
      const registration = agentResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: registration?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(registration?.resolvedResourceId
          ? { resolvedResourceId: registration.resolvedResourceId }
          : {}),
        reason: registration?.reason
          ?? (upstreamFailure
            ? "Agent draft materialization was not applied because the governed Marketplace installation failed."
            : "Agent draft materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "workshop_draft_registry") {
      const materialization = workshopResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Workshop draft materialization was not applied because the governed Marketplace installation failed."
            : "Workshop draft materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "data_connection_source_registry") {
      const materialization = dataSourceResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Data Connection source materialization was not applied because the governed Marketplace installation failed."
            : "Data Connection source materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "simulation_scenario_registry") {
      const materialization = scenarioResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Simulation scenario materialization was not applied because the governed Marketplace installation failed."
            : "Simulation scenario materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "vertex_graph_registry") {
      const materialization = vertexGraphResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Vertex graph materialization was not applied because the governed Marketplace installation failed."
            : "Vertex graph materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "code_repository_template_registry") {
      const materialization = codeTemplateResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Code repository template materialization was not applied because the governed Marketplace installation failed."
            : "Code repository template materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "project_resource_file_registry") {
      const materialization = projectFileResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Project file materialization was not applied because the governed Marketplace installation failed."
            : "Project file materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "pipeline_project_resource_registry") {
      const materialization = pipelineResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId
          ? { resolvedResourceId: materialization.resolvedResourceId }
          : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Pipeline materialization was not applied because the governed Marketplace installation failed."
            : "Pipeline materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "developer_application_registry") {
      const materialization = developerApplicationResourceStates?.get(resourceKey);
      const upstreamFailure = failedDraftIdSet.size > 0
        || runtimeActivation?.status === "failed_registry_activation";
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: materialization?.status ?? (upstreamFailure ? "failed" : "pending"),
        ...(materialization?.resolvedResourceId ? { resolvedResourceId: materialization.resolvedResourceId } : {}),
        reason: materialization?.reason
          ?? (upstreamFailure
            ? "Developer Application materialization was not applied because the governed Marketplace installation failed."
            : "Developer Application materialization waits for governed Marketplace output review.")
      };
    }
    if (resource.strategy === "runtime_plugin_registry") {
      const runtimeStatus = runtimeActivation?.status;
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: runtimeStatus === "active"
          ? "registered"
          : runtimeStatus === "failed_registry_activation"
            ? "failed"
            : "pending",
        ...(runtimeStatus === "failed_registry_activation"
          ? { reason: runtimeActivation?.reason }
          : {})
      };
    }
    if (resource.strategy === "metadata_only") {
      return {
        resourceKey,
        kind: resource.kind,
        resourceId: resource.resourceId,
        status: "metadata_only",
        reason: "Resource is recorded in the Marketplace manifest but has no installer materializer yet."
      };
    }
    return {
      resourceKey,
      kind: resource.kind,
      resourceId: resource.resourceId,
      status: "blocked",
      reason: "Resource has no governed installer."
    };
  });
}

const MODEL_KINDS = new Set<unknown>(["chat", "omni", "embedding", "speech"]);
const MODEL_PROVIDERS = new Set<unknown>([
  "openai_compatible",
  "openai_mimo",
  "deepseek",
  "openai",
  "azure_openai",
  "anthropic",
  "google",
  "local"
]);
const MODEL_CAPABILITIES = new Set<unknown>([
  "chat",
  "tools",
  "vision",
  "audio_input",
  "audio_output",
  "video",
  "speech_synthesis",
  "reasoning",
  "embeddings"
]);
const MODEL_ID_PATTERN = /^[A-Za-z0-9_.:-]+$/u;

function marketplaceModelResourceIssues(
  resource: MarketplaceProductResource,
  resourceKey: string
): MarketplaceProductResourceIssue[] {
  const issues: MarketplaceProductResourceIssue[] = [];
  const model = resource.model;
  if (!model || typeof model !== "object" || Array.isArray(model)) {
    return [{
      code: "invalid_model_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace model resource '${resourceKey}' must declare portable model metadata.`
    }];
  }
  const raw = model as unknown as Record<string, unknown>;
  const id = stringValue(raw.id);
  const modelName = stringValue(raw.model);
  const displayName = stringValue(raw.displayName);
  if (!id || id !== resource.resourceId || !MODEL_ID_PATTERN.test(id)) {
    issues.push({
      code: "invalid_model_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace model resource '${resourceKey}' must use a valid definition id matching resourceId.`
    });
  }
  if (!displayName || !modelName) {
    issues.push({
      code: "invalid_model_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace model resource '${resourceKey}' requires displayName and model.`
    });
  }
  if (!MODEL_KINDS.has(raw.kind) || !MODEL_PROVIDERS.has(raw.provider)) {
    issues.push({
      code: "invalid_model_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace model resource '${resourceKey}' uses an unsupported AIP model kind or provider.`
    });
  }
  const capabilities = Array.isArray(raw.capabilities) ? raw.capabilities : [];
  if (!capabilities.length || capabilities.some((capability) => !MODEL_CAPABILITIES.has(capability))) {
    issues.push({
      code: "invalid_model_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace model resource '${resourceKey}' must declare valid AIP capabilities.`
    });
  }
  const providerConnectionId = stringValue(raw.providerConnectionId);
  if (providerConnectionId && !MODEL_ID_PATTERN.test(providerConnectionId)) {
    issues.push({
      code: "invalid_model_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace model resource '${resourceKey}' has an invalid provider connection id.`
    });
  }
  for (const key of ["credentialRefs", "apiKey", "secret", "secretRef"]) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      issues.push({
        code: "model_resource_credentials_forbidden",
        severity: "error",
        resourceKey,
        message: `Marketplace model resource '${resourceKey}' cannot carry '${key}'; configure credentials in AIP Control after installation.`
      });
    }
  }
  return issues;
}

function marketplaceAgentResourceIssues(
  resource: MarketplaceProductResource,
  resourceKey: string
): MarketplaceProductResourceIssue[] {
  const issues: MarketplaceProductResourceIssue[] = [];
  const agent = resource.agent;
  if (!agent || typeof agent !== "object" || Array.isArray(agent)) {
    return [{
      code: "invalid_agent_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace Agent resource '${resourceKey}' must declare portable Agent metadata.`
    }];
  }
  const raw = agent as unknown as Record<string, unknown>;
  if (raw.outputContract !== undefined) {
    try {
      const output = normalizeAgentOutputContract(raw.outputContract);
      if (!output?.fields.length || !output.fields.some((field) => field.name === output.answerField && field.type === "string")) {
        throw new Error("a structured output contract requires declared fields and a string answer field");
      }
    } catch (error) {
      issues.push({ code: "invalid_agent_definition", severity: "error", resourceKey,
        message: `Marketplace Agent resource '${resourceKey}' has an invalid output contract: ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  const id = stringValue(raw.id);
  const displayName = stringValue(raw.displayName);
  const model = stringValue(raw.model);
  const expectedType = resource.kind === "chatbot" ? "assist" : "standard";
  if (!id || id !== resource.resourceId || !MODEL_ID_PATTERN.test(id)) {
    issues.push({
      code: "invalid_agent_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace Agent resource '${resourceKey}' must use a valid definition id matching resourceId.`
    });
  }
  if (!displayName || !model || raw.agentType !== expectedType) {
    issues.push({
      code: "invalid_agent_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace ${resource.kind === "chatbot" ? "Chatbot" : "Agent"} resource '${resourceKey}' requires displayName, model, and agentType '${expectedType}'.`
    });
  }
  if (raw.temperature !== undefined && (
    typeof raw.temperature !== "number"
    || !Number.isFinite(raw.temperature)
    || raw.temperature < 0
    || raw.temperature > 1
  )) {
    issues.push({
      code: "invalid_agent_definition",
      severity: "error",
      resourceKey,
      message: `Marketplace Agent resource '${resourceKey}' has a temperature outside the supported 0-1 range.`
    });
  }

  const forbiddenKeys = [
    "projectId",
    "resourceId",
    "resourceType",
    "projectBinding",
    "locationPath",
    "objectSetIds",
    "savedObjectSetIds",
    "knowledgeSources",
    "retrievalContexts",
    "publishSettings",
    "publishedFunction",
    "credentialRefs",
    "apiKey",
    "secret",
    "secretRef"
  ];
  for (const key of forbiddenKeys) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      issues.push({
        code: "agent_resource_bindings_forbidden",
        severity: "error",
        resourceKey,
        message: `Marketplace Agent resource '${resourceKey}' cannot carry project-bound field '${key}'; bind it in the target project through Agent Studio.`
      });
    }
  }

  if (raw.variables !== undefined) {
    if (!Array.isArray(raw.variables)) {
      issues.push({
        code: "invalid_agent_definition",
        severity: "error",
        resourceKey,
        message: `Marketplace Agent resource '${resourceKey}' variables must be an array.`
      });
    } else {
      const variableIds = new Set<string>();
      for (const variable of raw.variables) {
        const value = variable && typeof variable === "object" && !Array.isArray(variable)
          ? variable as Record<string, unknown>
          : {};
        const variableId = stringValue(value.variableId);
        if (!variableId || variableIds.has(variableId) || value.kind !== "string" || !stringValue(value.name)) {
          issues.push({
            code: "invalid_agent_definition",
            severity: "error",
            resourceKey,
            message: `Marketplace Agent resource '${resourceKey}' contains an invalid string application variable.`
          });
        }
        if (variableId) variableIds.add(variableId);
        if (value.defaultValue !== undefined && typeof value.defaultValue !== "string") {
          issues.push({
            code: "agent_resource_bindings_forbidden",
            severity: "error",
            resourceKey,
            message: `Marketplace Agent resource '${resourceKey}' may only carry string variable defaults.`
          });
        }
        for (const key of ["objectTypeId", "savedObjectSetId", "objectSetTotal", "membershipVersion", "objectSetSavedAt"]) {
          if (Object.prototype.hasOwnProperty.call(value, key)) {
            issues.push({
              code: "agent_resource_bindings_forbidden",
              severity: "error",
              resourceKey,
              message: `Marketplace Agent resource '${resourceKey}' cannot carry project-bound variable field '${key}'.`
            });
          }
        }
      }
    }
  }
  if (raw.tools !== undefined) {
    if (!Array.isArray(raw.tools)) {
      issues.push({
        code: "invalid_agent_definition",
        severity: "error",
        resourceKey,
        message: `Marketplace Agent resource '${resourceKey}' tools must be an array.`
      });
    } else {
      const toolNames = new Set<string>();
      for (const tool of raw.tools) {
        const value = tool && typeof tool === "object" && !Array.isArray(tool)
          ? tool as Record<string, unknown>
          : {};
        const toolName = stringValue(value.toolName);
        if (!toolName || toolNames.has(toolName)) {
          issues.push({
            code: "invalid_agent_definition",
            severity: "error",
            resourceKey,
            message: `Marketplace Agent resource '${resourceKey}' contains a missing or duplicate tool binding.`
          });
        }
        if (toolName) toolNames.add(toolName);
        if (Object.prototype.hasOwnProperty.call(value, "config")) {
          issues.push({
            code: "agent_resource_bindings_forbidden",
            severity: "error",
            resourceKey,
            message: `Marketplace Agent resource '${resourceKey}' cannot carry tool configuration; configure project-local bindings in Agent Studio.`
          });
        }
      }
    }
  }
  return issues;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function localizedText(value: unknown, fallback: string): string {
  if (typeof value === "string") return value.trim() || fallback;
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const record = value as Record<string, unknown>;
  for (const key of ["default", "en", "zh-CN", "zh"]) {
    const candidate = stringValue(record[key]);
    if (candidate) return candidate;
  }
  const first = Object.values(record).map(stringValue).find(Boolean);
  return first || fallback;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
