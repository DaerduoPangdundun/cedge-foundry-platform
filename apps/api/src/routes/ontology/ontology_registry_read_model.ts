import {
  ontologyDefinitionScope,
  ontologyObjectTypeReference,
  ontologyScopedResourceKey,
  type OntologyDiscoverPreferences,
  type OntologyObjectTypeReference,
  type OntologyRegistryResponse
} from "#shared/ontology";
import { DATA_PIPELINE_RESOURCE_TYPE } from "#shared/pipeline";
import { HttpRouteError, routeErrorStatus } from "../../http/route_helpers.js";
import type {
  PlatformObjectSetAccessRequest,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectPrincipalOntologyResourceCapabilities } from "../../platform/projects/model/platform_project_model.js";
import type { PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  ontologyHealthResourceCoverage,
  type OntologyHealthResourceCoverage,
  type OntologyHealthVisibleResources
} from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import { ontologySourceDigest } from "../../ontology/sources/ontology_source_errors.js";
import type { HistoricalOntologyDefinitionSource } from "../../ontology/storage/platform_ontology_history.js";
import {
  scopeOntologyRegistryForGlobalDefinitions,
  scopeOntologyRegistryForProject,
  scopeOntologyValueTypeUsage,
  withOntologyRegistryKernel,
  withOntologyRegistryObjectIndexState
} from "../../ontology/registry/registry_route_model.js";
import {
  ontologyRegistryWithPipelineRuntimeMetadata,
  ontologyRegistryWithProviderRuntimeMetadata
} from "../../ontology/registry/ontology_runtime_metadata.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import { visibleOntologyEndpointResolver } from "../../ontology/registry/platform_ontology_endpoints.js";
import type {
  OntologyRouteContext,
  OntologyRouteKernelOptions,
  OntologyRouteRequestContext
} from "./ontology_route_context.js";
import { ontologyControlPlaneNamespace, readOntologyAuthoringRegistry } from "./ontology_route_context.js";
import { readOntologyVersionHistory } from "./ontology_version_history.js";
import { ontologyRegistryForBranch } from "./ontology_branch_registry.js";
import {
  ontologyScopeFromUrl,
  ontologyObjectScopeFromUrl,
  requiredOntologyWorkingStateScope,
  type OntologyRouteScope
} from "./ontology_route_scope.js";
import { loadOntologyPipelineRuntimeResources, type OntologyPipelineRuntimeResource } from "./ontology_pipeline_runtime_evidence.js";
import { ontologyRouteKernelOptions } from "./ontology_route_kernel.js";

export function ontologyRegistryForUrl(
  ontology: OntologyRegistryResponse,
  url: URL,
  kernelOptions: OntologyRouteKernelOptions = {},
  spaceId?: string
): OntologyRegistryResponse {
  const scope = ontologyScopeFromUrl(url);
  if (scope.projectId) {
    return scopeOntologyRegistryForProject(ontology, scope.projectId, { ...scope, spaceId }, kernelOptions);
  }
  if (url.searchParams.get("scope")?.trim() === "all") {
    return withOntologyRegistryKernel(ontology, kernelOptions);
  }
  const global = scopeOntologyRegistryForGlobalDefinitions(ontology, kernelOptions, spaceId);
  return { ...global, valueTypes: global.valueTypes?.map((resource) => valueTypeForProject(resource, undefined)) };
}

function valueTypeForProject(resource: NonNullable<OntologyRegistryResponse["valueTypes"]>[number], projectId?: string) {
  const owner = resource.projectId ?? resource.projectBinding?.projectId;
  if (!resource.spaceId || !owner || owner === projectId) return resource;
  const { projectId: _owner, projectBinding: _binding, resourceId: _resourceId,
    resourceName: _resourceName, resourceType: _resourceType, ...spaceType } = resource;
  return { ...spaceType, editableInProject: false };
}

