import { objectExplorerObjectTypeRoute } from "../../object-explorer/public/objectExplorerPublic";
import type { OntologyResourceBinding } from "#shared/ontology";
import { ontologyResourcePath, ontologyRoutePathWithBranch, parseOntologyCanonicalRoute } from "../../../shared/ontology-route";

export function ontologyObjectTypePermalink(
  currentHref: string,
  objectTypeId: string,
  projectId?: string | null,
  branchId?: string,
  binding?: OntologyResourceBinding
): string {
  const url = new URL(currentHref);
  const normalizedProjectId = projectId?.trim()
    || parseOntologyCanonicalRoute(url)?.projectId
    || url.searchParams.get("projectId")?.trim();
  if (!normalizedProjectId) throw new Error("projectId is required for an ontology permalink");
  return ontologyRoutePathWithBranch(ontologyResourcePath({
    projectId: normalizedProjectId,
    resourceType: "objectType",
    resourceId: requiredId(objectTypeId),
    binding
  }), branchId);
}

export function ontologyObjectTypeExplorerPath(
  currentHref: string,
  objectTypeId: string,
  projectId?: string | null,
  binding?: OntologyResourceBinding
): string {
  return objectExplorerObjectTypeRoute(currentHref, {
    ...binding,
    objectTypeId: requiredId(objectTypeId),
    ...(projectId?.trim() ? { projectId: projectId.trim() } : {})
  });
}

function requiredId(value: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error("objectTypeId is required");
  return normalized;
}
