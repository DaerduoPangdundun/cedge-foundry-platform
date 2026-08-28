import { createHash } from "node:crypto";
import type {
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductFolderStructure,
  MarketplaceProductResource,
  MarketplaceProductSourceFolderOption,
  MarketplaceProductSourceFolderSnapshot,
} from "#shared/marketplace";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService,
} from "../../platform/projects/platform_project_contract.js";
import { MarketplaceError } from "../core/marketplace_error.js";
import { marketplaceProjectAccess } from "../core/marketplace_project_access.js";

const FOLDER_SCAN_PAGE_SIZE = 500;
const FOLDER_SCAN_MAX_PAGES = 40;
const FOLDER_SCAN_MAX_RESOURCES = FOLDER_SCAN_PAGE_SIZE * FOLDER_SCAN_MAX_PAGES;

export interface MarketplaceSourceFolderResolution {
  snapshot: MarketplaceProductSourceFolderSnapshot;
  resources: PlatformProjectResourceRecord[];
  folders: PlatformProjectResourceRecord[];
  unresolvedResources: PlatformProjectResourceRecord[];
}

export async function marketplaceProductSourceFolderOptions(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  projectAccess?: PlatformProjectAccessOptions,
): Promise<MarketplaceProductSourceFolderOption[]> {
  const resources = await listMarketplaceFolderResources(projects, projectId, tenant, projectAccess);
  const folders = resources.filter((resource) => resource.kind === "folder");
  const folderById = new Map(folders.map((folder) => [folder.resourceId, folder]));
  const options = folders.map((folder) => {
    const ancestry = folderAncestry(folder, folderById);
    return {
      folderId: folder.resourceId,
      name: folder.name,
      path: ancestry.map((entry) => entry.name).join(" / "),
      depth: Math.max(0, ancestry.length - 1),
      ...(parentFolderId(folder) ? { parentFolderId: parentFolderId(folder) } : {}),
    };
  }).sort((left, right) => left.path.localeCompare(right.path));
  return [
    { name: "Entire project", path: "Entire project", depth: 0 },
    ...options,
  ];
}

export async function resolveMarketplaceProductSourceFolder(
  projects: PlatformProjectService,
  projectId: string,
  folderId: string | undefined,
  ignoredFolderIds: readonly string[],
  tenant: PlatformTenantScope,
  projectAccess?: PlatformProjectAccessOptions,
  now = new Date(),
): Promise<MarketplaceSourceFolderResolution> {
  const resources = await listMarketplaceFolderResources(projects, projectId, tenant, projectAccess);
  const byId = new Map(resources.map((resource) => [resource.resourceId, resource]));
  if (byId.size !== resources.length) {
    throw new MarketplaceError("Marketplace source-folder scan returned duplicate resource IDs.", 409);
  }
  const folders = resources.filter((resource) => resource.kind === "folder");
  const folderById = new Map(folders.map((folder) => [folder.resourceId, folder]));
  for (const folder of folders) folderAncestry(folder, folderById);

  const normalizedFolderId = optionalId(folderId, "Marketplace source folder ID");
  if (normalizedFolderId && !folderById.has(normalizedFolderId)) {
    throw new MarketplaceError("Marketplace source folder was not found in the current project.", 404);
  }
  const normalizedIgnored = [...new Set(ignoredFolderIds.map((id) =>
    requiredId(id, "Marketplace ignored folder ID")
  ))].sort();
  for (const ignoredId of normalizedIgnored) {
    const ignored = folderById.get(ignoredId);
    if (!ignored || ignoredId === normalizedFolderId || !withinSourceFolder(ignored, normalizedFolderId, folderById)) {
      throw new MarketplaceError(
        `Ignored folder '${ignoredId}' must be a descendant of the tracked source folder.`,
        422,
      );
    }
  }

  const discovered = resources.filter((resource) =>
    resource.kind !== "folder"
    && withinSourceFolder(resource, normalizedFolderId, folderById)
    && !normalizedIgnored.some((ignoredId) => withinSourceFolder(resource, ignoredId, folderById))
  ).sort((left, right) => left.resourceId.localeCompare(right.resourceId));
  if (!discovered.length) {
    throw new MarketplaceError("Marketplace source folder contains no active resources.", 422);
  }
  const snapshotEntries = discovered.map((resource) => ({
    resourceId: resource.resourceId,
    updatedAt: resource.updatedAt,
    resourceType: resource.resourceType,
  }));
  const snapshot: MarketplaceProductSourceFolderSnapshot = {
    projectId,
    ...(normalizedFolderId ? { folderId: normalizedFolderId } : {}),
    ignoredFolderIds: normalizedIgnored,
    discoveredResourceIds: snapshotEntries.map((entry) => entry.resourceId),
    snapshotDigest: createHash("sha256")
      .update(JSON.stringify(snapshotEntries))
      .digest("hex"),
    capturedAt: now.toISOString(),
  };
  return { snapshot, resources: discovered, folders, unresolvedResources: [] };
}

