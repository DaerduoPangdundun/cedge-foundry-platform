import type { PlatformProjectResourceRecord } from "../platform_project_contract.js";

export const PROJECT_RESOURCE_DIRECTORY_PAYLOAD_MAX_BYTES = 64 * 1024;

const PROJECT_RESOURCE_DIRECTORY_METADATA_KEYS = new Set([
  "artifactType",
  "dataConnection",
  "parentFolderId",
  "path",
  "pipelineDeploymentSchedule",
  "pipelineWorkspaceSavedAt",
  "pinned",
  "suite",
  "views"
]);

const PROJECT_RESOURCE_PUBLIC_DIRECTORY_METADATA_KEYS = new Set([
  "dataConnection",
  "parentFolderId",
  "path",
  "pinned",
  "views"
]);

export function projectResourceDirectoryRecord(
  resource: PlatformProjectResourceRecord
): PlatformProjectResourceRecord {
  const metadata = resource.metadata && typeof resource.metadata === "object"
    ? Object.fromEntries(
      Object.entries(resource.metadata).filter(([key]) => PROJECT_RESOURCE_DIRECTORY_METADATA_KEYS.has(key))
    )
    : undefined;
  const deploymentSchedule = pipelineDeploymentScheduleSummary(resource.metadata?.pipelineDeployment);
  const directoryMetadata = {
    ...(metadata ?? {}),
    ...(deploymentSchedule ? { pipelineDeploymentSchedule: deploymentSchedule } : {})
  };
  const directoryResource: PlatformProjectResourceRecord = {
    resourceId: resource.resourceId,
    projectId: resource.projectId,
    name: resource.name,
    kind: resource.kind,
    resourceType: resource.resourceType,
    status: resource.status,
    icon: resource.icon,
    createdAt: resource.createdAt,
    createdBy: resource.createdBy,
    updatedAt: resource.updatedAt,
    updatedBy: resource.updatedBy,
    tags: resource.tags,
    ...(resource.placement ? { placement: resource.placement } : {}),
    ...(resource.reference ? { reference: resource.reference } : {}),
    ...(resource.section ? { section: resource.section } : {}),
    ...(resource.sourceUrl ? { sourceUrl: resource.sourceUrl } : {}),
    ...(resource.fileCount !== undefined ? { fileCount: resource.fileCount } : {}),
    ...(resource.fileNames ? { fileNames: resource.fileNames } : {}),
    ...(Object.keys(directoryMetadata).length ? { metadata: directoryMetadata } : {})
  };
  const bytes = Buffer.byteLength(JSON.stringify(directoryResource), "utf8");
  if (bytes > PROJECT_RESOURCE_DIRECTORY_PAYLOAD_MAX_BYTES) {
    throw new Error(
      `project resource directory payload exceeds ${PROJECT_RESOURCE_DIRECTORY_PAYLOAD_MAX_BYTES} bytes`
    );
  }
  return directoryResource;
}

function pipelineDeploymentScheduleSummary(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const deployment = value as Record<string, unknown>;
  const targetIds = Array.isArray(deployment.artifacts)
    ? deployment.artifacts.flatMap((artifact) => {
      if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) return [];
      const targetId = (artifact as Record<string, unknown>).targetId;
      return typeof targetId === "string" && targetId.trim() ? [targetId] : [];
    })
    : [];
  return {
    ...(typeof deployment.status === "string" ? { status: deployment.status } : {}),
    ...(typeof deployment.deployedAt === "string" ? { deployedAt: deployment.deployedAt } : {}),
    ...(targetIds.length ? { targetIds } : {})
  };
}

export function projectResourcePublicDirectoryRecord(
  resource: PlatformProjectResourceRecord
): PlatformProjectResourceRecord {
  const metadata = resource.metadata && typeof resource.metadata === "object"
    ? Object.fromEntries(
      Object.entries(resource.metadata).filter(([key]) => PROJECT_RESOURCE_PUBLIC_DIRECTORY_METADATA_KEYS.has(key))
    )
    : undefined;
  return {
    ...resource,
    files: undefined,
    ...(metadata && Object.keys(metadata).length ? { metadata } : { metadata: undefined })
  };
}
