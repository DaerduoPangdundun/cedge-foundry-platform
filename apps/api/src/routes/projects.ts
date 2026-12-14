import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import type {
  PlatformProjectCreateRequest,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectRecord,
  PlatformProjectOntologyResourceAccessResponse,
  PlatformProjectOntologyResourceAccessUpdateRequest,
  PlatformProjectOntologyResourceInventoryResponse,
  PlatformProjectOntologyResourceKind,
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalDirectoryQuery,
  PlatformProjectResourceArchiveRequest,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectUpdateRequest,
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import { listPlatformProjectActivity } from "../platform/projects/lifecycle/platform_project_activity.js";
import type {
  PlatformControlPanelService,
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import { actionRegistryForScopeWithOverlays } from "../actions/registry/service.js";
import { PlatformProjectFileQuotaError } from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { logProjectFileStorageQuotaDenied } from "../http/platform_http_observability.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PROJECT_CREATE,
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import {
  requireRoutePermission,
  requireRouteUser
} from "./route_auth.js";
import {
  normalizeProjectOntologyResourceAccess,
  projectPrincipalRole
} from "../platform/projects/model/platform_project_model.js";
import { projectOntologyAccessResponse } from "../platform/projects/access/platform_project_ontology_access.js";
import { projectResourcePublicDirectoryRecord } from "../platform/projects/resources/platform_project_resource_directory.js";
import { routeObjectSetAccessRequest } from "./access/route_object_set_principal.js";
import { handleProjectResourceFileRoutes, readProjectFileCreate } from "./projects/project_resource_file_routes.js";
import { handleProjectGeneratedJoinTableRoutes } from "./projects/project_generated_join_table_routes.js";
import { handleProjectResourceReleaseRoutes } from "./projects/project_resource_release_routes.js";
import {
  projectCreateRequestBodySchema,
  projectMapCopyRequestBodySchema,
  projectMemberDeleteRequestBodySchema,
  projectMemberUpdateRequestBodySchema,
  projectOntologyResourceAccessUpdateRequestBodySchema,
  projectResourceArchiveRequestBodySchema,
  projectResourceCreateRequestBodySchema,
  projectResourceUpdateRequestBodySchema,
  projectUpdateRequestBodySchema
} from "./projects/project_request_schemas.js";
import { handleProjectLogicRoutes } from "./projects/project_logic_routes.js";
import { requireRouteOntologyProjectAccess } from "./ontology/ontology_project_access.js";
import {
  contentDispositionFileName,
  projectAccessOptions,
  projectReadOptions,
  projectRouteActorContext,
  projectRouteFallbackBranchNames,
  routeError,
  textValue
} from "./projects/project_route_common.js";

interface ProjectRouteContext {
  projects: PlatformProjectService;
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  logic?: PlatformLogicService;
  controlPanel?: PlatformControlPanelService;
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  persistence?: PlatformPersistenceService;
  objectIndexNamespace?: string;
  auth?: PlatformAuthService;
}

function projectResourceDirectoryResponse(
  result: PlatformProjectResourceListResponse
): PlatformProjectResourceListResponse {
  return {
    ...result,
    items: result.items.map(projectResourcePublicDirectoryRecord)
  };
}

function emptyProjectPrincipalDirectory(): PlatformProjectPrincipalDirectoryResponse {
  return {
    ok: true,
    kind: "platform_project_principals",
    generatedAt: new Date().toISOString(),
    total: 0,
    items: [],
    page: { limit: 100, nextCursor: null }
  };
}

function localizedResourceLabel(value: unknown, fallback: string): string {
  if (typeof value === "string") return value.trim() || fallback;
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const candidate = value as { default?: unknown };
  return typeof candidate.default === "string" && candidate.default.trim()
    ? candidate.default.trim()
    : fallback;
}

type ProjectOntologyInventoryResource = PlatformProjectOntologyResourceInventoryResponse["resources"][number];

function ontologyResourceOwnedByProject(resource: unknown, projectId: string): boolean {
  if (!resource || typeof resource !== "object" || Array.isArray(resource)) return false;
  const candidate = resource as {
    projectId?: unknown;
    projectBinding?: { projectId?: unknown };
  };
  return textValue(candidate.projectId) === projectId
    || textValue(candidate.projectBinding?.projectId) === projectId;
}

async function projectOntologyResourceInventory(
  context: ProjectRouteContext,
  projectId: string,
  { organizationId, spaceId }: Pick<PlatformProjectAccessOptions, "organizationId" | "spaceId">
): Promise<ProjectOntologyInventoryResource[]> {
  if (!context.ontology) throw new HttpRouteError("ontology resource inventory is unavailable", 503);
  const registry = context.ontology.registry({ projectId, scope: "project" });
  const actionScope = { projectId, organizationId, spaceId, scope: "project" as const };
  const actions = context.actions
    ? context.foundryConfig
      ? (await actionRegistryForScopeWithOverlays({
          actions: context.actions,
          foundryConfig: context.foundryConfig
        }, actionScope)).registry.actionTypes
      : context.actions.registryForScope(actionScope).actionTypes
    : [];
  const resources: ProjectOntologyInventoryResource[] = [
    { resourceKind: "ontology", resourceId: "ontology", label: "Ontology" },
    ...registry.objectTypes.filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "object_type" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...actions.filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "action_type" as const, resourceId: resource.id, label: resource.title || resource.id })),
    ...registry.links.filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "link_type" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...registry.dataSources.filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "data_source" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...registry.sourceMappings.filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "source_mapping" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...registry.queryPatterns.filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "query_pattern" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...(registry.sharedProperties ?? []).filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "shared_property" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...(registry.groups ?? []).filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "group" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...(registry.interfaces ?? []).filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "interface" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...(registry.valueTypes ?? []).filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "value_type" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) })),
    ...(registry.ontologyCodeRepositories ?? []).filter((resource) => ontologyResourceOwnedByProject(resource, projectId)).map((resource) => ({ resourceKind: "ontology_code_repository" as const, resourceId: resource.id, label: localizedResourceLabel(resource.label, resource.id) }))
  ];
  return Array.from(
    new Map(resources.map((resource) => [`${resource.resourceKind}:${resource.resourceId}`, resource])).values()
  ).sort((left, right) => left.label.localeCompare(right.label) || left.resourceId.localeCompare(right.resourceId));
}