function ontologyRegistryForTenant(
  ontologyService: PlatformOntologyService,
  url: URL,
  tenant: ResolvedPlatformTenantScope,
  authoring = false,
  fresh = false
) {
  const { projectId } = ontologyScopeFromUrl(url);
  if (authoring) return readOntologyAuthoringRegistry(ontologyService, tenant, projectId);
  const scope = { ...tenant, ...(projectId ? { projectId, scope: "project" as const } : {}) };
  return ontologyService.readRegistry?.(scope, { fresh }) ?? ontologyService.registry(scope);
}

export function ontologyRegistryForLinkChange(
  ontology: OntologyRegistryResponse,
  projectId: string,
  kernelOptions: OntologyRouteKernelOptions
): OntologyRegistryResponse {
  // A Link Type can connect object types owned by different resources in the
  // same project. Resource-scoping this registry to the Link Type's own save
  // location removes valid cross-resource endpoints and its baseline.
  return scopeOntologyRegistryForProject(ontology, projectId, {}, kernelOptions);
}

export async function ontologyRegistryForRead(
  context: OntologyRouteContext,
  ontologyService: PlatformOntologyService,
  url: URL,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope,
  kernelOptions: OntologyRouteKernelOptions,
  options?: { authoring?: boolean }
): Promise<OntologyRegistryResponse> {
  return (await ontologyRegistryReadFrame(context, ontologyService, url, user, tenant, kernelOptions, options)).registry;
}

export async function readOntologyProjectRegistryFrame(requestContext: OntologyRouteRequestContext) {
  const { context, url, user, tenant } = requestContext;
  return ontologyRegistryReadFrame(context, context.ontology, url, user, tenant,
    await ontologyRouteKernelOptions(context, tenant), { includeWholeProjectRegistry: true });
}

export async function readOntologyProjectHealthFrame(requestContext: OntologyRouteRequestContext) {
  const frame = await readOntologyProjectRegistryFrame(requestContext);
  const coverage = ontologyHealthResourceCoverage(frame.registry, frame.projectRegistry);
  return { ...frame, visibleResources: await ontologyHealthVisibleResources(requestContext, coverage) };
}

async function ontologyRegistryReadFrame(
  context: OntologyRouteContext,
  ontologyService: PlatformOntologyService,
  url: URL,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope,
  kernelOptions: OntologyRouteKernelOptions,
  { authoring = false, includeWholeProjectRegistry = false }: { authoring?: boolean; includeWholeProjectRegistry?: boolean } = {}
): Promise<{ registry: OntologyRegistryResponse; projectRegistry: OntologyRegistryResponse }> {
  const countAccess = authoring ? undefined : ontologyCountAccess(context.objectReadAccess, url);
  const activeVersion = countAccess && context.objects?.readOntologyIndexCounts
    ? await context.persistence?.ontologyDefinitions?.getActiveVersion?.(ontologyControlPlaneNamespace(context), tenant)
    : undefined;
  // A policy refresh that started before the active-version read could contain the previous rules.
  const published = await ontologyRegistryForTenant(ontologyService, url, tenant, authoring, Boolean(activeVersion));
  const withBranch = await ontologyRegistryForBranch(published, context, url, tenant, kernelOptions);
  const scopedRegistry = ontologyRegistryForUrl(withBranch, url, kernelOptions, tenant.spaceId);
  const visible = await ontologyRegistryWithProjectAccess(
    scopedRegistry,
    url,
    user,
    context.persistence,
    tenant,
    context.projects
  );
  if (authoring) return { registry: visible, projectRegistry: scopedRegistry };
  const publishedScope = withBranch === published ? visible : ontologyRegistryForUrl(published, url, kernelOptions, tenant.spaceId);
  const indexed = await ontologyRegistryWithObjectIndexState(visible, publishedScope, context, countAccess, activeVersion?.versionId);
  const registry = await ontologyRegistryWithRuntimeMetadata(indexed, url, context, user, tenant);
  if (includeWholeProjectRegistry && (url.searchParams.has("resourceId") || url.searchParams.has("resourceType"))) {
    const projectUrl = new URL(url);
    projectUrl.searchParams.delete("resourceId");
    projectUrl.searchParams.delete("resourceType");
    return { registry, projectRegistry: ontologyRegistryForUrl(withBranch, projectUrl, kernelOptions, tenant.spaceId) };
  }
  return { registry, projectRegistry: scopedRegistry };
}

