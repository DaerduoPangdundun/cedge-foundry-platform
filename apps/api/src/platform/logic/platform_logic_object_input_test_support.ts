import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";

export function governedLogicObjectInputService(
  records: readonly PlatformObjectRecord[]
): PlatformObjectService {
  return {
    get: async (objectTypeId: string, objectId: string) => records.find((record) =>
      record.objectTypeId === objectTypeId && record.objectId === objectId
    ) ?? null
  } as unknown as PlatformObjectService;
}

export function activeLogicProjectService(): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: {
        projectId,
        resourceId,
        resourceType: "runtime-logic",
        status: "active"
      }
    })
  } as unknown as PlatformProjectService;
}
