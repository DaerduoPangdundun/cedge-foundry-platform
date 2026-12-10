import type {
  MarketplaceVertexGraphPackage,
  MarketplaceVertexObjectSetPackage
} from "#shared/marketplace";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import {
  parseVertexGraphDocumentEnvelope,
  VERTEX_GRAPH_RESOURCE_TYPE
} from "#shared/vertex";
import type { PlatformObjectService } from "../../core/runtime/services/platform_runtime_object_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  marketplaceVertexGraphPackageIssues,
  portableMarketplaceVertexObjectSetQuery
} from "../packages/marketplace_vertex_graph_package.js";

const MAX_VERTEX_AUTHORING_RESOURCES = 500;

export async function marketplaceVertexGraphAuthoringPackages(
  projects: PlatformProjectService | undefined,
  objects: Pick<PlatformObjectService, "getSavedObjectSet"> | undefined,
  projectId: string,
  tenant: PlatformTenantScope,
  projectAccess: PlatformProjectAccessOptions | undefined
): Promise<MarketplaceVertexGraphPackage[]> {
  if (!projects || !objects?.getSavedObjectSet || !projectAccess) return [];
  const access = vertexObjectAccess(projectId, tenant, projectAccess);
  const resources = [];
  let cursor: string | undefined;
  do {
    const page = await projects.listResources(projectId, {
      ...tenant,
      ...projectAccess,
      limit: 100,
      cursor,
      status: "draft"
    });
    resources.push(...page.items.filter((resource) =>
      resource.resourceType === VERTEX_GRAPH_RESOURCE_TYPE
    ));
    cursor = page.page.nextCursor ?? undefined;
    if (resources.length > MAX_VERTEX_AUTHORING_RESOURCES) {
      throw new Error(`Vertex authoring exceeds the ${MAX_VERTEX_AUTHORING_RESOURCES}-resource project budget.`);
    }
  } while (cursor);

  const packages: MarketplaceVertexGraphPackage[] = [];
  for (const resource of resources) {
    const document = parseVertexGraphDocumentEnvelope(resource.metadata?.content);
    if (!document) continue;
    const savedObjectSetIds = unique([
      ...document.graph.layers.map((layer) => layer.savedObjectSetId),
      ...document.revisions.flatMap((revision) =>
        revision.graph.layers.map((layer) => layer.savedObjectSetId)
      )
    ]);
    const objectSets: MarketplaceVertexObjectSetPackage[] = [];
    let complete = true;
    for (const objectSetId of savedObjectSetIds) {
      const response = await objects.getSavedObjectSet(objectSetId, {
        ...access,
        resourceId: resource.resourceId,
        resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
        mode: "read"
      }, { objectIdsLimit: 1 });
      const saved = response?.objectSet;
      if (!saved || saved.derivation) {
        complete = false;
        break;
      }
      objectSets.push({
        objectSetId,
        name: saved.name,
        ...(saved.description ? { description: saved.description } : {}),
        query: portableMarketplaceVertexObjectSetQuery(saved.query)
      });
    }
    if (!complete) continue;
    const packaged: MarketplaceVertexGraphPackage = {
      graphId: document.graph.graphId,
      title: resource.name,
      document,
      objectSets
    };
    if (!marketplaceVertexGraphPackageIssues(packaged).length) packages.push(packaged);
  }
  return packages.sort((left, right) => left.title.localeCompare(right.title));
}

function vertexObjectAccess(
  projectId: string,
  tenant: PlatformTenantScope,
  projectAccess: PlatformProjectAccessOptions
): PlatformObjectSetAccessRequest {
  const elevatedPermissions = projectAccess.elevation?.kind === "platform_permission"
    ? [projectAccess.elevation.permission]
    : [];
  return {
    ...tenant,
    projectId,
    scope: "project",
    principal: {
      id: projectAccess.actor,
      groups: [...(projectAccess.actorGroups ?? [])],
      permissions: unique([
        ...(projectAccess.actorPermissions ?? []),
        ...elevatedPermissions
      ]),
      source: "verified_session"
    }
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
