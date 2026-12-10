export function withProjectIdQuery(path: string, projectId: string | null | undefined, branchId?: string | null): string {
  if (!projectId) return path;
  const params = new URLSearchParams({ projectId });
  if (branchId) params.set("branchId", branchId);
  return `${path}${path.includes("?") ? "&" : "?"}${params.toString()}`;
}

export function withProjectResourceQuery(
  path: string,
  projectId: string | null | undefined,
  resourceId: string | null | undefined,
  resourceType: string | null | undefined,
  branchId?: string | null
): string {
  if (!projectId) return path;
  const params = new URLSearchParams({ projectId });
  if (resourceId) params.set("resourceId", resourceId);
  if (resourceType) params.set("resourceType", resourceType);
  if (branchId) params.set("branchId", branchId);
  return `${path}${path.includes("?") ? "&" : "?"}${params.toString()}`;
}