export function applyMarketplaceFolderDiscovery(
  request: MarketplaceProductAuthoringRequest,
  resolution: MarketplaceSourceFolderResolution,
  options: MarketplaceProductAuthoringOptionsResponse,
): MarketplaceProductAuthoringRequest {
  const strict = request.sourceFolderTracking?.mode === "strict";
  const discoveredIds = new Set(resolution.snapshot.discoveredResourceIds);
  const matches = (id: string) => discoveredIds.has(id) || discoveredIds.has(id.split(":", 1)[0]!);
  const previousSource = request.devops?.sourceFolder;
  const previouslyDiscoveredIds = new Set(
    previousSource?.trackedResourceIds ?? previousSource?.discoveredResourceIds ?? [],
  );
  const wasPreviouslyDiscovered = (id: string) =>
    previouslyDiscoveredIds.has(id) || previouslyDiscoveredIds.has(id.split(":", 1)[0]!);
  const applications = (options.applications ?? []).filter((option) =>
    matches(option.appId) || matches(option.draftId)
  );
  const actionTypes = (options.actionTypes ?? []).filter((option) => matches(option.id));
  const ontologyObjectTypes = (options.ontologyObjectTypes ?? []).filter((option) => matches(option.id));
  const dataSources = (options.dataSources ?? []).filter((option) => matches(option.id));
  const scenarios = (options.scenarios ?? []).filter((option) => matches(option.id));
  const vertexGraphs = (options.vertexGraphs ?? []).filter((option) => matches(option.id));
  const codeTemplates = (options.codeTemplates ?? []).filter((option) => matches(option.id));
  const media = (options.media ?? []).filter((option) => matches(option.id));
  const documents = (options.documents ?? []).filter((option) => matches(option.id));
  const developerApplications = (options.developerApplications ?? []).filter((option) => matches(option.id));
  const manifestResources: MarketplaceProductResource[] = [
    ...(options.models ?? []).filter((option) => matches(option.id) && option.model).map((option) => ({
      kind: "model" as const,
      resourceId: option.id,
      label: option.label,
      required: true,
      strategy: "model_resource_registry" as const,
      dependencies: [],
      model: option.model!,
    })),
    ...(options.agents ?? []).filter((option) => matches(option.id) && option.agent).map((option) => ({
      kind: "agent" as const,
      resourceId: option.id,
      label: option.label,
      required: true,
      strategy: "agent_draft_registry" as const,
      dependencies: [],
      agent: option.agent!,
    })),
    ...(options.chatbots ?? []).filter((option) => matches(option.id) && option.agent).map((option) => ({
      kind: "chatbot" as const,
      resourceId: option.id,
      label: option.label,
      required: true,
      strategy: "agent_draft_registry" as const,
      dependencies: [],
      agent: option.agent!,
    })),
  ];
  const applicationActionTypeIds = [...new Set(
    applications.flatMap((option) => option.actionTypeIds),
  )];
  const applicationOntologyObjectTypeIds = [...new Set(
    (options.actionTypes ?? [])
      .filter((option) => applicationActionTypeIds.includes(option.id))
      .flatMap((option) => option.ontologyObjectTypeIds ?? []),
  )];
  const matchedResourceIds = new Set<string>();
  for (const resource of resolution.resources) {
    const id = resource.resourceId;
    if (
      applications.some((option) => option.appId === id || option.draftId === id)
      || [
        ...actionTypes, ...ontologyObjectTypes, ...dataSources, ...scenarios,
        ...vertexGraphs, ...codeTemplates, ...developerApplications,
      ].some((option) => option.id === id)
      || [...media, ...documents].some((option) => option.id === id || option.id.startsWith(`${id}:`))
      || manifestResources.some((option) => option.resourceId === id)
    ) matchedResourceIds.add(id);
  }
  resolution.unresolvedResources = resolution.resources.filter((resource) =>
    !matchedResourceIds.has(resource.resourceId)
  );
  const folderStructure = marketplaceProductFolderStructure(
    resolution,
    matchedResourceIds,
    request.productSettings?.preserveFolderStructure === true,
  );
  const trackedResourceIds = [...new Set([
    ...resolution.snapshot.discoveredResourceIds,
    ...applications.flatMap((option) => [option.appId, option.draftId]),
    ...applicationActionTypeIds,
    ...applicationOntologyObjectTypeIds,
    ...actionTypes.flatMap((option) => [option.id, ...(option.ontologyObjectTypeIds ?? [])]),
    ...ontologyObjectTypes.map((option) => option.id),
    ...dataSources.map((option) => option.id),
    ...scenarios.map((option) => option.id),
    ...vertexGraphs.map((option) => option.id),
    ...codeTemplates.map((option) => option.id),
    ...media.map((option) => option.id),
    ...documents.map((option) => option.id),
    ...developerApplications.map((option) => option.id),
    ...manifestResources.map((resource) => resource.resourceId),
  ])].sort();
  const sourceFolder = {
    ...resolution.snapshot,
    trackedResourceIds,
  };
  resolution.snapshot = sourceFolder;
  const merged = (current: readonly string[] | undefined, discovered: readonly string[]) => [
    ...new Set([
      ...(strict ? [] : (current ?? []).filter((id) => !wasPreviouslyDiscovered(id))),
      ...discovered,
    ]),
  ].sort();
  const workshopAppIds = merged(
    request.workshopAppIds,
    applications.map((option) => option.appId),
  );
  const selectedApplications = (options.applications ?? []).filter((option) =>
    workshopAppIds.includes(option.appId)
  );
  const previousManifest = strict
    ? []
    : (request.resourceManifest?.resources ?? []).filter((resource) =>
        !wasPreviouslyDiscovered(resource.resourceId)
      );
  const resourceManifest = [...previousManifest, ...manifestResources]
    .filter((resource, index, resources) => resources.findIndex((candidate) =>
      candidate.kind === resource.kind && candidate.resourceId === resource.resourceId
    ) === index);
  return {
    ...request,
    devops: {
      folderTracking: strict ? "strict" : "loose",
      sourceFolder,
      folderStructure,
      ...(request.productSettings
        ? {
            buildSettings: {
              buildDatasets: request.productSettings.buildDatasets === true,
              buildModels: request.productSettings.buildModels === true,
            },
          }
        : {}),
      ...(request.devops?.mavenCoordinate ? { mavenCoordinate: request.devops.mavenCoordinate } : {}),
    },
    workshopAppIds,
    actionTypeIds: [...new Set(selectedApplications.flatMap((option) => option.actionTypeIds))].sort(),
    manualActionTypeIds: merged(request.manualActionTypeIds, actionTypes.map((option) => option.id)),
    ontologyObjectTypeIds: merged(request.ontologyObjectTypeIds, ontologyObjectTypes.map((option) => option.id)),
    externalOntologyObjectTypeIds: strict ? [] : request.externalOntologyObjectTypeIds,
    dataSources: merged(request.dataSources, dataSources.map((option) => option.id)),
    scenarios: merged(request.scenarios, scenarios.map((option) => option.id)),
    vertexGraphs: merged(request.vertexGraphs, vertexGraphs.map((option) => option.id)),
    codeTemplates: merged(request.codeTemplates, codeTemplates.map((option) => option.id)),
    media: merged(request.media, media.map((option) => option.id)),
    documents: merged(request.documents, documents.map((option) => option.id)),
    developerApplicationIds: merged(
      request.developerApplicationIds,
      developerApplications.map((option) => option.id),
    ),
    resourceManifest: resourceManifest.length
      ? { schemaVersion: 1, resources: resourceManifest }
      : undefined,
  };
}

