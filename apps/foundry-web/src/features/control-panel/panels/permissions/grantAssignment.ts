import type { PlatformAuthGroup, PlatformAuthRoleDescriptor, PlatformAuthSessionResponse } from "../../../../shared/types";
import { sessionCanGrantPlatformPermissions } from "../../shared/access";

export function platformGroupGrantPermissions(
  group: Pick<PlatformAuthGroup, "roles" | "permissions">,
  roles: readonly PlatformAuthRoleDescriptor[]
): string[] {
  const rolePermissions = new Map(roles.map((role) => [role.id.toLowerCase(), role.permissions]));
  return Array.from(new Set([
    ...group.permissions,
    ...group.roles.flatMap((role) => rolePermissions.get(role.toLowerCase()) ?? [])
  ].map((permission) => permission.toLowerCase())));
}

export function sessionCanGrantPlatformGroup(
  session: PlatformAuthSessionResponse | null,
  group: Pick<PlatformAuthGroup, "status" | "roles" | "permissions">,
  roles: readonly PlatformAuthRoleDescriptor[]
): boolean {
  return group.status === "active"
    && sessionCanGrantPlatformPermissions(session, platformGroupGrantPermissions(group, roles));
}
