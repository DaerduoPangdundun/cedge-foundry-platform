import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type {
  MarketplaceDataSourcePackage,
  MarketplaceDeveloperApplicationPackage,
  MarketplaceActionTypePackage,
  MarketplaceAgentResourceDefinition,
  MarketplaceCodeTemplatePackage,
  MarketplaceDocumentPackage,
  MarketplaceDocumentPackageDescriptor,
  MarketplaceFunctionPackage,
  MarketplaceMediaPackage,
  MarketplaceMediaPackageDescriptor,
  MarketplaceOntologyObjectTypePackage,
  MarketplacePipelinePackage,
  MarketplaceProduct,
  MarketplaceProductInput,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductDependencyApplication,
  MarketplaceProductResourceOutputOption,
  MarketplaceScenarioPackage,
  MarketplaceStoreSeed,
  MarketplaceVertexGraphPackage,
  MarketplaceWorkshopModulePackage
} from "#shared/marketplace";
import type { SimulationScenario } from "#shared/simulation";
import type { CodeRepository, CodeRepositoryTemplate } from "#shared/code";
import type {
  LocalizedText,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type {
  PlatformModelAsset,
  PlatformModelResourceRegistryResponse
} from "#shared/model-resources";
import type { WorkshopPublishedAppRecord } from "#shared/workshop";
import { workshopPublishedAppSummary } from "../../workshop/workshop_apps.js";
import {
  marketplaceActionTypePackageIssues,
  marketplaceOntologyObjectTypePackageIssues,
  requiredActionDependencies
} from "../packages/marketplace_action_type_package.js";
import {
  deriveMarketplaceDataSourceInputs,
  mergeMarketplaceProductInputs
} from "../installation/marketplace_installation_preflight.js";
import {
  marketplaceProductResourceManifest,
  marketplaceProductResourceManifestIssues
} from "../packages/marketplace_resource_manifest.js";
import { marketplaceWorkshopModulePackageIssues } from "../packages/marketplace_workshop_module_package.js";
import { marketplaceVertexGraphPackageIssues } from "../packages/marketplace_vertex_graph_package.js";
import { marketplaceScenarioPackageIssues } from "../packages/marketplace_scenario_package.js";
import { marketplaceCodeTemplatePackageIssues } from "../packages/marketplace_code_template_package.js";
import { marketplacePipelinePackageIssues } from "../packages/marketplace_pipeline_package.js";
import { marketplaceFunctionPackageIssues } from "../packages/marketplace_function_package.js";
import {
  marketplaceDocumentPackageIssues,
  marketplaceMediaPackageIssues
} from "../packages/marketplace_project_file_package.js";
import { marketplaceProductPackageBudgetIssues } from "../packages/marketplace_product_package_budget.js";
import { marketplaceVersionIsValid } from "../core/marketplace_dependency_contract.js";

export function marketplaceProductAuthoringOptions(
  records: WorkshopPublishedAppRecord[]
): MarketplaceProductDependencyApplication[] {
  const summaries = records.map(workshopPublishedAppSummary);
  const appIdCounts = new Map<string, number>();
  for (const summary of summaries) {
    appIdCounts.set(summary.appId, (appIdCounts.get(summary.appId) ?? 0) + 1);
  }
  return summaries.map((summary) => {
    const appId = summary.appId !== "workshop" && appIdCounts.get(summary.appId) === 1
      ? summary.appId
      : `workshop:${summary.draftId}`;
    return {
      appId,
      draftId: summary.draftId,
      title: summary.title,
      version: summary.version,
      actionTypeIds: [...summary.actionTypeIds].sort()
    };
  }).sort((left, right) => left.title.localeCompare(right.title));
}

export function marketplaceProductResourceOutputOptions(
  actions: ActionTypeRegistryResponse | undefined,
  ontology: OntologyRegistryResponse | undefined,
  modelResources?: PlatformModelResourceRegistryResponse,
  agentRecords?: PlatformAgentDraftRecord[],
  _dataConnectionRegistry?: DataConnectionRegistryResponse,
  simulationScenarios?: SimulationScenario[],
  codeTemplates?: CodeRepositoryTemplate[],
  mediaPackages?: MarketplaceMediaPackageDescriptor[],
  documentPackages?: MarketplaceDocumentPackageDescriptor[],
  vertexGraphPackages?: MarketplaceVertexGraphPackage[],
  codeRepositories?: CodeRepository[]
): {
  actionTypes: MarketplaceProductResourceOutputOption[];
  ontologyObjectTypes: MarketplaceProductResourceOutputOption[];
  models: MarketplaceProductResourceOutputOption[];
  agents?: MarketplaceProductResourceOutputOption[];
  chatbots?: MarketplaceProductResourceOutputOption[];
  dataSources?: MarketplaceProductResourceOutputOption[];
  scenarios?: MarketplaceProductResourceOutputOption[];
  codeTemplates?: MarketplaceProductResourceOutputOption[];
  media?: MarketplaceProductResourceOutputOption[];
  documents?: MarketplaceProductResourceOutputOption[];
  vertexGraphs?: MarketplaceProductResourceOutputOption[];
} {
  const agentOptions = (agentRecords ?? [])
    .filter((record) => record.status === "published")
    .flatMap((record) => {
      const agent = portableAgentDefinition(record);
      if (!agent) return [];
      return [{
        id: record.agentId,
        kind: record.agentType === "assist" ? "chatbot" as const : "agent" as const,
        label: agent.displayName,
        description: agent.description || `${agent.agentType} Agent`,
        icon: record.agentType === "assist" ? "chat" : "applications",
        agent
      }];
    })
    .sort(compareOutputOptions);
  const scenarioOptions = portableScenarioOutputOptions(simulationScenarios);
  const codeTemplateOptions = [
    ...portableCodeTemplateOutputOptions(codeTemplates),
    ...(codeRepositories ?? []).filter((repository) => repository.status !== "archived").map((repository) => ({
      id: repository.repoId,
      kind: "code_template" as const,
      label: repository.name,
      description: repository.description?.trim() || "Portable source code repository",
      icon: "code",
      sourceCode: true
    }))
  ].filter((option, index, options) => options.findIndex((candidate) => candidate.id === option.id) === index)
    .sort(compareOutputOptions);
  const mediaOptions = portableMediaOutputOptions(mediaPackages);
  const documentOptions = portableDocumentOutputOptions(documentPackages);
  return {
    actionTypes: (actions?.actionTypes ?? []).map((action) => ({
      id: action.id,
      kind: "action_type" as const,
      label: action.title.trim() || action.id,
      description: action.description.trim(),
      icon: action.icon?.trim() || "take-action",
      ontologyObjectTypeIds: requiredActionDependencies(action).ontologyObjectTypeIds
    })).sort(compareOutputOptions),
    ontologyObjectTypes: (ontology?.objectTypes ?? []).map((objectType) => ({
      id: objectType.id,
      kind: "ontology_object_type" as const,
      label: localizedText(objectType.label, objectType.id),
      description: localizedText(objectType.description, ""),
      icon: "cube"
    })).sort(compareOutputOptions),
    models: (modelResources?.assets ?? []).flatMap((asset) => {
      const endpoint = modelResources?.endpoints.find((candidate) =>
        candidate.assetId === asset.assetId
      );
      return [{
        id: asset.assetId,
        kind: "model" as const,
        label: asset.displayName.trim() || asset.assetId,
        description: `${asset.provider} · ${asset.providerModel}`,
        icon: "box",
        model: {
          id: asset.assetId,
          kind: asset.kind,
          displayName: asset.displayName,
          provider: asset.provider,
          ...(asset.providerConnectionId ? { providerConnectionId: asset.providerConnectionId } : {}),
          model: asset.providerModel,
          ...(endpoint?.apiBase ? { apiBase: endpoint.apiBase } : {}),
          ...(endpoint?.apiPath ? { apiPath: endpoint.apiPath } : {}),
          ...(endpoint?.requestFormat ? { requestFormat: endpoint.requestFormat } : {}),
          ...(endpoint?.speech ? { speech: endpoint.speech } : {}),
          capabilities: [...asset.capabilities],
          ...(asset.contextWindow !== undefined ? { contextWindow: asset.contextWindow } : {}),
          ...(asset.maxOutputTokens !== undefined ? { maxOutputTokens: asset.maxOutputTokens } : {}),
          ...(asset.temperature !== undefined ? { temperature: asset.temperature } : {}),
          ...(asset.pricing ? { pricing: asset.pricing } : {}),
          ...(asset.rateLimits ? { rateLimits: asset.rateLimits } : {}),
          ...(asset.experimental ? { experimental: true } : {}),
          ...(asset.notes ? { notes: asset.notes } : {})
        }
      }];
    }).sort(compareOutputOptions),
    ...(agentRecords ? {
      agents: agentOptions.filter((option) => option.kind === "agent"),
      chatbots: agentOptions.filter((option) => option.kind === "chatbot")
    } : {}),
    ...(simulationScenarios ? { scenarios: scenarioOptions } : {}),
    ...(codeTemplates || codeRepositories ? { codeTemplates: codeTemplateOptions } : {}),
    ...(mediaPackages ? { media: mediaOptions } : {}),
    ...(documentPackages ? { documents: documentOptions } : {}),
    ...(vertexGraphPackages ? {
      vertexGraphs: vertexGraphPackages.map((packaged) => ({
        id: packaged.graphId,
        kind: "vertex_graph" as const,
        label: packaged.title,
        description: packaged.description ?? "Portable governed Vertex system graph",
        icon: "graph",
        vertexGraph: packaged
      })).sort(compareOutputOptions)
    } : {})
  };
}

export function previewMarketplaceProduct(
  request: MarketplaceProductAuthoringRequest,
  records: WorkshopPublishedAppRecord[],
  actions: ActionTypeRegistryResponse | undefined,
  ontology: OntologyRegistryResponse | undefined,
  modelResources?: PlatformModelResourceRegistryResponse,
  agentRecords?: PlatformAgentDraftRecord[],
  _dataConnectionRegistry?: DataConnectionRegistryResponse,
  simulationScenarios?: SimulationScenario[],
  codeTemplates?: CodeRepositoryTemplate[],
  mediaPackages?: MarketplaceMediaPackage[],
  documentPackages?: MarketplaceDocumentPackage[],
  vertexGraphPackages?: MarketplaceVertexGraphPackage[],
  authoringStore?: MarketplaceStoreSeed,
  authoringIssues: readonly string[] = [],
): MarketplaceProductAuthoringPreviewResponse {
  const issues: string[] = [...authoringIssues];
  const releaseChannel = marketplaceProductReleaseChannel(request.releaseChannel, issues);
  const devops = marketplaceProductAuthoringDevOps(request, authoringStore, issues);
  const applications = marketplaceProductAuthoringOptions(records);
  const applicationById = new Map(applications.flatMap((application) => [
    [application.appId, application],
    [application.draftId, application]
  ]));
  const selectedApplications = unique(request.workshopAppIds).flatMap((id) => {
    const application = applicationById.get(id);
    if (!application) {
      issues.push(`Published Workshop application '${id}' was not found in the current project.`);
      return [];
    }
    return [application];
  });
  const workshopModulePackages: MarketplaceWorkshopModulePackage[] = selectedApplications.flatMap((application) => {
    const record = records.find((candidate) => candidate.draftId === application.draftId);
    if (!record) {
      issues.push(`Published Workshop application '${application.appId}' has no packageable published record.`);
      return [];
    }
    const payload = structuredClone(record.payload);
    const packaged: MarketplaceWorkshopModulePackage = {
      moduleId: application.appId,
      appId: application.appId,
      title: application.title,
      purpose: record.purpose,
      version: application.version,
      payload
    };
    issues.push(...marketplaceWorkshopModulePackageIssues(packaged));
    return [packaged];
  });
  const dataSourcePackages: MarketplaceDataSourcePackage[] = [];
  if (request.dataSources?.length || request.dataSourcePackages?.length) {
    issues.push(
      "Marketplace Data Connection source outputs are not supported by the official product contract; use a typed installation input instead."
    );
  }
  const scenarioPackages = portableScenarioPackagesForRequest(request, simulationScenarios);
  for (const packaged of scenarioPackages) {
    issues.push(...marketplaceScenarioPackageIssues(packaged).map((issue) =>
      `Simulation scenario '${packaged.scenarioId || "unknown"}': ${issue}`
    ));
  }
  const codeTemplatePackages = portableCodeTemplatePackagesForRequest(request, codeTemplates);
  for (const packaged of codeTemplatePackages) {
    issues.push(...marketplaceCodeTemplatePackageIssues(packaged).map((issue) =>
      `Code template '${packaged.templateId || "unknown"}': ${issue}`
    ));
  }
  const selectedMediaPackages = portableMediaPackagesForRequest(request, mediaPackages);
  for (const packaged of selectedMediaPackages) {
    issues.push(...marketplaceMediaPackageIssues(packaged).map((issue) =>
      `Media '${packaged.mediaId || "unknown"}': ${issue}`
    ));
  }
  const selectedDocumentPackages = portableDocumentPackagesForRequest(request, documentPackages);
  for (const packaged of selectedDocumentPackages) {
    issues.push(...marketplaceDocumentPackageIssues(packaged).map((issue) =>
      `Document '${packaged.documentId || "unknown"}': ${issue}`
    ));
  }
  const selectedDeveloperApplications = uniqueDeveloperApplicationPackages(
    request.developerApplicationPackages ?? [],
    issues
  );
  const selectedPipelinePackages = uniquePipelinePackages(
    request.pipelinePackages ?? [],
    issues
  );
  for (const packaged of selectedPipelinePackages) {
    issues.push(...marketplacePipelinePackageIssues(packaged).map((issue) =>
      `Pipeline '${packaged.pipelineId || "unknown"}': ${issue}`
    ));
  }
  const explicitActionTypePackages = uniqueActionTypePackages(
    request.actionTypePackages ?? [],
    issues
  );
  const selectedFunctionPackages = uniqueFunctionPackages(
    request.functionPackages ?? [],
    issues
  );
  for (const packaged of selectedFunctionPackages) {
    issues.push(...marketplaceFunctionPackageIssues(packaged).map((issue) =>
      `Function '${packaged.definition.id || "unknown"}': ${issue}`
    ));
  }
  const availableVertexGraphs = new Map(
    (vertexGraphPackages ?? []).map((packaged) => [packaged.graphId, packaged])
  );
  const selectedVertexGraphPackages = new Map(
    (request.vertexGraphPackages ?? []).map((packaged) => [packaged.graphId, packaged])
  );
  for (const graphId of request.vertexGraphs ?? []) {
    const packaged = availableVertexGraphs.get(graphId);
    if (!packaged) {
      issues.push(`Vertex graph '${graphId}' was not found or is not portable in the current project.`);
      continue;
    }
    selectedVertexGraphPackages.set(graphId, packaged);
  }
  for (const packaged of selectedVertexGraphPackages.values()) {
    issues.push(...marketplaceVertexGraphPackageIssues(packaged).map((issue) =>
      `Vertex graph '${packaged.graphId || "unknown"}': ${issue}`
    ));
  }
  const discoveredActionTypeIds = unique(
    selectedApplications.flatMap((application) => application.actionTypeIds)
  );
  const applicationActionTypeIds = request.actionTypeIds
    ? unique(request.actionTypeIds)
    : discoveredActionTypeIds;
  const discoveredSet = new Set(discoveredActionTypeIds);
  for (const actionTypeId of applicationActionTypeIds) {
    if (!discoveredSet.has(actionTypeId)) {
      issues.push(
        `Action type '${actionTypeId}' is not referenced by a selected Workshop application.`
      );
    }
  }
  const requestedActionTypeIds = unique([
    ...applicationActionTypeIds,
    ...(request.manualActionTypeIds ?? []),
    ...[...selectedVertexGraphPackages.values()].flatMap((packaged) => [
      packaged.document.graph,
      ...packaged.document.revisions.map((revision) => revision.graph)
    ].flatMap((graph) => graph.scenario?.actionSteps.map((step) => step.actionTypeId) ?? []))
  ]);
  const explicitActionTypeIds = new Set(
    explicitActionTypePackages.map((packaged) => packaged.definition.id)
  );
  const registryActionTypeIds = requestedActionTypeIds.filter((id) => !explicitActionTypeIds.has(id));
  const selectedActionTypeIds = unique([
    ...requestedActionTypeIds,
    ...explicitActionTypePackages.map((packaged) => packaged.definition.id)
  ]);
  const manualOntologyObjectTypeIds = unique(request.ontologyObjectTypeIds ?? []);
  const hasManifestOutputs = Boolean(request.resourceManifest?.resources.length);
  const externalOntologyObjectTypeIds = unique(
    request.externalOntologyObjectTypeIds ?? []
  );
  if (
    !selectedApplications.length
    && !selectedActionTypeIds.length
    && !manualOntologyObjectTypeIds.length
    && !hasManifestOutputs
    && !dataSourcePackages.length
    && !request.dataSources?.length
    && !scenarioPackages.length
    && !request.scenarios?.length
    && !codeTemplatePackages.length
    && !request.codeTemplates?.length
    && !selectedMediaPackages.length
    && !request.media?.length
    && !selectedDocumentPackages.length
    && !request.documents?.length
    && !selectedVertexGraphPackages.size
    && !selectedDeveloperApplications.length
    && !selectedPipelinePackages.length
    && !explicitActionTypePackages.length
    && !selectedFunctionPackages.length
  ) {
    issues.push("At least one product output must be selected.");
  }
  if (!actions && (request.workshopAppIds.length || registryActionTypeIds.length)) {
    issues.push("The Action Type registry is unavailable.");
  }
  if (!ontology && (registryActionTypeIds.length || manualOntologyObjectTypeIds.length)) {
    issues.push("The Ontology registry is unavailable.");
  }
  if (!codeTemplates && (request.codeTemplates?.length ?? 0) > 0) {
    issues.push("The Code repository template registry is unavailable.");
  }
  if (!mediaPackages && (request.media?.length ?? 0) > 0) {
    issues.push("The source project file registry is unavailable for Media outputs.");
  }
  if (!documentPackages && (request.documents?.length ?? 0) > 0) {
    issues.push("The source project file registry is unavailable for Document outputs.");
  }

  const actionById = new Map(actions?.actionTypes.map((action) => [action.id, action]) ?? []);
  const actionTypes: MarketplaceActionTypePackage[] = [
    ...explicitActionTypePackages.map((packaged) => structuredClone(packaged)),
    ...registryActionTypeIds.flatMap((actionTypeId) => {
    const scopedDefinition = actionById.get(actionTypeId);
    if (!scopedDefinition) {
      issues.push(`Action type '${actionTypeId}' was not found in the active registry.`);
      return [];
    }
    const definition = portableRegistryDefinition(scopedDefinition);
    const workshopModuleIds = selectedApplications
      .filter((application) => application.actionTypeIds.includes(actionTypeId))
      .map((application) => application.appId);
      return [{
      definition,
      dependencies: {
        ...requiredActionDependencies(definition),
        workshopModuleIds: unique(workshopModuleIds)
      }
      }];
    })
  ];
  const actionOntologyObjectTypeIds = unique(
    actionTypes.flatMap((packaged) => packaged.dependencies.ontologyObjectTypeIds)
  );
  const actionOntologySet = new Set(actionOntologyObjectTypeIds);
  for (const objectTypeId of externalOntologyObjectTypeIds) {
    if (!actionOntologySet.has(objectTypeId)) {
      issues.push(
        `Ontology object type '${objectTypeId}' cannot be externalized because no selected Action depends on it.`
      );
    }
  }
  const externalOntologySet = new Set(externalOntologyObjectTypeIds);
  const pipelineOntologyObjectTypeIds = new Set(selectedPipelinePackages.flatMap((pipeline) =>
    pipeline.workspace.localOutputs.flatMap((output) =>
      output.ontologyOutput?.objectTypeId ? [output.ontologyOutput.objectTypeId] : []
    )
  ));
  const ontologyObjectTypeIds = unique([
    ...actionOntologyObjectTypeIds.filter((id) =>
      !externalOntologySet.has(id) && !pipelineOntologyObjectTypeIds.has(id)
    ),
    ...manualOntologyObjectTypeIds
  ]);
  const objectById = new Map(ontology?.objectTypes.map((objectType) => [objectType.id, objectType]) ?? []);
  const dataSourceById = new Map(ontology?.dataSources.map((source) => [source.id, source]) ?? []);
  const ontologyObjects: MarketplaceOntologyObjectTypePackage[] = ontologyObjectTypeIds.flatMap((objectTypeId) => {
    const scopedDefinition = objectById.get(objectTypeId);
    if (!scopedDefinition) {
      issues.push(`Ontology object type '${objectTypeId}' was not found in the active registry.`);
      return [];
    }
    const definition = portableRegistryDefinition(scopedDefinition);
    return [{
      definition,
      datasourceMode: definition.dataSources.length === 0
        ? "none"
        : definition.dataSources.some((id) =>
            dataSourceById.get(id)?.kind.toLowerCase().includes("stream")
          )
          ? "streaming"
          : "batch"
    }];
  });
  const inferredInputs = ontology
    ? deriveMarketplaceDataSourceInputs(ontologyObjects, ontology, issues)
    : [];
  const ontologyObjectInputs = externalOntologyObjectTypeIds.flatMap((objectTypeId) => {
    const definition = objectById.get(objectTypeId);
    if (!definition) {
      issues.push(`Ontology object type '${objectTypeId}' was not found in the active registry.`);
      return [];
    }
    return [{
      id: marketplaceOntologyObjectInputId(objectTypeId),
      label: `Ontology object type for ${localizedText(definition.label, objectTypeId)}`,
      type: "ontology_object" as const,
      required: true,
      description: `Select a compatible Ontology object type in the target project.`,
      ontologyObjectDependency: {
        sourceObjectTypeId: objectTypeId,
        requiredProperties: definition.properties.map((property) => ({
          id: property.id,
          type: property.type
        }))
      }
    }];
  });
  const inputs = refreshMarketplaceSourceInputPresets(
    mergeMarketplaceProductInputs(
      request.inputs ?? [],
      uniqueInputs([
        ...ontologyObjectInputs,
        ...vertexOntologyObjectInputs(
          [...selectedVertexGraphPackages.values()],
          ontologyObjects,
          objectById,
          issues
        ),
        ...inferredInputs,
        ...developerApplicationHostingInputs(selectedDeveloperApplications)
      ]),
      issues
    ),
    objectById,
    issues
  );
  const product: MarketplaceProduct = {
    productId: request.productId.trim(),
    storeId: request.storeId.trim(),
    name: request.name.trim(),
    summary: request.summary.trim(),
    description: request.description.trim(),
    category: request.category.trim(),
    version: request.version.trim(),
    releaseChannel,
    installationMode: marketplaceProductInstallationMode(request.installationMode),
    ...(devops ? { devops } : {}),
    icon: request.icon.trim(),
    tags: unique(request.tags),
    updatedAt: new Date().toISOString(),
    builder: request.builder.trim(),
    content: {
      ontologyObjects,
      actionTypes,
      workshopModules: unique(selectedApplications.map((application) => application.appId)),
      ...(workshopModulePackages.length ? { workshopModulePackages } : {}),
      ...(dataSourcePackages.length ? { dataSourcePackages } : {}),
      ...(scenarioPackages.length ? { scenarioPackages } : {}),
      ...(codeTemplatePackages.length ? { codeTemplatePackages } : {}),
      ...(selectedMediaPackages.length ? { mediaPackages: selectedMediaPackages } : {}),
      ...(selectedDocumentPackages.length ? { documentPackages: selectedDocumentPackages } : {}),
      ...(selectedPipelinePackages.length ? { pipelinePackages: selectedPipelinePackages } : {}),
      ...(selectedFunctionPackages.length ? { functions: selectedFunctionPackages } : {}),
      ...(selectedVertexGraphPackages.size
        ? { vertexGraphPackages: [...selectedVertexGraphPackages.values()] }
        : {}),
      ...(selectedDeveloperApplications.length
        ? { developerApplicationPackages: selectedDeveloperApplications }
        : {}),
      toolboxes: unique([
        ...(request.toolboxes ?? []),
        ...actionTypes.flatMap((packaged) => packaged.definition.requiredToolboxes ?? [])
      ]),
      scenarios: unique(request.scenarios ?? []).filter((scenarioId) =>
        !scenarioPackages.some((packaged) => packaged.scenarioId === scenarioId)
      ),
      codeTemplates: unique(request.codeTemplates ?? []).filter((templateId) =>
        !codeTemplatePackages.some((packaged) => packaged.templateId === templateId)
      ),
      dataSources: unique(request.dataSources ?? []).filter((dataSourceId) =>
        !dataSourcePackages.some((packaged) => packaged.dataSourceId === dataSourceId)
      ),
      ...(selectedMediaPackages.length ? {
        media: unique(request.media ?? []).filter((mediaId) =>
          !selectedMediaPackages.some((packaged) => packaged.mediaId === mediaId)
        )
      } : {}),
      ...(selectedDocumentPackages.length ? {
        documents: unique(request.documents ?? []).filter((documentId) =>
          !selectedDocumentPackages.some((packaged) => packaged.documentId === documentId)
        )
      } : {})
    },
    ...(request.resourceManifest ? { resourceManifest: request.resourceManifest } : {}),
    inputs,
    changelog: request.changelog ?? []
  };
  const resourceManifest = marketplaceProductResourceManifest(product);
  const resourceIssues = marketplaceProductResourceManifestIssues(resourceManifest);
  product.resourceManifest = resourceManifest;
  if (product.devops?.sourceFolder) {
    product.devops.sourceFolder.trackedResourceIds = unique([
      ...(product.devops.sourceFolder.trackedResourceIds ?? []),
      ...resourceManifest.resources.map((resource) => resource.resourceId),
    ]).sort();
  }
  const modelResourcesInManifest = resourceManifest.resources.filter((resource) =>
    resource.kind === "model"
  );
  if (modelResourcesInManifest.length && !modelResources) {
    issues.push("The tenant-scoped model resource Registry is unavailable.");
  } else if (modelResourcesInManifest.length && modelResources) {
    const assetsById = new Map(modelResources.assets.map((asset) => [asset.assetId, asset]));
    for (const resource of modelResourcesInManifest) {
      const definition = resource.model;
      const asset = assetsById.get(resource.resourceId);
      if (!asset) {
        issues.push(`Model resource '${resource.resourceId}' was not found in the current tenant Registry.`);
        continue;
      }
      if (definition && !sameModelIdentity(asset, definition)) {
        issues.push(`Model resource '${resource.resourceId}' does not match the current tenant Registry identity.`);
      }
    }
  }
  const agentResourcesInManifest = resourceManifest.resources.filter((resource) =>
    resource.kind === "agent" || resource.kind === "chatbot"
  );
  if (agentResourcesInManifest.length && !agentRecords) {
    issues.push("The tenant-scoped Agent Studio registry is unavailable.");
  } else if (agentResourcesInManifest.length && agentRecords) {
    const agentsById = new Map(agentRecords.map((record) => [record.agentId, record]));
    for (const resource of agentResourcesInManifest) {
      const record = agentsById.get(resource.resourceId);
      const definition = resource.agent;
      if (!record || record.status !== "published") {
        issues.push(`Published Agent resource '${resource.resourceId}' was not found in the current project.`);
        continue;
      }
      if (resource.kind === "agent" && record.agentType !== "standard") {
        issues.push(`Agent resource '${resource.resourceId}' does not match the selected Agent type.`);
      }
      if (resource.kind === "chatbot" && record.agentType !== "assist") {
        issues.push(`Chatbot resource '${resource.resourceId}' does not match the selected Chatbot type.`);
      }
      if (definition && !sameAgentIdentity(record, definition)) {
        issues.push(`Agent resource '${resource.resourceId}' does not match the current project Agent identity.`);
      }
    }
  }
  issues.push(...resourceIssues
    .filter((issue) => issue.severity === "error")
    .map((issue) => issue.message));
  issues.push(...marketplaceProductPackageBudgetIssues(product));
  if (!product.productId) issues.push("Product ID is required.");
  if (!product.storeId) issues.push("Store ID is required.");
  if (!product.name) issues.push("Product name is required.");
  if (!product.summary) issues.push("Product summary is required.");
  if (!product.description) issues.push("Product description is required.");
  if (!product.category) issues.push("Product category is required.");
  if (!product.version) issues.push("Product version is required.");
  else if (!marketplaceVersionIsValid(product.version)) {
    issues.push("Product version must use semantic versioning (major.minor.patch).");
  }
  if (!product.releaseChannel) issues.push("Product release channel is required.");
  for (const packaged of ontologyObjects) {
    issues.push(...marketplaceOntologyObjectTypePackageIssues(packaged));
  }
  for (const packaged of actionTypes) {
    issues.push(...marketplaceActionTypePackageIssues(packaged, product.content, product.inputs));
  }
  return {
    product,
    dependencies: {
      applications: selectedApplications,
      discoveredActionTypeIds,
      selectedActionTypeIds,
      ontologyObjectTypeIds,
      externalOntologyObjectTypeIds
    },
    validation: {
      ok: unique(issues).length === 0,
      issues: unique(issues),
      resourceIssues
    }
  };
}

function marketplaceProductReleaseChannel(value: string, issues: string[]): string {
  const normalized = value.trim().toLowerCase();
  if (["release", "pre-stable", "stable"].includes(normalized)) return normalized;
  issues.push("Product release channel must be Release, Pre-Stable, or Stable.");
  return normalized;
}

function marketplaceProductAuthoringDevOps(
  request: MarketplaceProductAuthoringRequest,
  store: MarketplaceStoreSeed | undefined,
  issues: string[],
): MarketplaceProduct["devops"] | undefined {
  const trackingMode = request.sourceFolderTracking?.mode ?? "manual";
  const tracked = trackingMode === "tracked" || trackingMode === "strict";
  const requestedStrict = request.devops?.folderTracking === "strict";
  const strict = trackingMode === "strict" && requestedStrict;
  const sourceFolder = request.devops?.sourceFolder;
  if (requestedStrict && trackingMode !== "strict") {
    issues.push(
      "Strict folder tracking requires a server-discovered source-folder snapshot.",
    );
  }
  if (tracked && (
    !sourceFolder
    || !sourceFolder.projectId
    || !sourceFolder.snapshotDigest
    || !sourceFolder.capturedAt
    || !sourceFolder.discoveredResourceIds.length
  )) {
    issues.push(
      "Folder tracking requires a server-discovered source-folder snapshot.",
    );
  }
  const requestedCoordinate = request.devops?.mavenCoordinate;
  const requestedFolderStructure = request.productSettings?.preserveFolderStructure === true;
  const folderStructure = tracked && sourceFolder
    ? request.devops?.folderStructure
    : undefined;
  if (requestedFolderStructure && (!tracked || !sourceFolder)) {
    issues.push("Folder Structure requires a server-discovered tracked source folder.");
  } else if (requestedFolderStructure && !folderStructure?.enabled) {
    issues.push("Folder Structure requires a server-generated folder topology snapshot.");
  }
  const buildSettings = {
    buildDatasets: request.productSettings?.buildDatasets === true,
    buildModels: request.productSettings?.buildModels === true,
  };
  const productId = request.productId.trim();
  const configuredCoordinate = store?.mavenGroup && productId
    ? { groupId: store.mavenGroup, artifactId: productId }
    : undefined;
  if (requestedCoordinate && (
    requestedCoordinate.groupId.trim() !== configuredCoordinate?.groupId
    || requestedCoordinate.artifactId.trim() !== configuredCoordinate?.artifactId
  )) {
    issues.push(
      "Product Maven coordinate must be derived from the enrollment namespace, owning store, and product ID.",
    );
  }
  if (!configuredCoordinate && !request.devops && !request.productSettings) return undefined;
  return {
    folderTracking: strict && sourceFolder ? "strict" : "loose",
    ...(tracked && sourceFolder ? { sourceFolder: structuredClone(sourceFolder) } : {}),
    ...(folderStructure?.enabled
      ? { folderStructure: structuredClone(folderStructure) }
      : {}),
    ...(request.productSettings ? { buildSettings } : {}),
    ...(configuredCoordinate ? { mavenCoordinate: configuredCoordinate } : {}),
  };
}

function sameModelIdentity(
  asset: PlatformModelAsset,
  definition: NonNullable<NonNullable<MarketplaceProduct["resourceManifest"]>["resources"][number]["model"]>
): boolean {
  return asset.provider === definition.provider
    && asset.providerModel === definition.model
    && (!definition.providerConnectionId
      || asset.providerConnectionId === definition.providerConnectionId);
}

function sameAgentIdentity(
  record: Pick<PlatformAgentDraftRecord, "agentType" | "model">,
  definition: MarketplaceAgentResourceDefinition
): boolean {
  return record.agentType === definition.agentType && record.model === definition.model;
}

function portableAgentDefinition(
  record: PlatformAgentDraftRecord
): MarketplaceAgentResourceDefinition | undefined {
  if (record.objectSetIds.length || record.variables.some((variable) =>
    variable.kind !== "string"
    || variable.objectTypeId
    || variable.savedObjectSetId
    || variable.defaultValue !== undefined && typeof variable.defaultValue !== "string"
  )) return undefined;
  if (record.toolBindings?.some((binding) => binding.config !== undefined)) return undefined;
  const publishSettings = record.publishSettings;
  if (
    record.publishedFunction
    || publishSettings?.function.enabled
    || (publishSettings?.knowledgeSources?.length ?? 0) > 0
    || (publishSettings?.retrievalContexts?.length ?? 0) > 0
  ) return undefined;
  return {
    id: record.agentId,
    agentType: record.agentType,
    displayName: record.name,
    description: record.description,
    model: record.model,
    ...(record.speechModel ? { speechModel: record.speechModel } : {}),
    ...(record.temperature !== undefined ? { temperature: record.temperature } : {}),
    instructions: record.instructions,
    ...(record.variables.length ? {
      variables: record.variables.map((variable) => ({
        variableId: variable.variableId,
        kind: "string" as const,
        name: variable.name,
        ...(variable.description ? { description: variable.description } : {}),
        ...(typeof variable.defaultValue === "string" ? { defaultValue: variable.defaultValue } : {}),
        ...(variable.llmVisible !== undefined ? { llmVisible: variable.llmVisible } : {}),
        ...(variable.accessMode ? { accessMode: variable.accessMode } : {})
      }))
    } : {}),
    ...(record.toolBindings?.length ? {
      tools: record.toolBindings.map((binding) => ({
        toolName: binding.toolName,
        ...(binding.mode ? { mode: binding.mode } : {}),
        ...(binding.description ? { description: binding.description } : {})
      }))
    } : {}),
    ...(record.governance ? { governance: structuredClone(record.governance) } : {}),
    ...(publishSettings?.conversation ? {
      conversation: structuredClone(publishSettings.conversation)
    } : {})
  };
}

function portableScenarioOutputOptions(
  scenarios: SimulationScenario[] | undefined
): MarketplaceProductResourceOutputOption[] {
  if (!scenarios) return [];
  return scenarios
    .filter((scenario) => scenario.status !== "archived")
    .flatMap((scenario) => {
      const packaged = portableScenarioPackage(scenario);
      if (!packaged || marketplaceScenarioPackageIssues(packaged).length) return [];
      return [{
        id: packaged.scenarioId,
        kind: "scenario" as const,
        label: packaged.name,
        description: packaged.description || `${packaged.profile} Simulation scenario`,
        icon: "timeline-line-chart",
        scenario: packaged
      }];
    })
    .sort(compareOutputOptions);
}

function portableScenarioPackagesForRequest(
  request: MarketplaceProductAuthoringRequest,
  scenarios: SimulationScenario[] | undefined
): MarketplaceScenarioPackage[] {
  const packages = new Map(
    (request.scenarioPackages ?? []).map((packaged) => [packaged.scenarioId, packaged])
  );
  if (!scenarios) return [...packages.values()];
  const options = new Map(
    portableScenarioOutputOptions(scenarios)
      .flatMap((option) => option.scenario ? [[option.id, option.scenario] as const] : [])
  );
  for (const scenarioId of request.scenarios ?? []) {
    const packaged = options.get(scenarioId);
    if (packaged && !packages.has(packaged.scenarioId)) {
      packages.set(packaged.scenarioId, packaged);
    }
  }
  return [...packages.values()];
}

function portableScenarioPackage(
  scenario: SimulationScenario
): MarketplaceScenarioPackage | undefined {
  // A saved ObjectSet is a target-project binding. It cannot be reconstructed
  // from a Marketplace package without an explicit input contract.
  if (scenario.savedObjectSetId || objectRecord(scenario.parameters).__marketplace) {
    return undefined;
  }
  return {
    scenarioId: scenario.scenarioId,
    name: scenario.name,
    ...(scenario.description ? { description: scenario.description } : {}),
    profile: scenario.profile,
    ...(scenario.ontologyVersion ? { ontologyVersion: scenario.ontologyVersion } : {}),
    ...(scenario.rulePackId ? { rulePackId: scenario.rulePackId } : {}),
    allowedActionTypeIds: [...scenario.allowedActionTypeIds],
    parameters: structuredClone(scenario.parameters)
  };
}

function portableCodeTemplateOutputOptions(
  templates: CodeRepositoryTemplate[] | undefined
): MarketplaceProductResourceOutputOption[] {
  if (!templates) return [];
  return templates
    .map((template) => portableCodeTemplatePackage(template))
    .filter((packaged): packaged is MarketplaceCodeTemplatePackage => Boolean(packaged))
    .filter((packaged) => marketplaceCodeTemplatePackageIssues(packaged).length === 0)
    .map((packaged) => ({
      id: packaged.templateId,
      kind: "code_template" as const,
      label: packaged.name,
      description: packaged.description,
      icon: "code",
      codeTemplate: packaged
    }))
    .sort(compareOutputOptions);
}

function portableCodeTemplatePackagesForRequest(
  request: MarketplaceProductAuthoringRequest,
  templates: CodeRepositoryTemplate[] | undefined
): MarketplaceCodeTemplatePackage[] {
  const packages = new Map(
    (request.codeTemplatePackages ?? []).map((packaged) => [packaged.templateId, packaged])
  );
  if (!templates) return [...packages.values()];
  const options = new Map(
    portableCodeTemplateOutputOptions(templates)
      .flatMap((option) => option.codeTemplate ? [[option.id, option.codeTemplate] as const] : [])
  );
  for (const templateId of request.codeTemplates ?? []) {
    const packaged = options.get(templateId);
    if (packaged && !packages.has(packaged.templateId)) {
      packages.set(packaged.templateId, packaged);
    }
  }
  return [...packages.values()];
}

function portableCodeTemplatePackage(
  template: CodeRepositoryTemplate
): MarketplaceCodeTemplatePackage | undefined {
  const packaged: MarketplaceCodeTemplatePackage = {
    templateId: template.templateId,
    kind: template.kind,
    name: template.name,
    description: template.description,
    defaultName: template.defaultName,
    languages: [...template.languages],
    capabilities: [...template.capabilities],
    tags: [...template.tags],
    ...(template.entrypoint ? { entrypoint: template.entrypoint } : {})
  };
  return marketplaceCodeTemplatePackageIssues(packaged).length ? undefined : packaged;
}

function portableMediaOutputOptions(
  packages: MarketplaceMediaPackageDescriptor[] | undefined
): MarketplaceProductResourceOutputOption[] {
  if (!packages) return [];
  return packages
    .map((packaged) => ({
      id: packaged.mediaId,
      kind: "media" as const,
      label: packaged.name,
      description: packaged.description || `${packaged.mediaKind ?? "media"} file ${packaged.fileName}`,
      icon: "media",
      media: packaged
    }))
    .sort(compareOutputOptions);
}

function portableDocumentOutputOptions(
  packages: MarketplaceDocumentPackageDescriptor[] | undefined
): MarketplaceProductResourceOutputOption[] {
  if (!packages) return [];
  return packages
    .map((packaged) => ({
      id: packaged.documentId,
      kind: "document" as const,
      label: packaged.name,
      description: packaged.description || `Document file ${packaged.fileName}`,
      icon: "document",
      document: packaged
    }))
    .sort(compareOutputOptions);
}

function portableMediaPackagesForRequest(
  request: MarketplaceProductAuthoringRequest,
  packages: MarketplaceMediaPackage[] | undefined
): MarketplaceMediaPackage[] {
  const selected = new Map(
    (request.mediaPackages ?? []).map((packaged) => [packaged.mediaId, packaged])
  );
  if (!packages) return [...selected.values()];
  const options = new Map(
    packages.map((packaged) => [packaged.mediaId, packaged] as const)
  );
  for (const mediaId of request.media ?? []) {
    const packaged = options.get(mediaId);
    if (packaged && !selected.has(packaged.mediaId)) selected.set(packaged.mediaId, packaged);
  }
  return [...selected.values()];
}

function portableDocumentPackagesForRequest(
  request: MarketplaceProductAuthoringRequest,
  packages: MarketplaceDocumentPackage[] | undefined
): MarketplaceDocumentPackage[] {
  const selected = new Map(
    (request.documentPackages ?? []).map((packaged) => [packaged.documentId, packaged])
  );
  if (!packages) return [...selected.values()];
  const options = new Map(
    packages.map((packaged) => [packaged.documentId, packaged] as const)
  );
  for (const documentId of request.documents ?? []) {
    const packaged = options.get(documentId);
    if (packaged && !selected.has(packaged.documentId)) selected.set(packaged.documentId, packaged);
  }
  return [...selected.values()];
}

function portableRegistryDefinition<T extends object>(definition: T): T {
  const portable = structuredClone(definition) as T & {
    projectId?: unknown;
    resourceId?: unknown;
    resourceType?: unknown;
    projectBinding?: unknown;
  };
  delete portable.projectId;
  delete portable.resourceId;
  delete portable.resourceType;
  delete portable.projectBinding;
  return portable;
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort();
}

function uniqueDeveloperApplicationPackages(
  packages: MarketplaceDeveloperApplicationPackage[],
  issues: string[]
): MarketplaceDeveloperApplicationPackage[] {
  const selected = new Map<string, MarketplaceDeveloperApplicationPackage>();
  for (const packaged of packages) {
    const applicationId = packaged.applicationId.trim();
    if (!applicationId || packaged.package?.schemaVersion !== 1) {
      issues.push("A selected Developer Application does not have a portable Marketplace package.");
      continue;
    }
    if (selected.has(applicationId)) {
      issues.push(`Developer Application '${applicationId}' is selected more than once.`);
      continue;
    }
    selected.set(applicationId, packaged);
  }
  return [...selected.values()];
}

function uniquePipelinePackages(
  packages: MarketplacePipelinePackage[],
  issues: string[]
): MarketplacePipelinePackage[] {
  const selected = new Map<string, MarketplacePipelinePackage>();
  for (const packaged of packages) {
    const pipelineId = packaged.pipelineId.trim();
    if (!pipelineId) {
      issues.push("A selected Pipeline package does not have a pipelineId.");
      continue;
    }
    if (selected.has(pipelineId)) {
      issues.push(`Pipeline '${pipelineId}' is selected more than once.`);
      continue;
    }
    selected.set(pipelineId, packaged);
  }
  return [...selected.values()];
}

function uniqueActionTypePackages(
  packages: MarketplaceActionTypePackage[],
  issues: string[]
): MarketplaceActionTypePackage[] {
  const selected = new Map<string, MarketplaceActionTypePackage>();
  for (const packaged of packages) {
    const actionTypeId = packaged.definition?.id?.trim() ?? "";
    if (!actionTypeId) {
      issues.push("A selected Action type package does not have an Action type ID.");
      continue;
    }
    if (selected.has(actionTypeId)) {
      issues.push(`Action type '${actionTypeId}' is selected more than once.`);
      continue;
    }
    selected.set(actionTypeId, packaged);
  }
  return [...selected.values()];
}

function uniqueFunctionPackages(
  packages: MarketplaceFunctionPackage[],
  issues: string[]
): MarketplaceFunctionPackage[] {
  const selected = new Map<string, MarketplaceFunctionPackage>();
  for (const packaged of packages) {
    const functionId = packaged.definition?.id?.trim() ?? "";
    if (!functionId) {
      issues.push("A selected Function package does not have a Function ID.");
      continue;
    }
    if (selected.has(functionId)) {
      issues.push(`Function '${functionId}' is selected more than once.`);
      continue;
    }
    selected.set(functionId, packaged);
  }
  return [...selected.values()];
}

function developerApplicationHostingInputs(
  packages: MarketplaceDeveloperApplicationPackage[]
): MarketplaceProductInput[] {
  return packages.flatMap((packaged) => {
    const website = packaged.package.website;
    if (!website) return [];
    const customDomain = website.domainType === "custom_domain";
    return [{
      id: developerApplicationHostingInputId(packaged.applicationId, customDomain ? "customDomain" : "subdomain"),
      label: customDomain
        ? `${packaged.package.application.displayName} custom domain`
        : `${packaged.package.application.displayName} subdomain`,
      type: "string" as const,
      required: true,
      description: customDomain
        ? "Provide the approved target-environment hostname for this application."
        : "Choose the target-environment Foundry hosting subdomain."
    }];
  });
}

export function developerApplicationHostingInputId(
  applicationId: string,
  field: "subdomain" | "customDomain"
): string {
  return `developer-application:${applicationId}:${field}`;
}

function vertexOntologyObjectInputs(
  packages: MarketplaceVertexGraphPackage[],
  packagedObjectTypes: MarketplaceOntologyObjectTypePackage[],
  objectTypesById: ReadonlyMap<string, OntologyObjectTypeDefinition>,
  issues: string[]
): MarketplaceProductInput[] {
  const outputObjectTypeIds = new Set(
    packagedObjectTypes.map((packaged) => packaged.definition.id)
  );
  const sourceObjectTypeIds = unique(packages.flatMap((packaged) =>
    packaged.objectSets.flatMap((objectSet) =>
      objectSet.query.objectTypeId ? [objectSet.query.objectTypeId] : []
    )
  ));
  return sourceObjectTypeIds.flatMap((objectTypeId) => {
    if (outputObjectTypeIds.has(objectTypeId)) return [];
    const definition = objectTypesById.get(objectTypeId);
    if (!definition) {
      issues.push(`Vertex graph requires Ontology object type '${objectTypeId}', but it is unavailable for input schema validation.`);
      return [];
    }
    return [{
      id: marketplaceOntologyObjectInputId(objectTypeId),
      label: `Ontology object type for ${localizedText(definition.label, objectTypeId)}`,
      type: "ontology_object" as const,
      required: true,
      description: "Map the portable Vertex layer to a compatible target Ontology object type.",
      ontologyObjectDependency: {
        sourceObjectTypeId: objectTypeId,
        requiredProperties: definition.properties.map((property) => ({
          id: property.id,
          type: property.type
        }))
      }
    }];
  });
}

function uniqueInputs(inputs: MarketplaceProductInput[]): MarketplaceProductInput[] {
  const byId = new Map<string, MarketplaceProductInput>();
  for (const input of inputs) {
    const existing = byId.get(input.id);
    if (!existing) {
      byId.set(input.id, input);
      continue;
    }
    if (JSON.stringify(existing) !== JSON.stringify(input)) {
      throw new Error(`Marketplace inferred input '${input.id}' has conflicting dependency contracts.`);
    }
  }
  return [...byId.values()];
}

function refreshMarketplaceSourceInputPresets(
  inputs: MarketplaceProductInput[],
  objectTypes: Map<string, OntologyObjectTypeDefinition>,
  issues: string[]
): MarketplaceProductInput[] {
  return inputs.map((input) => {
    const policy = input.presetPolicy;
    if (policy?.method !== "source") return input;
    const source = marketplaceInputPresetSource(input, objectTypes);
    if (!source) {
      issues.push(
        `Source preset for Marketplace input '${input.id}' has no typed source dependency or default value.`
      );
      return input;
    }
    const current = policy.presets[0];
    const presetId = current?.id?.trim() || "source";
    return {
      ...input,
      presetPolicy: {
        ...policy,
        presets: [{
          id: presetId,
          label: current?.label?.trim() || input.label,
          value: source.value,
          locator: source.locator
        }],
        ...(policy.defaultPresetId
          ? { defaultPresetId: presetId }
          : { defaultPresetId: undefined })
      }
    };
  });
}

function marketplaceInputPresetSource(
  input: MarketplaceProductInput,
  objectTypes: Map<string, OntologyObjectTypeDefinition>
): { value: string; locator: { kind: "resource_id" | "api_name"; value: string } } | undefined {
  const sourceObjectTypeId = input.ontologyObjectDependency?.sourceObjectTypeId.trim();
  if (sourceObjectTypeId) {
    const apiName = objectTypes.get(sourceObjectTypeId)?.apiName?.trim();
    return apiName
      ? { value: apiName, locator: { kind: "api_name", value: apiName } }
      : {
          value: sourceObjectTypeId,
          locator: { kind: "resource_id", value: sourceObjectTypeId }
        };
  }
  const sourceDataSourceId = input.dataSourceDependency?.sourceDataSourceId.trim();
  if (sourceDataSourceId) {
    return {
      value: sourceDataSourceId,
      locator: { kind: "resource_id", value: sourceDataSourceId }
    };
  }
  const sourceResourceKey = input.resourceDependency?.sourceResourceKey.trim();
  if (sourceResourceKey) {
    return {
      value: sourceResourceKey,
      locator: { kind: "resource_id", value: sourceResourceKey }
    };
  }
  const defaultValue = input.defaultValue?.trim();
  return defaultValue
    ? {
        value: defaultValue,
        locator: { kind: "resource_id", value: defaultValue }
      }
    : undefined;
}

function marketplaceProductInstallationMode(
  value: MarketplaceProductAuthoringRequest["installationMode"]
): NonNullable<MarketplaceProduct["installationMode"]> {
  return value === "singleton" || value === "bootstrap" ? value : "production";
}

function localizedText(value: LocalizedText, fallback: string): string {
  const text = typeof value === "string" ? value : value.default;
  return text.trim() || fallback;
}

function compareOutputOptions(
  left: MarketplaceProductResourceOutputOption,
  right: MarketplaceProductResourceOutputOption
): number {
  return left.label.localeCompare(right.label) || left.id.localeCompare(right.id);
}

function marketplaceOntologyObjectInputId(objectTypeId: string): string {
  return `ontology-object:${objectTypeId}`;
}
