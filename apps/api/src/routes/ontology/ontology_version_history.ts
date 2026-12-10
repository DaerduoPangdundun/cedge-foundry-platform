import { createHash } from "node:crypto";
import type { OntologyVersion, OntologyVersionResource, OntologyVersionsResponse } from "#shared/ontology";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { ontologyVersionsResponse } from "../../ontology/lifecycle/ontology_lifecycle_model.js";
import {
  ontologyVersionBranchId,
  ontologyVersionProjectId,
  ontologyVersionResourceIdentity,
  ontologyVersionResourceChanges,
  type OntologyVersionResourceChange
} from "../../ontology/lifecycle/ontology_version_resources.js";
import type {
  PlatformOntologyDefinitionPersistence,
  PlatformOntologyVersionReadScope,
  PlatformOntologyVersionRecord
} from "../../ontology/storage/platform_ontology_definition_persistence.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../platform/identity/platform_auth.js";
import { projectPrincipalOntologyResourceCapabilities } from "../../platform/projects/model/platform_project_model.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import { requireRoutePermission } from "../route_auth.js";
import type { OntologyProjectResourceTarget } from "./ontology_project_access.js";
import type { OntologyRouteRequestContext } from "./ontology_route_context.js";
import { ontologyScopeFromUrl } from "./ontology_route_scope.js";

type ResourceFilter = NonNullable<PlatformOntologyVersionReadScope["resource"]>;
type VersionReader = NonNullable<PlatformOntologyDefinitionPersistence["listVersions"]>;
type VersionHistoryOptions = {
  cursor?: string;
  query?: string;
  resource?: ResourceFilter;
};

const PROJECT_HISTORY_MAX_PAGE_SIZE = 100;
const DEPENDENCY_RESOURCES = new Set(["link_type", "source_mapping", "query_pattern", "shared_property", "group", "interface"]);