async function requireProjectOntologyResourceInventoryEntry(
  context: ProjectRouteContext,
  projectId: string,
  resourceKind: PlatformProjectOntologyResourceKind,
  resourceId: string,
  tenant: Pick<PlatformProjectAccessOptions, "organizationId" | "spaceId">
): Promise<void> {
  if (resourceKind === "action_type" && !context.actions) {
    throw new HttpRouteError("action type resource inventory is unavailable", 503);
  }
  const resource = (await projectOntologyResourceInventory(context, projectId, tenant)).find((candidate) =>
    candidate.resourceKind === resourceKind && candidate.resourceId === resourceId
  );
  if (!resource) throw new HttpRouteError("ontology resource was not found in the project", 404);
}

async function resolveProjectMemberPrincipal(
  auth: PlatformAuthService | undefined,
  actor: PlatformAuthUser | undefined,
  principalId: string
): Promise<{ principalId: string; displayName: string } | null> {
  if (!auth || !actor) return null;
  const principal = await auth.resolveProjectPrincipal(principalId, actor);
  if (principal.status !== "active") {
    const error = new Error("project principal is disabled") as Error & { status: number };
    error.status = 409;
    throw error;
  }
  return {
    principalId: principal.principalId,
    displayName: principal.displayName
  };
}