/**
 * Capture only the topology below the lowest common ancestor. The ancestor
 * itself is replaced by the installation target, matching Foundry DevOps
 * product folder semantics.
 */
export function marketplaceProductFolderStructure(
  resolution: MarketplaceSourceFolderResolution,
  selectedResourceIds: ReadonlySet<string>,
  enabled: boolean,
): MarketplaceProductFolderStructure {
  if (!enabled) return { schemaVersion: 1, enabled: false, folders: [], placements: [] };
  const selected = resolution.resources.filter((resource) => selectedResourceIds.has(resource.resourceId));
  if (!selected.length) return { schemaVersion: 1, enabled: true, folders: [], placements: [] };
  const folderById = new Map(resolution.folders.map((folder) => [folder.resourceId, folder]));
  const sourceRootId = resolution.snapshot.folderId;
  const commonAncestorId = sourceRootId ?? lowestCommonAncestorFolderId(selected, folderById);
  const includedFolderIds = new Set<string>();
  for (const resource of selected) {
    for (const folder of resourceFolderPath(resource, folderById)) {
      if (folder.resourceId === commonAncestorId) continue;
      if (commonAncestorId && !withinSourceFolder(folder, commonAncestorId, folderById)) continue;
      includedFolderIds.add(folder.resourceId);
    }
  }
  const depth = (folder: PlatformProjectResourceRecord) => folderAncestry(folder, folderById).length;
  const orderedFolders = resolution.folders
    .filter((folder) => includedFolderIds.has(folder.resourceId))
    .sort((left, right) => depth(left) - depth(right) || left.resourceId.localeCompare(right.resourceId));
  const folders = orderedFolders.map((folder) => {
    const ancestry = folderAncestry(folder, folderById)
      .filter((entry) => includedFolderIds.has(entry.resourceId));
    const parentId = parentFolderId(folder);
    return {
      folderKey: marketplaceFolderKey(folder.resourceId),
      sourceFolderId: folder.resourceId,
      name: folder.name,
      ...(parentId && includedFolderIds.has(parentId)
        ? { parentFolderKey: marketplaceFolderKey(parentId) }
        : {}),
      relativePath: ancestry.map((entry) => entry.name).join(" / "),
    };
  });
  const placements = selected.map((resource) => {
    const parentId = parentFolderId(resource);
    return {
      sourceResourceId: resource.resourceId,
      ...(parentId && includedFolderIds.has(parentId)
        ? { folderKey: marketplaceFolderKey(parentId) }
        : {}),
    };
  }).sort((left, right) => left.sourceResourceId.localeCompare(right.sourceResourceId));
  return {
    schemaVersion: 1,
    enabled: true,
    ...(commonAncestorId ? { sourceCommonAncestorFolderId: commonAncestorId } : {}),
    folders,
    placements,
  };
}