async function ontologyRegistryWithRuntimeMetadata(
  ontology: OntologyRegistryResponse,
  url: URL,
  context: OntologyRouteContext,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope
): Promise<OntologyRegistryResponse> {
  if (!context.objects?.providers) return ontology;
  const scope = ontologyScopeFromUrl(url);
  const providerScope = {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    scope: scope.projectId
      ? "project" as const
      : url.searchParams.get("scope")?.trim() === "all"
        ? "all" as const
        : "global" as const
  };
  const access: PlatformObjectSetAccessRequest = {
    ...tenant,
    ...providerScope,
    mode: "read",
    principal: {
      id: user.userId,
      displayName: user.displayName,
      roles: user.roles,
      groups: user.groups,
      permissions: user.permissions,
      source: "verified_session"
    }
  };
  try {
    const providers = await context.objects.providers(providerScope, access);
    try {
      const pipelineEvidence = await ontologyPipelineRuntimeEvidence(
        ontology,
        providers.providers,
        url,
        context,
        user,
        tenant
      );
      const publishedProviders = providers.providers.filter(provider => {
        const workspace = pipelineEvidence.get(provider.objectTypeId);
        if (!workspace) return true;
        const dataset = parseOntologyProjectDatasetDataSourceId(provider.dataSourceId);
        // The workspace's own deployment evidence determines whether it can serve records.
        return dataset?.projectId !== workspace.projectId || dataset.resourceId !== workspace.resourceId;
      });
      const providerEnriched = ontologyRegistryWithProviderRuntimeMetadata(ontology, { ...providers, providers: publishedProviders });
      return ontologyRegistryWithPipelineRuntimeMetadata(providerEnriched, pipelineEvidence);
    } catch {
      // Pipeline resources are an optional second source of runtime evidence.
      // Preserve provider-backed storage/schema status when that lookup is
      // unavailable instead of erasing already verified runtime facts.
      return ontologyRegistryWithProviderRuntimeMetadata(ontology, providers);
    }
  } catch {
    // Runtime evidence is an enrichment only. If its provider registry is
    // unavailable, keep the definition response available and fail closed by
    // leaving runtime statuses unknown.
    return ontology;
  }
}

async function ontologyPipelineRuntimeEvidence(
  ontology: OntologyRegistryResponse,
  providers: Array<{ objectTypeId: string; dataSourceId: string }>,
  url: URL,
  context: OntologyRouteContext,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope
): Promise<ReadonlyMap<string, OntologyPipelineRuntimeResource>> {
  const scope = ontologyScopeFromUrl(url);
  if (!scope.projectId || !context.projects?.getResource) return new Map();
  const resourceBindings = new Map<string, { projectId: string; resourceId: string }>();
  for (const objectType of ontology.objectTypes) {
    const binding = ontologyDefinitionScope(objectType);
    if (binding.resourceType !== DATA_PIPELINE_RESOURCE_TYPE || !binding.resourceId || binding.projectId !== scope.projectId) continue;
    if (scope.resourceId && binding.resourceId !== scope.resourceId) continue;
    resourceBindings.set(`${binding.projectId}\u0000${binding.resourceId}`, { projectId: binding.projectId, resourceId: binding.resourceId });
  }
  for (const provider of providers) {
    const binding = parseOntologyProjectDatasetDataSourceId(provider.dataSourceId);
    if (!binding || binding.projectId !== scope.projectId) continue;
    if (scope.resourceId && binding.resourceId !== scope.resourceId) continue;
    resourceBindings.set(`${binding.projectId}\u0000${binding.resourceId}`, {
      projectId: binding.projectId,
      resourceId: binding.resourceId
    });
  }
  if (!resourceBindings.size) return new Map();

  const access: PlatformProjectAccessOptions = {
    ...tenant,
    actor: user.userId,
    actorGroups: user.groups
  };
  const pipelineResources = await loadOntologyPipelineRuntimeResources(
    Array.from(resourceBindings.values()),
    { getResource: context.projects.getResource },
    access
  );
  if (!pipelineResources.length) return new Map();

  const evidence = new Map<string, OntologyPipelineRuntimeResource>();
  for (const objectType of ontology.objectTypes) {
    const owner = ontologyDefinitionScope(objectType);
    const candidates = pipelineResources.filter(resource => {
      if (owner.resourceType === DATA_PIPELINE_RESOURCE_TYPE && owner.resourceId && owner.resourceId !== resource.resourceId) return false;
      return resource.workspace.localOutputs.some(output => output.ontologyOutput?.objectTypeId === objectType.id
        || (objectType.sourceBlueprint?.kind === "pipeline_output" && typeof objectType.sourceBlueprint.outputName === "string"
          && objectType.sourceBlueprint.outputName.trim() === output.targetName.trim()));
    });
    const selected = candidates.sort((left, right) => right.observedAt.localeCompare(left.observedAt))[0];
    if (selected) evidence.set(objectType.id, selected);
  }
  return evidence;
}

