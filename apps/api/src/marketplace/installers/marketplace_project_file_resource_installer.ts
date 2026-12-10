import { createHash } from "node:crypto";
import type {
  MarketplaceDocumentPackage,
  MarketplaceInstallationPreflightIssue,
  MarketplaceMediaPackage,
  MarketplaceProduct,
  MarketplaceProductResource,
  MarketplaceResourceKind
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import {
  planPlatformDatasetKernelProjectionWriteBatch
} from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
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
import type { PlatformProjectResourceFileBlob } from "../../platform/projects/files/platform_project_resource_file_persistence.js";
import { platformProjectResourceFileWriteOperations } from "../../platform/projects/files/platform_project_resource_file_operations.js";
import {
  resourceFileReplaceProjectionPlan
} from "../../platform/projects/model/platform_project_model.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import {
  MARKETPLACE_DOCUMENT_PACKAGE_SOURCE_VERSION,
  MARKETPLACE_MEDIA_PACKAGE_SOURCE_VERSION,
  marketplaceDocumentPackageIssues,
  marketplaceDocumentPackages,
  marketplaceMediaPackageIssues,
  marketplaceMediaPackages,
  marketplaceProjectFilePackageContent,
  marketplaceProjectFilePackageId
} from "../packages/marketplace_project_file_package.js";

export const MARKETPLACE_PROJECT_FILE_RESOURCE_PREFIX = "marketplace-file-";
export const MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE = "marketplace-project-file";

type ProjectFileKind = Extract<MarketplaceResourceKind, "media" | "document">;
type ProjectFilePackage = MarketplaceMediaPackage | MarketplaceDocumentPackage;

export interface MarketplaceProjectFileResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  projectResources?: PlatformProjectService;
}

export interface MarketplaceProjectFileResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceProjectFileResources(
  product: MarketplaceProduct
): Array<MarketplaceProductResource & { kind: ProjectFileKind }> {
  return marketplaceProductResourceManifest(product).resources.filter((resource): resource is MarketplaceProductResource & { kind: ProjectFileKind } =>
    (resource.kind === "media" || resource.kind === "document")
      && resource.strategy === "project_resource_file_registry"
      && isProjectFilePackageSource(resource.kind, resource.source?.version)
  );
}

