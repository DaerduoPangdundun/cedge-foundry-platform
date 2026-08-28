import { objectExplorerObjectTypeRoute } from "../../object-explorer/public/objectExplorerPublic";
import { ontologyResourcePath, parseOntologyCanonicalRoute } from "../../../shared/ontology-route";

export function ontologyObjectTypePermalink(
  currentHref: string,
  objectTypeId: string,
  projectId?: string | null
): string {
  const url = new URL(currentHref);
  const normalizedProjectId = projectId?.trim()
    || parseOntologyCanonicalRoute(url)?.projectId
    || url.searchParams.get("projectId")?.trim();
  if (!normalizedProjectId) throw new Error("projectId is required for an ontology permalink");
  return ontologyResourcePath({
    projectId: normalizedProjectId,
    resourceType: "objectType",
    resourceId: requiredId(objectTypeId)
  });
}

export function ontologyObjectTypeExplorerPath(
  currentHref: string,
  objectTypeId: string,
  projectId?: string | null
): string {
  return objectExplorerObjectTypeRoute(currentHref, {
    objectTypeId: requiredId(objectTypeId),
    ...(projectId?.trim() ? { projectId: projectId.trim() } : {})
  });
}

function requiredId(value: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error("objectTypeId is required");
  return normalized;
}