export async function ontologyRegistryForAuxiliaryRead(
  context: OntologyRouteContext,
  ontologyService: PlatformOntologyService,
  url: URL,
  user: PlatformAuthUser,
  tenant: ResolvedPlatformTenantScope,
  kernelOptions: OntologyRouteKernelOptions = {}
): Promise<OntologyRegistryResponse> {
  const withBranch = await ontologyRegistryForBranch(
    await ontologyRegistryForTenant(ontologyService, url, tenant), context, url, tenant, kernelOptions
  );
  const scopedRegistry = ontologyRegistryForUrl(withBranch, url, kernelOptions, tenant.spaceId);
  return ontologyRegistryWithProjectAccess(
    scopedRegistry,
    url,
    user,
    context.persistence,
    tenant,
    context.projects
  );
}

/**
 * Action and Logic health records live outside the Ontology registry. Resolve
 * their IDs from the same project/resource scope and the verified principal so
 * project health can show authorized records without falling back to a
 * tenant-wide allowlist. Version IDs are resolved through the same visible
 * history to prevent a tenant-wide active pointer from leaking through an
 * observation. An unavailable auxiliary registry intentionally produces an
 * empty set (fail closed).
 */
async function ontologyHealthVisibleResources(
  requestContext: OntologyRouteRequestContext,
  projectCoverage: OntologyHealthResourceCoverage | undefined
): Promise<OntologyHealthVisibleResources> {
  const { context, url, user, tenant } = requestContext;
  const scope = ontologyScopeFromUrl(url);
  if (!scope.projectId) return {};

  const actionTypeIds = new Set<string>();
  const functionIds = new Set<string>();
  const principal: NonNullable<PlatformObjectSetAccessRequest["principal"]> = {
    id: user.userId,
    displayName: user.displayName,
    roles: user.roles,
    groups: user.groups,
    permissions: user.permissions,
    source: "verified_session"
  };
  const actionScope = {
    projectId: scope.projectId,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    scope: "project" as const
  };
  const actionAccess: PlatformObjectSetAccessRequest = {
    ...tenant,
    ...actionScope,
    mode: "read",
    principal
  };

  if (context.actions) {
    try {
      const scopedActions = context.actions.registryForScope(actionScope, actionAccess);
      const visibleActions = scopedActions;
      for (const action of visibleActions.actionTypes) actionTypeIds.add(action.id);
    } catch {
      // Auxiliary registry failures must not widen project health visibility.
    }
  }

  if (context.logic) {
    try {
      const logicRegistry = await context.logic.registry({
        ...tenant,
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
      });
      for (const definition of logicRegistry.functions) {
        if (ontologyLogicFunctionVisibleInScope(definition, scope)) functionIds.add(definition.id);
      }
    } catch {
      // Keep the function allowlist empty when Logic is unavailable.
    }
  }

  const visibleResources: OntologyHealthVisibleResources = {
    actionTypeIds, functionIds, definitionResourceFiltered: Boolean(scope.resourceId || scope.resourceType), projectCoverage
  };
  if (context.persistence?.ontologyDefinitions?.listVersions) {
    try {
      const versions = await readOntologyVersionHistory(requestContext, 100);
      visibleResources.ontologyVersionIds = new Set(versions.versions.map((version) => version.versionId));
      visibleResources.activeVersion = versions.activeVersion;
    } catch {
      // Version history is optional for health reads; leave version IDs redacted.
    }
  }
  return visibleResources;
}