async function resolveOntologyResourceGrantPrincipals(
  auth: PlatformAuthService,
  actor: PlatformAuthUser,
  grants: Array<{ principalId: string; capabilities: string[] }>
): Promise<Array<{ principalId: string; capabilities: string[] }>> {
  const resolved: Array<{ principalId: string; capabilities: string[] }> = [];
  const batchSize = 16;
  for (let index = 0; index < grants.length; index += batchSize) {
    const batch = grants.slice(index, index + batchSize);
    const principals = await Promise.all(batch.map((grant) =>
      resolveProjectMemberPrincipal(auth, actor, grant.principalId)
    ));
    for (let offset = 0; offset < batch.length; offset += 1) {
      const principal = principals[offset];
      if (!principal) throw new HttpRouteError("authentication required", 401);
      resolved.push({
        principalId: principal.principalId,
        capabilities: batch[offset]!.capabilities
      });
    }
  }
  return resolved;
}

async function requireProjectPrincipalDirectoryAccess(
  request: IncomingMessage,
  url: URL,
  context: ProjectRouteContext
): Promise<PlatformAuthUser> {
  const projectId = textValue(url.searchParams.get("projectId"));
  if (!projectId) {
    return requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PROJECT_MANAGE,
      "project principal directory requires project scope or project manage permission"
    );
  }
  return (await requireProjectAccessAdministration(request, url, context, projectId)).actor;
}

async function requireProjectAccessAdministration(
  request: IncomingMessage,
  url: URL,
  context: ProjectRouteContext,
  projectId: string
): Promise<{
  actor: PlatformAuthUser;
  project: PlatformProjectRecord;
  accessOptions: PlatformProjectAccessOptions;
}> {
  const actorContext = await projectRouteActorContext(request, url, context.auth);
  const accessOptions = projectAccessOptions(actorContext);
  const project = (await context.projects.getProject(projectId, accessOptions)).project;
  if (!project) {
    throw routeError("project principal directory project not found", 404);
  }
  if (actorContext.unrestricted) return { actor: actorContext.user!, project, accessOptions };
  const role = projectPrincipalRole(project, {
    actor: actorContext.actor,
    groups: actorContext.actorGroups ?? []
  });
  if (role !== "owner") {
    throw routeError("project principal directory requires project owner permission", 403);
  }
  return { actor: actorContext.user!, project, accessOptions };
}

async function requireProjectOntologySecurityAdministration(
  request: IncomingMessage,
  context: ProjectRouteContext,
  projectId: string
): Promise<{
  actor: PlatformAuthUser;
  project: PlatformProjectRecord;
  accessOptions: PlatformProjectAccessOptions;
}> {
  const access = await requireRouteOntologyProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: { projectId },
    capability: "manageObjectSecurity",
    area: "ontology resource security administration"
  });
  return {
    actor: access.authUser,
    project: access.project!,
    accessOptions: access.accessOptions
  };
}

function ontologyResourceKind(value: string): PlatformProjectOntologyResourceKind {
  if (isPlatformProjectOntologyResourceKind(value)) return value;
  throw new HttpRouteError("ontology resource kind is invalid", 400);
}

function ontologyResourceAccessResponse(
  project: PlatformProjectRecord,
  resourceKind: PlatformProjectOntologyResourceKind,
  resourceId: string,
  policyRevision: number | null,
  policyUpdatedAt?: string
): PlatformProjectOntologyResourceAccessResponse {
  const policy = project.ontologyResourceAccess?.find((candidate) =>
    candidate.resourceKind === resourceKind && candidate.resourceId === resourceId
  ) ?? { resourceKind, resourceId, inheritance: "project" as const, grants: [] };
  return {
    ok: true,
    kind: "platform_project_ontology_resource_access",
    generatedAt: new Date().toISOString(),
    projectId: project.projectId,
    projectUpdatedAt: project.updatedAt,
    policyRevision,
    ...(policyUpdatedAt ? { policyUpdatedAt } : {}),
    policy
  };
}


