import type {
  LogicDraftRecord,
  LogicDraftUpsertRequest,
  LogicFunctionDefinition,
  ProjectLogicDraftResponse,
  ProjectLogicDraftRouteRequest,
  ProjectLogicListResponse,
  LogicProjectBinding
} from "#shared/logic";
import type {
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest
} from "../platform_project_contract.js";

export const PROJECT_LOGIC_RESOURCE_TYPE = "runtime-logic";

export function projectLogicTitle(body: ProjectLogicDraftRouteRequest): string {
  if (typeof body.resourceName === "string" && body.resourceName.trim()) return body.resourceName.trim();
  if (typeof body.title === "string" && body.title.trim()) return body.title.trim();
  if (typeof body.definition?.title === "string" && body.definition.title.trim()) return body.definition.title.trim();
  return body.draftId?.trim() || "AIP Logic";
}

export function projectLogicBinding(projectId: string, resourceId: string): LogicProjectBinding {
  return {
    projectId,
    resourceId,
    resourceType: PROJECT_LOGIC_RESOURCE_TYPE
  };
}

export function bindProjectLogicDefinition(
  definition: LogicFunctionDefinition,
  binding: LogicProjectBinding
): LogicFunctionDefinition {
  return {
    ...definition,
    projectBinding: binding,
    tags: Array.from(new Set([
      ...(definition.tags ?? []),
      "aip-logic",
      `project:${binding.projectId}`,
      `resource:${binding.resourceId}`
    ]))
  };
}

export function projectLogicResourceCreateRequest(
  body: ProjectLogicDraftRouteRequest,
  actor: string
): PlatformProjectResourceCreateRequest {
  return {
    name: projectLogicTitle(body),
    kind: "repository",
    resourceType: PROJECT_LOGIC_RESOURCE_TYPE,
    icon: "function",
    status: "draft",
    section: "aipLogic",
    actor,
    tags: ["aip-logic"],
    metadata: {
      artifactType: "aip-logic"
    }
  };
}

export function projectLogicDraftUpsertRequest(
  body: ProjectLogicDraftRouteRequest,
  actor: string,
  binding: LogicProjectBinding
): LogicDraftUpsertRequest {
  return {
    ...body,
    actor,
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    definition: bindProjectLogicDefinition(body.definition, binding)
  };
}

export function projectLogicResourceUpdateRequest(
  draft: LogicDraftRecord,
  existingMetadata: Record<string, unknown> | undefined,
  actor: string
): PlatformProjectResourceUpdateRequest {
  return {
    status: draft.status === "publish_ready" ? "active" : "draft",
    section: "aipLogic",
    actor,
    tags: ["aip-logic", draft.status],
    metadata: projectLogicResourceMetadata(draft, existingMetadata)
  };
}

export function projectLogicResourceMetadata(
  draft: Pick<LogicDraftRecord, "draftId" | "publishedFunctionId" | "updatedAt" | "definition">,
  existing?: Record<string, unknown>
): Record<string, unknown> {
  return {
    ...(existing ?? {}),
    artifactType: "aip-logic",
    draftId: draft.draftId,
    definitionId: draft.definition.id,
    publishedFunctionId: draft.publishedFunctionId,
    ontologyObjectTypeIds: draft.definition.ontologyBinding.objectTypeIds,
    updatedAt: draft.updatedAt
  };
}

export function projectLogicListRouteResponse(
  projectId: string,
  resources: PlatformProjectResourceRecord[],
  drafts: LogicDraftRecord[],
  generatedAt = new Date().toISOString()
): ProjectLogicListResponse {
  return {
    ok: true,
    kind: "platform_project_logic",
    generatedAt,
    projectId,
    resources: resources.filter((resource) => resource.resourceType === PROJECT_LOGIC_RESOURCE_TYPE),
    drafts
  };
}

export function projectLogicMutationRouteResponse(
  projectId: string,
  resource: PlatformProjectResourceRecord,
  draft: LogicDraftRecord,
  generatedAt = new Date().toISOString()
): ProjectLogicDraftResponse {
  return {
    ok: true,
    kind: "platform_project_logic",
    generatedAt,
    projectId,
    resource,
    draft
  };
}