function ontologyLogicFunctionVisibleInScope(
  definition: { projectBinding?: { projectId?: string; resourceId?: string; resourceType?: string } },
  scope: OntologyRouteScope
): boolean {
  const binding = definition.projectBinding;
  if (!binding?.projectId) return true;
  return binding.projectId === scope.projectId
    && (!scope.resourceId || binding.resourceId === scope.resourceId)
    && (!scope.resourceType || binding.resourceType === scope.resourceType);
}

export function requireVisibleOntologyObjectTypes(
  registry: OntologyRegistryResponse,
  objectTypeIds: unknown
): void {
  if (!Array.isArray(objectTypeIds)) {
    throw new HttpRouteError("objectTypeIds must be an array", 400);
  }
  const visibleIds = new Set(registry.objectTypes.map((objectType) => objectType.id));
  const requestedIds: string[] = [];
  for (const value of objectTypeIds) {
    if (typeof value !== "string" || !value.trim()) {
      throw new HttpRouteError("objectTypeIds must contain non-empty strings", 400);
    }
    const objectTypeId = value.trim();
    if (!requestedIds.includes(objectTypeId)) requestedIds.push(objectTypeId);
  }
  const hiddenIds = requestedIds.filter((objectTypeId) => !visibleIds.has(objectTypeId));
  if (hiddenIds.length) {
    throw new HttpRouteError("ontology object type is not visible", 404);
  }
}

export function ontologyDiscoverPreferencesForVisibleRegistry(
  preferences: OntologyDiscoverPreferences,
  registry: OntologyRegistryResponse
): OntologyDiscoverPreferences {
  const visible = visibleOntologyDiscoverObjectTypes(registry);
  const visibleObjectTypeIds = new Set(visible.map(objectType => objectType.id));
  const visibleGroupIds = registry.groups
    ? new Set(registry.groups.map((group) => group.id))
    : undefined;
  return {
    ...preferences,
    favoriteObjectTypeIds: preferences.favoriteObjectTypeIds.filter((objectTypeId) => visibleObjectTypeIds.has(objectTypeId)),
    favoriteObjectTypes: visibleDiscoverReferences(preferences.favoriteObjectTypes, preferences.favoriteObjectTypeIds, visible),
    recentObjectTypeIds: preferences.recentObjectTypeIds.filter((objectTypeId) => visibleObjectTypeIds.has(objectTypeId)),
    recentObjectTypes: visibleDiscoverReferences(preferences.recentObjectTypes, preferences.recentObjectTypeIds, visible).slice(0, 20),
    ...(visibleGroupIds
      ? { favoriteGroupIds: preferences.favoriteGroupIds.filter((groupId) => visibleGroupIds.has(groupId)) }
      : {})
  };
}

export function visibleOntologyDiscoverObjectTypes(registry: OntologyRegistryResponse): OntologyObjectTypeReference[] {
  const refs = registry.objectTypes.map(ontologyObjectTypeReference);
  return [...new Map(refs.map(ref => [ontologyScopedResourceKey(ref), ref])).values()];
}

export function requireVisibleOntologyDiscoverObjectTypes(visible: readonly OntologyObjectTypeReference[], refs: readonly OntologyObjectTypeReference[]): void {
  const visibleKeys = new Set(visible.map(ontologyScopedResourceKey));
  if (refs.some(ref => !visibleKeys.has(ontologyScopedResourceKey(ref)))) {
    throw new HttpRouteError("ontology object type is not visible", 404);
  }
}

