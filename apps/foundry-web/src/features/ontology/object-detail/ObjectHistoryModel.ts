import type { OntologyVersion, OntologyVersionsResponse } from "#shared/ontology";

export function objectTypeHistoryVersions(
  response: OntologyVersionsResponse | null,
  objectTypeId: string
): OntologyVersion[] {
  if (!response) return [];
  return response.versions
    .filter((version) => version.affectedResources.some((resource) =>
      resource.kind === "object_type" && resource.id === objectTypeId
    ))
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));
}

export function objectTypeVersionResource(version: OntologyVersion, objectTypeId: string) {
  return version.affectedResources.find((resource) =>
    resource.kind === "object_type" && resource.id === objectTypeId
  ) ?? null;
}

export function objectTypeVersionCanRestore(version: OntologyVersion): boolean {
  return version.state === "superseded";
}
