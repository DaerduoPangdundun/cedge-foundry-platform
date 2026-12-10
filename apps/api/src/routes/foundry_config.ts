import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import type { PlatformFoundryConfigService } from "../core/runtime/platform_runtime_services.js";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftResponse,
  FoundryConfigDraftsResponse,
  FoundryConfigDraftStatus,
  FoundryConfigObjectTypesDeleteRequest,
  FoundryConfigOntologyResourcesDeleteRequest,
  FoundryConfigOntologyOverlayApprovalsResponse,
  FoundryConfigOntologyOverlayImportRequest,
  FoundryConfigTransitionRequest,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import { pageEnvelope } from "#shared";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthUser,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { requireRoutePermission } from "./route_auth.js";
import { routeObjectReadAccessRequest } from "./access/route_object_set_principal.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode,
  type RouteProjectAccessResult
} from "./access/route_project_access.js";
import {
  MARKETPLACE_OPERATIONS,
  requireMarketplaceOperation,
} from "./marketplace/marketplace_route_permissions.js";
import {
  requireRouteOntologyProjectAccess,
  requireRouteOntologyProjectResourcesAccess,
  requireRouteOntologyProjectResourcesViewAccess,
  resolveRouteOntologyProjectResourceVisibility,
  resolveRouteOntologyProjectAccess,
  type OntologyProjectCapability,
  type OntologyProjectResourceTarget
} from "./ontology/ontology_project_access.js";
import { encodeFoundryConfigDraftCursor } from "../platform/foundry-config/persistence/foundry_config_persistence.js";
import {
  foundryConfigDraftChangesObjectSecurity,
  foundryConfigObjectSecurityReferenceIssues,
  foundryConfigObjectSecurityReferences,
  hasFoundryConfigObjectSecurityReferences
} from "../platform/foundry-config/access/foundry_config_object_security_references.js";
import { buildOpenApplyProjectActionTypes } from "../data_connection/connectors/openapply/actions.js";
import {
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
  dataConnectionConfiguredSourceResourceMetadata
} from "../data_connection/resources/project_source_resources.js";
import {
  foundryConfigDraftCreateRequestBodySchema,
  foundryConfigDraftCreateTransitionRequestBodySchema,
  foundryConfigObjectTypeDraftCreateRequestBodySchema,
  foundryConfigObjectTypesDeleteRequestBodySchema,
  foundryConfigOntologyOverlayImportRequestBodySchema,
  foundryConfigOntologyResourcesDeleteRequestBodySchema,
  foundryConfigTransitionRequestBodySchema,
  openApplyActionDraftGenerationRequestBodySchema
} from "./foundry-config/foundry_config_request_schemas.js";

interface FoundryConfigRouteContext {
  foundryConfig: PlatformFoundryConfigService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

class FoundryConfigRouteError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseStatus(value: string | null): FoundryConfigDraftStatus | undefined {
  if (!value) return undefined;
  if (["draft", "validated", "in_review", "published", "rejected"].includes(value)) {
    return value as FoundryConfigDraftStatus;
  }
  throw new FoundryConfigRouteError("invalid draft status filter", 400);
}

function parseKind(value: string | null): FoundryConfigDraftKind | undefined {
  if (!value) return undefined;
  if (["ontology_object_type", "ontology", "action_type", "governance", "workspace"].includes(value)) {
    return value as FoundryConfigDraftKind;
  }
  throw new FoundryConfigRouteError("invalid draft kind filter", 400);
}

function parseOptionalText(value: string | null): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function draftRequestRecord(body: FoundryConfigDraftCreateRequest): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new FoundryConfigRouteError("request body must be an object", 400);
  }
  return body as unknown as Record<string, unknown>;
}

function bindingValue(body: FoundryConfigDraftCreateRequest, key: "projectId" | "resourceId" | "resourceType" | "resourceName"): string | undefined {
  const bodyRecord = draftRequestRecord(body);
  const direct = bodyRecord[key];
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const payload = isRecord(bodyRecord.payload) ? bodyRecord.payload : isRecord(bodyRecord.objectType) ? bodyRecord.objectType : {};
  const payloadDirect = payload[key];
  if (typeof payloadDirect === "string" && payloadDirect.trim()) return payloadDirect.trim();
  const binding = isRecord(payload.projectBinding) ? payload.projectBinding : isRecord(bodyRecord.projectBinding) ? bodyRecord.projectBinding : {};
  const bound = binding[key];
  return typeof bound === "string" && bound.trim() ? bound.trim() : undefined;
}

async function requireFoundryConfigControlPlaneAccess(
  request: IncomingMessage,
  _url: URL,
  context: FoundryConfigRouteContext
): Promise<string | undefined> {
  if (context.auth) {
    return (await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "foundry config overlay control plane requires admin permission"
    )).userId;
  }
  throw new FoundryConfigRouteError("authentication required", 401);
}

function scopedOptionsFromUrl(url: URL): { projectId?: string; branchId?: string; resourceId?: string; resourceType?: string } {
  return {
    projectId: parseOptionalText(url.searchParams.get("projectId")),
    branchId: parseOptionalText(url.searchParams.get("branchId")),
    resourceId: parseOptionalText(url.searchParams.get("resourceId")),
    resourceType: parseOptionalText(url.searchParams.get("resourceType"))
  };
}

