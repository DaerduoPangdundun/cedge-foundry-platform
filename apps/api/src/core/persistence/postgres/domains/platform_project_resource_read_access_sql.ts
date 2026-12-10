/** Project policy exclusions use native directory columns and run before paging. */
export function projectResourceReadAccessSql(
  excludedResources: Readonly<Record<string, readonly string[]>> | undefined,
  params: unknown[]
): string[] {
  return Object.entries(excludedResources ?? {}).flatMap(([projectId, resourceIds]) => {
    if (!resourceIds.length) return [];
    params.push(projectId, resourceIds);
    return [`not (project_id = $${params.length - 1} and resource_id = any($${params.length}::text[]))`];
  });
}
