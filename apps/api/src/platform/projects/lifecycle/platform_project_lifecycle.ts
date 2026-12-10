import type { PlatformProjectRecord, PlatformProjectService, PlatformProjectAccessOptions } from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";

export type PlatformProjectLifecycleOperation = "read" | "write" | "delete";

/** Archiving retains resources and history. Only lifecycle management can reopen a project. */
export function assertProjectLifecycleOperation(project: PlatformProjectRecord, operation: PlatformProjectLifecycleOperation): void {
  if (project.status === "archived" && operation === "write") {
    throw new PlatformProjectError("project is archived; restore the project before modifying or executing its resources", 410);
  }
}

export const PROJECT_LIFECYCLE_MUTATIONS = [
  "createResource", "getResourceCreateOperations", "getResourceBatchCreateOperations",
  "updateResource", "getResourceUpdateOperations", "updateResourcesAtomically",
  "archiveResource", "appendResourceFiles", "commitFreeApplicationPublication", "commitPipelineDatasetOutputFiles", "replaceResourceFiles", "stageResourceFiles",
  "compactResourceFiles", "createResourceFileBranch", "appendResourceReleaseExecution"
] as const satisfies ReadonlyArray<keyof PlatformProjectService>;

/** Applies to HTTP applications and direct internal callers, including elevated service identities. */
export function guardPlatformProjectLifecycle(
  service: PlatformProjectService,
  readProject: (projectId: string, access: PlatformProjectAccessOptions) => Promise<PlatformProjectRecord | null>
): PlatformProjectService {
  const guarded = { ...service };
  for (const method of PROJECT_LIFECYCLE_MUTATIONS) {
    const original = service[method];
    if (!original) continue;
    const invoke = async (...args: unknown[]) => {
      const projectId = args[0];
      if (typeof projectId !== "string") throw new PlatformProjectError("project id is required", 400);
      const last = args.at(-1);
      const access = Array.isArray(last) ? last[0] : last;
      const project = await readProject(projectId, typeof access === "object" && access !== null ? access as PlatformProjectAccessOptions : {});
      if (!project) throw new PlatformProjectError("project not found", 404);
      assertProjectLifecycleOperation(project, "write");
      return Reflect.apply(original, service, args);
    };
    // The wrapper preserves each method's argument and result contract.
    Object.defineProperty(guarded, method, { value: invoke, enumerable: true });
  }
  return guarded;
}
