import type {
  LogicDraftRecord
} from "#shared/logic";
import type { PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { uniqueStrings } from "../functions/platform_logic_function_model.js";

export async function logicProjectResourceWriteOperations(
  projects: PlatformProjectService,
  draft: LogicDraftRecord,
  accessOptions: PlatformProjectAccessOptions = {},
  archiveResource = false
): Promise<PlatformPersistenceWriteOperation[]> {
  if (!draft.projectId || !draft.resourceId) return [];
  if (!projects.getResourceUpdateOperations) {
    throw new LogicServiceError("atomic Logic project resource persistence is unavailable", 503);
  }
  const actor = requiredActor(
    accessOptions.actor ?? draft.publishedBy ?? draft.createdBy,
    "logic draft project access"
  );
  const resource = await assertLogicProjectResource(
    projects,
    draft.projectId,
    draft.resourceId,
    actor,
    accessOptions
  );
  const metadata = {
    ...(resource.metadata ?? {}),
    artifactType: "aip-logic",
    draftId: draft.draftId,
    definitionId: draft.definition.id,
    publishedFunctionId: draft.publishedFunctionId,
    ontologyObjectTypeIds: draft.definition.ontologyBinding.objectTypeIds,
    updatedAt: draft.updatedAt
  };
  const planned = await projects.getResourceUpdateOperations(draft.projectId, draft.resourceId, {
    ...logicProjectAccessOptions(actor, accessOptions),
    status: archiveResource ? "archived" : draft.status === "publish_ready" || draft.publishedFunctionId && resource.status === "active" ? "active" : "draft",
    section: "aipLogic",
    tags: uniqueStrings([
      "aip-logic",
      archiveResource ? "archived" : draft.status,
      ...(draft.definition.tags ?? []).filter((tag) => tag.startsWith("project:") || tag.startsWith("ontology:"))
    ]),
    metadata
  });
  return planned.operations;
}

export function logicProjectAccessOptions(
  actor: string,
  tenantScope: PlatformTenantScope = {}
): PlatformProjectAccessOptions {
  const accessOptions = tenantScope as PlatformProjectAccessOptions;
  return {
    actor,
    ...platformTenantScope(tenantScope),
    ...(accessOptions.actorGroups?.length ? { actorGroups: accessOptions.actorGroups } : {}),
    ...propagatedProjectAccessElevation(accessOptions)
  };
}

async function assertLogicProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  actor: string,
  accessOptions: PlatformProjectAccessOptions = {}
): Promise<PlatformProjectResourceRecord> {
  if (!projects.getResource) {
    throw new LogicServiceError("logic project resource lookup is unavailable", 503);
  }
  const resource = await readLogicProjectResourceById(
    projects,
    projectId,
    resourceId,
    logicProjectAccessOptions(actor, accessOptions)
  );
  if (!resource) throw new LogicServiceError("logic project resource not found", 404);
  if (resource.resourceType !== "runtime-logic") {
    throw new LogicServiceError("logic project resource must have resourceType runtime-logic", 409);
  }
  if (resource.status === "archived") {
    throw new LogicServiceError("logic project resource is archived", 410);
  }
  return resource;
}

async function readLogicProjectResourceById(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  try {
    return (await projects.getResource!(projectId, resourceId, accessOptions)).resource;
  } catch (error) {
    if (serviceErrorStatus(error) === 404) return null;
    throw error;
  }
}

function serviceErrorStatus(error: unknown): number | null {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : null;
  return typeof status === "number" ? status : null;
}

function requiredActor(value: string | undefined, label: string): string {
  const actor = typeof value === "string" ? value.trim() : "";
  if (!actor) throw new LogicServiceError(`${label} verified actor is required`, 401);
  return actor;
}
