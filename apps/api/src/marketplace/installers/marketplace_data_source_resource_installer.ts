import { createHash } from "node:crypto";
import type {
  MarketplaceDataSourcePackage,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource
} from "#shared/marketplace";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import {
  dataConnectionDiscoveredSourceCreateRequest,
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE
} from "../../data_connection/resources/project_source_resources.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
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
  marketplaceDataSourcePackageIssues,
  marketplaceDataSourcePackages
} from "../packages/marketplace_data_source_package.js";

const DATA_SOURCE_PACKAGE_SOURCE_VERSION = "data-connection-source-package-v1";

export interface MarketplaceDataSourceResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  dataConnection?: Pick<DataConnectionService, "registry">;
  dataConnectionProjects?: PlatformProjectService;
}

export interface MarketplaceDataSourceResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceDataSourceResources(
  product: MarketplaceProduct
): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "data_source"
    && resource.strategy === "data_connection_source_registry"
    && resource.source?.version === DATA_SOURCE_PACKAGE_SOURCE_VERSION
  );
}

export async function preflightMarketplaceDataSourceResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceDataSourceResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceDataSourceResources(product);
  if (!resources.length) return [];
  if (!context.dataConnection?.registry || !context.dataConnectionProjects?.getResourceCreateOperations) {
    return [{
      code: "data_source_registry_unavailable",
      message: "Portable Data Sources require the Data Connection registry and project resource services."
    }];
  }

  const packages = new Map(marketplaceDataSourcePackages(product.content).map((packaged) => [packaged.dataSourceId, packaged]));
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  try {
    await context.dataConnectionProjects.getProject(projectId, { ...tenant });
    const registry = await context.dataConnection.registry({
      ...tenant,
      ...marketplaceProjectAccess(context),
      projectId
    });
    for (const resource of resources) {
      const packaged = packages.get(resource.resourceId);
      if (!packaged) {
        issues.push({
          code: "data_source_definition_invalid",
          message: `Marketplace Data Source '${resource.resourceId}' has no portable package definition.`
        });
        continue;
      }
      const packageIssues = marketplaceDataSourcePackageIssues(packaged);
      if (packageIssues.length) {
        issues.push({
          code: "data_source_definition_invalid",
          message: `Marketplace Data Source '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
        });
        continue;
      }
      const connector = findConnectorSource(registry, packaged);
      if (!connector) {
        issues.push({
          code: "data_source_connector_unavailable",
          message: `Target Data Connection registry has no connector for source type '${packaged.sourceTypeId}'${packaged.sourceId ? ` and source '${packaged.sourceId}'` : ""}.`
        });
        continue;
      }
      if (connector.status === "blocked") {
        issues.push({
          code: "data_source_connector_unavailable",
          message: `Target Data Connection connector '${connector.id}' is blocked and cannot materialize '${resource.resourceId}'.`
        });
        continue;
      }
      if (!installationId) continue;
      const target = marketplaceDataSourceTargetIdentity(installationId, projectId, resource, tenant);
      const existing = await readProjectResource(
        context.dataConnectionProjects,
        projectId,
        target.resourceId,
        tenant,
        context
      );
      if (existing && !ownsMarketplaceDataSourceProjectResource(existing, installationId)) {
        issues.push({
          code: "data_source_resource_conflict",
          message: `Marketplace Data Source '${resource.resourceId}' collides with an existing target project resource.`
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "data_source_registry_unavailable",
      message: `The target Data Connection or project resource service could not be read: ${errorMessage(error)}`
    });
  }
  return issues;
}

export async function prepareMarketplaceDataSourceResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceDataSourceResourceRuntimeContext
): Promise<MarketplaceDataSourceResourceInstallationPlan> {
  const resources = marketplaceDataSourceResources(product);
  if (!resources.length) return { operations: [], resourceStates: new Map() };
  if (!context.dataConnection?.registry || !context.dataConnectionProjects?.getResourceCreateOperations) {
    throw new Error("Portable Data Sources require the Data Connection registry and project resource services.");
  }

  const packages = new Map(marketplaceDataSourcePackages(product.content).map((packaged) => [packaged.dataSourceId, packaged]));
  const registry = await context.dataConnection.registry({
    ...tenant,
    ...marketplaceProjectAccess(context),
    projectId
  });
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  const namespace = persistenceNamespace(storage.namespace);

  for (const resource of resources) {
    const packaged = packages.get(resource.resourceId);
    if (!packaged) throw new Error(`Marketplace Data Source '${resource.resourceId}' has no portable package definition.`);
    const packageIssues = marketplaceDataSourcePackageIssues(packaged);
    if (packageIssues.length) {
      throw new Error(`Marketplace Data Source '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`);
    }
    const connector = findConnectorSource(registry, packaged);
    if (!connector || connector.status === "blocked") {
      throw new Error(`Target Data Connection connector is unavailable for '${resource.resourceId}'.`);
    }
    const target = marketplaceDataSourceTargetIdentity(installationId, projectId, resource, tenant);
    const existing = await readProjectResource(
      context.dataConnectionProjects,
      projectId,
      target.resourceId,
      tenant,
      context
    );
    if (existing && !ownsMarketplaceDataSourceProjectResource(existing, installationId)) {
      throw new Error(`Marketplace Data Source target '${target.resourceId}' is not owned by this installation.`);
    }
    if (existing?.status === "archived") {
      throw new Error(`Marketplace Data Source target '${target.resourceId}' is archived.`);
    }

    if (!existing) {
      const baseRequest = dataConnectionDiscoveredSourceCreateRequest({
        actor,
        projectId,
        registry,
        request: {
          ...(packaged.sourceId ? { sourceId: packaged.sourceId } : {}),
          sourceTypeId: packaged.sourceTypeId,
          objectRef: packaged.objectRef,
          name: packaged.name,
          ...(packaged.type ? { type: packaged.type } : {}),
          ...(packaged.path ? { path: packaged.path } : {}),
          ...(packaged.description ? { description: packaged.description } : {}),
          ...(packaged.childCount !== undefined ? { childCount: packaged.childCount } : {}),
          ...(packaged.metadata ? { metadata: packaged.metadata } : {})
        }
      });
      const planned = await context.dataConnectionProjects.getResourceCreateOperations(projectId, {
        ...baseRequest,
        resourceId: target.resourceId,
        ...marketplaceProjectAccess(context),
        actor: context.projectAccess?.actor ?? actor,
        ...tenant,
        metadata: marketplaceProjectResourceMetadata(context, {
          ...(baseRequest.metadata ?? {}),
          artifactType: "data_source",
          marketplaceInstallationId: installationId,
          marketplaceProductId: product.productId,
          marketplaceProductVersion: product.version,
          marketplaceResourceKind: resource.kind,
          marketplaceSourceResourceId: resource.resourceId
        })
      });
      operations.push(...planned.operations);
    }

    resourceStates.set(marketplaceResourceKey(resource.kind, resource.resourceId), {
      status: "materialized",
      resolvedResourceId: target.resourceId,
      reason: existing
        ? "The target-project Data Connection source was already materialized and was reconciled idempotently."
        : "The portable Data Connection source was materialized in the target project; runtime credentials remain outside the Marketplace package."
    });
    if (!existing) {
      operations.push({
        kind: "event.append",
        event: {
          ...tenant,
          namespace,
          area: "data-connection",
          eventType: "data_connection.source.marketplace_materialized",
          recordId: target.resourceId,
          payload: {
            resourceId: target.resourceId,
            sourceTypeId: packaged.sourceTypeId,
            objectRef: packaged.objectRef,
            installationId,
            productId: product.productId,
            productVersion: product.version,
            projectId,
            actor
          }
        }
      });
    }
  }
  return { operations, resourceStates };
}

export function marketplaceDataSourceResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-data-connection-source-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export function marketplaceDataSourceTargetIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { resourceId: string } {
  const digest = createHash("sha256")
    .update(JSON.stringify([
      "marketplace-data-source-target",
      tenant.organizationId ?? "",
      tenant.spaceId ?? "",
      projectId,
      installationId,
      resource.kind,
      resource.resourceId
    ]))
    .digest("hex")
    .slice(0, 40);
  return { resourceId: `marketplace-data-source-${digest}` };
}

export function ownsMarketplaceDataSourceProjectResource(
  resource: Pick<PlatformProjectResourceRecord, "resourceType" | "metadata">,
  installationId: string
): boolean {
  const dataConnection = objectRecord(resource.metadata?.dataConnection);
  const metadata = resource.metadata ?? {};
  return resource.resourceType === DATA_CONNECTION_SOURCE_RESOURCE_TYPE
    && dataConnection.kind === "data_connection.discovered_source"
    && metadata.artifactType === "data_source"
    && metadata.marketplaceInstallationId === installationId
    && metadata.marketplaceResourceKind === "data_source";
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceDataSourceResourceRuntimeContext
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) throw new Error("Data Connection project resource reads are unavailable.");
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

function findConnectorSource(
  registry: Awaited<ReturnType<NonNullable<DataConnectionService["registry"]>>>,
  packaged: MarketplaceDataSourcePackage
) {
  return packaged.sourceId
    ? registry.sources.find((candidate) =>
      candidate.id === packaged.sourceId && candidate.kind === packaged.sourceTypeId
    )
    : registry.sources.find((candidate) => candidate.kind === packaged.sourceTypeId);
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
