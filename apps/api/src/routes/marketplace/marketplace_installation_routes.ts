import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readOptionalPositiveIntegerQueryParam,
} from "../../http/route_helpers.js";
import type {
  PlatformMarketplaceInstallationBatchAccess,
  PlatformMarketplaceService,
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { requireRoutePermission } from "../route_auth.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode,
  type RouteProjectAccessResult,
} from "../access/route_project_access.js";
import { resolveRouteOntologyProjectAccess } from "../ontology/ontology_project_access.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import type {
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceInstallationBatchRequest,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationDraftResponse,
  MarketplaceInstallationDraftSaveRequest,
  MarketplaceInstallationDraftsResponse,
  MarketplaceInstallationPageOptions,
  MarketplaceFoundryProductInstallationsResponse,
  MarketplaceFoundryProductManagedInstallRequest,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationsResponse,
  MarketplaceInstallationResponse,
  MarketplaceInstallRequest,
  MarketplaceInstallStatus,
  MarketplaceLinkedInstallationCandidatesResponse,
  MarketplacePlaceholderInputsRequest,
  MarketplacePlaceholderInputsResponse,
  MarketplaceProjectLockResponse,
  MarketplaceProjectUnlockRequest,
  MarketplaceProjectUnlockResponse,
  MarketplaceUninstallDraftRequest,
  MarketplaceUninstallDraftResponse,
  MarketplaceUninstallForceDeleteRequest,
  MarketplaceUninstallPreviewResponse,
} from "#shared/marketplace";
import { projectPrincipalRole } from "../../platform/projects/model/platform_project_model.js";
import {
  MARKETPLACE_OPERATIONS,
  requireMarketplaceOperation,
  requireMarketplaceOperations,
} from "./marketplace_route_permissions.js";
import {
  marketplaceFoundryProductManagedInstallRequestBodySchema,
  marketplaceInstallationBatchRequestBodySchema,
  marketplaceInstallationDraftSaveRequestBodySchema,
  marketplaceInstallRequestBodySchema,
  marketplacePlaceholderInputsRequestBodySchema,
  marketplaceProjectUnlockRequestBodySchema,
  marketplaceUninstallDraftRequestBodySchema,
  marketplaceUninstallForceDeleteRequestBodySchema
} from "./marketplace_request_schemas.js";

export interface MarketplaceInstallationRouteContext {
  marketplace: PlatformMarketplaceService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  filters: PlatformProjectContextFilters;
  userTenant: ResolvedPlatformTenantScope;
}

export function readMarketplaceInstallationPageOptions(url: URL): MarketplaceInstallationPageOptions | undefined {
  const limit = readOptionalPositiveIntegerQueryParam(url, "limit");
  const cursorInstalledAt = url.searchParams.get("cursorInstalledAt")?.trim() || undefined;
  const cursorInstallationId = url.searchParams.get("cursorInstallationId")?.trim() || undefined;
  const status = url.searchParams.get("status")?.trim() || undefined;
  const productId = url.searchParams.get("productId")?.trim() || undefined;
  const foundryProductOnlyValue = url.searchParams.get("foundryProductOnly")?.trim().toLowerCase();
  if (
    foundryProductOnlyValue !== undefined
    && foundryProductOnlyValue !== "true"
    && foundryProductOnlyValue !== "false"
  ) {
    throw new HttpRouteError("foundryProductOnly must be true or false", 400);
  }
  const foundryProductOnly = foundryProductOnlyValue === "true";
  const validStatuses = new Set<MarketplaceInstallStatus>([
    "installing",
    "installed",
    "superseded",
    "uninstalling",
    "uninstalled",
    "failed",
  ]);
  if (Boolean(cursorInstalledAt) !== Boolean(cursorInstallationId)) {
    throw new HttpRouteError(
      "marketplace installation cursor requires cursorInstalledAt and cursorInstallationId",
      400,
    );
  }
  if (cursorInstalledAt && Number.isNaN(Date.parse(cursorInstalledAt))) {
    throw new HttpRouteError("invalid marketplace installation cursor timestamp", 400);
  }
  if (status && !validStatuses.has(status as MarketplaceInstallStatus)) {
    throw new HttpRouteError("invalid marketplace installation status", 400);
  }
  if (limit === undefined && !cursorInstalledAt && !status && !productId && !foundryProductOnly) return undefined;
  return {
    ...(limit !== undefined ? { limit: Math.min(limit, 500) } : {}),
    ...(status ? { status: status as MarketplaceInstallStatus } : {}),
    ...(productId ? { productId } : {}),
    ...(foundryProductOnly ? { foundryProductOnly: true } : {}),
    ...(cursorInstalledAt && cursorInstallationId
      ? {
          cursor: {
            installedAt: cursorInstalledAt,
            installationId: cursorInstallationId,
          },
        }
      : {}),
  };
}

