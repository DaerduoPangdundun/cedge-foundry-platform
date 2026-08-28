import type {
  MarketplaceProduct,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductInstallationMode,
  MarketplaceProductSourceFolderOption,
} from "../../../shared/types";

export type MarketplaceProductBuilderStep =
  | "details"
  | "outputs"
  | "documentation"
  | "settings"
  | "review";

export const marketplaceProductBuilderSteps: MarketplaceProductBuilderStep[] = [
  "details",
  "outputs",
  "documentation",
  "settings",
  "review"
];

export function marketplaceProductBuilderStepCanContinue(
  step: MarketplaceProductBuilderStep,
  request: MarketplaceProductAuthoringRequest
): boolean {
  if (step === "details") {
    return Boolean(
      request.storeId.trim()
      && request.productId.trim()
      && request.name.trim()
      && request.version.trim()
    );
  }
  if (step === "outputs") {
    if (
      request.sourceFolderTracking?.mode === "tracked"
      || request.sourceFolderTracking?.mode === "strict"
    ) return true;
    return Boolean(
      request.workshopAppIds.length
      || request.manualActionTypeIds?.length
      || request.ontologyObjectTypeIds?.length
      || request.dataSources?.length
      || request.scenarios?.length
      || request.codeTemplates?.length
      || request.media?.length
      || request.documents?.length
      || request.developerApplicationIds?.length
      || request.resourceManifest?.resources.length
    );
  }
  if (step === "documentation") {
    return Boolean(request.summary.trim() && request.description.trim());
  }
  if (step === "settings") {
    return marketplaceProductInstallationModes.includes(
      request.installationMode ?? "production"
    ) && marketplaceProductReleaseChannels.includes(request.releaseChannel);
  }
  return true;
}

export function marketplaceIgnoredSourceFolderOptions(
  options: readonly MarketplaceProductSourceFolderOption[],
  sourceFolderId: string | undefined,
): MarketplaceProductSourceFolderOption[] {
  const folders = options.filter((option) => option.folderId);
  const byId = new Map(folders.map((option) => [option.folderId!, option]));
  const isDescendant = (candidate: MarketplaceProductSourceFolderOption) => {
    if (!sourceFolderId) return true;
    let parentId = candidate.parentFolderId;
    const visited = new Set<string>();
    while (parentId) {
      if (parentId === sourceFolderId) return true;
      if (visited.has(parentId)) return false;
      visited.add(parentId);
      parentId = byId.get(parentId)?.parentFolderId;
    }
    return false;
  };
  return folders.filter((option) =>
    option.folderId !== sourceFolderId && isDescendant(option)
  );
}

export function marketplaceProductIdFromTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function marketplaceProductTagsFromInput(value: string): string[] {
  return [...new Set(
    value.split(/[,\n]+/g).map((item) => item.trim()).filter(Boolean)
  )];
}

export function marketplaceProductNewVersionRequest(
  product: MarketplaceProduct,
): MarketplaceProductAuthoringRequest {
  const workshopPackages = product.content.workshopModulePackages ?? [];
  const packagedModuleIds = new Set(workshopPackages.map((packaged) => packaged.moduleId));
  const sourceFolder = product.devops?.sourceFolder;
  return {
    productId: product.productId,
    storeId: product.storeId,
    name: product.name,
    summary: product.summary,
    description: product.description,
    category: product.category,
    version: marketplaceNextPatchVersion(product.version),
    releaseChannel: product.releaseChannel,
    ...(product.installationMode ? { installationMode: product.installationMode } : {}),
    ...(product.devops ? { devops: structuredClone(product.devops) } : {}),
    productSettings: {
      preserveFolderStructure: product.devops?.folderStructure?.enabled === true,
      buildDatasets: product.devops?.buildSettings?.buildDatasets === true,
      buildModels: product.devops?.buildSettings?.buildModels === true,
    },
    sourceFolderTracking: sourceFolder
      ? {
          mode: product.devops?.folderTracking === "strict" ? "strict" : "tracked",
          ...(sourceFolder.folderId ? { folderId: sourceFolder.folderId } : {}),
          ignoredFolderIds: [...sourceFolder.ignoredFolderIds],
        }
      : { mode: "manual" },
    icon: product.icon,
    tags: [...product.tags],
    builder: product.builder,
    workshopAppIds: [
      ...new Set([
        ...workshopPackages.map((packaged) => packaged.appId),
        ...(product.content.workshopModules ?? []).filter((id) => !packagedModuleIds.has(id)),
      ]),
    ],
    manualActionTypeIds: product.content.actionTypes.map((packaged) => packaged.definition.id),
    ontologyObjectTypeIds: product.content.ontologyObjects.map((packaged) => packaged.definition.id),
    externalOntologyObjectTypeIds: [],
    toolboxes: sourceFolder ? [] : [...product.content.toolboxes],
    scenarios: [...product.content.scenarios],
    scenarioPackages: structuredClone(product.content.scenarioPackages ?? []),
    vertexGraphs: (product.content.vertexGraphPackages ?? []).map((packaged) => packaged.graphId),
    vertexGraphPackages: structuredClone(product.content.vertexGraphPackages ?? []),
    codeTemplates: [...product.content.codeTemplates],
    codeTemplatePackages: structuredClone(product.content.codeTemplatePackages ?? []),
    dataSources: [...product.content.dataSources],
    dataSourcePackages: structuredClone(product.content.dataSourcePackages ?? []),
    media: [...(product.content.media ?? [])],
    mediaPackages: structuredClone(product.content.mediaPackages ?? []),
    documents: [...(product.content.documents ?? [])],
    documentPackages: structuredClone(product.content.documentPackages ?? []),
    pipelinePackages: structuredClone(product.content.pipelinePackages ?? []),
    developerApplicationIds: (product.content.developerApplicationPackages ?? [])
      .map((packaged) => packaged.applicationId),
    developerApplicationPackages: structuredClone(
      product.content.developerApplicationPackages ?? [],
    ),
    ...(product.resourceManifest ? { resourceManifest: structuredClone(product.resourceManifest) } : {}),
    inputs: structuredClone(product.inputs),
    changelog: [],
  };
}

export function marketplaceNextPatchVersion(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/u.exec(version.trim());
  if (!match) return version.trim();
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(patch) || patch >= Number.MAX_SAFE_INTEGER) return version.trim();
  return `${match[1]}.${match[2]}.${patch + 1}`;
}

export const marketplaceProductInstallationModes: MarketplaceProductInstallationMode[] = [
  "production",
  "singleton",
  "bootstrap"
];

export const marketplaceProductReleaseChannels: readonly string[] = [
  "release",
  "pre-stable",
  "stable",
];
