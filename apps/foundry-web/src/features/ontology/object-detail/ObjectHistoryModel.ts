import type { OntologyVersion, OntologyVersionResource, OntologyVersionsResponse } from "#shared/ontology";

type ObjectHistoryBinding = Pick<OntologyVersionResource, "resourceId" | "resourceType">;

export function objectTypeHistoryVersions(
  response: OntologyVersionsResponse | null,
  objectTypeId: string,
  binding?: ObjectHistoryBinding
): OntologyVersion[] {
  if (!response) return [];
  return response.versions.filter((version) => objectTypeVersionResource(version, objectTypeId, binding) !== null);
}

export function objectTypeVersionResource(version: OntologyVersion, objectTypeId: string, binding?: ObjectHistoryBinding) {
  return version.affectedResources.find((resource) =>
    resource.kind === "object_type" && resource.id === objectTypeId
    && (!binding || (resource.resourceId === binding.resourceId && resource.resourceType === binding.resourceType))
  ) ?? null;
}

export function objectTypeVersionCanRestore(version: OntologyVersion, objectTypeId: string, binding?: ObjectHistoryBinding): boolean {
  const resource = objectTypeVersionResource(version, objectTypeId, binding);
  return version.state === "superseded" && resource !== null && !resource.deleted;
}

export function objectTypeVersionNeedsBinding(version: OntologyVersion, objectTypeId: string): boolean {
  return version.affectedResources.filter(({ kind, id }) => kind === "object_type" && id === objectTypeId).length > 1;
}
