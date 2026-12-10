import type { PlatformProjectRole } from "#shared/projects";
import {
  PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
  PLATFORM_PERMISSION_MARKETPLACE_CREATE_BLOCK,
  PLATFORM_PERMISSION_MARKETPLACE_CREATE_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_EDIT_BLOCK_SET,
  PLATFORM_PERMISSION_MARKETPLACE_EDIT_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET,
  PLATFORM_PERMISSION_MARKETPLACE_FINALIZE_BLOCK_SET,
  PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS,
  PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE,
  PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_INSTALL_IN,
  PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_UPLOAD_ATTACHMENT,
  PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
} from "../../platform/identity/platform_auth.js";
import { projectPrincipalRole } from "../../platform/projects/model/platform_project_model.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { RouteProjectAccessResult } from "../access/route_project_access.js";

export const MARKETPLACE_OPERATIONS = {
  readLocalStore: PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
  linkToLocalStore: PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
  installFromLocalStore: PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
  useResourceAsInput: PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
  installIn: PLATFORM_PERMISSION_MARKETPLACE_INSTALL_IN,
  createLocalStore: PLATFORM_PERMISSION_MARKETPLACE_CREATE_LOCAL,
  createProduct: PLATFORM_PERMISSION_MARKETPLACE_CREATE_BLOCK,
  editProduct: PLATFORM_PERMISSION_MARKETPLACE_EDIT_BLOCK_SET,
  uploadAttachment: PLATFORM_PERMISSION_MARKETPLACE_UPLOAD_ATTACHMENT,
  exportProduct: PLATFORM_PERMISSION_MARKETPLACE_EXPORT_BLOCK_SET,
  importProduct: PLATFORM_PERMISSION_MARKETPLACE_IMPORT_WITH_PROVENANCE,
  editLocalStore: PLATFORM_PERMISSION_MARKETPLACE_EDIT_LOCAL,
  finalizeProduct: PLATFORM_PERMISSION_MARKETPLACE_FINALIZE_BLOCK_SET,
  manageFoundryProducts: PLATFORM_PERMISSION_MARKETPLACE_MANAGE_FOUNDRY_PRODUCTS,
  getResourceFiles: PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
} as const;

export type MarketplaceOperation = typeof MARKETPLACE_OPERATIONS[keyof typeof MARKETPLACE_OPERATIONS];
export type MarketplaceDefaultRole = "viewer" | "editor" | "owner";

const roleRank: Record<PlatformProjectRole, number> = {
  viewer: 1,
  member: 2,
  owner: 3,
};

const defaultRoleRank: Record<MarketplaceDefaultRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

/**
 * Marketplace operations remain resource-scoped. Explicit operation grants support
 * custom role sets; otherwise Foundry's normal Viewer/Editor/Owner grants are
 * projected from the already-verified owning Project or target Project role.
 */
export function requireMarketplaceOperation(
  access: RouteProjectAccessResult,
  operation: MarketplaceOperation,
  normallyGrantedTo: MarketplaceDefaultRole,
  area: string,
): void {
  if (access.unrestricted || access.actorPermissions.includes(operation)) return;
  const actor = access.actor;
  const projectRole = access.project && actor
    ? projectPrincipalRole(access.project, {
        actor,
        groups: access.actorGroups ?? [],
      })
    : null;
  if (projectRole && roleRank[projectRole] >= defaultRoleRank[normallyGrantedTo]) return;
  throw new HttpRouteError(`${area} requires ${operation} on the authorized Marketplace resource`, 403);
}

export function requireMarketplaceOperations(
  access: RouteProjectAccessResult,
  requirements: ReadonlyArray<{
    operation: MarketplaceOperation;
    normallyGrantedTo: MarketplaceDefaultRole;
  }>,
  area: string,
): void {
  for (const requirement of requirements) {
    requireMarketplaceOperation(
      access,
      requirement.operation,
      requirement.normallyGrantedTo,
      area,
    );
  }
}

export function requireExplicitMarketplaceOperation(
  access: RouteProjectAccessResult,
  operation: MarketplaceOperation,
  area: string,
): void {
  if (
    access.actorPermissions.includes(PLATFORM_PERMISSION_PLATFORM_ADMIN)
    || access.actorPermissions.includes(operation)
  ) return;
  throw new HttpRouteError(`${area} requires explicit ${operation} permission`, 403);
}

export function marketplaceRestrictedDownloadsEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return environment.FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS?.trim().toLowerCase() === "true"
    || environment.FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS?.trim() === "1";
}