/** Projects and individual resources have their own history, independent of the tenant activation pointer. */
export async function readOntologyVersionHistory({
  request, url, context, tenant, namespace
}: OntologyRouteRequestContext, limit: number, { cursor, query, resource }: VersionHistoryOptions = {}): Promise<OntologyVersionsResponse> {
  const persistence = context.persistence;
  const store = persistence?.ontologyDefinitions;
  if (!persistence || !store?.listVersions) throw new HttpRouteError("ontology version persistence is unavailable", 503);
  const scope = ontologyScopeFromUrl(url);
  if (!scope.projectId) {
    if (resource) throw new HttpRouteError("ontology resource history requires projectId", 400);
    await requireRoutePermission(request, context.auth, PLATFORM_PERMISSION_PLATFORM_ADMIN,
      url.pathname.endsWith("/active")
        ? "global ontology active version requires platform admin permission"
        : "global ontology version history requires platform admin permission");
    if (cursor !== undefined || query?.trim()) {
      throw new HttpRouteError("ontology version cursor and query require projectId", 400);
    }
    return ontologyVersionsResponse(persistence, tenant, limit, namespace);
  }

  const access = await requireRouteProjectAccess(request, {
    auth: context.auth, projects: context.projects, scope, mode: "read", area: "ontology version history"
  });
  if (!access.project) throw new HttpRouteError("ontology version history project was not found", 404);
  const projectId = access.project.projectId;
  const principal = { actor: access.authUser.userId, groups: access.actorGroups ?? [] };
  const listVersions = store.listVersions.bind(store);
  const search = query?.trim().toLowerCase() ?? "";
  if (search.length > 300) throw new HttpRouteError("ontology version query must have at most 300 characters", 400);
  const key = createHash("sha256").update(JSON.stringify([
    tenant.organizationId, tenant.spaceId, namespace, projectId,
    scope.resourceType, scope.resourceId, resource?.kind, resource?.id, search
  ])).digest("base64url");
  const firstPage = cursor === undefined;
  let beforeVersionId = firstPage ? undefined : parseVersionHistoryCursor(cursor, key);
  const pageSize = Math.max(20, Math.min(limit + 1, PROJECT_HISTORY_MAX_PAGE_SIZE));
  const versions: OntologyVersion[] = [];
  let active: OntologyVersion | undefined;
  let previousVersionId: string | undefined;
  while (versions.length <= limit) {
    const rows = await listVersions(namespace, pageSize, tenant, { projectId, resource, beforeVersionId });
    const page = await mapWithConcurrency(rows.filter((version) => ontologyVersionProjectId(version.changeSet) === projectId), 4, async (version) => {
      const changes = ontologyVersionResourceChanges(version).filter(({ resource: changed }) =>
        (!resource || (changed.kind === resource.kind && changed.id === resource.id))
        && (!scope.resourceId || !changed.resourceId || scope.resourceId === changed.resourceId)
        && (!scope.resourceType || !changed.resourceType || scope.resourceType === changed.resourceType)
      );
      const checks = await mapWithConcurrency(changes, 4, async (change) => ({
        resource: change.resource,
        dependencies: await versionResourceDependencies(change, version, listVersions, namespace, tenant, projectId)
      }));
      return { version, checks };
    });

    const targets = new Map<string, OntologyProjectResourceTarget>();
    for (const { checks } of page) {
      for (const check of checks) {
        if (!check.dependencies) continue;
        const resource = toResourceTarget(check.resource);
        for (const target of [resource, ...check.dependencies.flat()]) {
          targets.set(`${target.resourceKind}:${target.resourceId}`, target);
        }
      }
    }
    const project = targets.size && context.projects?.hydrateOntologyResourceAccess
      ? await context.projects.hydrateOntologyResourceAccess(access.project, [...targets.values()], access.accessOptions)
      : access.project;
    const canView = (target: OntologyProjectResourceTarget) =>
      projectPrincipalOntologyResourceCapabilities(project, principal, target).has("view");

    for (const { version, checks } of page) {
      const affectedResources = checks.filter(({ resource: changed, dependencies }) =>
        dependencies && canView(toResourceTarget(changed)) && dependencies.every((group) => group.some(canView))
      ).map(({ resource: changed }) => changed);
      if (!affectedResources.length) continue;
      const receipt = scopedVersionReceipt(version, projectId, affectedResources, firstPage && !active);
      if (receipt.state === "active") active = receipt;
      else if (firstPage) previousVersionId ??= receipt.versionId;
      if (matchesVersionHistory(receipt, search)) versions.push(receipt);
      if (versions.length > limit) break;
    }
    if (versions.length > limit || rows.length < pageSize) break;
    const boundary = rows.at(-1)?.versionId;
    if (!boundary || boundary === beforeVersionId) throw new HttpRouteError("ontology version history cursor did not advance", 503);
    beforeVersionId = boundary;
  }

  const page = versions.slice(0, limit);
  const visibleIds = new Set(page.map(({ versionId }) => versionId));
  const visibleVersions = page.map(({ parentVersionId, ...version }) => ({
    ...version,
    ...(parentVersionId && visibleIds.has(parentVersionId) ? { parentVersionId } : {})
  }));
  const last = visibleVersions.at(-1);
  return {
    ok: true,
    kind: "ontology_versions",
    generatedAt: new Date().toISOString(),
    ...(active ? { activeVersion: {
      versionId: active.versionId,
      ...(previousVersionId ? { previousVersionId } : {}),
      activatedAt: active.publishedAt,
      activatedBy: active.publishedBy
    } } : {}),
    versions: visibleVersions,
    supportsExactResourceBindingRestore: true,
    nextCursor: last && versions.length > limit
      ? Buffer.from(JSON.stringify([key, last.versionId])).toString("base64url")
      : null
  };
}

function parseVersionHistoryCursor(cursor: string, scope: string): string {
  try {
    if (/^[A-Za-z0-9_-]{1,1024}$/.test(cursor)) {
      const decoded: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (Array.isArray(decoded) && decoded.length === 2 && decoded[0] === scope
        && typeof decoded[1] === "string" && decoded[1].length && decoded[1].length <= 300) {
        return decoded[1];
      }
    }
  } catch {
    // Decode failures share the same response as cursors for another scope.
  }
  throw new HttpRouteError("invalid ontology version history cursor", 400);
}

function matchesVersionHistory(version: OntologyVersion, query: string): boolean {
  return !query || [
    version.versionId, version.publishedBy, version.state,
    ...version.affectedResources.flatMap(({ id, label, kind }) => [id, label, kind])
  ].some((value) => value?.toLowerCase().includes(query));
}