function marketplaceFolderKey(sourceFolderId: string): string {
  return `folder:${sourceFolderId}`;
}

function resourceFolderPath(
  resource: PlatformProjectResourceRecord,
  folderById: ReadonlyMap<string, PlatformProjectResourceRecord>,
): PlatformProjectResourceRecord[] {
  const parentId = parentFolderId(resource);
  if (!parentId) return [];
  const parent = folderById.get(parentId);
  if (!parent) throw new MarketplaceError(`Marketplace source-folder parent '${parentId}' was not found.`, 409);
  return folderAncestry(parent, folderById);
}

function lowestCommonAncestorFolderId(
  resources: readonly PlatformProjectResourceRecord[],
  folderById: ReadonlyMap<string, PlatformProjectResourceRecord>,
): string | undefined {
  const paths = resources.map((resource) => resourceFolderPath(resource, folderById));
  if (!paths.length || paths.some((path) => !path.length)) return undefined;
  const shortest = Math.min(...paths.map((path) => path.length));
  let common: string | undefined;
  for (let index = 0; index < shortest; index += 1) {
    const candidate = paths[0]![index]!.resourceId;
    if (!paths.every((path) => path[index]?.resourceId === candidate)) break;
    common = candidate;
  }
  return common;
}

async function listMarketplaceFolderResources(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  projectAccess?: PlatformProjectAccessOptions,
): Promise<PlatformProjectResourceRecord[]> {
  const resources: PlatformProjectResourceRecord[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < FOLDER_SCAN_MAX_PAGES; page += 1) {
    const response = await projects.listResources(projectId, {
      ...tenant,
      ...marketplaceProjectAccess({ projectAccess }),
      status: "active",
      limit: FOLDER_SCAN_PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
      readShape: "directory",
      metadataKeys: ["parentFolderId"],
      omitPayloadKeys: ["files"],
    });
    resources.push(...response.items);
    if (resources.length > FOLDER_SCAN_MAX_RESOURCES) {
      throw new MarketplaceError(
        `Marketplace source-folder scan exceeds ${FOLDER_SCAN_MAX_RESOURCES} resources.`,
        413,
      );
    }
    if (!response.page.nextCursor) return resources;
    if (response.page.nextCursor === cursor) {
      throw new MarketplaceError("Marketplace source-folder cursor did not advance.", 503);
    }
    cursor = response.page.nextCursor;
  }
  throw new MarketplaceError("Marketplace source-folder scan exceeded its bounded page limit.", 413);
}

