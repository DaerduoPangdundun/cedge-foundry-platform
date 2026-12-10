import type { MarketplaceProduct } from "#shared/marketplace";
import { MarketplaceError } from "../core/marketplace_error.js";
import {
  marketplaceActionTypePackageIssues,
  marketplaceOntologyObjectTypePackageIssues,
} from "./marketplace_action_type_package.js";
import { marketplaceCodeTemplatePackageIssues } from "./marketplace_code_template_package.js";
import { marketplaceFunctionPackageIssues } from "./marketplace_function_package.js";
import { marketplaceProductPackageBudgetIssues } from "./marketplace_product_package_budget.js";
import {
  marketplaceDocumentPackageIssues,
  marketplaceMediaPackageIssues,
} from "./marketplace_project_file_package.js";
import {
  marketplaceProductResourceManifest,
  marketplaceProductResourceManifestIssues,
} from "./marketplace_resource_manifest.js";
import { marketplaceScenarioPackageIssues } from "./marketplace_scenario_package.js";
import { marketplaceWorkshopModulePackageIssues } from "./marketplace_workshop_module_package.js";
import { marketplaceVertexGraphPackageIssues } from "./marketplace_vertex_graph_package.js";
import { marketplacePipelinePackageIssues } from "./marketplace_pipeline_package.js";
import {
  marketplaceOntologyLinkPackageIssues,
  marketplaceOntologyLinkPackages,
} from "./marketplace_ontology_link_package.js";
import {
  marketplaceVersionIsValid,
  marketplaceVersionRangeIsValid,
} from "../core/marketplace_dependency_contract.js";
import { validateMarketplaceFoundryProductDescriptor } from "../products/marketplace_foundry_products.js";

