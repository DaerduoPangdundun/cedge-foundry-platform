import type { I18nApi } from "../../../../i18n/core";
import {
  authPermissionCategory,
  authPermissionDescription,
  authPermissionLabel,
  authRoleDescription,
  authRoleLabel
} from "../../../../shared/authGrantPresentation";
import type { PlatformAuthGrantCatalogResponse, PlatformAuthSessionResponse } from "../../../../shared/types";
import { sessionCanGrantPlatformPermissions, sessionHasPlatformPermission } from "../../shared/access";
import type { AuthorizationChoiceOption } from "../permissions/AuthorizationChoiceField";
import { sessionCanGrantPlatformGroup } from "../permissions/grantAssignment";

export function serviceAccountGrantOptions(
  catalog: PlatformAuthGrantCatalogResponse | null,
  session: PlatformAuthSessionResponse | null,
  i18n: I18nApi
): {
  roles: AuthorizationChoiceOption[];
  groups: AuthorizationChoiceOption[];
  permissions: AuthorizationChoiceOption[];
} {
  return {
    roles: (catalog?.roles ?? []).map((role) => ({
      id: role.id,
      label: authRoleLabel(role, i18n),
      description: authRoleDescription(role, i18n),
      assignable: role.assignable !== false && sessionCanGrantPlatformPermissions(session, role.permissions)
    })),
    groups: (catalog?.groups ?? []).map((group) => ({
      id: group.groupId,
      label: group.displayName || group.name,
      description: group.description,
      assignable: sessionCanGrantPlatformGroup(session, group, catalog?.roles ?? [])
    })),
    permissions: (catalog?.permissions ?? []).map((permission) => ({
      id: permission.id,
      label: authPermissionLabel(permission, i18n),
      description: authPermissionDescription(permission, i18n),
      category: authPermissionCategory(permission, i18n),
      assignable: sessionHasPlatformPermission(session, permission.id)
    }))
  };
}