function withinSourceFolder(
  resource: PlatformProjectResourceRecord,
  sourceFolderId: string | undefined,
  folderById: ReadonlyMap<string, PlatformProjectResourceRecord>,
): boolean {
  if (!sourceFolderId) return true;
  if (resource.resourceId === sourceFolderId) return true;
  let parentId = parentFolderId(resource);
  const visited = new Set<string>();
  while (parentId) {
    if (parentId === sourceFolderId) return true;
    if (visited.has(parentId)) throw new MarketplaceError("Marketplace source-folder hierarchy contains a cycle.", 409);
    visited.add(parentId);
    const parent = folderById.get(parentId);
    if (!parent) throw new MarketplaceError(`Marketplace source-folder parent '${parentId}' was not found.`, 409);
    parentId = parentFolderId(parent);
  }
  return false;
}

function folderAncestry(
  folder: PlatformProjectResourceRecord,
  folderById: ReadonlyMap<string, PlatformProjectResourceRecord>,
): PlatformProjectResourceRecord[] {
  const ancestry = [folder];
  const visited = new Set([folder.resourceId]);
  let parentId = parentFolderId(folder);
  while (parentId) {
    if (visited.has(parentId)) throw new MarketplaceError("Marketplace source-folder hierarchy contains a cycle.", 409);
    visited.add(parentId);
    const parent = folderById.get(parentId);
    if (!parent) throw new MarketplaceError(`Marketplace source-folder parent '${parentId}' was not found.`, 409);
    ancestry.unshift(parent);
    parentId = parentFolderId(parent);
  }
  return ancestry;
}

function parentFolderId(resource: PlatformProjectResourceRecord): string | undefined {
  const value = resource.metadata?.parentFolderId;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function requiredId(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 500) {
    throw new MarketplaceError(`${label} must be a non-empty string.`, 422);
  }
  return value.trim();
}

function optionalId(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return requiredId(value, label);
}
