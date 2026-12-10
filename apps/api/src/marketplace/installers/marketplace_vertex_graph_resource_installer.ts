import { createHash } from "node:crypto";
import type {
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource,
  MarketplaceVertexGraphPackage
} from "#shared/marketplace";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import {
  parseVertexGraphDocumentEnvelope,
  VERTEX_GRAPH_CONTENT_KIND,
  VERTEX_GRAPH_RESOURCE_TYPE,
  type VertexGraphDocumentEnvelope,
  type VertexGraphState
} from "#shared/vertex";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformObjectService } from "../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceProjectAccess,
  marketplaceProjectResourceMetadata,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceVertexGraphPackageIssues,
  marketplaceVertexGraphPackages,
  portableMarketplaceVertexObjectSetQuery
} from "../packages/marketplace_vertex_graph_package.js";

const VERTEX_GRAPH_PACKAGE_SOURCE_VERSION = "vertex-graph-package-v1";
const VERTEX_GRAPH_OBJECT_SET_POLICY = "object-sets-public";

export interface MarketplaceVertexGraphResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  vertexProjects?: PlatformProjectService;
  vertexObjects?: Pick<PlatformObjectService,
    "getSavedObjectSet" | "planSavedObjectSetInstallation"
  >;
}

export interface MarketplaceVertexGraphResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceVertexGraphResources(
  product: MarketplaceProduct
): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "vertex_graph"
    && resource.strategy === "vertex_graph_registry"
    && resource.source?.version === VERTEX_GRAPH_PACKAGE_SOURCE_VERSION
  );
}

export async function preflightMarketplaceVertexGraphResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceVertexGraphResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceVertexGraphResources(product);
  if (!resources.length) return [];
  if (!context.vertexProjects?.getResourceCreateOperations
    || !context.vertexObjects?.planSavedObjectSetInstallation
    || !context.vertexObjects.getSavedObjectSet) {
    return [{
      code: "vertex_graph_registry_unavailable",
      message: "Portable Vertex graphs require project resources and governed atomic Saved ObjectSet planning."
    }];
  }
  const packages = packagesById(product);
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  try {
    await context.vertexProjects.getProject(projectId, {
      ...tenant,
      ...marketplaceProjectAccess(context)
    });
    for (const resource of resources) {
      const packaged = packages.get(resource.resourceId);
      const packageIssues = packaged ? marketplaceVertexGraphPackageIssues(packaged) : ["portable package definition is missing"];
      if (packageIssues.length) {
        issues.push({
          code: "vertex_graph_definition_invalid",
          message: `Marketplace Vertex graph '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
        });
        continue;
      }
      if (!installationId) continue;
      const graphResourceId = marketplaceVertexGraphTargetResourceId(
        installationId,
        projectId,
        resource.resourceId,
        tenant
      );
      const existing = await readProjectResource(context.vertexProjects, projectId, graphResourceId, tenant, context);
      if (existing && !ownsMarketplaceVertexGraphResource(existing, installationId)) {
        issues.push({
          code: "vertex_graph_resource_conflict",
          message: `Marketplace Vertex graph '${resource.resourceId}' collides with an existing target resource.`
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "vertex_graph_registry_unavailable",
      message: `The target Vertex graph registry could not be read: ${errorMessage(error)}`
    });
  }
  return issues;
}

export async function prepareMarketplaceVertexGraphResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  _storage: PlatformStorageOptions,
  _persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceVertexGraphResourceRuntimeContext,
  inputValues: Record<string, string> = {}
): Promise<MarketplaceVertexGraphResourceInstallationPlan> {
  const resources = marketplaceVertexGraphResources(product);
  if (!resources.length) return { operations: [], resourceStates: new Map() };
  const projects = context.vertexProjects;
  const objects = context.vertexObjects;
  if (!projects?.getResourceCreateOperations
    || !objects?.planSavedObjectSetInstallation
    || !objects.getSavedObjectSet) {
    throw new Error("Portable Vertex graphs require project resources and governed atomic Saved ObjectSet planning.");
  }

  const packages = packagesById(product);
  const objectTypeBindings = marketplaceObjectTypeBindings(product, inputValues);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  const projectAccess = marketplaceProjectAccess(context);
  const elevatedPermissions = projectAccess.elevation?.kind === "platform_permission"
    ? [projectAccess.elevation.permission]
    : [];
  const objectAccessBase: PlatformObjectSetAccessRequest = {
    ...tenant,
    mode: "write",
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

  for (const resource of resources) {
    const packaged = packages.get(resource.resourceId);
    if (!packaged) throw new Error(`Marketplace Vertex graph '${resource.resourceId}' has no portable package definition.`);
    const packageIssues = marketplaceVertexGraphPackageIssues(packaged);
    if (packageIssues.length) {
      throw new Error(`Marketplace Vertex graph '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`);
    }

    const graphResourceId = marketplaceVertexGraphTargetResourceId(
      installationId,
      projectId,
      resource.resourceId,
      tenant
    );
    const existingResource = await readProjectResource(projects, projectId, graphResourceId, tenant, context);
    if (existingResource && !ownsMarketplaceVertexGraphResource(existingResource, installationId)) {
      throw new Error(`Marketplace Vertex target resource '${graphResourceId}' is not owned by this installation.`);
    }
    if (existingResource?.status === "archived") {
      throw new Error(`Marketplace Vertex target resource '${graphResourceId}' is archived.`);
    }

    const objectSetIds = new Map(packaged.objectSets.map((objectSet) => [
      objectSet.objectSetId,
      marketplaceVertexObjectSetTargetId(installationId, graphResourceId, objectSet.objectSetId, tenant)
    ]));
    const targetGraphId = graphResourceId;
    const document = rewriteVertexDocument(packaged.document, targetGraphId, objectSetIds, objectTypeBindings);
    const metadata = marketplaceProjectResourceMetadata(context, {
      artifactType: "vertex_graph",
      content: document,
      contentKind: VERTEX_GRAPH_CONTENT_KIND,
      marketplaceInstallationId: installationId,
      marketplaceProductId: product.productId,
      marketplaceProductVersion: product.version,
      marketplaceResourceKind: resource.kind,
      marketplaceSourceResourceId: resource.resourceId,
      marketplaceObjectSetIds: [...objectSetIds.values()]
    });
    if (!existingResource) {
      const planned = await projects.getResourceCreateOperations(projectId, {
        resourceId: graphResourceId,
        name: packaged.title,
        kind: "workspace",
        resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
        icon: "graph",
        status: "draft",
        section: "vertex",
        actor: projectAccess.actor ?? actor,
        ...projectAccess,
        ...tenant,
        tags: ["vertex", "system-graph", "marketplace", `marketplace:${installationId}`],
        metadata
      });
      operations.push(...planned.operations);
    } else if (!sameVertexGraphResource(existingResource, packaged.title, metadata)) {
      if (!projects.getResourceUpdateOperations) {
        throw new Error("Marketplace Vertex upgrades require atomic project resource update planning.");
      }
      const planned = await projects.getResourceUpdateOperations(projectId, graphResourceId, {
        expectedUpdatedAt: existingResource.updatedAt,
        name: packaged.title,
        metadata,
        actor: projectAccess.actor ?? actor,
        ...projectAccess,
        ...tenant
      });
      operations.push(...planned.operations);
    }

    for (const objectSet of packaged.objectSets) {
      const objectSetId = objectSetIds.get(objectSet.objectSetId)!;
      const targetObjectTypeId = objectTypeBindings.get(objectSet.query.objectTypeId ?? "")
        ?? objectSet.query.objectTypeId;
      if (!targetObjectTypeId) {
        throw new Error(`Marketplace Vertex ObjectSet '${objectSet.objectSetId}' has no target object type.`);
      }
      const existing = await objects.getSavedObjectSet(objectSetId, {
        ...objectAccessBase,
        resourceId: graphResourceId,
        resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
        mode: "write"
      });
      if (existing && (
        existing.objectSet.projectId !== projectId
        || existing.objectSet.resourceId !== graphResourceId
        || existing.objectSet.resourceType !== VERTEX_GRAPH_RESOURCE_TYPE
      )) {
        throw new Error(`Marketplace Vertex ObjectSet target '${objectSetId}' is outside the installation scope.`);
      }
      const plan = await objects.planSavedObjectSetInstallation({
        objectSetId,
        name: objectSet.name,
        ...(objectSet.description ? { description: objectSet.description } : {}),
        owner: actor,
        projectId,
        resourceId: graphResourceId,
        resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
        securityPolicyId: VERTEX_GRAPH_OBJECT_SET_POLICY,
        query: {
          ...portableMarketplaceVertexObjectSetQuery(objectSet.query),
          objectTypeId: targetObjectTypeId,
          projectId,
          resourceId: graphResourceId,
          resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
          scope: "project"
        }
      }, {
        ...objectAccessBase,
        resourceId: graphResourceId,
        resourceType: VERTEX_GRAPH_RESOURCE_TYPE
      });
      operations.push(...plan.operations);
    }

    resourceStates.set(marketplaceResourceKey(resource.kind, resource.resourceId), {
      status: "materialized",
      resolvedResourceId: graphResourceId,
      reason: existingResource
        ? "The target-project Vertex graph and governed ObjectSets were reconciled atomically."
        : "The portable Vertex graph and all governed ObjectSets were materialized atomically in the target project."
    });
  }
  return { operations, resourceStates };
}

export function marketplaceVertexGraphResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-vertex-graph-registry",
    storage.namespace ?? "platform",
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export function marketplaceVertexGraphTargetResourceId(
  installationId: string,
  projectId: string,
  graphId: string,
  tenant: PlatformTenantScope
): string {
  return `marketplace-vertex-${digest(["vertex", tenant.organizationId, tenant.spaceId, projectId, installationId, graphId])}`;
}

function marketplaceVertexObjectSetTargetId(
  installationId: string,
  graphResourceId: string,
  objectSetId: string,
  tenant: PlatformTenantScope
): string {
  return `marketplace-vertex-set-${digest(["vertex-set", tenant.organizationId, tenant.spaceId, installationId, graphResourceId, objectSetId])}`;
}

function marketplaceObjectTypeBindings(
  product: MarketplaceProduct,
  inputValues: Record<string, string>
): Map<string, string> {
  const bindings = new Map<string, string>();
  for (const input of product.inputs) {
    const sourceObjectTypeId = input.ontologyObjectDependency?.sourceObjectTypeId;
    const targetObjectTypeId = inputValues[input.id]?.trim();
    if (sourceObjectTypeId && targetObjectTypeId) bindings.set(sourceObjectTypeId, targetObjectTypeId);
  }
  return bindings;
}

function rewriteVertexDocument(
  input: VertexGraphDocumentEnvelope,
  graphId: string,
  objectSetIds: ReadonlyMap<string, string>,
  objectTypeBindings: ReadonlyMap<string, string>
): VertexGraphDocumentEnvelope {
  const document = parseVertexGraphDocumentEnvelope(input);
  if (!document) throw new Error("Marketplace Vertex document is invalid.");
  return {
    ...document,
    graph: rewriteVertexGraph(document.graph, graphId, objectSetIds, objectTypeBindings),
    revisions: document.revisions.map((revision) => ({
      ...revision,
      graph: rewriteVertexGraph(revision.graph, graphId, objectSetIds, objectTypeBindings)
    }))
  };
}

function rewriteVertexGraph(
  graph: VertexGraphState,
  graphId: string,
  objectSetIds: ReadonlyMap<string, string>,
  objectTypeBindings: ReadonlyMap<string, string>
): VertexGraphState {
  return {
    ...structuredClone(graph),
    graphId,
    layers: graph.layers.map((layer) => ({
      ...structuredClone(layer),
      objectTypeId: objectTypeBindings.get(layer.objectTypeId) ?? layer.objectTypeId,
      savedObjectSetId: objectSetIds.get(layer.savedObjectSetId) ?? layer.savedObjectSetId
    })),
    traversals: graph.traversals.map((traversal) => ({
      ...structuredClone(traversal),
      steps: traversal.steps.map((step) => ({
        ...structuredClone(step),
        sourceObjectTypeId: objectTypeBindings.get(step.sourceObjectTypeId) ?? step.sourceObjectTypeId,
        targetObjectTypeId: objectTypeBindings.get(step.targetObjectTypeId) ?? step.targetObjectTypeId
      }))
    }))
  };
}

function packagesById(product: MarketplaceProduct): Map<string, MarketplaceVertexGraphPackage> {
  return new Map(marketplaceVertexGraphPackages(product.content).map((packaged) => [packaged.graphId, packaged]));
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceVertexGraphResourceRuntimeContext
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) return null;
  try {
    return (await projects.getResource(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context)
    })).resource;
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
    if (status === 404 || status === 410) return null;
    throw error;
  }
}

function ownsMarketplaceVertexGraphResource(
  resource: Pick<PlatformProjectResourceRecord, "resourceType" | "metadata">,
  installationId: string
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.resourceType === VERTEX_GRAPH_RESOURCE_TYPE
    && metadata.artifactType === "vertex_graph"
    && metadata.marketplaceInstallationId === installationId
    && metadata.marketplaceResourceKind === "vertex_graph";
}

function sameVertexGraphResource(
  resource: PlatformProjectResourceRecord,
  name: string,
  metadata: Record<string, unknown>
): boolean {
  return resource.name === name && JSON.stringify(resource.metadata ?? {}) === JSON.stringify(metadata);
}

function digest(values: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex").slice(0, 40);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