export function marketplaceProjectFileResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-project-file-resource-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export async function preflightMarketplaceProjectFileResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceProjectFileResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceProjectFileResources(product);
  if (!resources.length) return [];
  const projectService = context.projectResources;
  if (!projectService?.getProject || !projectService.getResourceCreateOperations || !projectService.getResource) {
    return [{
      code: "project_resource_file_registry_unavailable",
      message: "Portable media and documents require the governed project resource file service."
    }];
  }

  const issues: MarketplaceInstallationPreflightIssue[] = [];
  const packages = projectFilePackagesById(product.content);
  try {
    await targetProject(projectService, projectId, tenant, context);
    for (const resource of resources) {
      const packaged = packages.get(resourceKey(resource));
      if (!packaged) {
        issues.push({
          code: "project_resource_file_definition_invalid",
          message: `Marketplace ${resource.kind} '${resource.resourceId}' has no portable file package.`
        });
        continue;
      }
      const packageIssues = projectFilePackageIssues(resource.kind, packaged);
      if (packageIssues.length) {
        issues.push({
          code: "project_resource_file_definition_invalid",
          message: `Marketplace ${resource.kind} '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
        });
        continue;
      }
      if (!installationId) continue;
      const target = marketplaceProjectFileTargetIdentity(
        installationId,
        projectId,
        resource,
        tenant
      );
      const existing = await readProjectResource(projectService, projectId, target.resourceId, tenant, context);
      if (existing && !ownsMarketplaceProjectFileResource(
        existing,
        installationId,
        resource.kind,
        packaged
      )) {
        issues.push({
          code: "project_resource_file_resource_conflict",
          message: `Marketplace ${resource.kind} '${resource.resourceId}' collides with an existing target project resource.`
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "project_resource_file_registry_unavailable",
      message: `The target project resource file service could not be read: ${errorMessage(error)}`
    });
  }
  return issues;
}

export async function prepareMarketplaceProjectFileResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceProjectFileResourceRuntimeContext
): Promise<MarketplaceProjectFileResourceInstallationPlan> {
  const resources = marketplaceProjectFileResources(product);
  if (!resources.length) return { operations: [], resourceStates: new Map() };
  const projectService = context.projectResources;
  if (!projectService?.getProject || !projectService.getResourceCreateOperations || !projectService.getResource) {
    throw new Error("Portable media and documents require the governed project resource file service.");
  }
  await targetProject(projectService, projectId, tenant, context);

  const packages = projectFilePackagesById(product.content);
  const namespace = persistenceNamespace(storage.namespace);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();

  for (const resource of resources) {
    const resourceKeyValue = marketplaceResourceKey(resource.kind, resource.resourceId);
    const packaged = packages.get(resourceKey(resource));
    if (!packaged) {
      resourceStates.set(resourceKeyValue, {
        status: "failed",
        reason: "Portable project file package is missing."
      });
      continue;
    }
    const packageIssues = projectFilePackageIssues(resource.kind, packaged);
    if (packageIssues.length) {
      resourceStates.set(resourceKeyValue, {
        status: "failed",
        reason: packageIssues.join("; ")
      });
      continue;
    }
    const target = marketplaceProjectFileTargetIdentity(
      installationId,
      projectId,
      resource,
      tenant
    );
    const existing = await readProjectResource(projectService, projectId, target.resourceId, tenant, context);
    if (existing && !ownsMarketplaceProjectFileResource(existing, installationId, resource.kind, packaged)) {
      throw new Error(`Marketplace ${resource.kind} '${resource.resourceId}' collides with an existing project resource.`);
    }

    const content = marketplaceProjectFilePackageContent(packaged);
    const updatedAt = nowIso();
    const file = projectFileBlob(target.resourceId, packaged, content, actor, projectId, updatedAt);
    const resourceRequest = marketplaceProjectResourceRequest(
      target.resourceId,
      resource.kind,
      packaged,
      product,
      installationId,
      actor,
      updatedAt,
      context
    );
    const planned = existing
      ? projectService.getResourceUpdateOperations && existing.status !== "deleted"
        ? await projectService.getResourceUpdateOperations(projectId, existing.resourceId, {
            ...resourceRequest,
            expectedUpdatedAt: existing.updatedAt,
            ...tenant
          })
        : undefined
      : await projectService.getResourceCreateOperations(projectId, {
          ...resourceRequest,
          ...tenant
        });
    if (!planned) {
      throw new Error(`Atomic project resource update is unavailable for Marketplace ${resource.kind} '${resource.resourceId}'.`);
    }
    operations.push(...planned.operations);
    const transactionId = `marketplace-project-file-${createHash("sha256")
      .update(`${installationId}\u0000${target.resourceId}\u0000${file.sha256}`)
      .digest("hex")
      .slice(0, 40)}`;
    operations.push(...platformProjectResourceFileWriteOperations({
      namespace,
      ...tenant,
      projectId,
      resourceId: target.resourceId,
      supportsResourceFilePersistence: true,
      transactionId,
      committedAt: updatedAt,
      files: [file],
      writeMode: "replace"
    }));
    const writeProjection = resourceFileReplaceProjectionPlan({
      projectId,
      resourceId: target.resourceId,
      transactionId,
      committedAt: updatedAt,
      createdBy: actor,
      files: [file]
    });
    operations.push(...planPlatformDatasetKernelProjectionWriteBatch([], writeProjection, {
      namespace,
      ...tenant
    }));
    operations.push({
      kind: "event.append",
      event: {
        ...tenant,
        namespace,
        area: "marketplace",
        eventType: "project.resource.marketplace_file_materialized",
        recordId: target.resourceId,
        payload: {
          projectId,
          resourceId: target.resourceId,
          resourceKind: resource.kind,
          sourceResourceId: resource.resourceId,
          installationId,
          productId: product.productId,
          version: product.version,
          fileName: packaged.fileName,
          sha256: file.sha256,
          actor
        }
      }
    });
    resourceStates.set(resourceKeyValue, {
      status: "materialized",
      resolvedResourceId: target.resourceId
    });
  }
  return { operations, resourceStates };
}

export function ownsMarketplaceProjectFileResource(
  resource: PlatformProjectResourceRecord,
  installationId: string,
  kind: ProjectFileKind,
  packaged?: ProjectFilePackage
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.kind === "file"
    && resource.resourceType === MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE
    && metadata.artifactType === "marketplace-project-file"
    && metadata.marketplaceResourceKind === kind
    && metadata.installationId === installationId
    && (!packaged || metadata.sourceResourceId === marketplaceProjectFilePackageId(kind, packaged));
}

export function marketplaceProjectFileTargetIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { resourceId: string } {
  const digest = createHash("sha256")
    .update([
      tenant.organizationId ?? "default-organization",
      tenant.spaceId ?? "default-space",
      installationId,
      projectId,
      resource.kind,
      resource.resourceId
    ].join("\u0000"))
    .digest("hex")
    .slice(0, 40);
  return { resourceId: `${MARKETPLACE_PROJECT_FILE_RESOURCE_PREFIX}${digest}` };
}

function projectFilePackagesById(
  content: MarketplaceProduct["content"]
): Map<string, ProjectFilePackage> {
  const packages = new Map<string, ProjectFilePackage>();
  for (const packaged of marketplaceMediaPackages(content)) {
    packages.set(`media:${packaged.mediaId}`, packaged);
  }
  for (const packaged of marketplaceDocumentPackages(content)) {
    packages.set(`document:${packaged.documentId}`, packaged);
  }
  return packages;
}

function projectFilePackageIssues(kind: ProjectFileKind, packaged: ProjectFilePackage): string[] {
  return kind === "media"
    ? marketplaceMediaPackageIssues(packaged as MarketplaceMediaPackage)
    : marketplaceDocumentPackageIssues(packaged as MarketplaceDocumentPackage);
}

function resourceKey(resource: MarketplaceProductResource): string {
  return `${resource.kind}:${resource.resourceId}`;
}

function isProjectFilePackageSource(
  kind: ProjectFileKind,
  version: string | undefined
): boolean {
  return kind === "media"
    ? version === MARKETPLACE_MEDIA_PACKAGE_SOURCE_VERSION
    : version === MARKETPLACE_DOCUMENT_PACKAGE_SOURCE_VERSION;
}

async function targetProject(
  projectService: PlatformProjectService,
  projectId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceProjectFileResourceRuntimeContext
) {
  const response = await projectService.getProject(projectId, {
    ...tenant,
    ...marketplaceProjectAccess(context)
  });
  if (!response.project) throw new Error(`Target project '${projectId}' was not found.`);
  return response.project;
}

async function readProjectResource(
  projectService: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceProjectFileResourceRuntimeContext
): Promise<PlatformProjectResourceRecord | null> {
  try {
    const response = await projectService.getResource!(projectId, resourceId, {
      ...tenant,
      ...marketplaceProjectAccess(context)
    });
    return response.resource ?? null;
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

function marketplaceProjectResourceRequest(
  resourceId: string,
  kind: ProjectFileKind,
  packaged: ProjectFilePackage,
  product: MarketplaceProduct,
  installationId: string,
  actor: string,
  updatedAt: string,
  context: MarketplaceProjectFileResourceRuntimeContext
) {
  const sourceResourceId = marketplaceProjectFilePackageId(kind, packaged);
  const content = marketplaceProjectFilePackageContent(packaged);
  const sha256 = createHash("sha256").update(content).digest("hex");
  return {
    resourceId,
    name: packaged.name,
    kind: "file",
    resourceType: MARKETPLACE_PROJECT_FILE_RESOURCE_TYPE,
    status: "active",
    icon: kind === "media" ? "media" : "document",
    section: "files",
    fileCount: 1,
    fileNames: [packaged.fileName],
    ...marketplaceProjectAccess(context),
    actor: context.projectAccess?.actor ?? actor,
    tags: [
      "marketplace",
      kind,
      `marketplace-installation:${installationId}`,
      `marketplace-product:${product.productId}`
    ],
    metadata: marketplaceProjectResourceMetadata(context, {
      artifactType: "marketplace-project-file",
      marketplaceResourceKind: kind,
      installationId,
      productId: product.productId,
      version: product.version,
      sourceResourceId,
      fileName: packaged.fileName,
      mimeType: packaged.mimeType,
      sha256,
      ...(packaged.description ? { description: packaged.description } : {}),
      ...(kind === "media" && (packaged as MarketplaceMediaPackage).mediaKind
        ? { mediaKind: (packaged as MarketplaceMediaPackage).mediaKind }
        : {}),
      updatedAt
    })
  };
}

function projectFileBlob(
  resourceId: string,
  packaged: ProjectFilePackage,
  content: Buffer,
  actor: string,
  projectId: string,
  createdAt: string
): PlatformProjectResourceFileBlob {
  const fileId = `marketplace-file-${createHash("sha256")
    .update(`${projectId}\u0000${resourceId}\u0000${packaged.fileName}\u0000${createHash("sha256").update(content).digest("hex")}`)
    .digest("hex")
    .slice(0, 40)}`;
  return {
    projectId,
    resourceId,
    fileId,
    fileName: packaged.fileName,
    mimeType: packaged.mimeType,
    sizeBytes: content.byteLength,
    sha256: createHash("sha256").update(content).digest("hex"),
    content,
    createdAt,
    createdBy: actor
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function statusOf(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status as number | undefined
    : undefined;
}

function nowIso(): string {
  return new Date().toISOString();
}