export async function handleProjectRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ProjectRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/projects")) {
    return false;
  }

  try {
    if (url.pathname === "/api/projects" && request.method === "GET") {
      const actorOptions = await projectReadOptions(request, url, context.auth);
      const cursor = textValue(url.searchParams.get("cursor"));
      sendJson(response, await context.projects.listProjects({
        limit: readPositiveIntegerQueryParam(url, "limit", 100),
        status: url.searchParams.get("status"),
        ...(cursor ? { cursor } : {}),
        ...actorOptions
      }));
      return true;
    }

    if (url.pathname === "/api/projects" && request.method === "POST") {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PROJECT_CREATE,
        "project creation requires project create permission"
      );
      const body = await readJsonBodyWithSchema(request, projectCreateRequestBodySchema) as PlatformProjectCreateRequest;
      if (body.ontologyResourceAccess !== undefined) {
        throw new HttpRouteError("ontology resource access must use the dedicated access-policy endpoint", 400);
      }
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      sendJson(response, await context.projects.createProject({
        ...body,
        ...projectAccessOptions(actorContext)
      }), 201);
      return true;
    }

    const ontologyResourceInventoryRoute = matchRoutePath(
      url,
      "/api/projects/:projectId/ontology-resource-inventory"
    );
    if (ontologyResourceInventoryRoute && request.method === "GET") {
      const { accessOptions } = await requireProjectOntologySecurityAdministration(
        request,
        context,
        ontologyResourceInventoryRoute.projectId
      );
      const resources = await projectOntologyResourceInventory(context, ontologyResourceInventoryRoute.projectId, accessOptions);
      sendJson(response, {
        ok: true,
        kind: "platform_project_ontology_resource_inventory",
        generatedAt: new Date().toISOString(),
        projectId: ontologyResourceInventoryRoute.projectId,
        resources
      } satisfies PlatformProjectOntologyResourceInventoryResponse);
      return true;
    }

    if (url.pathname === "/api/projects/resource-types" && request.method === "GET") {
      await requireRouteUser(request, context.auth);
      sendJson(response, await context.projects.listResourceTypes());
      return true;
    }

    if (url.pathname === "/api/projects/principals" && request.method === "GET") {
      if (!context.auth) {
        sendJson(response, emptyProjectPrincipalDirectory());
        return true;
      }
      const actor = await requireProjectPrincipalDirectoryAccess(request, url, context);
      const principalType = textValue(url.searchParams.get("principalType"));
      const status = textValue(url.searchParams.get("status"));
      sendJson(response, await context.auth.listProjectPrincipals(actor, {
        limit: readPositiveIntegerQueryParam(url, "limit", 50),
        ...(textValue(url.searchParams.get("cursor")) ? { cursor: textValue(url.searchParams.get("cursor")) } : {}),
        ...(textValue(url.searchParams.get("search")) ? { search: textValue(url.searchParams.get("search")) } : {}),
        ...(principalType ? { principalType: principalType as PlatformProjectPrincipalDirectoryQuery["principalType"] } : {}),
        ...(status ? { status: status as PlatformProjectPrincipalDirectoryQuery["status"] } : {})
      }));
      return true;
    }

    const ontologyResourceAccessRoute = matchRoutePath(
      url,
      "/api/projects/:projectId/ontology-resources/:resourceKind/:resourceId/access-policy"
    );
    if (ontologyResourceAccessRoute && (request.method === "GET" || request.method === "PUT")) {
      const resourceKind = ontologyResourceKind(ontologyResourceAccessRoute.resourceKind);
      const administration = await requireProjectOntologySecurityAdministration(
        request,
        context,
        ontologyResourceAccessRoute.projectId
      );
      await requireProjectOntologyResourceInventoryEntry(
        context,
        ontologyResourceAccessRoute.projectId,
        resourceKind,
        ontologyResourceAccessRoute.resourceId,
        administration.accessOptions
      );
      if (request.method === "GET") {
        if (!context.projects.getOntologyResourceAccessPolicy) {
          throw new HttpRouteError("ontology resource access policy service is unavailable", 503);
        }
        const result = await context.projects.getOntologyResourceAccessPolicy(
          ontologyResourceAccessRoute.projectId,
          resourceKind,
          ontologyResourceAccessRoute.resourceId,
          administration.accessOptions
        );
        sendJson(response, ontologyResourceAccessResponse(
          result.project,
          resourceKind,
          ontologyResourceAccessRoute.resourceId,
          result.policyRevision,
          result.policyUpdatedAt
        ));
        return true;
      }
      if (!context.projects.updateOntologyResourceAccessPolicy) {
        throw new HttpRouteError("ontology resource access policy service is unavailable", 503);
      }
      const body = await readJsonBodyWithSchema(request, projectOntologyResourceAccessUpdateRequestBodySchema) as PlatformProjectOntologyResourceAccessUpdateRequest;
      const normalizedPolicy = normalizeProjectOntologyResourceAccess([{
        resourceKind,
        resourceId: ontologyResourceAccessRoute.resourceId,
        inheritance: body.inheritance,
        grants: body.grants ?? []
      }])[0]!;
      const canonicalGrants = await resolveOntologyResourceGrantPrincipals(
        context.auth!,
        administration.actor,
        normalizedPolicy.grants
      );
      const result = await context.projects.updateOntologyResourceAccessPolicy(
        ontologyResourceAccessRoute.projectId,
        resourceKind,
        ontologyResourceAccessRoute.resourceId,
        {
          inheritance: normalizedPolicy.inheritance,
          grants: canonicalGrants,
          expectedPolicyRevision: body.expectedPolicyRevision,
          expectedProjectUpdatedAt: body.expectedProjectUpdatedAt ?? administration.project.updatedAt,
          ...administration.accessOptions
        }
      );
      sendJson(response, ontologyResourceAccessResponse(
        result.project,
        resourceKind,
        ontologyResourceAccessRoute.resourceId,
        result.policyRevision,
        result.policyUpdatedAt
      ));
      return true;
    }

    const ontologyAccessRoute = matchRoutePath(url, "/api/projects/:projectId/ontology-access/:principalId");
    if (ontologyAccessRoute && request.method === "GET") {
      if (!context.auth) throw new HttpRouteError("authentication required", 401);
      const administration = await requireProjectOntologySecurityAdministration(
        request,
        context,
        ontologyAccessRoute.projectId
      );
      const principal = await context.auth.resolveProjectPrincipal(
        ontologyAccessRoute.principalId,
        administration.actor
      );
      if (principal.principalType !== "user") {
        throw new HttpRouteError("ontology access checks require a user principal", 400);
      }
      const resourceKindValue = textValue(url.searchParams.get("resourceKind"));
      const resourceId = textValue(url.searchParams.get("resourceId"));
      if (Boolean(resourceKindValue) !== Boolean(resourceId)) {
        throw new HttpRouteError("resourceKind and resourceId must be provided together", 400);
      }
      const accessProject = resourceKindValue && resourceId && context.projects.hydrateOntologyResourceAccess
        ? await context.projects.hydrateOntologyResourceAccess(
            administration.project,
            [{ resourceKind: ontologyResourceKind(resourceKindValue), resourceId }],
            administration.accessOptions
          )
        : administration.project;
      sendJson(response, projectOntologyAccessResponse(
        accessProject,
        principal,
        undefined,
        resourceKindValue && resourceId
          ? { resourceKind: ontologyResourceKind(resourceKindValue), resourceId }
          : undefined
      ));
      return true;
    }


    if (await handleProjectLogicRoutes(request, response, url, {
      projects: context.projects,
      auth: context.auth,
      ...(context.logic ? { logic: context.logic } : {})
    })) return true;

    const projectMembersRoute = matchRoutePath(url, "/api/projects/:projectId/members");
    if (projectMembersRoute && request.method === "GET") {
      sendJson(response, await context.projects.listProjectMembers(
        projectMembersRoute.projectId,
        await projectReadOptions(request, url, context.auth)
      ));
      return true;
    }

    const projectMemberRoute = matchRoutePath(url, "/api/projects/:projectId/members/:principalId");
    if (projectMemberRoute && request.method === "PUT") {
      const body = await readJsonBodyWithSchema(request, projectMemberUpdateRequestBodySchema) as PlatformProjectMemberUpdateRequest;
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      const principal = await resolveProjectMemberPrincipal(context.auth, actorContext.user, projectMemberRoute.principalId);
      sendJson(response, await context.projects.updateProjectMember(
        projectMemberRoute.projectId,
        principal?.principalId ?? projectMemberRoute.principalId,
        {
          ...body,
          ...(principal ? { displayName: principal.displayName } : {}),
          ...projectAccessOptions(actorContext)
        }
      ));
      return true;
    }

    if (projectMemberRoute && request.method === "DELETE") {
      const body = await readJsonBodyWithSchema(request, projectMemberDeleteRequestBodySchema) as PlatformProjectMemberDeleteRequest;
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      sendJson(response, await context.projects.removeProjectMember(
        projectMemberRoute.projectId,
        projectMemberRoute.principalId,
        {
          ...body,
          ...projectAccessOptions(actorContext)
        }
      ));
      return true;
    }

    const resourcesRoute = matchRoutePath(url, "/api/projects/:projectId/resources");
    if (resourcesRoute && request.method === "GET") {
      const limit = readPositiveIntegerQueryParam(url, "limit", 100);
      const status = url.searchParams.get("status");
      const cursor = textValue(url.searchParams.get("cursor"));
      const resourceType = textValue(url.searchParams.get("resourceType"));
      const query = textValue(url.searchParams.get("query"));
      const placement = textValue(url.searchParams.get("placement"));
      const referenceKind = textValue(url.searchParams.get("referenceKind"));
      const directoryView = url.searchParams.get("view") === "directory";
      const readOptions = await projectReadOptions(request, url, context.auth);
      if (resourceType || query) {
        if (!context.projects.searchResources) {
          throw Object.assign(
            new HttpRouteError("project resource projection search is required for resourceType filters", 503),
            { publicMessage: "project resource projection search is required for resourceType filters" }
          );
        }
        const result = await context.projects.searchResources({
          projectId: resourcesRoute.projectId,
          limit,
          resourceType,
          query,
          status,
          placement,
          referenceKind,
          ...(directoryView ? { readShape: "directory" as const } : {}),
          ...(cursor ? { cursor } : {}),
          ...readOptions
        });
        sendJson(response, directoryView ? projectResourceDirectoryResponse(result) : result);
        return true;
      }
      const result = await context.projects.listResources(resourcesRoute.projectId, {
        limit,
        status,
        placement,
        referenceKind,
        ...(cursor ? { cursor } : {}),
        ...(directoryView ? { readShape: "directory" as const } : {}),
        ...readOptions
      });
      sendJson(response, directoryView ? projectResourceDirectoryResponse(result) : result);
      return true;
    }

    if (await handleProjectResourceReleaseRoutes(request, response, url, context)) return true;

    if (resourcesRoute && request.method === "POST") {
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      const body = String(request.headers["content-type"] ?? "").toLowerCase().startsWith("multipart/form-data")
        ? await readProjectFileCreate(request)
        : await readJsonBodyWithSchema(request, projectResourceCreateRequestBodySchema) as PlatformProjectResourceCreateRequest;
      sendJson(response, await context.projects.createResource(
        resourcesRoute.projectId,
        {
          ...body,
          ...projectAccessOptions(actorContext)
        }
      ), 201);
      return true;
    }

    const mapCopyRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/map-copies");
    if (mapCopyRoute && request.method === "POST") {
      if (!context.projects.copyMapResource) {
        sendJson(response, { error: "Map copy is unavailable" }, 503);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, projectMapCopyRequestBodySchema);
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      sendJson(response, await context.projects.copyMapResource(mapCopyRoute.projectId, mapCopyRoute.resourceId, {
        ...body,
        ...projectAccessOptions(actorContext)
      }), 201);
      return true;
    }

    if (await handleProjectResourceFileRoutes(request, response, url, context)) return true;
    if (await handleProjectGeneratedJoinTableRoutes(request, response, url, context)) return true;

    const resourceRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId");
    if (resourceRoute && request.method === "GET") {
      if (!context.projects.getResource) {
        sendJson(response, { error: "project resource lookup service is unavailable" }, 503);
        return true;
      }
      sendJson(response, await context.projects.getResource(
        resourceRoute.projectId,
        resourceRoute.resourceId,
        await projectReadOptions(request, url, context.auth)
      ));
      return true;
    }

    if (resourceRoute && request.method === "PATCH") {
      const body = await readJsonBodyWithSchema(request, projectResourceUpdateRequestBodySchema) as PlatformProjectResourceUpdateRequest;
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      sendJson(response, await context.projects.updateResource(
        resourceRoute.projectId,
        resourceRoute.resourceId,
        {
          ...body,
          ...projectAccessOptions(actorContext)
        }
      ));
      return true;
    }

    if (resourceRoute && request.method === "DELETE") {
      if (!context.projects.deleteResource) {
        sendJson(response, { error: "project resource delete service is unavailable" }, 503);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, projectResourceArchiveRequestBodySchema) as PlatformProjectResourceArchiveRequest;
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      sendJson(response, await context.projects.deleteResource(
        resourceRoute.projectId,
        resourceRoute.resourceId,
        {
          ...body,
          ...projectAccessOptions(actorContext)
        }
      ));
      return true;
    }

    const projectActivityRoute = matchRoutePath(url, "/api/projects/:projectId/activity");
    if (projectActivityRoute && request.method === "GET") {
      const actorOptions = await projectReadOptions(request, url, context.auth);
      const projectResult = await context.projects.getProject(projectActivityRoute.projectId, actorOptions);
      if (!projectResult.project) throw routeError("project not found", 404);
      const cursor = textValue(url.searchParams.get("cursor"));
      sendJson(response, await listPlatformProjectActivity(
        context.persistence,
        projectActivityRoute.projectId,
        {
          organizationId: actorOptions.organizationId,
          spaceId: actorOptions.spaceId,
          namespace: context.objectIndexNamespace,
          limit: readPositiveIntegerQueryParam(url, "limit", 50),
          ...(cursor ? { cursor } : {})
        }
      ));
      return true;
    }

    const projectRoute = matchRoutePath(url, "/api/projects/:projectId");
    if (projectRoute && request.method === "PATCH") {
      if (!context.projects.updateProject) {
        sendJson(response, { error: "project update service is unavailable" }, 503);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, projectUpdateRequestBodySchema) as PlatformProjectUpdateRequest;
      if (body.ontologyResourceAccess !== undefined) {
        throw new HttpRouteError("ontology resource access must use the dedicated access-policy endpoint", 400);
      }
      const actorContext = await projectRouteActorContext(request, url, context.auth);
      sendJson(response, await context.projects.updateProject(projectRoute.projectId, {
        ...body,
        ...projectAccessOptions(actorContext)
      }));
      return true;
    }

    if (projectRoute && request.method === "GET") {
      const actorOptions = await projectReadOptions(request, url, context.auth);
      sendJson(response, await context.projects.getProject(projectRoute.projectId, actorOptions));
      return true;
    }

    sendJson(response, { error: "project endpoint not found" }, 404);
    return true;
  } catch (error) {
    if (error instanceof PlatformProjectFileQuotaError) {
      logProjectFileStorageQuotaDenied(error.details.limitBytes);
    }
    sendRouteError(response, error);
    return true;
  }
}