export function historyResourceFromUrl(url: URL): ResourceFilter | undefined {
  const kind = url.searchParams.get("ontologyResourceKind");
  const id = url.searchParams.get("ontologyResourceId")?.trim();
  if (!url.searchParams.has("ontologyResourceKind") && !url.searchParams.has("ontologyResourceId")) return undefined;
  if (!isPlatformProjectOntologyResourceKind(kind) || !id || id.length > 300) {
    throw new HttpRouteError("valid ontologyResourceKind and ontologyResourceId are required", 400);
  }
  return { kind, id };
}

async function versionResourceDependencies(
  change: OntologyVersionResourceChange,
  version: PlatformOntologyVersionRecord,
  listVersions: VersionReader,
  namespace: string,
  tenant: ResolvedPlatformTenantScope,
  projectId: string
): Promise<OntologyProjectResourceTarget[][] | undefined> {
  const { kind, id, deleted } = change.resource;
  if (!DEPENDENCY_RESOURCES.has(kind)) return [];
  const current = deleted ? undefined : dependenciesForDefinition(kind, change.definition);
  if (current) return current;
  const identity = ontologyVersionResourceIdentity(change.resource, projectId);
  let beforeVersionId = version.versionId;
  const pageSize = 20;
  for (;;) {
    const previous = await listVersions(namespace, pageSize, tenant, { projectId, resource: { kind, id }, beforeVersionId });
    for (const receipt of previous) {
      if (ontologyVersionProjectId(receipt.changeSet) !== projectId) continue;
      const earlier = ontologyVersionResourceChanges(receipt).find(({ resource }) =>
        ontologyVersionResourceIdentity(resource, projectId) === identity
      );
      if (earlier) return earlier.resource.deleted ? undefined : dependenciesForDefinition(kind, earlier.definition);
    }
    const boundary = previous.at(-1)?.versionId;
    if (previous.length < pageSize || !boundary || boundary === beforeVersionId) return undefined;
    beforeVersionId = boundary;
  }
}

function dependenciesForDefinition(kind: ResourceFilter["kind"], definition?: Record<string, unknown>): OntologyProjectResourceTarget[][] | undefined {
  if (!definition) return undefined;
  const objectType = (resourceId: string): OntologyProjectResourceTarget => ({ resourceKind: "object_type", resourceId });
  if (kind === "link_type") {
    const { from, to } = definition;
    return typeof from === "string" && from && typeof to === "string" && to ? [[objectType(from)], [objectType(to)]] : undefined;
  }
  if (kind === "query_pattern") {
    return [
      ...stringList(definition.startTypes).map((id) => [objectType(id)]),
      ...stringList(definition.traverses).map((resourceId) => [{ resourceKind: "link_type" as const, resourceId }])
    ];
  }
  if (kind === "source_mapping") {
    return typeof definition.targetObjectTypeId === "string" && definition.targetObjectTypeId
      ? [[objectType(definition.targetObjectTypeId)]] : [];
  }
  const linked = stringList(kind === "interface" ? definition.implementedBy : definition.objectTypeIds);
  return linked.length ? [linked.map(objectType)] : [];
}

function toResourceTarget({ kind, id }: ResourceFilter): OntologyProjectResourceTarget {
  return { resourceKind: kind, resourceId: id };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item)) : [];
}

function scopedVersionReceipt(
  version: PlatformOntologyVersionRecord,
  projectId: string,
  affectedResources: OntologyVersionResource[],
  active: boolean
): OntologyVersion {
  const sourceMappings = new Set(affectedResources.filter(({ kind }) => kind === "source_mapping").map(({ id }) => id));
  const { draftKind, publishedVersion } = version.changeSet;
  const branchId = ontologyVersionBranchId(version.changeSet);
  return {
    ...version,
    state: active ? "active" : "superseded",
    affectedResources,
    definitionCount: affectedResources.length,
    sourceMappingIds: version.sourceMappingIds.filter((id) => sourceMappings.has(id)),
    changeSet: {
      projectId,
      ...(branchId ? { branchId } : {}),
      affectedResources,
      ...(typeof draftKind === "string" ? { draftKind } : {}),
      ...(typeof publishedVersion === "string" ? { publishedVersion } : {})
    }
  };
}