function isMarketplaceInstallationRoute(url: URL): boolean {
  return (
    url.pathname === "/api/marketplace/installations" ||
    url.pathname === "/api/marketplace/foundry-products/installations" ||
    url.pathname.startsWith("/api/marketplace/installations/") ||
    url.pathname === "/api/marketplace/installation-batches" ||
    url.pathname.startsWith("/api/marketplace/installation-batches/") ||
    url.pathname === "/api/marketplace/installation-drafts" ||
    url.pathname.startsWith("/api/marketplace/installation-drafts/") ||
    url.pathname === "/api/marketplace/linked-installation-candidates" ||
    url.pathname.startsWith("/api/marketplace/uninstalls/")
  );
}

async function requireMarketplaceProjectScope(
  request: IncomingMessage,
  context: MarketplaceInstallationRouteContext,
  mode: RouteProjectAccessMode,
  message: string,
): Promise<{
  access: RouteProjectAccessResult;
  scope: PlatformProjectContextFilters & ResolvedPlatformTenantScope;
}> {
  if (!context.filters.projectId) {
    throw new HttpRouteError(message, 400);
  }
  const access = await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: context.filters,
    mode,
    area: "marketplace",
  });
  return {
    access,
    scope: {
      ...context.filters,
      organizationId: access.organizationId,
      spaceId: access.spaceId,
    },
  };
}

function requireMarketplaceActor(access: RouteProjectAccessResult, message: string): string {
  if (!access.actor) {
    throw new HttpRouteError(message, 401);
  }
  return access.actor;
}

function requireMarketplaceInstallSelectionOperations(access: RouteProjectAccessResult): void {
  requireMarketplaceOperations(access, [
    { operation: MARKETPLACE_OPERATIONS.readLocalStore, normallyGrantedTo: "viewer" },
    { operation: MARKETPLACE_OPERATIONS.installFromLocalStore, normallyGrantedTo: "viewer" },
    { operation: MARKETPLACE_OPERATIONS.useResourceAsInput, normallyGrantedTo: "viewer" },
  ], "marketplace installation");
}

function requireMarketplaceInstallMutationOperations(access: RouteProjectAccessResult): void {
  requireMarketplaceInstallSelectionOperations(access);
  requireMarketplaceOperation(
    access,
    MARKETPLACE_OPERATIONS.installIn,
    "editor",
    "marketplace installation target",
  );
}

async function requireMarketplaceBatchProjectAccess(
  request: IncomingMessage,
  context: MarketplaceInstallationRouteContext,
  mode: RouteProjectAccessMode,
  body: MarketplaceInstallationBatchRequest,
  primary: RouteProjectAccessResult,
): Promise<PlatformMarketplaceInstallationBatchAccess> {
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 25) {
    throw new HttpRouteError("marketplace installation batch requires 1-25 products", 400);
  }
  const primaryProjectId = context.filters.projectId!;
  const targetProjectIds = new Set(body.items.map((item) =>
    item.projectId?.trim() || body.projectId?.trim() || primaryProjectId
  ));
  const referenceProjectIds = new Set(body.items.flatMap((item) =>
    (item.linkedProductReferences ?? []).map((reference) => reference.projectId?.trim() || "")
  ).filter(Boolean));
  if (referenceProjectIds.size > 100) {
    throw new HttpRouteError("marketplace installation batch cannot reference more than 100 projects", 400);
  }
  const projectIds = [...new Set([...targetProjectIds, ...referenceProjectIds])];
  const byProjectId: Record<string, RouteProjectAccessResult["accessOptions"]> = {};
  for (const projectId of projectIds) {
    const projectMode = targetProjectIds.has(projectId) ? mode : "read";
    const access = projectId === primaryProjectId
      ? primary
      : await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope: { ...context.filters, projectId },
          mode: projectMode,
          area: "marketplace",
        });
    if (
      access.organizationId !== primary.organizationId
      || access.spaceId !== primary.spaceId
    ) {
      throw new HttpRouteError(
        "marketplace installations included in one job must target projects in the same space",
        422,
      );
    }
    if (targetProjectIds.has(projectId) && mode === "write") {
      requireMarketplaceInstallMutationOperations(access);
    } else {
      requireMarketplaceInstallSelectionOperations(access);
    }
    byProjectId[projectId] = access.accessOptions;
  }
  return { byProjectId };
}

