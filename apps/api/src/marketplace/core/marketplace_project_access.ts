import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type { MarketplaceResolvedInstallationTarget } from "#shared/marketplace";
import {
  assertProjectAccessElevation,
  projectAccessIsElevated
} from "../../platform/projects/access/platform_project_access_elevation.js";
import { PlatformProjectError } from "../../platform/projects/model/platform_project_errors.js";

export interface MarketplaceProjectAccessRuntimeContext {
  /**
   * Server-verified project authority for an interactive Marketplace request.
   * This value is never accepted from a Marketplace request body.
   */
  projectAccess?: PlatformProjectAccessOptions;
  /** Server-resolved installation destination, never copied directly from a request body. */
  installationTarget?: MarketplaceResolvedInstallationTarget;
  /** Server-planned Folder Structure placement map; never accepted from a request body. */
  installationFolderIdBySourceResourceId?: Readonly<Record<string, string>>;
}

export function marketplaceProjectResourceMetadata(
  context: MarketplaceProjectAccessRuntimeContext,
  metadata: Record<string, unknown>
): Record<string, unknown> {
  const target = context.installationTarget;
  const sourceResourceId = [
    metadata.sourceResourceId,
    metadata.marketplaceSourceResourceId,
    metadata.templateId,
  ].find((value): value is string => typeof value === "string" && Boolean(value.trim()));
  const explicitParentFolderId = typeof metadata.parentFolderId === "string"
    ? metadata.parentFolderId
    : undefined;
  const parentFolderId = explicitParentFolderId
    ?? marketplaceInstallationParentFolderId(context, sourceResourceId);
  return {
    ...metadata,
    ...(parentFolderId ? { parentFolderId } : {}),
    ...(target?.ontologyId ? { ontologyId: target.ontologyId } : {}),
    ...(target?.securityMarkingIds?.length
      ? { securityMarkingIds: [...target.securityMarkingIds] }
      : {})
  };
}

export function marketplaceInstallationParentFolderId(
  context: MarketplaceProjectAccessRuntimeContext,
  sourceResourceId?: string,
): string | undefined {
  if (sourceResourceId) {
    const exact = context.installationFolderIdBySourceResourceId?.[sourceResourceId];
    if (exact) return exact;
    const base = sourceResourceId.split(":", 1)[0];
    const baseMatch = base ? context.installationFolderIdBySourceResourceId?.[base] : undefined;
    if (baseMatch) return baseMatch;
  }
  return context.installationTarget?.folderId;
}

/**
 * Require authority issued by an authenticated route or an explicit background
 * service boundary whenever Marketplace touches project-bound resources.
 */
export function marketplaceProjectAccess(
  context: MarketplaceProjectAccessRuntimeContext
): PlatformProjectAccessOptions {
  const access = context.projectAccess;
  if (!access) {
    throw new PlatformProjectError(
      "Marketplace project access was not supplied by a trusted server boundary.",
      403
    );
  }
  if (!access.actor?.trim()) {
    throw new PlatformProjectError("Marketplace project access requires a verified actor.", 403);
  }
  assertProjectAccessElevation(access);
  return access;
}

export function requireMarketplaceInteractiveProjectAccess(
  actor: string,
  access: PlatformProjectAccessOptions | undefined,
  operation: string
): PlatformProjectAccessOptions {
  const verifiedActor = actor.trim();
  if (!verifiedActor) {
    throw new PlatformProjectError(`Marketplace ${operation} requires a verified actor.`, 401);
  }
  const verifiedAccess = marketplaceProjectAccess({ projectAccess: access });
  if (verifiedAccess.actor !== verifiedActor) {
    throw new PlatformProjectError(
      `Marketplace ${operation} actor does not match verified project access.`,
      403
    );
  }
  return verifiedAccess;
}

/**
 * Match the operation audit actor to the current principal for interactive
 * work. Registered service elevations may intentionally retain the original
 * human audit actor while resuming a persisted command.
 */
export function requireMarketplaceProjectOperationAccess(
  actor: string,
  access: PlatformProjectAccessOptions | undefined,
  operation: string,
  projectId: string
): PlatformProjectAccessOptions {
  const operationActor = actor.trim();
  if (!operationActor) {
    throw new PlatformProjectError(`Marketplace ${operation} requires a verified actor.`, 401);
  }
  const verifiedAccess = marketplaceProjectAccess({ projectAccess: access });
  const target = { projectId: projectId.trim() };
  assertProjectAccessElevation(verifiedAccess, "marketplace.execute", target);
  if (verifiedAccess.actor !== operationActor
    && !projectAccessIsElevated(verifiedAccess, "marketplace.execute", target)) {
    throw new PlatformProjectError(
      `Marketplace ${operation} actor does not match verified project access.`,
      403
    );
  }
  return verifiedAccess;
}
