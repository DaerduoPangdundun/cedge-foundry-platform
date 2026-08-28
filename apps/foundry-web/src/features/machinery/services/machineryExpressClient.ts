import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop-resource";
import type {
  WorkshopDraftPayload,
  WorkshopDraftSaveResponse,
} from "#shared/workshop";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import { apiPost, apiPut } from "../../../shared/api";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";

export function saveMachineryExpressDraft({
  draft,
  draftId,
  projectId,
  resourceId,
  title,
}: {
  draft: WorkshopDraftPayload;
  draftId: string;
  projectId: string;
  resourceId?: string;
  title: string;
}): Promise<WorkshopDraftSaveResponse> {
  return apiPut<WorkshopDraftSaveResponse>(
    withProjectResourceQuery(
      `/api/workshop/drafts/${encodeURIComponent(draftId)}`,
      projectId,
      resourceId ?? null,
      WORKSHOP_RESOURCE_TYPE,
    ),
    {
      appId: "workshop",
      projectId,
      ...(resourceId ? {
        resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        projectBinding: {
          projectId,
          resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
        },
      } : {
        resourceType: WORKSHOP_RESOURCE_TYPE,
      }),
      resourceName: title,
      title,
      purpose: draft.description ?? "",
      draft,
    },
  );
}

export function saveMachineryExpressObjectSet({
  description,
  name,
  objectTypeId,
  projectId,
  resourceId,
}: {
  description: string;
  name: string;
  objectTypeId: string;
  projectId: string;
  resourceId: string;
}): Promise<PlatformSavedObjectSetResponse> {
  return apiPost<PlatformSavedObjectSetResponse>(
    withProjectIdQuery("/api/object-sets/save", projectId),
    {
      name,
      description,
      owner: "workshop",
      projectId,
      resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      query: {
        objectTypeId,
        limit: 100,
        projectId,
      },
      securityPolicyId: "workshop-default",
    },
  );
}

export function machineryExpressDraftId(processId: string): string {
  const slug = processId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 36) || "machinery-process";
  return `machinery-express-${slug}-${Date.now().toString(36)}`;
}
