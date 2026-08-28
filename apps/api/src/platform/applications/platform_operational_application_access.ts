import type { PlatformObjectSetAccessRequest } from "#shared/objects";

export function operationalApplicationProjectObjectAccess(
  access: PlatformObjectSetAccessRequest | undefined,
  projectId: string
): PlatformObjectSetAccessRequest | undefined {
  const normalizedProjectId = projectId.trim();
  if (
    !access?.organizationId?.trim()
    || !access.spaceId?.trim()
    || !access.principal?.id?.trim()
    || !normalizedProjectId
    || (access.projectId?.trim() && access.projectId.trim() !== normalizedProjectId)
  ) return undefined;
  return {
    organizationId: access.organizationId.trim(),
    spaceId: access.spaceId.trim(),
    ...(access.mode ? { mode: access.mode } : {}),
    principal: access.principal,
    projectId: normalizedProjectId,
    scope: "project",
    ...(access.datasourceAccess ? { datasourceAccess: access.datasourceAccess } : {})
  };
}