function requireDraftRouteScope(url: URL): { projectId: string; branchId?: string; resourceId?: string; resourceType?: string } {
  const scope = scopedOptionsFromUrl(url);
  if (!scope.projectId) {
    throw new FoundryConfigRouteError("foundry config draft access requires projectId", 400);
  }
  return {
    projectId: scope.projectId,
    ...(scope.branchId ? { branchId: scope.branchId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  };
}

function projectResourceError(message: string, status: number): Error {
  const error = new FoundryConfigRouteError(message, status);
  return error;
}

function resourceInScope(
  resources: PlatformProjectResourceRecord[],
  resourceId: string,
  resourceType?: string
): PlatformProjectResourceRecord | null {
  const resource = resources.find((item) => item.resourceId === resourceId) ?? null;
  if (!resource) return null;
  if (resourceType && resource.resourceType !== resourceType) {
    throw projectResourceError("foundry config project resource type mismatch", 409);
  }
  if (resource.status === "archived") {
    throw projectResourceError("foundry config project resource is archived", 410);
  }
  return resource;
}

async function requireFoundryConfigProjectResourceAccess(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  scope: { projectId?: string; resourceId?: string; resourceType?: string },
  mode: RouteProjectAccessMode
): Promise<string | undefined> {
  if (!scope.projectId) {
    throw new FoundryConfigRouteError(`foundry config ${mode} access requires projectId`, 400);
  }
  if (context.auth && scope.projectId) {
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope,
      mode,
      area: "foundry config"
    });
    return access.actor;
  }
  throw new FoundryConfigRouteError("authentication required", 401);
}

async function requireFoundryConfigOntologyProjectAccess(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  scope: { projectId?: string; resourceId?: string; resourceType?: string },
  capability: OntologyProjectCapability,
  area = "foundry config ontology",
  resource?: OntologyProjectResourceTarget
): Promise<string | undefined> {
  const access = await requireRouteOntologyProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    capability,
    area,
    resource
  });
  return access.actor;
}

async function requireFoundryConfigOntologyProjectResourcesAccess(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  scope: { projectId?: string; resourceId?: string; resourceType?: string },
  capability: OntologyProjectCapability,
  resources: OntologyProjectResourceTarget[],
  area = "foundry config ontology"
): Promise<string | undefined> {
  const access = await requireRouteOntologyProjectResourcesAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    capability,
    area,
    resources
  });
  return access.actor;
}

async function requireFoundryConfigObjectSecurityOwnerAccess(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  scope: { projectId?: string; resourceId?: string; resourceType?: string },
  resource?: OntologyProjectResourceTarget
): Promise<RouteProjectAccessResult> {
  if (!scope.projectId) {
    throw new FoundryConfigRouteError("object security policy management requires projectId", 400);
  }
  if (!context.auth || !context.projects) {
    throw new FoundryConfigRouteError("authentication and project services are required", 401);
  }
  const resolved = await resolveRouteOntologyProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    area: "ontology object security policy",
    resource
  });
  if (!resolved.capabilities.manageObjectSecurity) {
    throw new FoundryConfigRouteError(
      "ontology object security policies require project owner or delegated object-security management permission",
      403
    );
  }
  return resolved.access;
}

function draftChangesOntologyObjectSecurity(draft: FoundryConfigDraftCreateRequest): boolean {
  return foundryConfigDraftChangesObjectSecurity(draft);
}

function ontologyObjectTypeTargetFromDraft(
  draft: FoundryConfigDraftCreateRequest
): OntologyProjectResourceTarget | undefined {
  const record = draftRequestRecord(draft);
  const payload = isRecord(record.objectType)
    ? record.objectType
    : isRecord(record.payload)
      ? record.payload
      : {};
  const objectTypeId = textValue(payload.id);
  return objectTypeId && (record.kind === "ontology_object_type" || isRecord(record.objectType))
    ? { resourceKind: "object_type", resourceId: objectTypeId }
    : undefined;
}