export function validateMarketplaceProductPackage(
  product: MarketplaceProduct,
): void {
  if (!marketplaceVersionIsValid(product.version)) {
    throw new MarketplaceError("marketplace product version must use semantic versioning", 422);
  }
  validateMarketplaceFoundryProductDescriptor(product);
  validateMarketplaceProductDevOps(product);
  const budgetIssues = marketplaceProductPackageBudgetIssues(product);
  if (budgetIssues.length) {
    throw new MarketplaceError(budgetIssues.join("; "), 422);
  }
  validateMarketplaceLinkedProducts(product);
  const actionTypeIds = new Set<string>();
  const ontologyObjectTypeIds = new Set<string>();
  for (const packaged of product.content.ontologyObjects) {
    const objectTypeId = stringValue(packaged.definition?.id);
    if (!objectTypeId) {
      throw new MarketplaceError(
        "marketplace Ontology object type package is missing its full definition",
        422,
      );
    }
    if (ontologyObjectTypeIds.has(objectTypeId)) {
      throw new MarketplaceError(
        `duplicate marketplace Ontology object type definition: ${objectTypeId}`,
        422,
      );
    }
    ontologyObjectTypeIds.add(objectTypeId);
    if (packaged.datasetInputId && !product.inputs.some((input) => input.id === packaged.datasetInputId && input.type === "project_dataset")) {
      throw new MarketplaceError(`Ontology object type '${objectTypeId}' requires a declared project_dataset input '${packaged.datasetInputId}'.`, 422);
    }
    const issues = marketplaceOntologyObjectTypePackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Ontology object type '${objectTypeId}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const ontologyLinkIds = new Set<string>();
  const inputObjectTypeIds = new Set(
    product.inputs.flatMap((input) =>
      input.ontologyObjectDependency?.sourceObjectTypeId
        ? [input.ontologyObjectDependency.sourceObjectTypeId]
        : [],
    ),
  );
  for (const packaged of marketplaceOntologyLinkPackages(product.content)) {
    const linkId = stringValue(packaged.definition?.id);
    if (ontologyLinkIds.has(linkId)) {
      throw new MarketplaceError(
        `duplicate marketplace Ontology link definition: ${linkId}`,
        422,
      );
    }
    ontologyLinkIds.add(linkId);
    const issues = marketplaceOntologyLinkPackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Ontology link '${linkId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
    for (const endpoint of [packaged.definition.from, packaged.definition.to]) {
      if (
        !ontologyObjectTypeIds.has(endpoint) &&
        !inputObjectTypeIds.has(endpoint)
      ) {
        throw new MarketplaceError(
          `marketplace Ontology link '${linkId}' endpoint '${endpoint}' must be a product output or typed Ontology input`,
          422,
        );
      }
    }
  }
  for (const packaged of product.content.actionTypes) {
    const actionTypeId = stringValue(packaged.definition?.id);
    if (!actionTypeId) {
      throw new MarketplaceError(
        "marketplace Action type package is missing its full definition",
        422,
      );
    }
    if (actionTypeIds.has(actionTypeId)) {
      throw new MarketplaceError(
        `duplicate marketplace Action type definition: ${actionTypeId}`,
        422,
      );
    }
    actionTypeIds.add(actionTypeId);
    const issues = marketplaceActionTypePackageIssues(
      packaged,
      product.content,
      product.inputs,
    );
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Action type '${actionTypeId}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const functionIds = new Set<string>();
  for (const packaged of product.content.functions ?? []) {
    const functionId = stringValue(packaged.definition?.id);
    if (!functionId) {
      throw new MarketplaceError(
        "marketplace Function package is missing its full definition",
        422,
      );
    }
    if (functionIds.has(functionId)) {
      throw new MarketplaceError(
        `duplicate marketplace Function definition: ${functionId}`,
        422,
      );
    }
    functionIds.add(functionId);
    const issues = marketplaceFunctionPackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Function '${functionId}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const workshopModuleIds = new Set<string>();
  for (const packaged of product.content.workshopModulePackages ?? []) {
    const moduleId = stringValue(packaged.moduleId);
    if (workshopModuleIds.has(moduleId)) {
      throw new MarketplaceError(
        `duplicate marketplace Workshop module definition: ${moduleId}`,
        422,
      );
    }
    workshopModuleIds.add(moduleId);
    const issues = marketplaceWorkshopModulePackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Workshop module '${moduleId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  if (product.content.dataSources.length || product.content.dataSourcePackages?.length) {
    throw new MarketplaceError(
      "Marketplace Data Connection source outputs are not supported by the official product contract; use a typed installation input instead.",
      422,
    );
  }
  const scenarioIds = new Set<string>();
  for (const packaged of product.content.scenarioPackages ?? []) {
    const scenarioId = stringValue(packaged.scenarioId);
    if (scenarioIds.has(scenarioId)) {
      throw new MarketplaceError(
        `duplicate marketplace Simulation scenario definition: ${scenarioId}`,
        422,
      );
    }
    scenarioIds.add(scenarioId);
    const issues = marketplaceScenarioPackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Simulation scenario '${scenarioId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const vertexGraphIds = new Set<string>();
  const packagedActionTypeIds = new Set(
    product.content.actionTypes.map((packaged) => packaged.definition.id),
  );
  const packagedObjectTypeIds = new Set(
    product.content.ontologyObjects.map((packaged) => packaged.definition.id),
  );
  const inputResourceKeys = new Set(
    product.inputs.flatMap((input) =>
      input.resourceDependency?.sourceResourceKey
        ? [input.resourceDependency.sourceResourceKey]
        : [],
    ),
  );
  for (const packaged of product.content.vertexGraphPackages ?? []) {
    const graphId = stringValue(packaged.graphId);
    if (vertexGraphIds.has(graphId)) {
      throw new MarketplaceError(
        `duplicate marketplace Vertex graph definition: ${graphId}`,
        422,
      );
    }
    vertexGraphIds.add(graphId);
    const issues = marketplaceVertexGraphPackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Vertex graph '${graphId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
    const graphs = [
      packaged.document.graph,
      ...packaged.document.revisions.map((revision) => revision.graph),
    ];
    for (const objectTypeId of new Set(
      packaged.objectSets.flatMap((objectSet) =>
        objectSet.query.objectTypeId ? [objectSet.query.objectTypeId] : [],
      ),
    )) {
      if (
        !packagedObjectTypeIds.has(objectTypeId) &&
        !inputObjectTypeIds.has(objectTypeId)
      ) {
        throw new MarketplaceError(
          `marketplace Vertex graph '${graphId}' object type '${objectTypeId}' must be a product output or typed Ontology input`,
          422,
        );
      }
    }
    for (const actionTypeId of new Set(
      graphs.flatMap(
        (graph) =>
          graph.scenario?.actionSteps.map((step) => step.actionTypeId) ?? [],
      ),
    )) {
      if (
        !packagedActionTypeIds.has(actionTypeId) &&
        !inputResourceKeys.has(`action_type:${actionTypeId}`)
      ) {
        throw new MarketplaceError(
          `marketplace Vertex graph '${graphId}' Action type '${actionTypeId}' must be a product output or typed Marketplace resource input`,
          422,
        );
      }
    }
  }
  const codeTemplateIds = new Set<string>();
  for (const packaged of product.content.codeTemplatePackages ?? []) {
    const templateId = stringValue(packaged.templateId);
    if (codeTemplateIds.has(templateId)) {
      throw new MarketplaceError(
        `duplicate marketplace Code template definition: ${templateId}`,
        422,
      );
    }
    codeTemplateIds.add(templateId);
    const issues = marketplaceCodeTemplatePackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Code template '${templateId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const mediaIds = new Set<string>();
  for (const packaged of product.content.mediaPackages ?? []) {
    const mediaId = stringValue(packaged.mediaId);
    if (mediaIds.has(mediaId)) {
      throw new MarketplaceError(
        `duplicate marketplace Media definition: ${mediaId}`,
        422,
      );
    }
    mediaIds.add(mediaId);
    const issues = marketplaceMediaPackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Media '${mediaId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const documentIds = new Set<string>();
  for (const packaged of product.content.documentPackages ?? []) {
    const documentId = stringValue(packaged.documentId);
    if (documentIds.has(documentId)) {
      throw new MarketplaceError(
        `duplicate marketplace Document definition: ${documentId}`,
        422,
      );
    }
    documentIds.add(documentId);
    const issues = marketplaceDocumentPackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Document '${documentId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const pipelineIds = new Set<string>();
  for (const packaged of product.content.pipelinePackages ?? []) {
    const pipelineId = stringValue(packaged.pipelineId);
    if (pipelineIds.has(pipelineId)) {
      throw new MarketplaceError(
        `duplicate marketplace Pipeline definition: ${pipelineId}`,
        422,
      );
    }
    pipelineIds.add(pipelineId);
    const issues = marketplacePipelinePackageIssues(packaged);
    if (issues.length) {
      throw new MarketplaceError(
        `marketplace Pipeline '${pipelineId || "unknown"}' is not packageable: ${issues.join("; ")}`,
        422,
      );
    }
  }
  const developerApplicationIds = new Set<string>();
  for (const packaged of product.content.developerApplicationPackages ?? []) {
    const applicationId = stringValue(packaged.applicationId);
    if (!applicationId || packaged.package?.schemaVersion !== 1) {
      throw new MarketplaceError(
        "marketplace Developer Application package is missing its portable definition",
        422,
      );
    }
    if (developerApplicationIds.has(applicationId)) {
      throw new MarketplaceError(
        `duplicate marketplace Developer Application definition: ${applicationId}`,
        422,
      );
    }
    developerApplicationIds.add(applicationId);
    if (!stringValue(packaged.package.application?.displayName)) {
      throw new MarketplaceError(
        `marketplace Developer Application '${applicationId}' is missing its display name`,
        422,
      );
    }
    if (
      packaged.package.website?.asset &&
      !stringValue(packaged.package.website.asset.sha256)
    ) {
      throw new MarketplaceError(
        `marketplace Developer Application '${applicationId}' website asset is missing its integrity digest`,
        422,
      );
    }
  }
  const resourceManifest = marketplaceProductResourceManifest(product);
  const resourceErrors = marketplaceProductResourceManifestIssues(
    resourceManifest,
  ).filter((issue) => issue.severity === "error");
  if (resourceErrors.length) {
    throw new MarketplaceError(
      `marketplace resource manifest is not installable: ${resourceErrors.map((issue) => issue.message).join("; ")}`,
      422,
    );
  }
  const manifestResourceKeys = new Set(
    resourceManifest.resources.map(
      (resource) => `${resource.kind}:${resource.resourceId}`,
    ),
  );
  for (const input of product.inputs) {
    const presetPolicy = input.presetPolicy;
    if (presetPolicy) {
      if (presetPolicy.method !== "source" && presetPolicy.method !== "overrides") {
        throw new MarketplaceError(
          `marketplace input '${input.id}' has an unsupported preset method`,
          422,
        );
      }
      if (!presetPolicy.presets.length) {
        throw new MarketplaceError(
          `marketplace input '${input.id}' preset policy must declare at least one value`,
          422,
        );
      }
      if (presetPolicy.method === "source" && presetPolicy.presets.length !== 1) {
        throw new MarketplaceError(
          `marketplace input '${input.id}' source preset policy must resolve to exactly one value`,
          422,
        );
      }
      const presetIds = new Set<string>();
      for (const preset of presetPolicy.presets) {
        if (!preset.id.trim() || !preset.label.trim() || !preset.value.trim()) {
          throw new MarketplaceError(
            `marketplace input '${input.id}' has an incomplete preset`,
            422,
          );
        }
        if (presetIds.has(preset.id)) {
          throw new MarketplaceError(
            `marketplace input '${input.id}' declares duplicate preset '${preset.id}'`,
            422,
          );
        }
        presetIds.add(preset.id);
        if (preset.locator && (
          !["resource_id", "api_name"].includes(preset.locator.kind)
          || !preset.locator.value.trim()
        )) {
          throw new MarketplaceError(
            `marketplace input '${input.id}' preset '${preset.id}' has an invalid portable locator`,
            422,
          );
        }
        if (presetPolicy.method === "source" && !preset.locator) {
          throw new MarketplaceError(
            `marketplace input '${input.id}' source preset '${preset.id}' requires a portable locator`,
            422,
          );
        }
      }
      if (
        presetPolicy.defaultPresetId
        && !presetIds.has(presetPolicy.defaultPresetId)
      ) {
        throw new MarketplaceError(
          `marketplace input '${input.id}' default preset does not exist`,
          422,
        );
      }
      if (
        !presetPolicy.allowCustomValues
        && !presetPolicy.defaultPresetId
        && !input.required
      ) {
        throw new MarketplaceError(
          `marketplace input '${input.id}' must allow custom values or declare a default preset`,
          422,
        );
      }
    }
    const downstreamKeys = input.downstreamResourceKeys ?? [];
    if (new Set(downstreamKeys).size !== downstreamKeys.length) {
      throw new MarketplaceError(
        `marketplace input '${input.id}' declares duplicate downstream resources`,
        422,
      );
    }
    for (const resourceKey of downstreamKeys) {
      if (!resourceKey.trim() || !manifestResourceKeys.has(resourceKey)) {
        throw new MarketplaceError(
          `marketplace input '${input.id}' downstream resource '${resourceKey || "unknown"}' is not a product output`,
          422,
        );
      }
    }
  }
}

function validateMarketplaceProductDevOps(product: MarketplaceProduct): void {
  const devops = product.devops;
  if (!devops) return;
  validateMarketplaceProductSettings(product);
  const coordinate = devops.mavenCoordinate;
  if (coordinate) {
    const groupSegments = coordinate.groupId.trim().split(".");
    const validSegment = /^[a-z0-9][a-z0-9-]{0,62}$/u;
    if (
      groupSegments.length < 3
      || groupSegments.some((segment) => !validSegment.test(segment))
      || groupSegments.at(-1) !== product.storeId
      || coordinate.artifactId !== product.productId
    ) {
      throw new MarketplaceError(
        "Marketplace Maven coordinate must be derived from the enrollment namespace, store ID, and product ID",
        422,
      );
    }
  }
  const source = devops.sourceFolder;
  if (!source) {
    if (devops.folderTracking !== "strict") return;
    throw new MarketplaceError(
      "Marketplace strict folder tracking requires a valid server-discovered source snapshot",
      422,
    );
  }
  if (
    !source.projectId.trim()
    || !/^[a-f0-9]{64}$/u.test(source.snapshotDigest)
    || !Number.isFinite(Date.parse(source.capturedAt))
    || !source.discoveredResourceIds.length
  ) {
    throw new MarketplaceError(
      "Marketplace folder tracking requires a valid server-discovered source snapshot",
      422,
    );
  }
  const discovered = new Set(source.discoveredResourceIds);
  if (discovered.size !== source.discoveredResourceIds.length) {
    throw new MarketplaceError("Marketplace source-folder snapshot contains duplicate resources", 422);
  }
  if (new Set(source.ignoredFolderIds).size !== source.ignoredFolderIds.length) {
    throw new MarketplaceError("Marketplace source-folder snapshot contains duplicate ignored folders", 422);
  }
  const tracked = source.trackedResourceIds;
  if (tracked && new Set(tracked).size !== tracked.length) {
    throw new MarketplaceError("Marketplace source-folder snapshot contains duplicate tracked resources", 422);
  }
  if (tracked && source.discoveredResourceIds.some((resourceId) => !tracked.includes(resourceId))) {
    throw new MarketplaceError("Marketplace source-folder snapshot omits a discovered tracked resource", 422);
  }
  if (devops.folderTracking !== "strict") return;
  const allowed = new Set(tracked ?? source.discoveredResourceIds);
  // Legacy snapshots did not persist the expanded tracked-resource set, so
  // their embedded dependencies cannot be distinguished from manual outputs.
  const outside = marketplaceProductResourceManifest(product).resources.filter((resource) => {
    if (!tracked && !resource.source) return false;
    const baseId = resource.resourceId.split(":", 1)[0]!;
    return !allowed.has(resource.resourceId) && !allowed.has(baseId);
  });
  if (outside.length) {
    throw new MarketplaceError(
      `Marketplace strict folder tracking contains outputs outside its source snapshot: ${outside.map((resource) => resource.resourceId).join(", ")}`,
      422,
    );
  }
}

function validateMarketplaceProductSettings(product: MarketplaceProduct): void {
  const devops = product.devops!;
  const build = devops.buildSettings;
  if (build && (
    typeof build.buildDatasets !== "boolean"
    || typeof build.buildModels !== "boolean"
  )) {
    throw new MarketplaceError("Marketplace Build Settings must use boolean Dataset and Model policies", 422);
  }
  const structure = devops.folderStructure;
  if (!structure) return;
  if (structure.schemaVersion !== 1 || structure.enabled !== true) {
    throw new MarketplaceError("Marketplace Folder Structure must use enabled schema version 1", 422);
  }
  if (!devops.sourceFolder) {
    throw new MarketplaceError("Marketplace Folder Structure requires a tracked source-folder snapshot", 422);
  }
  if (structure.folders.length > 5_000 || structure.placements.length > 20_000) {
    throw new MarketplaceError("Marketplace Folder Structure exceeds the bounded installation topology", 422);
  }
  const folderByKey = new Map(structure.folders.map((folder) => [folder.folderKey, folder]));
  if (folderByKey.size !== structure.folders.length) {
    throw new MarketplaceError("Marketplace Folder Structure contains duplicate folder keys", 422);
  }
  const sourceFolderIds = new Set<string>();
  for (const folder of structure.folders) {
    if (
      !folder.folderKey.trim()
      || !folder.sourceFolderId.trim()
      || !folder.name.trim()
      || !folder.relativePath.trim()
      || folder.name.includes("/")
      || folder.name.includes("\\")
      || folder.relativePath.split(" / ").some((segment) => !segment.trim() || segment === "." || segment === "..")
    ) {
      throw new MarketplaceError("Marketplace Folder Structure contains an invalid portable folder", 422);
    }
    if (sourceFolderIds.has(folder.sourceFolderId)) {
      throw new MarketplaceError("Marketplace Folder Structure contains duplicate source folders", 422);
    }
    sourceFolderIds.add(folder.sourceFolderId);
    if (folder.parentFolderKey && !folderByKey.has(folder.parentFolderKey)) {
      throw new MarketplaceError(`Marketplace Folder Structure parent '${folder.parentFolderKey}' was not packaged`, 422);
    }
  }
  for (const folder of structure.folders) {
    const visited = new Set<string>();
    let current: typeof folder | undefined = folder;
    while (current) {
      if (visited.has(current.folderKey)) {
        throw new MarketplaceError("Marketplace Folder Structure contains a cycle", 422);
      }
      visited.add(current.folderKey);
      current = current.parentFolderKey ? folderByKey.get(current.parentFolderKey) : undefined;
    }
  }
  const placementIds = new Set<string>();
  for (const placement of structure.placements) {
    if (!placement.sourceResourceId.trim() || placementIds.has(placement.sourceResourceId)) {
      throw new MarketplaceError("Marketplace Folder Structure contains invalid or duplicate resource placements", 422);
    }
    placementIds.add(placement.sourceResourceId);
    if (placement.folderKey && !folderByKey.has(placement.folderKey)) {
      throw new MarketplaceError(`Marketplace Folder Structure placement folder '${placement.folderKey}' was not packaged`, 422);
    }
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function validateMarketplaceLinkedProducts(product: MarketplaceProduct): void {
  const links = product.linkedProducts ?? [];
  if (!Array.isArray(links) || links.length > 100) {
    throw new MarketplaceError(
      "marketplace product supports at most 100 linked products",
      422,
    );
  }
  const inputById = new Map(product.inputs.map((input) => [input.id, input]));
  const linkKeys = new Set<string>();
  for (const link of links) {
    if (!link || typeof link !== "object") {
      throw new MarketplaceError("marketplace linked product is malformed", 422);
    }
    if (!["same_store", "cross_store", "installation"].includes(link.source)) {
      throw new MarketplaceError("marketplace linked product source is invalid", 422);
    }
    const upstreamProductId = stringValue(link.upstreamProductId);
    const upstreamProductName = stringValue(link.upstreamProductName);
    const upstreamStoreId = stringValue(link.upstreamStoreId);
    if (!upstreamProductId || !upstreamProductName || !upstreamStoreId) {
      throw new MarketplaceError(
        "marketplace linked product requires an upstream product and store identity",
        422,
      );
    }
    const versionRange = stringValue(link.versionRange);
    if (!marketplaceVersionRangeIsValid(versionRange)) {
      throw new MarketplaceError(
        `marketplace linked product '${upstreamProductId}' has an invalid semantic version range`,
        422,
      );
    }
    if (link.source === "same_store" && upstreamStoreId !== product.storeId) {
      throw new MarketplaceError(
        `same-store linked product '${upstreamProductId}' must belong to '${product.storeId}'`,
        422,
      );
    }
    if (link.source === "cross_store" && upstreamStoreId === product.storeId) {
      throw new MarketplaceError(
        `cross-store linked product '${upstreamProductId}' must belong to another store`,
        422,
      );
    }
    const sourceInstallationId = stringValue(link.sourceInstallationId);
    if (link.source === "installation" && !sourceInstallationId) {
      throw new MarketplaceError(
        `installation-linked product '${upstreamProductId}' requires sourceInstallationId`,
        422,
      );
    }
    if (link.source !== "installation" && sourceInstallationId) {
      throw new MarketplaceError(
        `linked product '${upstreamProductId}' can declare sourceInstallationId only for installation links`,
        422,
      );
    }
    if (upstreamProductId === product.productId && upstreamStoreId === product.storeId) {
      throw new MarketplaceError("marketplace products cannot link to themselves", 422);
    }
    const linkKey = [
      link.source,
      upstreamStoreId,
      upstreamProductId,
      sourceInstallationId,
    ].join("\u0000");
    if (linkKeys.has(linkKey)) {
      throw new MarketplaceError(
        `duplicate marketplace linked product: ${upstreamProductId}`,
        422,
      );
    }
    linkKeys.add(linkKey);
    if (!Array.isArray(link.mappings) || (
      link.resourceMappings !== undefined && !Array.isArray(link.resourceMappings)
    )) {
      throw new MarketplaceError(
        `linked product '${upstreamProductId}' mappings must be arrays`,
        422,
      );
    }
    const mappingInputIds = new Set<string>();
    for (const mapping of link.mappings ?? []) {
      const input = inputById.get(stringValue(mapping.inputId));
      if (
        !input?.ontologyObjectDependency
        || input.ontologyObjectDependency.sourceObjectTypeId !== stringValue(mapping.sourceObjectTypeId)
        || !stringValue(mapping.upstreamObjectTypeId)
      ) {
        throw new MarketplaceError(
          `linked product '${upstreamProductId}' declares an invalid Ontology input mapping`,
          422,
        );
      }
      if (mappingInputIds.has(input.id)) {
        throw new MarketplaceError(
          `linked product '${upstreamProductId}' declares duplicate mapping for input '${input.id}'`,
          422,
        );
      }
      mappingInputIds.add(input.id);
    }
    for (const mapping of link.resourceMappings ?? []) {
      const input = inputById.get(stringValue(mapping.inputId));
      if (
        !input?.resourceDependency
        || input.resourceDependency.sourceResourceKey !== stringValue(mapping.sourceResourceKey)
        || !stringValue(mapping.upstreamResourceKey)
      ) {
        throw new MarketplaceError(
          `linked product '${upstreamProductId}' declares an invalid resource input mapping`,
          422,
        );
      }
      if (mappingInputIds.has(input.id)) {
        throw new MarketplaceError(
          `linked product '${upstreamProductId}' declares duplicate mapping for input '${input.id}'`,
          422,
        );
      }
      mappingInputIds.add(input.id);
    }
  }
}
