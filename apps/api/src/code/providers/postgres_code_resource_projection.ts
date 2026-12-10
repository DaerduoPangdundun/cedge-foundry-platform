import { CODE_REPOSITORY_RESOURCE_TYPE } from "#shared";
import type { CodeRepository } from "#shared/code";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceUpdateRequest
} from "../../platform/projects/platform_project_contract.js";

export interface CodeProjectResourceSyncResult {
  repo: CodeRepository;
  operations: PlatformPersistenceWriteOperation[];
}
/** Ports retain the repository provider's verified access, exact lookup and native atomic planners. */
export interface CodeRepositoryResourceProjectionPorts {
  enabled: boolean;
  authorizeAccess(actor: string, projectAccess: PlatformProjectAccessOptions | undefined, projectId: string, resourceId?: string): PlatformProjectAccessOptions;
  findResource(projectId: string, resourceId: string | undefined, repoId: string, access: PlatformProjectAccessOptions): Promise<PlatformProjectResourceRecord | null>;
  createResource(projectId: string, request: PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions): Promise<{resource: PlatformProjectResourceRecord; operations: PlatformPersistenceWriteOperation[]}>;
  updateResource(projectId: string, resourceId: string, request: PlatformProjectResourceUpdateRequest & PlatformProjectAccessOptions): Promise<{resource: PlatformProjectResourceRecord; operations: PlatformPersistenceWriteOperation[]}>;
}

/** Plan only. The caller commits these operations with the native repository mutation in one batch. */
export async function planCodeRepositoryResourceProjection(
  repo: CodeRepository,
  actor: string,
  projectAccess: PlatformProjectAccessOptions | undefined,
  ports: CodeRepositoryResourceProjectionPorts
): Promise<CodeProjectResourceSyncResult> {
  const projectId = repo.projectId ?? repo.projectBinding?.projectId ?? repo.projectContext?.projectId;
  if (!ports.enabled || !projectId) return { repo, operations: [] };
  const access = ports.authorizeAccess(actor, projectAccess, projectId, repo.resourceId);
  const existing = await ports.findResource(projectId, repo.resourceId, repo.repoId, access);
  const request = {
    name: repo.name,
    kind: "repository" as const,
    resourceType: CODE_REPOSITORY_RESOURCE_TYPE,
    status: repo.status === "archived" ? "archived" as const : "active" as const,
    icon: "code",
    section: "code",
    ...access,
    tags: ["code", CODE_REPOSITORY_RESOURCE_TYPE, repo.kind ?? "repository", `project:${projectId}`, `repo:${repo.repoId}`],
    metadata: {
      ...(existing?.metadata ?? {}),
      artifactType: "code-repository",
      repoId: repo.repoId,
      provider: repo.provider,
      kind: repo.kind,
      templateId: repo.templateId,
      branch: repo.branch,
      resourceType: CODE_REPOSITORY_RESOURCE_TYPE,
      updatedAt: repo.updatedAt
    }
  };
  const planned = existing
    ? await ports.updateResource(projectId, existing.resourceId, request)
    : await ports.createResource(projectId, request);
  const projectBinding = { projectId, resourceId: planned.resource.resourceId, resourceType: CODE_REPOSITORY_RESOURCE_TYPE };
  return {
    repo: { ...repo, projectId, resourceId: planned.resource.resourceId, resourceType: CODE_REPOSITORY_RESOURCE_TYPE, projectBinding },
    operations: planned.operations
  };
}