function ontologyProjectTargetsFromDraft(
  draft: FoundryConfigDraftCreateRequest
): OntologyProjectResourceTarget[] {
  const record = draftRequestRecord(draft);
  const workingState = isRecord(record.ontologyWorkingState) ? record.ontologyWorkingState : undefined;
  const affectedResources = Array.isArray(workingState?.affectedResources)
    ? workingState.affectedResources
    : [];
  const persistedTargets = affectedResources.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const kind = textValue(candidate.kind);
    const resourceId = textValue(candidate.id);
    return resourceId && isPlatformProjectOntologyResourceKind(kind)
      ? [{ resourceKind: kind, resourceId } satisfies OntologyProjectResourceTarget]
      : [];
  });
  if (persistedTargets.length) return persistedTargets;

  const payload = isRecord(record.payload)
    ? record.payload
    : isRecord(record.objectType)
      ? { objectType: record.objectType }
      : {};
  const directObjectType = isRecord(payload.objectType)
    ? payload.objectType
    : record.kind === "ontology_object_type" && textValue(payload.id)
      ? payload
      : undefined;
  const objectTypes = [
    ...(directObjectType ? [directObjectType] : []),
    ...(Array.isArray(payload.objectTypes) ? payload.objectTypes.filter(isRecord) : [])
  ];
  const links = Array.isArray(payload.links) ? payload.links.filter(isRecord) : [];
  const actionOntology = isRecord(payload.ontology) ? payload.ontology : undefined;
  const actionObjectTypeIds = actionOntology
    ? [
        textValue(actionOntology.primaryObjectType),
        ...(Array.isArray(actionOntology.affectedObjectTypes) ? actionOntology.affectedObjectTypes.map(textValue) : []),
        ...(Array.isArray(actionOntology.effectObjectTypes) ? actionOntology.effectObjectTypes.map(textValue) : [])
      ].filter((value): value is string => Boolean(value))
    : [];
  const directActionTypeId = record.kind === "action_type" ? textValue(payload.id) : undefined;
  const auxiliarySpecs = [
    ["data_source", "dataSources", "dataSource"],
    ["source_mapping", "sourceMappings", "sourceMapping"],
    ["query_pattern", "queryPatterns", "queryPattern"],
    ["shared_property", "sharedProperties", "sharedProperty"],
    ["group", "groups", "group"],
    ["interface", "interfaces", "interface"],
    ["value_type", "valueTypes", "valueType"],
    ["ontology_code_repository", "ontologyCodeRepositories", "ontologyCodeRepository"]
  ] as const;
  const auxiliaryTargets = auxiliarySpecs.flatMap(([resourceKind, collectionKey, singularKey]) => {
    const values = [
      ...(isRecord(payload[singularKey]) ? [payload[singularKey] as Record<string, unknown>] : []),
      ...(Array.isArray(payload[collectionKey]) ? payload[collectionKey].filter(isRecord) : [])
    ];
    return values.flatMap((value) => {
      const resourceId = textValue(value.id);
      return resourceId ? [{ resourceKind, resourceId }] : [];
    });
  });
  return [
    ...objectTypes.flatMap((objectType) => {
      const resourceId = textValue(objectType.id);
      return resourceId ? [{ resourceKind: "object_type" as const, resourceId }] : [];
    }),
    ...links.flatMap((link) => {
      const resourceId = textValue(link.id);
      return resourceId ? [{ resourceKind: "link_type" as const, resourceId }] : [];
    }),
    ...(directActionTypeId ? [{ resourceKind: "action_type" as const, resourceId: directActionTypeId }] : []),
    ...auxiliaryTargets,
    ...actionObjectTypeIds.map((resourceId) => ({ resourceKind: "object_type" as const, resourceId }))
  ];
}

function ontologyResourceDeleteTargets(
  request: FoundryConfigOntologyResourcesDeleteRequest
): OntologyProjectResourceTarget[] {
  return [
    ...request.objectTypeIds.map((resourceId) => ({ resourceKind: "object_type" as const, resourceId })),
    ...request.actionTypeIds.map((resourceId) => ({ resourceKind: "action_type" as const, resourceId })),
    ...(request.linkTypeIds ?? []).map((resourceId) => ({ resourceKind: "link_type" as const, resourceId }))
  ];
}

async function requireObjectTypeDeleteBindingAccess(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  body: FoundryConfigObjectTypesDeleteRequest
): Promise<void> {
  const resources = new Map<string, { resourceId: string; resourceType?: string }>();
  for (const binding of body.objectTypeBindings ?? []) {
    if (!binding.resourceId) continue;
    resources.set(`${binding.resourceId}: ${binding.resourceType ?? ""}`, {
      resourceId: binding.resourceId,
      resourceType: binding.resourceType
    });
  }
  await Promise.all([...resources.values()].map((resource) => requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: { projectId: body.projectId, ...resource },
    mode: "read",
    area: "foundry config object type delete"
  })));
}

function foundryConfigDraftVisible(
  draft: FoundryConfigDraftRecord,
  canView: (resource: OntologyProjectResourceTarget) => boolean
): boolean {
  return ontologyProjectTargetsFromDraft(draft).every(canView);
}

function foundryConfigWorkspaceForVisibleDrafts(
  workspace: FoundryConfigWorkspaceResponse,
  canView: (resource: OntologyProjectResourceTarget) => boolean
): FoundryConfigWorkspaceResponse {
  const drafts = workspace.drafts.filter((draft) => foundryConfigDraftVisible(draft, canView));
  const summary = {
    total: drafts.length,
    draft: drafts.filter((draft) => draft.status === "draft").length,
    validated: drafts.filter((draft) => draft.status === "validated").length,
    in_review: drafts.filter((draft) => draft.status === "in_review").length,
    published: drafts.filter((draft) => draft.status === "published").length,
    rejected: drafts.filter((draft) => draft.status === "rejected").length
  };
  const latestPublishedDraftId = textValue(workspace.latestPublished?.latestPublishedDraftId);
  const latestPublishedVisible = latestPublishedDraftId
    ? drafts.some((draft) => draft.draftId === latestPublishedDraftId)
    : true;
  return {
    ...workspace,
    drafts,
    summary,
    ...(latestPublishedVisible ? {} : { latestPublished: undefined })
  };
}

async function listVisibleFoundryConfigDrafts(
  foundryConfig: PlatformFoundryConfigService,
  options: {
    limit: number;
    cursor?: string;
    status?: FoundryConfigDraftStatus;
    kind?: FoundryConfigDraftKind;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
  },
  canView: (resource: OntologyProjectResourceTarget) => boolean
): Promise<FoundryConfigDraftRecord[]> {
  const visible: FoundryConfigDraftRecord[] = [];
  const batchSize = Math.max(100, Math.min(500, options.limit * 2));
  let cursor = options.cursor;
  for (let pageIndex = 0; pageIndex < 20 && visible.length <= options.limit; pageIndex += 1) {
    const page = await foundryConfig.listDrafts({ ...options, limit: batchSize, cursor });
    visible.push(...page.filter((draft) => foundryConfigDraftVisible(draft, canView)));
    if (page.length < batchSize) return visible;
    const last = page.at(-1)!;
    const nextCursor = encodeFoundryConfigDraftCursor(last);
    if (nextCursor === cursor) throw new FoundryConfigRouteError("foundry config draft pagination stalled", 503);
    cursor = nextCursor;
  }
  if (visible.length <= options.limit) {
    throw new FoundryConfigRouteError("foundry config visible draft scan exceeded its bounded page budget", 503);
  }
  return visible;
}