function visibleDiscoverReferences(
  exact: OntologyObjectTypeReference[] | undefined,
  legacyIds: string[],
  visible: OntologyObjectTypeReference[]
): OntologyObjectTypeReference[] {
  const visibleKeys = new Set(visible.map(ontologyScopedResourceKey));
  const exactIds = new Set(exact?.map(ref => ref.id));
  const legacyMatches = new Map<string, OntologyObjectTypeReference | null>();
  for (const ref of visible) legacyMatches.set(ref.id, legacyMatches.has(ref.id) ? null : ref);
  return [
    ...(exact ?? []).filter(ref => visibleKeys.has(ontologyScopedResourceKey(ref))),
    ...legacyIds.flatMap(id => {
      const resolved = !exactIds.has(id) && legacyMatches.get(id);
      return resolved ? [resolved] : [];
    })
  ];
}

export function historicalOntologySourceIsVisible(
  source: HistoricalOntologyDefinitionSource,
  registry: OntologyRegistryResponse,
  projectId: string
): boolean {
  if (source.projectId && source.projectId !== projectId) return false;
  switch (source.definitionType) {
    case "object_type":
      return registry.objectTypes.some((resource) => resource.id === source.definitionId);
    case "link":
      return registry.links.some((resource) => resource.id === source.definitionId);
    case "data_source":
      return registry.dataSources.some((resource) => resource.id === source.definitionId);
    case "source_mapping":
      return (registry.sourceMappings ?? []).some((resource) => resource.id === source.definitionId);
    case "query_pattern":
      return registry.queryPatterns.some((resource) => resource.id === source.definitionId);
    case "shared_property":
      return (registry.sharedProperties ?? []).some((resource) => resource.id === source.definitionId);
    case "group":
      return (registry.groups ?? []).some((resource) => resource.id === source.definitionId);
    case "interface":
      return (registry.interfaces ?? []).some((resource) => resource.id === source.definitionId);
    case "value_type":
      return (registry.valueTypes ?? []).some((resource) => resource.id === source.definitionId);
    case "ontology_code_repository":
      return (registry.ontologyCodeRepositories ?? []).some((resource) => resource.id === source.definitionId);
    default:
      return false;
  }
}

async function ontologyRegistryWithObjectIndexState(
  ontology: OntologyRegistryResponse,
  published: OntologyRegistryResponse,
  context: OntologyRouteContext,
  access: PlatformObjectSetAccessRequest | undefined,
  expectedActiveOntologyVersionId: string | undefined,
): Promise<OntologyRegistryResponse> {
  if (!context.objects?.readOntologyIndexCounts || !access || !expectedActiveOntologyVersionId) {
    return withOntologyRegistryObjectIndexState(ontology, { status: "unavailable" });
  }
  const publishedContracts = published === ontology ? undefined : new Set(published.objectTypes.map(ontologySourceDigest));
  const changedIds = new Set(publishedContracts ? ontology.objectTypes
    .filter(type => !publishedContracts.has(ontologySourceDigest(type))).map(type => type.id) : []);
  const objectTypeIds = [...new Set(ontology.objectTypes.map(type => type.id))].filter(id => !changedIds.has(id));
  try {
    const result = await context.objects.readOntologyIndexCounts({ objectTypeIds, expectedActiveOntologyVersionId }, access);
    return withOntologyRegistryObjectIndexState(ontology, result.state, result.objectTypes);
  } catch (error) {
    if (![403, 404, 409, 413, 422, 503].includes(routeErrorStatus(error))) throw error;
    return withOntologyRegistryObjectIndexState(ontology, { status: "unavailable" });
  }
}

function ontologyCountAccess(access: PlatformObjectSetAccessRequest | undefined, url: URL): PlatformObjectSetAccessRequest | undefined {
  if (!access) return undefined;
  const scope = ontologyObjectScopeFromUrl(url);
  return scope.scope === access.scope && scope.projectId === access.projectId
    && scope.resourceId === access.resourceId && scope.resourceType === access.resourceType ? access : undefined;
}

