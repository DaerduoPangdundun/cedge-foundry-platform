import type { FoundryConfigDraftResponse } from "#shared/foundry-config";
import { apiPost } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";

export function restoreOntologyObjectTypeVersion({ projectId, branchId, objectTypeId, versionId, resourceBinding }: {
  projectId: string;
  branchId: string;
  objectTypeId: string;
  versionId: string;
  resourceBinding?: { resourceId?: string; resourceType?: string };
}) {
  return apiPost<{ draft: FoundryConfigDraftResponse["draft"] }>(
    withProjectIdQuery("/api/ontology/history/restore-object-type", projectId, branchId),
    { projectId, objectTypeId, versionId, ...(resourceBinding ? { resourceBinding } : {}) }
  );
}