async function validateObjectSecurityReferences(
  draft: FoundryConfigDraftCreateRequest,
  context: FoundryConfigRouteContext,
  actor: PlatformAuthUser
): Promise<void> {
  const references = foundryConfigObjectSecurityReferences(draft);
  if (!hasFoundryConfigObjectSecurityReferences(references)) return;
  if (!context.auth?.validateObjectSecurityReferences) {
    throw new FoundryConfigRouteError("object security reference validation is unavailable", 503);
  }
  const validation = await context.auth.validateObjectSecurityReferences(references, actor);
  const issues = foundryConfigObjectSecurityReferenceIssues(validation);
  if (issues.length) {
    throw new FoundryConfigRouteError(`object security policy references are invalid (${issues.join("; ")})`, 409);
  }
}

async function requireFoundryConfigDraftWriteAccess(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  foundryConfig: PlatformFoundryConfigService,
  draftId: string,
  scope: { projectId?: string; resourceId?: string; resourceType?: string },
  capability: OntologyProjectCapability = "edit"
): Promise<RouteProjectAccessResult> {
  const draft = await foundryConfig.getDraft(draftId, scope);
  const resource = ontologyObjectTypeTargetFromDraft(draft);
  if (draftChangesOntologyObjectSecurity(draft)) {
    const access = await requireFoundryConfigObjectSecurityOwnerAccess(request, context, scope, resource);
    await validateObjectSecurityReferences(draft, context, access.authUser);
    if (capability === "edit") return access;
    return (await requireRouteOntologyProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope,
      capability,
      area: "foundry config ontology",
      resource
    }));
  }
  if (foundryConfigDraftUsesOntologyGovernance(draft.kind)) {
    return (await requireRouteOntologyProjectResourcesAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope,
      capability,
      area: "foundry config ontology",
      resources: ontologyProjectTargetsFromDraft(draft)
    }));
  }
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode: "write",
    area: "foundry config"
  });
}

function foundryConfigDraftUsesOntologyGovernance(kind: FoundryConfigDraftKind | undefined): boolean {
  return kind === "ontology" || kind === "ontology_object_type" || kind === "action_type";
}

function requireProjectScopedDraft<T extends FoundryConfigDraftCreateRequest>(body: T): T {
  draftRequestRecord(body);
  const projectId = bindingValue(body, "projectId");
  if (!projectId) {
    throw new FoundryConfigRouteError("foundry config drafts must include projectId", 400);
  }
  const resourceId = bindingValue(body, "resourceId");
  const resourceType = bindingValue(body, "resourceType");
  const resourceName = bindingValue(body, "resourceName");
  return {
    ...body,
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {})
  } as T;
}

function draftCreateRequestWithActor<T extends FoundryConfigDraftCreateRequest>(
  body: T,
  actor?: string
): T {
  return (actor ? { ...body, createdBy: actor } : body) as T;
}

async function authorizeObjectTypeDraftCreation(
  request: IncomingMessage,
  context: FoundryConfigRouteContext,
  scopedBody: FoundryConfigDraftCreateRequest
): Promise<FoundryConfigDraftCreateRequest> {
  const securityDraft = { ...scopedBody, kind: "ontology_object_type" as const };
  const resource = ontologyObjectTypeTargetFromDraft(securityDraft);
  if (draftChangesOntologyObjectSecurity(securityDraft)) {
    const access = await requireFoundryConfigObjectSecurityOwnerAccess(request, context, scopedBody, resource);
    await validateObjectSecurityReferences(securityDraft, context, access.authUser);
    return draftCreateRequestWithActor(scopedBody, access.actor);
  }
  const actor = await requireFoundryConfigOntologyProjectAccess(request, context, scopedBody, "edit", undefined, resource);
  return draftCreateRequestWithActor(scopedBody, actor);
}

function transitionRequestWithActor(
  body: FoundryConfigTransitionRequest,
  actor?: string
): FoundryConfigTransitionRequest {
  return actor ? { ...body, actor, approvedBy: actor } : body;
}

function overlayImportRequestWithActor(
  body: FoundryConfigOntologyOverlayImportRequest,
  actor?: string
): FoundryConfigOntologyOverlayImportRequest {
  return actor ? { ...body, actor, approvedBy: actor } : body;
}

interface OpenApplyActionDraftGenerationRequest {
  projectId?: string;
  sourceResourceId?: string;
  notes?: unknown;
}

function openApplyActionDraftGenerationRequest(value: unknown): {
  projectId: string;
  sourceResourceId: string;
  notes: string[];
} {
  if (!isRecord(value)) throw new FoundryConfigRouteError("request body must be an object", 400);
  const projectId = textValue(value.projectId);
  const sourceResourceId = textValue(value.sourceResourceId);
  if (!projectId || !sourceResourceId) {
    throw new FoundryConfigRouteError("OpenApply Action draft generation requires projectId and sourceResourceId", 400);
  }
  const notes = Array.isArray(value.notes)
    ? Array.from(new Set(value.notes.flatMap((entry) => textValue(entry) ? [textValue(entry)!] : [])))
    : [];
  return { projectId, sourceResourceId, notes };
}

function deterministicOpenApplyActionDraftId(
  projectId: string,
  sourceResourceId: string,
  action: Record<string, unknown>
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify({ projectId, sourceResourceId, action }))
    .digest("hex")
    .slice(0, 32);
  return `openapply-action-${digest}`;
}