export async function ontologyRegistryWithProjectAccess(
  ontology: OntologyRegistryResponse,
  url: URL,
  user: PlatformAuthUser,
  persistence: PlatformPersistenceService | undefined,
  tenant: ResolvedPlatformTenantScope,
  projects?: PlatformProjectService
): Promise<OntologyRegistryResponse> {
  const projectId = url.searchParams.get("projectId")?.trim();
  if (!projectId) return ontology;
  if (!projects) throw new HttpRouteError("ontology project service is unavailable", 503);
  let project: Awaited<ReturnType<PlatformProjectService["getProject"]>>["project"];
  try {
    const access = {
      ...tenant,
      actor: user.userId,
      ...(user.groups.length ? { actorGroups: user.groups } : {})
    };
    const response = await projects.getProject(projectId, access);
    project = response.project;
    if (!project) throw new HttpRouteError("ontology project access is forbidden", 403);
    if (projects.hydrateOntologyResourceAccess) {
      const resources = [
        ["object_type", ontology.objectTypes], ["link_type", ontology.links],
        ["data_source", ontology.dataSources], ["source_mapping", ontology.sourceMappings],
        ["query_pattern", ontology.queryPatterns], ["shared_property", ontology.sharedProperties],
        ["group", ontology.groups], ["interface", ontology.interfaces],
        ["value_type", ontology.valueTypes], ["ontology_code_repository", ontology.ontologyCodeRepositories]
      ] as const;
      project = await projects.hydrateOntologyResourceAccess(project, resources.flatMap(([resourceKind, definitions]) =>
        (definitions ?? []).map(({ id: resourceId }) => ({ resourceKind, resourceId }))), access);
    }
  } catch (error) {
    if (error instanceof HttpRouteError) throw error;
    throw new HttpRouteError("ontology project access is forbidden", 403);
  }
  const principal = { actor: user.userId, groups: user.groups };
  const canView = (
    resourceKind: Parameters<typeof projectPrincipalOntologyResourceCapabilities>[2]["resourceKind"],
    resourceId: string
  ) => projectPrincipalOntologyResourceCapabilities(project!, principal, {
    resourceKind,
    resourceId
  }).has("view");
  const objectTypes = ontology.objectTypes.filter((objectType) => canView("object_type", objectType.id));
  const visibleObjectTypeIds = new Set(objectTypes.map((objectType) => objectType.id));
  const resolveEndpoint = visibleOntologyEndpointResolver(ontology.objectTypes, objectTypes);
  const links = ontology.links.filter((link) =>
    canView("link_type", link.id)
    && resolveEndpoint(link, link.from)
    && resolveEndpoint(link, link.to)
  );
  const visibleLinkIds = new Set(links.map((link) => link.id));
  const queryPatterns = ontology.queryPatterns.filter((pattern) =>
    canView("query_pattern", pattern.id)
    && pattern.startTypes.every((endpoint) => resolveEndpoint(pattern, endpoint))
    && pattern.traverses.every((linkId) => visibleLinkIds.has(linkId))
  );
  const sourceMappings = (ontology.sourceMappings ?? []).filter((mapping) =>
    canView("source_mapping", mapping.id)
    && (!mapping.targetObjectTypeId || visibleObjectTypeIds.has(mapping.targetObjectTypeId))
  );
  const visibleDataSourceIds = new Set([
    ...objectTypes.flatMap((objectType) => objectType.dataSources),
    ...links.flatMap((link) => link.dataSources),
    ...sourceMappings.map((mapping) => mapping.dataSourceId)
  ]);
  const dataSources = ontology.dataSources.filter((source) =>
    visibleDataSourceIds.has(source.id) && canView("data_source", source.id)
  );
  const scope = ontologyScopeFromUrl(url);
  const visibleScopedRegistry = scope.projectId
    ? scopeOntologyRegistryForProject({
        ...ontology,
        objectTypes,
        links,
        dataSources,
        sourceMappings,
        queryPatterns
      }, projectId, { spaceId: tenant.spaceId })
    : {
        ...ontology,
        objectTypes,
        links,
        dataSources,
        sourceMappings,
        queryPatterns
      };
  const visibleAuxiliaryResources = ontologyAuxiliaryResourcesForVisibleObjectTypes(
    visibleScopedRegistry,
    visibleObjectTypeIds,
    canView,
    tenant.spaceId,
    projectId
  );
  return {
    ...visibleScopedRegistry,
    ...visibleAuxiliaryResources,
    summary: {
      ...visibleScopedRegistry.summary,
      nodeTypes: visibleScopedRegistry.objectTypes.length,
      linkTypes: visibleScopedRegistry.links.length,
      dataSources: visibleScopedRegistry.dataSources.length,
      queryPatterns: visibleScopedRegistry.queryPatterns.length,
      ...(visibleScopedRegistry.sharedProperties ? { sharedProperties: visibleScopedRegistry.sharedProperties.length } : {}),
      ...(visibleScopedRegistry.groups ? { groups: visibleScopedRegistry.groups.length } : {}),
      ...(visibleScopedRegistry.interfaces ? { interfaces: visibleScopedRegistry.interfaces.length } : {}),
      ...(visibleScopedRegistry.valueTypes ? { valueTypes: visibleScopedRegistry.valueTypes.length } : {}),
      ...(visibleScopedRegistry.ontologyCodeRepositories ? { ontologyCodeRepositories: visibleScopedRegistry.ontologyCodeRepositories.length } : {})
    }
  };
}