export async function handleMarketplaceInstallationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MarketplaceInstallationRouteContext,
): Promise<boolean> {
  if (!isMarketplaceInstallationRoute(url)) return false;

  const { marketplace, filters, userTenant } = context;

  if (request.method === "GET" && url.pathname === "/api/marketplace/installation-drafts") {
    if (!marketplace.installationDrafts) {
      throw new HttpRouteError("marketplace installation drafts are unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "read",
      "marketplace installation drafts require projectId",
    );
    requireMarketplaceInstallSelectionOperations(access);
    const body: MarketplaceInstallationDraftsResponse = await marketplace.installationDrafts(
      scope.projectId!,
      { organizationId: scope.organizationId, spaceId: scope.spaceId },
      Math.min(readOptionalPositiveIntegerQueryParam(url, "limit") ?? 50, 200),
    );
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/marketplace/installation-drafts") {
    if (!marketplace.saveInstallationDraft) {
      throw new HttpRouteError("marketplace installation drafts are unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplaceInstallationDraftSaveRequestBodySchema) as unknown as MarketplaceInstallationDraftSaveRequest;
    if (requestBody.projectId && requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("marketplace installation draft projectId does not match request scope", 403);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace installation draft requires projectId",
    );
    requireMarketplaceInstallMutationOperations(access);
    await requireMarketplaceBatchProjectAccess(
      request,
      context,
      "write",
      {
        idempotencyKey: requestBody.idempotencyKey,
        projectId: scope.projectId,
        projectName: requestBody.projectName,
        items: requestBody.items,
      },
      access,
    );
    const actor = requireMarketplaceActor(access, "marketplace installation draft requires verified actor");
    const body: MarketplaceInstallationDraftResponse = {
      draft: await marketplace.saveInstallationDraft(
        { ...requestBody, projectId: scope.projectId },
        actor,
        { organizationId: scope.organizationId, spaceId: scope.spaceId },
      ),
    };
    sendJson(response, body, 201);
    return true;
  }

  const archiveInstallationDraftRoute = matchRoutePath(
    url,
    "/api/marketplace/installation-drafts/:draftId/archive",
  );
  if (request.method === "POST" && archiveInstallationDraftRoute) {
    if (!marketplace.archiveInstallationDraft) {
      throw new HttpRouteError("marketplace installation drafts are unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace installation draft archive requires projectId",
    );
    requireMarketplaceInstallMutationOperations(access);
    const actor = requireMarketplaceActor(access, "marketplace installation draft archive requires verified actor");
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const body: MarketplaceInstallationDraftResponse = {
      draft: await marketplace.archiveInstallationDraft(
        archiveInstallationDraftRoute.draftId,
        scope.projectId!,
        actor,
        { organizationId: scope.organizationId, spaceId: scope.spaceId },
      ),
    };
    sendJson(response, body);
    return true;
  }

  if (
    request.method === "GET"
    && url.pathname === "/api/marketplace/foundry-products/installations"
  ) {
    if (!marketplace.foundryProductInstallations) {
      throw new HttpRouteError("Foundry product installation visibility is unavailable", 503);
    }
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "enrollment-wide Foundry product installation visibility requires platform admin permission",
    );
    const body: MarketplaceFoundryProductInstallationsResponse =
      await marketplace.foundryProductInstallations(
        userTenant,
        { ...readMarketplaceInstallationPageOptions(url), foundryProductOnly: true },
      );
    sendJson(response, body);
    return true;
  }

  if (
    request.method === "GET"
    && url.pathname === "/api/marketplace/linked-installation-candidates"
  ) {
    if (!marketplace.linkedInstallationCandidates) {
      throw new HttpRouteError("marketplace linked installation candidate lookup is unavailable", 503);
    }
    const downstreamProductId = url.searchParams.get("downstreamProductId")?.trim() || "";
    const downstreamVersion = url.searchParams.get("downstreamVersion")?.trim() || undefined;
    const projectIds = uniqueQueryValues(url.searchParams.get("projectIds"));
    if (!downstreamProductId) {
      throw new HttpRouteError("linked installation candidate lookup requires downstreamProductId", 400);
    }
    if (!projectIds.length || projectIds.length > 100) {
      throw new HttpRouteError("linked installation candidate lookup requires 1-100 project ids", 400);
    }
    const { access: primary, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "read",
      "linked installation candidate lookup requires projectId",
    );
    requireMarketplaceInstallSelectionOperations(primary);
    for (const projectId of projectIds) {
      const access = projectId === context.filters.projectId
        ? primary
        : await requireRouteProjectAccess(request, {
            auth: context.auth,
            projects: context.projects,
            scope: { ...context.filters, projectId },
            mode: "read",
            area: "marketplace",
          });
      if (
        access.organizationId !== primary.organizationId
        || access.spaceId !== primary.spaceId
      ) {
        throw new HttpRouteError(
          "marketplace linked installation references must remain in the same space",
          422,
        );
      }
      requireMarketplaceInstallSelectionOperations(access);
    }
    const body: MarketplaceLinkedInstallationCandidatesResponse =
      await marketplace.linkedInstallationCandidates(
      downstreamProductId,
      downstreamVersion,
      projectIds,
      { organizationId: scope.organizationId, spaceId: scope.spaceId },
    );
    sendJson(response, body);
    return true;
  }

  if (
    request.method === "POST"
    && url.pathname === "/api/marketplace/foundry-products/installations"
  ) {
    if (!marketplace.installManagedFoundryProduct) {
      throw new HttpRouteError("managed Foundry product installation is unavailable", 503);
    }
    await requireRoutePermission(
      request,
      context.auth,
      MARKETPLACE_OPERATIONS.manageFoundryProducts,
      "managed Foundry product installation requires provider management permission",
    );
    const requestBody = await readJsonBodyWithSchema(request, marketplaceFoundryProductManagedInstallRequestBodySchema) as unknown as MarketplaceFoundryProductManagedInstallRequest;
    if (!filters.projectId) {
      throw new HttpRouteError("managed Foundry product installation requires projectId", 400);
    }
    if (requestBody.projectId && requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("managed Foundry product projectId does not match request scope", 403);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "managed Foundry product installation requires projectId",
    );
    requireMarketplaceInstallMutationOperations(access);
    const body = await marketplace.installManagedFoundryProduct(
      { ...requestBody, projectId: filters.projectId, installedBy: access.actor },
      scope,
      access.accessOptions,
    );
    sendJson(response, body, 201);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/marketplace/installations/placeholders") {
    if (!marketplace.generatePlaceholderInputs) {
      throw new HttpRouteError("marketplace placeholder generation is unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplacePlaceholderInputsRequestBodySchema) as MarketplacePlaceholderInputsRequest;
    if (requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("marketplace placeholder projectId does not match request scope", 403);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace placeholder generation requires projectId",
    );
    requireMarketplaceOperations(access, [
      { operation: MARKETPLACE_OPERATIONS.useResourceAsInput, normallyGrantedTo: "viewer" },
      { operation: MARKETPLACE_OPERATIONS.installIn, normallyGrantedTo: "editor" },
    ], "marketplace placeholder generation");
    const actor = requireMarketplaceActor(access, "marketplace placeholder generation requires verified actor");
    const body: MarketplacePlaceholderInputsResponse = await marketplace.generatePlaceholderInputs(
      requestBody,
      actor,
      scope,
      access.accessOptions,
    );
    sendJson(response, body, 201);
    return true;
  }

  const uninstallDraftRoute = matchRoutePath(url, "/api/marketplace/installations/:installationId/uninstall-drafts");
  const uninstallPreviewRoute = matchRoutePath(url, "/api/marketplace/installations/:installationId/uninstall-preview");
  if (request.method === "GET" && uninstallPreviewRoute) {
    if (!marketplace.previewUninstall) {
      throw new HttpRouteError("marketplace uninstall preview is unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "read",
      "marketplace uninstall preview requires projectId",
    );
    const body: MarketplaceUninstallPreviewResponse = await marketplace.previewUninstall(
      uninstallPreviewRoute.installationId,
      scope,
      access.accessOptions,
    );
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && uninstallDraftRoute) {
    if (!marketplace.createUninstallDraft) {
      throw new HttpRouteError("marketplace uninstall is unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplaceUninstallDraftRequestBodySchema) as MarketplaceUninstallDraftRequest;
    if (!context.filters.projectId) {
      throw new HttpRouteError("marketplace uninstall requires projectId", 400);
    }
    const ontologyAccess = await resolveRouteOntologyProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: context.filters,
      area: "marketplace uninstall",
    });
    const access = ontologyAccess.access;
    const scope = {
      ...context.filters,
      organizationId: access.organizationId,
      spaceId: access.spaceId,
    };
    const ontologyAuthorization =
      access.principalSource === "verified_session" || access.principalSource === "api_key"
        ? {
            principalId: requireMarketplaceActor(access, "marketplace uninstall requires verified actor"),
            source: access.principalSource,
            capabilities: {
              edit: ontologyAccess.capabilities.edit,
              review: ontologyAccess.capabilities.review,
              publish: ontologyAccess.capabilities.publish,
            },
          }
        : undefined;
    const body: MarketplaceUninstallDraftResponse = await marketplace.createUninstallDraft(
      uninstallDraftRoute.installationId,
      { ...requestBody, createdBy: access.actor },
      scope,
      ontologyAuthorization,
      access.accessOptions,
    );
    sendJson(response, body, 201);
    return true;
  }

  const retryUninstallRoute = matchRoutePath(url, "/api/marketplace/uninstalls/:uninstallId/retry");
  if (request.method === "POST" && retryUninstallRoute) {
    if (!marketplace.retryUninstall) {
      throw new HttpRouteError("marketplace uninstall retry is unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace uninstall retry requires projectId",
    );
    const actor = requireMarketplaceActor(access, "marketplace uninstall retry requires verified actor");
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const body = await marketplace.retryUninstall(retryUninstallRoute.uninstallId!, actor, scope, access.accessOptions);
    sendJson(response, body);
    return true;
  }

  const forceDeleteUninstallRoute = matchRoutePath(url, "/api/marketplace/uninstalls/:uninstallId/force-delete");
  if (request.method === "POST" && forceDeleteUninstallRoute) {
    if (!marketplace.forceDeleteUninstall) {
      throw new HttpRouteError("marketplace uninstall force delete is unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplaceUninstallForceDeleteRequestBodySchema) as MarketplaceUninstallForceDeleteRequest;
    if (requestBody.confirmation?.trim().toLowerCase() !== "force delete installation") {
      throw new HttpRouteError(
        "marketplace uninstall force delete confirmation must be 'force delete installation'",
        400,
      );
    }
    const reason = requestBody.reason?.trim();
    if (!reason) {
      throw new HttpRouteError("marketplace uninstall force delete requires a reason", 400);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace uninstall force delete requires projectId",
    );
    const actor = requireMarketplaceActor(access, "marketplace uninstall force delete requires verified actor");
    const body = await marketplace.forceDeleteUninstall(
      forceDeleteUninstallRoute.uninstallId!,
      actor,
      reason,
      scope,
      access.accessOptions,
    );
    sendJson(response, body);
    return true;
  }

  const retryInstallationRoute = matchRoutePath(url, "/api/marketplace/installations/:installationId/retry");
  const unlockInstallationProjectRoute = matchRoutePath(
    url,
    "/api/marketplace/installations/:installationId/unlock-project",
  );
  const lockInstallationProjectRoute = matchRoutePath(
    url,
    "/api/marketplace/installations/:installationId/lock-project",
  );
  if (request.method === "POST" && lockInstallationProjectRoute) {
    if (!marketplace.lockInstallationProject) {
      throw new HttpRouteError("marketplace project lock is unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace project lock requires projectId",
    );
    const actor = requireMarketplaceActor(access, "marketplace project lock requires verified actor");
    const role = access.project
      ? projectPrincipalRole(access.project, {
          actor,
          groups: access.actorGroups ?? [],
        })
      : undefined;
    if (!access.unrestricted && role !== "owner") {
      throw new HttpRouteError("marketplace project lock requires project owner access", 403);
    }
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const body: MarketplaceProjectLockResponse = await marketplace.lockInstallationProject(
      lockInstallationProjectRoute.installationId,
      actor,
      scope,
      access.accessOptions,
    );
    sendJson(response, body);
    return true;
  }
  if (request.method === "POST" && unlockInstallationProjectRoute) {
    if (!marketplace.unlockInstallationProject) {
      throw new HttpRouteError("marketplace project unlock is unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplaceProjectUnlockRequestBodySchema) as MarketplaceProjectUnlockRequest;
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace project unlock requires projectId",
    );
    const actor = requireMarketplaceActor(access, "marketplace project unlock requires verified actor");
    const role = access.project
      ? projectPrincipalRole(access.project, {
          actor,
          groups: access.actorGroups ?? [],
        })
      : undefined;
    if (!access.unrestricted && role !== "owner") {
      throw new HttpRouteError("marketplace project unlock requires project owner access", 403);
    }
    const body: MarketplaceProjectUnlockResponse = await marketplace.unlockInstallationProject(
      unlockInstallationProjectRoute.installationId,
      requestBody,
      actor,
      scope,
      access.accessOptions,
    );
    sendJson(response, body);
    return true;
  }
  if (request.method === "POST" && retryInstallationRoute) {
    if (!marketplace.retryInstallation) {
      throw new HttpRouteError("marketplace installation retry is unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace installation retry requires projectId",
    );
    requireMarketplaceInstallMutationOperations(access);
    const actor = requireMarketplaceActor(access, "marketplace installation retry requires verified actor");
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const body: MarketplaceInstallationResponse = await marketplace.retryInstallation(
      retryInstallationRoute.installationId,
      actor,
      scope,
      access.accessOptions,
    );
    sendJson(response, body, 201);
    return true;
  }

  const reconcileInstallationRoute = matchRoutePath(url, "/api/marketplace/installations/:installationId/reconcile");
  if (request.method === "POST" && reconcileInstallationRoute) {
    if (!marketplace.reconcileInstallation) {
      throw new HttpRouteError("marketplace installation reconciliation is unavailable", 503);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace installation reconciliation requires projectId",
    );
    requireMarketplaceOperation(access, MARKETPLACE_OPERATIONS.installIn, "editor", "marketplace installation reconciliation");
    const actor = requireMarketplaceActor(access, "marketplace installation reconciliation requires verified actor");
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const body: MarketplaceInstallationResponse = await marketplace.reconcileInstallation(
      reconcileInstallationRoute.installationId,
      actor,
      scope,
      access.accessOptions,
    );
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/marketplace/installations") {
    let scope: PlatformProjectContextFilters & ResolvedPlatformTenantScope = {
      ...filters,
      ...userTenant,
    };
    if (filters.projectId) {
      const access = await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: filters,
        mode: "read",
        area: "marketplace",
      });
      scope = {
        ...scope,
        organizationId: access.organizationId,
        spaceId: access.spaceId,
      };
    } else {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "marketplace global access requires platform admin permission",
      );
    }
    const pageOptions = readMarketplaceInstallationPageOptions(url);
    if (pageOptions) {
      if (!marketplace.installationsPage) {
        throw new HttpRouteError("marketplace installation pagination is unavailable", 503);
      }
      const body = await marketplace.installationsPage(scope, pageOptions);
      sendJson(response, body);
      return true;
    }
    const items = await marketplace.installations(scope);
    const body: MarketplaceInstallationsResponse = {
      items,
      page: { limit: Math.max(1, items.length), nextCursor: null }
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/marketplace/installations/preflight") {
    const requestBody = await readJsonBodyWithSchema(request, marketplaceInstallRequestBodySchema) as unknown as MarketplaceInstallRequest;
    if (requestBody.linkedProductReferences?.length) {
      throw new HttpRouteError(
        "external linked product references require the marketplace installation batch preflight endpoint",
        400,
      );
    }
    if (!filters.projectId) {
      throw new HttpRouteError("marketplace installation preflight requires projectId", 400);
    }
    if (requestBody.projectId && requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("marketplace installation projectId does not match request scope", 403);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "read",
      "marketplace installation preflight requires projectId",
    );
    requireMarketplaceInstallSelectionOperations(access);
    const body: MarketplaceInstallationPreflightResponse = await marketplace.preflightInstall(
      requestBody,
      scope,
      access.accessOptions,
    );
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/marketplace/installation-batches/preflight") {
    if (!marketplace.preflightBatch) {
      throw new HttpRouteError("marketplace installation batch preflight is unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplaceInstallationBatchRequestBodySchema) as unknown as MarketplaceInstallationBatchRequest;
    if (!filters.projectId) {
      throw new HttpRouteError("marketplace installation batch preflight requires projectId", 400);
    }
    if (requestBody.projectId && requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("marketplace installation batch projectId does not match request scope", 403);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "read",
      "marketplace installation batch preflight requires projectId",
    );
    const batchAccess = await requireMarketplaceBatchProjectAccess(
      request,
      context,
      "read",
      requestBody,
      access,
    );
    const body: MarketplaceInstallationBatchPreflightResponse = await marketplace.preflightBatch(
      { ...requestBody, projectId: filters.projectId },
      scope,
      batchAccess,
    );
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/marketplace/installation-batches") {
    if (!marketplace.installBatch) {
      throw new HttpRouteError("marketplace installation batch is unavailable", 503);
    }
    const requestBody = await readJsonBodyWithSchema(request, marketplaceInstallationBatchRequestBodySchema) as unknown as MarketplaceInstallationBatchRequest;
    if (!filters.projectId) {
      throw new HttpRouteError("marketplace installation batch requires projectId", 400);
    }
    if (requestBody.projectId && requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("marketplace installation batch projectId does not match request scope", 403);
    }
    const { access, scope } = await requireMarketplaceProjectScope(
      request,
      context,
      "write",
      "marketplace installation batch requires projectId",
    );
    const batchAccess = await requireMarketplaceBatchProjectAccess(
      request,
      context,
      "write",
      requestBody,
      access,
    );
    const body: MarketplaceInstallationBatchResponse = await marketplace.installBatch(
      {
        ...requestBody,
        projectId: filters.projectId,
        items: requestBody.items.map((item) => ({
          ...item,
          installedBy: access.actor,
        })),
      },
      scope,
      batchAccess,
    );
    sendJson(response, body, 201);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/marketplace/installations") {
    const requestBody = await readJsonBodyWithSchema(request, marketplaceInstallRequestBodySchema) as unknown as MarketplaceInstallRequest;
    if (requestBody.linkedProductReferences?.length) {
      throw new HttpRouteError(
        "external linked product references require the marketplace installation batch endpoint",
        400,
      );
    }
    if (!filters.projectId) {
      throw new HttpRouteError("marketplace installation requires projectId", 400);
    }
    if (requestBody.projectId && requestBody.projectId !== filters.projectId) {
      throw new HttpRouteError("marketplace installation projectId does not match request scope", 403);
    }
    const installScope = {
      ...filters,
      projectId: filters.projectId,
    };
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: installScope,
      mode: "write",
      area: "marketplace",
    });
    requireMarketplaceInstallMutationOperations(access);
    const marketplaceScope = {
      ...installScope,
      organizationId: access.organizationId,
      spaceId: access.spaceId,
    };
    const body: MarketplaceInstallationResponse = await marketplace.install(
      {
        ...requestBody,
        installedBy: access.actor,
      },
      marketplaceScope,
      access.accessOptions,
    );
    sendJson(response, body, 201);
    return true;
  }

  return false;
}

function uniqueQueryValues(value: string | null): string[] {
  return [...new Set((value ?? "").split(",").map((entry) => entry.trim()).filter(Boolean))];
}
