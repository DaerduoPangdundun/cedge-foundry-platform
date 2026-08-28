import type {
  MarketplaceDocumentPackage,
  MarketplaceDocumentPackageDescriptor,
  MarketplaceMediaPackage,
  MarketplaceMediaPackageDescriptor
} from "#shared/marketplace";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { marketplaceProjectAccess } from "../core/marketplace_project_access.js";
import { MAX_MARKETPLACE_PROJECT_FILE_BYTES } from "../packages/marketplace_project_file_package.js";

export interface MarketplaceProjectFileAuthoringPackages {
  mediaPackages: MarketplaceMediaPackage[];
  documentPackages: MarketplaceDocumentPackage[];
}

export interface MarketplaceProjectFileAuthoringOptions {
  mediaPackages: MarketplaceMediaPackageDescriptor[];
  documentPackages: MarketplaceDocumentPackageDescriptor[];
}

export interface MarketplaceProjectFileAuthoringReadSelection {
  mediaIds?: readonly string[];
  documentIds?: readonly string[];
}

const PROJECT_FILE_RESOURCE_PAGE_SIZE = 200;
const PROJECT_FILE_RESOURCE_MAX_PAGES = 100;

/**
 * Reads only the current source project's governed file resources. The
 * returned packages contain bytes, never source project or tenant bindings.
 */
export async function marketplaceProjectFileAuthoringPackages(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  selection: MarketplaceProjectFileAuthoringReadSelection = {},
  projectAccess?: PlatformProjectAccessOptions
): Promise<MarketplaceProjectFileAuthoringPackages> {
  const mediaPackages: MarketplaceMediaPackage[] = [];
  const documentPackages: MarketplaceDocumentPackage[] = [];
  for (const entry of await listProjectFileEntries(projects, projectId, tenant, projectAccess)) {
    const sourceId = `${entry.resourceId}:${entry.fileId}`;
    const selectedIds = entry.mediaKind ? selection.mediaIds : selection.documentIds;
    if (selectedIds && !selectedIds.includes(sourceId)) continue;
    let content: Buffer;
    try {
      content = (await projects.readResourceFile(
        projectId,
        entry.resourceId,
        entry.fileId,
        {
          ...tenant,
          ...marketplaceProjectAccess({ projectAccess })
        }
      )).content;
    } catch {
      continue;
    }
    if (content.length <= 0 || content.length > MAX_MARKETPLACE_PROJECT_FILE_BYTES) continue;
    const packageMetadata = {
      name: `${entry.resourceName} / ${entry.fileName}`,
      fileName: entry.fileName,
      mimeType: entry.mimeType ?? "application/octet-stream",
      contentBase64: content.toString("base64")
    };
    if (entry.mediaKind) {
      mediaPackages.push({
        mediaId: sourceId,
        ...packageMetadata,
        mediaKind: entry.mediaKind
      });
    } else {
      documentPackages.push({
        documentId: sourceId,
        ...packageMetadata
      });
    }
  }
  return { mediaPackages, documentPackages };
}

/**
 * Lists source-project file metadata for authoring selectors without reading
 * or returning file bytes. Preview/create paths call the byte-bearing helper
 * above after the author selects IDs.
 */
export async function marketplaceProjectFileAuthoringOptions(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  projectAccess?: PlatformProjectAccessOptions
): Promise<MarketplaceProjectFileAuthoringOptions> {
  const mediaPackages: MarketplaceMediaPackageDescriptor[] = [];
  const documentPackages: MarketplaceDocumentPackageDescriptor[] = [];
  for (const entry of await listProjectFileEntries(projects, projectId, tenant, projectAccess)) {
    const sourceId = `${entry.resourceId}:${entry.fileId}`;
    const packageMetadata = {
      name: `${entry.resourceName} / ${entry.fileName}`,
      fileName: entry.fileName,
      mimeType: entry.mimeType ?? "application/octet-stream"
    };
    if (entry.mediaKind) {
      mediaPackages.push({
        mediaId: sourceId,
        ...packageMetadata,
        mediaKind: entry.mediaKind
      });
    } else {
      documentPackages.push({
        documentId: sourceId,
        ...packageMetadata
      });
    }
  }
  return { mediaPackages, documentPackages };
}

interface ProjectFileEntry {
  resourceId: string;
  resourceName: string;
  fileId: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  mediaKind?: "image" | "audio" | "video";
}

async function listProjectFileEntries(
  projects: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  projectAccess?: PlatformProjectAccessOptions
): Promise<ProjectFileEntry[]> {
  const resources: PlatformProjectResourceRecord[] = [];
  let cursor: string | undefined;
  try {
    for (let page = 0; page < PROJECT_FILE_RESOURCE_MAX_PAGES; page += 1) {
      const response = await projects.listResources(projectId, {
        ...tenant,
        ...marketplaceProjectAccess({ projectAccess }),
        status: "active",
        limit: PROJECT_FILE_RESOURCE_PAGE_SIZE,
        ...(cursor ? { cursor } : {})
      });
      resources.push(...response.items);
      const nextCursor = response.page.nextCursor?.trim();
      if (!nextCursor) break;
      if (nextCursor === cursor || page === PROJECT_FILE_RESOURCE_MAX_PAGES - 1) return [];
      cursor = nextCursor;
    }
  } catch {
    return [];
  }

  const entries: ProjectFileEntry[] = [];
  for (const resource of resources) {
    if (resource.kind !== "file" || resource.status === "archived" || resource.status === "deleted") continue;
    let files;
    try {
      files = await projects.listResourceFiles(projectId, resource.resourceId, {
        ...tenant,
        ...marketplaceProjectAccess({ projectAccess }),
        limit: 50
      });
    } catch {
      continue;
    }
    for (const file of files.items) {
      if (file.sizeBytes <= 0 || file.sizeBytes > MAX_MARKETPLACE_PROJECT_FILE_BYTES) continue;
      const mediaKind = mediaKindForMime(file.mimeType);
      if (!mediaKind && !documentMime(file.mimeType)) continue;
      entries.push({
        resourceId: resource.resourceId,
        resourceName: resource.name,
        fileId: file.fileId,
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        ...(mediaKind ? { mediaKind } : {})
      });
    }
  }
  return entries;
}

function mediaKindForMime(mimeType: string | undefined): "image" | "audio" | "video" | undefined {
  const normalized = mimeType?.toLowerCase() ?? "";
  if (normalized.startsWith("image/")) return "image";
  if (normalized.startsWith("audio/")) return "audio";
  if (normalized.startsWith("video/")) return "video";
  return undefined;
}

function documentMime(mimeType: string | undefined): boolean {
  const normalized = mimeType?.toLowerCase() ?? "";
  return normalized.startsWith("text/")
    || normalized.startsWith("application/") && normalized !== "application/octet-stream";
}
