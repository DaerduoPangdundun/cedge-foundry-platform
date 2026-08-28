import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";

export interface ProjectMediaSetItem {
  mediaSourceRid: string;
  mediaId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export async function listProjectMediaSetItems(input: {
  accessOptions: PlatformProjectAccessOptions;
  limit: number;
  mediaSetId: string;
  projectId: string;
  projects: PlatformProjectService;
}): Promise<ProjectMediaSetItem[] | null> {
  const resource = await projectMediaSet(input.projects, input.projectId, input.mediaSetId, input.accessOptions);
  if (!resource) return null;
  const files = await input.projects.listResourceFiles(input.projectId, input.mediaSetId, {
    ...input.accessOptions,
    limit: Math.min(500, Math.max(1, Math.round(input.limit)))
  });
  return files.items.map((file) => ({
    mediaSourceRid: input.mediaSetId,
    mediaId: file.fileId,
    fileName: file.fileName,
    contentType: file.mimeType ?? "application/octet-stream",
    sizeBytes: file.sizeBytes,
    sha256: file.sha256
  }));
}

export async function readProjectMediaSetItem(input: {
  accessOptions: PlatformProjectAccessOptions;
  mediaId: string;
  mediaSetId: string;
  projectId: string;
  projects: PlatformProjectService;
}): Promise<{ content: Buffer; item: ProjectMediaSetItem } | null> {
  const resource = await projectMediaSet(input.projects, input.projectId, input.mediaSetId, input.accessOptions);
  if (!resource) return null;
  const files = await input.projects.listResourceFiles(input.projectId, input.mediaSetId, { ...input.accessOptions, limit: 500 });
  const file = files.items.find((candidate) => candidate.fileId === input.mediaId);
  if (!file) return null;
  const readable = await input.projects.readResourceFile(input.projectId, input.mediaSetId, file.fileId, input.accessOptions);
  return {
    content: readable.content,
    item: {
      mediaSourceRid: input.mediaSetId,
      mediaId: file.fileId,
      fileName: file.fileName,
      contentType: file.mimeType ?? "application/octet-stream",
      sizeBytes: file.sizeBytes,
      sha256: file.sha256
    }
  };
}

async function projectMediaSet(
  projects: PlatformProjectService,
  projectId: string,
  mediaSetId: string,
  accessOptions: PlatformProjectAccessOptions
) {
  if (!projects.getResource) return null;
  try {
    const resource = (await projects.getResource(projectId, mediaSetId, accessOptions)).resource;
    return resource.resourceType === "media-set" && resource.metadata?.transactional === true ? resource : null;
  } catch (error) {
    if (typeof error === "object" && error && "status" in error && Number((error as { status?: unknown }).status) === 404) return null;
    throw error;
  }
}
