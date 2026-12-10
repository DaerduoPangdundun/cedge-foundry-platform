const ontologySharedPropertyIdPrefix = "shared-property:";

export function canonicalOntologySharedPropertyId(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith(ontologySharedPropertyIdPrefix)) {
    return `${ontologySharedPropertyIdPrefix}${trimmed}`;
  }
  const localId = trimmed.slice(ontologySharedPropertyIdPrefix.length).trim();
  return localId ? `${ontologySharedPropertyIdPrefix}${localId}` : "";
}

export function ontologySharedPropertyIdsEqual(left: unknown, right: unknown): boolean {
  const normalizedLeft = canonicalOntologySharedPropertyId(left);
  return Boolean(
    normalizedLeft
    && normalizedLeft === canonicalOntologySharedPropertyId(right)
  );
}