function ontologyAuxiliaryResourcesForVisibleObjectTypes(
  ontology: OntologyRegistryResponse,
  visibleObjectTypeIds: Set<string>,
  canView: (
    resourceKind: Parameters<typeof projectPrincipalOntologyResourceCapabilities>[2]["resourceKind"],
    resourceId: string
  ) => boolean,
  spaceId: string,
  projectId: string
): Pick<OntologyRegistryResponse, "sharedProperties" | "groups" | "interfaces" | "valueTypes" | "ontologyCodeRepositories"> {
  const sharedProperties = ontology.sharedProperties?.flatMap((resource) => {
    if (!canView("shared_property", resource.id)) return [];
    const objectTypeIds = resource.objectTypeIds.filter((objectTypeId) => visibleObjectTypeIds.has(objectTypeId));
    if (resource.objectTypeIds.length && !objectTypeIds.length) return [];
    const propertyIds = resource.propertyIds.filter((propertyId) => visibleObjectTypeIds.has(propertyId.split(".")[0] ?? ""));
    return [{
      ...resource,
      objectTypeIds: objectTypeIds.length ? objectTypeIds : resource.objectTypeIds,
      propertyIds: propertyIds.length ? propertyIds : resource.propertyIds
    }];
  });
  const groups = ontology.groups?.flatMap((resource) => {
    if (!canView("group", resource.id)) return [];
    const objectTypeIds = resource.objectTypeIds.filter((objectTypeId) => visibleObjectTypeIds.has(objectTypeId));
    if (resource.objectTypeIds.length && !objectTypeIds.length) return [];
    return [{ ...resource, objectTypeIds: objectTypeIds.length ? objectTypeIds : resource.objectTypeIds }];
  });
  const interfaces = ontology.interfaces?.flatMap((resource) => {
    if (!canView("interface", resource.id)) return [];
    const implementedBy = resource.implementedBy.filter((objectTypeId) => visibleObjectTypeIds.has(objectTypeId));
    if (resource.implementedBy.length && !implementedBy.length) return [];
    return [{ ...resource, implementedBy: implementedBy.length ? implementedBy : resource.implementedBy }];
  });
  const valueTypes = ontology.valueTypes?.flatMap((resource) => {
    if (!canView("value_type", resource.id)) return [];
    return scopeOntologyValueTypeUsage(resource, visibleObjectTypeIds, spaceId).map((type) => valueTypeForProject(type, projectId));
  });
  const ontologyCodeRepositories = ontology.ontologyCodeRepositories?.filter((resource) =>
    canView("ontology_code_repository", resource.id)
  );
  return {
    ...(sharedProperties ? { sharedProperties } : {}),
    ...(groups ? { groups } : {}),
    ...(interfaces ? { interfaces } : {}),
    ...(valueTypes ? { valueTypes } : {}),
    ...(ontologyCodeRepositories ? { ontologyCodeRepositories } : {})
  };
}