export async function handleFoundryConfigRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: FoundryConfigRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/foundry-config")) {
    return false;
  }

  try {
    const routeTenant = await routeObjectReadAccessRequest(request, url, context);
    const foundryConfig = context.foundryConfig.forTenant(routeTenant);
    if (request.method === "GET" && url.pathname === "/api/foundry-config/object-security/reference-catalog") {
      const projectId = parseOptionalText(url.searchParams.get("projectId"));
      const access = await requireFoundryConfigObjectSecurityOwnerAccess(request, context, { projectId });
      if (!context.auth?.objectSecurityReferenceCatalog) {
        throw new FoundryConfigRouteError("object security reference catalog is unavailable", 503);
      }
      sendJson(response, await context.auth.objectSecurityReferenceCatalog(access.authUser));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/foundry-config/workspace") {
      const scope = scopedOptionsFromUrl(url);
      const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        area: "foundry config read"
      });
      sendJson(response, foundryConfigWorkspaceForVisibleDrafts(
        await foundryConfig.workspace(scope),
        visibility.canView
      ));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/foundry-config/drafts") {
      const limit = readPositiveIntegerQueryParam(url, "limit", 50);
      const cursor = url.searchParams.get("cursor")?.trim() || undefined;
      const status = parseStatus(url.searchParams.get("status"));
      const kind = parseKind(url.searchParams.get("kind"));
      const scope = scopedOptionsFromUrl(url);
      const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        area: "foundry config read"
      });
      const page = await listVisibleFoundryConfigDrafts(foundryConfig, {
        limit,
        cursor,
        status,
        kind,
        ...scope
      }, visibility.canView);
      const drafts = page.slice(0, limit);
      const lastDraft = drafts[drafts.length - 1];
      const body: FoundryConfigDraftsResponse = pageEnvelope(
        drafts,
        limit,
        page.length > limit && lastDraft ? encodeFoundryConfigDraftCursor(lastDraft) : null
      );
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts") {
      const body = await readJsonBodyWithSchema(request, foundryConfigDraftCreateRequestBodySchema) as FoundryConfigDraftCreateRequest;
      const scopedBody = requireProjectScopedDraft(body);
      let actor: string | undefined;
      if (draftChangesOntologyObjectSecurity(scopedBody)) {
        const access = await requireFoundryConfigObjectSecurityOwnerAccess(
          request,
          context,
          scopedBody,
          ontologyObjectTypeTargetFromDraft(scopedBody)
        );
        await validateObjectSecurityReferences(scopedBody, context, access.authUser);
        actor = access.actor;
      } else if (foundryConfigDraftUsesOntologyGovernance(scopedBody.kind)) {
        actor = await requireFoundryConfigOntologyProjectResourcesAccess(
          request,
          context,
          scopedBody,
          "edit",
          ontologyProjectTargetsFromDraft(scopedBody)
        );
      } else {
        actor = await requireFoundryConfigProjectResourceAccess(request, context, scopedBody, "write");
      }
      sendJson(response, await foundryConfig.createDraft(draftCreateRequestWithActor(scopedBody, actor)), 201);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/openapply-actions/preflight") {
      const body = openApplyActionDraftGenerationRequest(
        await readJsonBodyWithSchema(request, openApplyActionDraftGenerationRequestBodySchema) as OpenApplyActionDraftGenerationRequest
      );
      const access = await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: {
          projectId: body.projectId,
          resourceId: body.sourceResourceId,
          resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE
        },
        capability: "edit",
        area: "OpenApply Action authoring preflight"
      });
      const sourceResource = access.resource;
      if (!sourceResource) throw new FoundryConfigRouteError("OpenApply source resource not found", 404);
      const metadata = dataConnectionConfiguredSourceResourceMetadata(sourceResource);
      if (!metadata || metadata.sourceTypeId !== "openapply-public-api") {
        throw new FoundryConfigRouteError("selected project resource is not a configured OpenApply source", 409);
      }
      const resourceConfigJson = textValue(metadata.configuration.resourceConfigJson);
      const actionBindingsJson = textValue(metadata.configuration.actionBindingsJson);
      const blockers: string[] = [
        ...(!resourceConfigJson ? ["resourceConfigJson is required"] : []),
        ...(!actionBindingsJson ? ["actionBindingsJson is required"] : [])
      ];
      let actions: ReturnType<typeof buildOpenApplyProjectActionTypes> = [];
      if (!blockers.length) {
        try {
          actions = buildOpenApplyProjectActionTypes({
            projectId: body.projectId,
            sourceId: sourceResource.resourceId,
            sourceResourceId: sourceResource.resourceId,
            sourceResourceType: sourceResource.resourceType,
            sourceResourceName: sourceResource.name,
            resourceConfigJson: resourceConfigJson!,
            actionBindingsJson: actionBindingsJson!
          });
        } catch (error) {
          blockers.push(error instanceof Error ? error.message : "invalid OpenApply Action configuration");
        }
      }
      await requireRouteOntologyProjectResourcesViewAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: {
          projectId: body.projectId,
          resourceId: body.sourceResourceId,
          resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE
        },
        area: "OpenApply Action authoring preflight",
        resources: actions.map((action) => ({
          resourceKind: "object_type",
          resourceId: action.ontology.primaryObjectType
        }))
      });
      sendJson(response, {
        ok: true,
        kind: "openapply_action_preflight",
        generatedAt: new Date().toISOString(),
        projectId: body.projectId,
        sourceResourceId: sourceResource.resourceId,
        status: blockers.length ? "blocked" : "ready",
        blockers,
        actions: actions.map((action) => ({
          actionTypeId: action.id,
          title: action.title,
          objectTypeId: action.ontology.primaryObjectType,
          objectRef: action.executor?.dataConnection?.objectRef,
          writableProperties: action.effects.flatMap((effect) =>
            effect.propertyMappings?.map((mapping) => mapping.propertyId) ?? []
          ),
          allowedGroups: action.authorization?.allowedGroups ?? [],
          approvalGroups: action.authorization?.approvalGroups ?? []
        })),
        nextGate: blockers.length ? "update_source_configuration" : "create_and_review_foundry_config_drafts",
        mutatesState: false
      });
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/openapply-actions") {
      const body = openApplyActionDraftGenerationRequest(
        await readJsonBodyWithSchema(request, openApplyActionDraftGenerationRequestBodySchema) as OpenApplyActionDraftGenerationRequest
      );
      const access = await requireRouteOntologyProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: {
          projectId: body.projectId,
          resourceId: body.sourceResourceId,
          resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE
        },
        capability: "edit",
        area: "OpenApply Action authoring"
      });
      const sourceResource = access.resource;
      if (!sourceResource) throw new FoundryConfigRouteError("OpenApply source resource not found", 404);
      const metadata = dataConnectionConfiguredSourceResourceMetadata(sourceResource);
      if (!metadata || metadata.sourceTypeId !== "openapply-public-api") {
        throw new FoundryConfigRouteError("selected project resource is not a configured OpenApply source", 409);
      }
      const resourceConfigJson = textValue(metadata.configuration.resourceConfigJson);
      const actionBindingsJson = textValue(metadata.configuration.actionBindingsJson);
      if (!resourceConfigJson || !actionBindingsJson) {
        throw new FoundryConfigRouteError(
          "configured OpenApply source requires resourceConfigJson and actionBindingsJson before Action drafts can be generated",
          409
        );
      }
      let actions;
      try {
        actions = buildOpenApplyProjectActionTypes({
          projectId: body.projectId,
          sourceId: sourceResource.resourceId,
          sourceResourceId: sourceResource.resourceId,
          sourceResourceType: sourceResource.resourceType,
          sourceResourceName: sourceResource.name,
          resourceConfigJson,
          actionBindingsJson
        });
      } catch (error) {
        throw new FoundryConfigRouteError(
          error instanceof Error ? error.message : "invalid OpenApply Action configuration",
          400
        );
      }
      await requireFoundryConfigOntologyProjectResourcesAccess(
        request,
        context,
        {
          projectId: body.projectId,
          resourceId: body.sourceResourceId,
          resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE
        },
        "edit",
        actions.map((action) => ({
          resourceKind: "object_type",
          resourceId: action.ontology.primaryObjectType
        })),
        "OpenApply Action authoring"
      );
      const created = [];
      for (const action of actions) {
        const payload = action as unknown as Record<string, unknown>;
        const result = await foundryConfig.createDraft({
          kind: "action_type",
          title: action.title,
          payload,
          createdBy: access.actor,
          projectId: body.projectId,
          resourceId: sourceResource.resourceId,
          resourceType: sourceResource.resourceType,
          resourceName: sourceResource.name,
          notes: [
            "Generated from the project-owned OpenApply resource contract. Review and publish are still required.",
            ...body.notes
          ]
        }, {
          deterministicDraftId: deterministicOpenApplyActionDraftId(
            body.projectId,
            sourceResource.resourceId,
            payload
          )
        });
        created.push(result.draft);
      }
      sendJson(response, {
        ok: true,
        kind: "openapply_action_drafts",
        generatedAt: new Date().toISOString(),
        projectId: body.projectId,
        sourceResourceId: sourceResource.resourceId,
        drafts: created,
        reviewRequired: true,
        published: false
      }, 201);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/object-types") {
      const body = await readJsonBodyWithSchema(request, foundryConfigObjectTypeDraftCreateRequestBodySchema);
      if ("drafts" in body) {
        if (!foundryConfig.createDrafts) throw new FoundryConfigRouteError("Object Type batch draft creation is unavailable", 503);
        const scoped = body.drafts.map(item => requireProjectScopedDraft(item as FoundryConfigDraftCreateRequest));
        const first = scoped[0]!;
        if (scoped.some(item => item.projectId !== first.projectId || (item.branchId ?? "main") !== (first.branchId ?? "main"))) {
          throw new FoundryConfigRouteError("Object Type drafts in a batch must share a project and branch", 400);
        }
        const authorized = await Promise.all(scoped.map(item => authorizeObjectTypeDraftCreation(request, context, item)));
        sendJson(response, await foundryConfig.createDrafts(authorized.map(item => ({
          ...item,
          kind: "ontology_object_type",
          payload: item.objectType ?? item.payload ?? item
        }))), 201);
        return true;
      }
      const scoped = requireProjectScopedDraft(body as FoundryConfigDraftCreateRequest);
      const authorized = await authorizeObjectTypeDraftCreation(request, context, scoped);
      sendJson(response, await foundryConfig.createObjectTypeDraft(authorized), 201);
      return true;
    }

    const objectTypeDraftRevisionRoute = matchRoutePath(url, "/api/foundry-config/drafts/object-types/:draftId");
    if (request.method === "PATCH" && objectTypeDraftRevisionRoute) {
      if (!foundryConfig.reviseObjectTypeDraft) {
        throw new FoundryConfigRouteError("object type draft revision is unavailable", 503);
      }
      const scope = requireDraftRouteScope(url);
      const access = await requireFoundryConfigDraftWriteAccess(
        request,
        context,
        foundryConfig,
        objectTypeDraftRevisionRoute.draftId,
        scope,
        "edit"
      );
      const body = await readJsonBodyWithSchema(request, foundryConfigDraftCreateTransitionRequestBodySchema) as FoundryConfigDraftCreateRequest & FoundryConfigTransitionRequest;
      sendJson(response, await foundryConfig.reviseObjectTypeDraft(
        objectTypeDraftRevisionRoute.draftId,
        { ...body, createdBy: access.actor, actor: access.actor },
        { ...scope, ...access.accessOptions }
      ));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/object-types/delete/preflight") {
      const body = requireProjectScopedDraft(await readJsonBodyWithSchema(request, foundryConfigObjectTypesDeleteRequestBodySchema) as FoundryConfigObjectTypesDeleteRequest);
      await requireRouteOntologyProjectResourcesViewAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: body,
        area: "foundry config object type delete preflight",
        resources: body.objectTypeIds.map((resourceId) => ({ resourceKind: "object_type", resourceId }))
      });
      await requireObjectTypeDeleteBindingAccess(request, context, body);
      sendJson(response, await foundryConfig.previewObjectTypesDeleteDraft(body));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/object-types/delete") {
      const body = requireProjectScopedDraft(await readJsonBodyWithSchema(request, foundryConfigObjectTypesDeleteRequestBodySchema) as FoundryConfigObjectTypesDeleteRequest);
      const actor = await requireFoundryConfigOntologyProjectResourcesAccess(
        request,
        context,
        body,
        "edit",
        body.objectTypeIds.map((resourceId) => ({ resourceKind: "object_type", resourceId }))
      );
      await requireObjectTypeDeleteBindingAccess(request, context, body);
      sendJson(response, await foundryConfig.createObjectTypesDeleteDraft(draftCreateRequestWithActor(body, actor)), 201);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/ontology-resources/delete/preflight") {
      const body = requireProjectScopedDraft(await readJsonBodyWithSchema(request, foundryConfigOntologyResourcesDeleteRequestBodySchema) as FoundryConfigOntologyResourcesDeleteRequest);
      await requireRouteOntologyProjectResourcesViewAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: body,
        area: "foundry config ontology resource delete preflight",
        resources: ontologyResourceDeleteTargets(body)
      });
      await requireObjectTypeDeleteBindingAccess(request, context, body);
      sendJson(response, await foundryConfig.previewOntologyResourcesDeleteDraft(body));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/drafts/ontology-resources/delete") {
      const body = requireProjectScopedDraft(await readJsonBodyWithSchema(request, foundryConfigOntologyResourcesDeleteRequestBodySchema) as FoundryConfigOntologyResourcesDeleteRequest);
      const actor = await requireFoundryConfigOntologyProjectResourcesAccess(
        request,
        context,
        body,
        "edit",
        ontologyResourceDeleteTargets(body)
      );
      await requireObjectTypeDeleteBindingAccess(request, context, body);
      sendJson(response, await foundryConfig.createOntologyResourcesDeleteDraft(draftCreateRequestWithActor(body, actor)), 201);
      return true;
    }

    const objectTypeDeleteRoute = matchRoutePath(url, "/api/foundry-config/drafts/object-types/:objectTypeId/delete");
    if (request.method === "POST" && objectTypeDeleteRoute) {
      const { objectTypeId } = objectTypeDeleteRoute;
      const body = await readJsonBodyWithSchema(request, foundryConfigDraftCreateRequestBodySchema) as FoundryConfigDraftCreateRequest;
      const scopedBody = requireProjectScopedDraft(body);
      const actor = await requireFoundryConfigOntologyProjectAccess(
        request,
        context,
        scopedBody,
        "edit",
        undefined,
        { resourceKind: "object_type", resourceId: objectTypeId }
      );
      sendJson(response, await foundryConfig.createObjectTypeDeleteDraft(objectTypeId, draftCreateRequestWithActor(scopedBody, actor)), 201);
      return true;
    }

    const objectTypeDeletePreflightRoute = matchRoutePath(url, "/api/foundry-config/drafts/object-types/:objectTypeId/delete/preflight");
    if (request.method === "POST" && objectTypeDeletePreflightRoute) {
      const { objectTypeId } = objectTypeDeletePreflightRoute;
      const input = await readJsonBodyWithSchema(request, foundryConfigDraftCreateRequestBodySchema) as FoundryConfigDraftCreateRequest;
      const body = requireProjectScopedDraft(input.projectId ? input : { ...scopedOptionsFromUrl(url), ...input });
      await requireRouteOntologyProjectResourcesViewAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope: body,
        area: "foundry config object type delete preflight",
        resources: [{ resourceKind: "object_type", resourceId: objectTypeId }]
      });
      sendJson(response, await foundryConfig.previewObjectTypeDeleteDraft(objectTypeId, body));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/foundry-config/ontology-overlays/export") {
      await requireFoundryConfigControlPlaneAccess(request, url, context);
      sendJson(response, await foundryConfig.exportOntologyOverlays());
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/ontology-overlays/projections/rebuild") {
      await requireFoundryConfigControlPlaneAccess(request, url, context);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, await foundryConfig.rebuildOntologyProjections());
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/ontology-overlays/preview") {
      await requireFoundryConfigControlPlaneAccess(request, url, context);
      const body = await readJsonBodyWithSchema(request, foundryConfigOntologyOverlayImportRequestBodySchema) as FoundryConfigOntologyOverlayImportRequest;
      sendJson(response, await foundryConfig.previewOntologyOverlayImport(body));
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/ontology-overlays/approve") {
      const actor = await requireFoundryConfigControlPlaneAccess(request, url, context);
      const body = await readJsonBodyWithSchema(request, foundryConfigOntologyOverlayImportRequestBodySchema) as FoundryConfigOntologyOverlayImportRequest;
      sendJson(response, await foundryConfig.approveOntologyOverlayImport(overlayImportRequestWithActor(body, actor)));
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/foundry-config/ontology-overlays/approvals") {
      await requireFoundryConfigControlPlaneAccess(request, url, context);
      const limit = readPositiveIntegerQueryParam(url, "limit", 20);
      const artifactDigest = parseOptionalText(url.searchParams.get("artifactDigest"));
      if (artifactDigest && !/^[0-9a-f]{64}$/i.test(artifactDigest)) {
        throw new FoundryConfigRouteError("artifactDigest must be a SHA-256 digest", 400);
      }
      const body: FoundryConfigOntologyOverlayApprovalsResponse = {
        approvals: await foundryConfig.listOntologyOverlayApprovals({
          limit,
          ...(artifactDigest ? { artifactDigest: artifactDigest.toLowerCase() } : {})
        })
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/foundry-config/ontology-overlays/import") {
      const body = await readJsonBodyWithSchema(request, foundryConfigOntologyOverlayImportRequestBodySchema) as FoundryConfigOntologyOverlayImportRequest;
      const actor = await requireFoundryConfigControlPlaneAccess(request, url, context);
      sendJson(response, await foundryConfig.importOntologyOverlays(overlayImportRequestWithActor(body, actor)));
      return true;
    }

    const draftRoute = matchRoutePath(url, "/api/foundry-config/drafts/:draftId");
    const validateDraftRoute = matchRoutePath(url, "/api/foundry-config/drafts/:draftId/validate");
    const reviewDraftRoute = matchRoutePath(url, "/api/foundry-config/drafts/:draftId/review");
    const publishDraftRoute = matchRoutePath(url, "/api/foundry-config/drafts/:draftId/publish");
    const rejectDraftRoute = matchRoutePath(url, "/api/foundry-config/drafts/:draftId/reject");
    if (draftRoute || validateDraftRoute || reviewDraftRoute || publishDraftRoute || rejectDraftRoute) {
      const draftId = draftRoute?.draftId
        ?? validateDraftRoute?.draftId
        ?? reviewDraftRoute?.draftId
        ?? publishDraftRoute?.draftId
        ?? rejectDraftRoute?.draftId
      ?? "";
      if (request.method === "GET" && draftRoute) {
        const scope = requireDraftRouteScope(url);
        const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
          auth: context.auth,
          projects: context.projects,
          scope,
          area: "foundry config"
        });
        const draft = await foundryConfig.getDraft(draftId, scope);
        if (!foundryConfigDraftVisible(draft, visibility.canView)) {
          throw new FoundryConfigRouteError("foundry config draft resource was not found", 404);
        }
        const body: FoundryConfigDraftResponse = { draft };
        sendJson(response, body);
        return true;
      }
      if (request.method === "POST" && validateDraftRoute) {
        const scope = requireDraftRouteScope(url);
        await requireFoundryConfigDraftWriteAccess(request, context, foundryConfig, draftId, scope);
        await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
        sendJson(response, await foundryConfig.validateDraft(draftId, scope));
        return true;
      }
      if (request.method === "POST" && reviewDraftRoute) {
        const body = await readJsonBodyWithSchema(request, foundryConfigTransitionRequestBodySchema) as FoundryConfigTransitionRequest;
        const scope = requireDraftRouteScope(url);
        const access = await requireFoundryConfigDraftWriteAccess(request, context, foundryConfig, draftId, scope, "edit");
        sendJson(response, await foundryConfig.requestReview(
          draftId,
          transitionRequestWithActor(body, access.actor),
          { ...scope, ...access.accessOptions }
        ));
        return true;
      }
      if (request.method === "POST" && publishDraftRoute) {
        const body = await readJsonBodyWithSchema(request, foundryConfigTransitionRequestBodySchema) as FoundryConfigTransitionRequest;
        const scope = requireDraftRouteScope(url);
        const access = await requireFoundryConfigDraftWriteAccess(request, context, foundryConfig, draftId, scope, "publish");
        const publishingDraft = await foundryConfig.getDraft(draftId, scope);
        if (isRecord(publishingDraft.payload.marketplaceProduct)) {
          requireMarketplaceOperation(
            access,
            MARKETPLACE_OPERATIONS.finalizeProduct,
            "editor",
            "marketplace product publication",
          );
        }
        sendJson(response, await foundryConfig.publishDraft(
          draftId,
          transitionRequestWithActor(body, access.actor),
          { ...scope, ...access.accessOptions }
        ));
        return true;
      }
      if (request.method === "POST" && rejectDraftRoute) {
        const body = await readJsonBodyWithSchema(request, foundryConfigTransitionRequestBodySchema) as FoundryConfigTransitionRequest;
        const scope = requireDraftRouteScope(url);
        const access = await requireFoundryConfigDraftWriteAccess(request, context, foundryConfig, draftId, scope, "review");
        sendJson(response, await foundryConfig.rejectDraft(
          draftId,
          transitionRequestWithActor(body, access.actor),
          { ...scope, ...access.accessOptions }
        ));
        return true;
      }
    }

    sendJson(response, { error: "foundry-config endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}
