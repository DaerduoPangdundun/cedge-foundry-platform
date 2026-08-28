import type { PlatformAuthSessionResponse } from "../../../shared/types";
import type { ControlPanelView } from "./types";

export const PLATFORM_ADMIN_PERMISSION = "platform.admin";
export const AUTH_USERS_MANAGE_PERMISSION = "auth.users.manage";
export const AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION = "auth.identity-sources.manage";
export const AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION = "auth.service-accounts.manage";
export const AUTH_SESSIONS_MANAGE_PERMISSION = "auth.sessions.manage";
export const AUTH_AUDIT_READ_PERMISSION = "auth.audit.read";
export const AIP_CONTROL_MANAGE_PERMISSION = "aip-control.manage";

export const AUTH_ADMINISTRATION_PERMISSIONS = [
  AUTH_USERS_MANAGE_PERMISSION,
  AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION,
  AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION,
  AUTH_SESSIONS_MANAGE_PERMISSION,
  AUTH_AUDIT_READ_PERMISSION
] as const;

export function sessionHasPlatformPermission(
  session: PlatformAuthSessionResponse | null,
  permission: string
): boolean {
  const permissions = new Set([
    ...(session?.user?.permissions ?? []),
    ...(session?.principal?.permissions ?? [])
  ].map((item) => item.toLowerCase()));
  return permissions.has(PLATFORM_ADMIN_PERMISSION)
    || permissions.has(permission.toLowerCase());
}

export function sessionCanGrantPlatformPermissions(
  session: PlatformAuthSessionResponse | null,
  permissions: readonly string[]
): boolean {
  return permissions.every((permission) => sessionHasPlatformPermission(session, permission));
}

const DELEGATED_CONTROL_PANEL_VIEW_PERMISSION: Partial<Record<ControlPanelView, string>> = {
  auditLog: AUTH_AUDIT_READ_PERMISSION,
  authentication: AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION,
  organizationPermissions: AUTH_USERS_MANAGE_PERMISSION,
  serviceAccounts: AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION,
  sessionManagement: AUTH_SESSIONS_MANAGE_PERMISSION
};

export function sessionCanOpenControlPanelView(
  session: PlatformAuthSessionResponse | null,
  view: ControlPanelView
): boolean {
  if (!session?.authenticated) return false;
  if (sessionHasPlatformPermission(session, PLATFORM_ADMIN_PERMISSION)) return true;
  if (view === "aipSettings") return true;
  const permission = DELEGATED_CONTROL_PANEL_VIEW_PERMISSION[view];
  return permission ? sessionHasPlatformPermission(session, permission) : false;
}

export function controlPanelViewForSession(
  session: PlatformAuthSessionResponse | null,
  requestedView: ControlPanelView
): ControlPanelView {
  if (sessionCanOpenControlPanelView(session, requestedView)) return requestedView;
  for (const view of [
    "organizationPermissions",
    "authentication",
    "sessionManagement",
    "serviceAccounts",
    "auditLog"
  ] as const) {
    if (sessionCanOpenControlPanelView(session, view)) return view;
  }
  return "aipSettings";
}
