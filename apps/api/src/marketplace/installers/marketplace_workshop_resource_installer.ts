import { createHash } from "node:crypto";
import {
  normalizeWorkshopDraftPayload,
  WORKSHOP_RESOURCE_TYPE
} from "#shared/workshop";
import type {
  MarketplaceFunctionResolution,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProduct,
  MarketplaceProductResource,
  MarketplaceWorkshopModulePackage
} from "#shared/marketplace";
import type {
  WorkshopDraftPayload,
  WorkshopDraftRecord
} from "#shared/workshop";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  marketplaceProjectAccess,
  marketplaceProjectResourceMetadata,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";
import type { PlatformWorkshopService } from "../../core/runtime/platform_runtime_services.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey
} from "../packages/marketplace_resource_manifest.js";
import { marketplaceWorkshopModulePackageIssues } from "../packages/marketplace_workshop_module_package.js";

const WORKSHOP_RESOURCE_ICON = "application";
const WORKSHOP_RESOURCE_SECTION = "workshop";
const WORKSHOP_PACKAGE_SOURCE_VERSION = "workshop-draft-package-v1";

export interface MarketplaceWorkshopResourceRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  workshop?: Pick<PlatformWorkshopService, "getDraft" | "getPublishedApp">;
  workshopProjects?: PlatformProjectService;
}

export interface MarketplaceWorkshopResourceInstallationPlan {
  operations: PlatformPersistenceWriteOperation[];
  resourceStates: ReadonlyMap<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>;
}

export function marketplaceWorkshopResources(
  product: MarketplaceProduct
): MarketplaceProductResource[] {
  return marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "workshop_module"
    && resource.strategy === "workshop_draft_registry"
    && resource.source?.version === WORKSHOP_PACKAGE_SOURCE_VERSION
  );
}

export async function preflightMarketplaceWorkshopResources(
  product: MarketplaceProduct,
  projectId: string,
  installationId: string | undefined,
  context: MarketplaceWorkshopResourceRuntimeContext,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const resources = marketplaceWorkshopResources(product);
  if (!resources.length) return [];
  if (!context.workshop || !context.workshopProjects?.getResourceCreateOperations) {
    return [{
      code: "workshop_module_registry_unavailable" as MarketplaceInstallationPreflightIssue["code"],
      message: "Portable Workshop modules require the Workshop draft and project resource services."
    }];
  }

  const packages = workshopPackagesById(product);
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  try {
    await context.workshopProjects.getProject(projectId, { ...tenant });
    for (const resource of resources) {
      const packaged = packages.get(resource.resourceId);
      if (!packaged) {
        issues.push({
          code: "workshop_module_definition_invalid" as MarketplaceInstallationPreflightIssue["code"],
          message: `Marketplace Workshop module '${resource.resourceId}' has no portable package definition.`
        });
        continue;
      }
      const packageIssues = marketplaceWorkshopModulePackageIssues(packaged);
      if (packageIssues.length) {
        issues.push({
          code: "workshop_module_definition_invalid" as MarketplaceInstallationPreflightIssue["code"],
          message: `Marketplace Workshop module '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
        });
        continue;
      }
      if (!installationId) continue;
      const target = marketplaceWorkshopTargetIdentity(
        installationId,
        projectId,
        resource,
        tenant
      );
      const existingDraft = await context.workshop.getDraft(target.draftId, {
        ...tenant,
        projectId,
        resourceId: target.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        ...marketplaceProjectAccess(context)
      });
      if (existingDraft && !sameWorkshopDraftIdentity(existingDraft, packaged, projectId, target.resourceId)) {
        issues.push({
          code: "workshop_module_resource_conflict" as MarketplaceInstallationPreflightIssue["code"],
          message: `Marketplace Workshop module '${resource.resourceId}' already exists in the target project with a different package identity.`
        });
      }
      const existingResource = await readProjectResource(
        context.workshopProjects,
        projectId,
        target.resourceId,
        tenant,
        context
      );
      if (existingResource && !ownsWorkshopProjectResource(existingResource, installationId)) {
        issues.push({
          code: "workshop_module_resource_conflict" as MarketplaceInstallationPreflightIssue["code"],
          message: `Marketplace Workshop module '${resource.resourceId}' collides with an existing target project resource.`
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "workshop_module_registry_unavailable" as MarketplaceInstallationPreflightIssue["code"],
      message: `The target Workshop or project resource service could not be read: ${errorMessage(error)}`
    });
  }
  return issues;
}

export async function prepareMarketplaceWorkshopResourceInstallation(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  context: MarketplaceWorkshopResourceRuntimeContext,
  functionResolutions: readonly MarketplaceFunctionResolution[] = []
): Promise<MarketplaceWorkshopResourceInstallationPlan> {
  const resources = marketplaceWorkshopResources(product);
  if (!resources.length) {
    return { operations: [], resourceStates: new Map() };
  }
  if (!context.workshop || !context.workshopProjects?.getResourceCreateOperations) {
    throw new Error(
      "Portable Workshop modules require the Workshop draft and project resource services."
    );
  }

  const packages = workshopPackagesById(product);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const resourceStates = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  const namespace = persistenceNamespace(storage.namespace);

  for (const resource of resources) {
    const packaged = packages.get(resource.resourceId);
    if (!packaged) {
      throw new Error(`Marketplace Workshop module '${resource.resourceId}' has no portable package definition.`);
    }
    const packageIssues = marketplaceWorkshopModulePackageIssues(packaged);
    if (packageIssues.length) {
      throw new Error(
        `Marketplace Workshop module '${resource.resourceId}' is invalid: ${packageIssues.join("; ")}`
      );
    }

    const target = marketplaceWorkshopTargetIdentity(
      installationId,
      projectId,
      resource,
      tenant
    );
    const existingDraft = await context.workshop.getDraft(target.draftId, {
      ...tenant,
      projectId,
      resourceId: target.resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      ...marketplaceProjectAccess(context)
    });
    if (existingDraft && !sameWorkshopDraftIdentity(existingDraft, packaged, projectId, target.resourceId)) {
      throw new Error(
        `Marketplace Workshop module '${resource.resourceId}' already exists with a different package identity.`
      );
    }
    const published = context.workshop.getPublishedApp
      ? await context.workshop.getPublishedApp(target.draftId, {
          ...tenant,
          projectId,
          resourceId: target.resourceId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          ...marketplaceProjectAccess(context)
        })
      : null;
    if (published) {
      throw new Error(
        `Marketplace cannot overwrite published Workshop module '${resource.resourceId}'.`
      );
    }

    const existingResource = await readProjectResource(
      context.workshopProjects,
      projectId,
      target.resourceId,
      tenant,
      context
    );
    if (existingResource && !ownsWorkshopProjectResource(existingResource, installationId)) {
      throw new Error(
        `Marketplace Workshop target project resource '${target.resourceId}' is not owned by this installation.`
      );
    }
    if (existingResource?.status === "archived") {
      throw new Error(`Marketplace Workshop target project resource '${target.resourceId}' is archived.`);
    }

    if (!existingResource) {
      const planned = await context.workshopProjects.getResourceCreateOperations(projectId, {
        resourceId: target.resourceId,
        name: packaged.title,
        kind: "workspace",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        icon: WORKSHOP_RESOURCE_ICON,
        status: "draft",
        section: WORKSHOP_RESOURCE_SECTION,
        ...marketplaceProjectAccess(context),
        actor: context.projectAccess?.actor ?? actor,
        ...tenant,
        tags: [
          "workshop",
          WORKSHOP_RESOURCE_TYPE,
          "marketplace",
          `marketplace:${installationId}`
        ],
        metadata: marketplaceProjectResourceMetadata(context, {
          artifactType: "workshop",
          appId: packaged.appId,
          draftId: target.draftId,
          resourceType: WORKSHOP_RESOURCE_TYPE,
          marketplaceInstallationId: installationId,
          marketplaceProductId: product.productId,
          marketplaceProductVersion: product.version,
          marketplaceResourceKind: resource.kind,
          marketplaceSourceResourceId: resource.resourceId,
          publishedPackageVersion: packaged.version
        })
      });
      operations.push(...planned.operations);
    }

    const payload = workshopPayloadForTarget(packaged, projectId, functionResolutions);
    const draft: WorkshopDraftRecord = {
      draftId: target.draftId,
      appId: packaged.appId,
      projectId,
      resourceId: target.resourceId,
      resourceType: WORKSHOP_RESOURCE_TYPE,
      projectBinding: {
        projectId,
        resourceId: target.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      },
      title: packaged.title,
      purpose: packaged.purpose,
      payload,
      createdAt: existingDraft?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      savedBy: actor,
      version: existingDraft?.version ?? 1
    };
    if (!existingDraft || !sameWorkshopDraftPayload(existingDraft, draft)) {
      operations.push({
        ...tenant,
        kind: "workshop-draft.upsert",
        namespace,
        draft
      });
      operations.push({
        kind: "event.append",
        event: {
          ...tenant,
          namespace,
          area: "workshop",
          eventType: existingDraft
            ? "workshop.draft.marketplace_reused"
            : "workshop.draft.marketplace_created",
          recordId: target.draftId,
          payload: {
            draftId: target.draftId,
            appId: draft.appId,
            projectId,
            resourceId: target.resourceId,
            resourceType: WORKSHOP_RESOURCE_TYPE,
            version: draft.version,
            installationId,
            productId: product.productId,
            productVersion: product.version,
            updatedBy: actor,
            updatedAt: draft.updatedAt
          }
        }
      });
    }
    resourceStates.set(marketplaceResourceKey(resource.kind, resource.resourceId), {
      status: "materialized",
      resolvedResourceId: target.resourceId,
      reason: existingDraft
        ? "The target-project Workshop draft and resource were already materialized and were reconciled idempotently."
        : "The target-project Workshop draft was materialized; publication remains governed in Workshop."
    });
  }
  return { operations, resourceStates };
}

export function marketplaceWorkshopResourceLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string
): string {
  return [
    "marketplace-workshop-draft-registry",
    persistenceNamespace(storage.namespace),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId
  ].join("\u0000");
}

export function marketplaceWorkshopTargetIdentity(
  installationId: string,
  projectId: string,
  resource: MarketplaceProductResource,
  tenant: PlatformTenantScope
): { draftId: string; resourceId: string } {
  const digest = createHash("sha256")
    .update(JSON.stringify([
      "marketplace-workshop-target",
      tenant.organizationId ?? "",
      tenant.spaceId ?? "",
      projectId,
      installationId,
      resource.kind,
      resource.resourceId
    ]))
    .digest("hex")
    .slice(0, 40);
  const id = `marketplace-workshop-${digest}`;
  return { draftId: id, resourceId: id };
}

function workshopPackagesById(product: MarketplaceProduct): Map<string, MarketplaceWorkshopModulePackage> {
  return new Map(
    (product.content.workshopModulePackages ?? []).map((packaged) => [packaged.moduleId, packaged])
  );
}

function workshopPayloadForTarget(
  packaged: MarketplaceWorkshopModulePackage,
  projectId: string,
  functionResolutions: readonly MarketplaceFunctionResolution[]
): WorkshopDraftPayload {
  const payload = normalizeWorkshopDraftPayload(packaged.payload, {
    strict: true,
    fallbackTitle: packaged.title,
    fallbackPurpose: packaged.purpose
  });
  const resolutions = new Map(
    functionResolutions.map((resolution) => [resolution.packagedFunctionId, resolution])
  );
  return {
    ...payload,
    name: payload.name || packaged.title,
    variables: payload.variables.map((variable) => {
      if (variable.definition.kind !== "function") return variable;
      const resolution = resolutions.get(variable.definition.functionId);
      return resolution ? {
        ...variable,
        definition: {
          ...variable.definition,
          functionId: resolution.installedFunctionId,
          functionVersion: resolution.version,
        },
      } : variable;
    }),
    widgets: payload.widgets.map((widget) => {
      const functionId = typeof widget.configuration.functionId === "string"
        ? widget.configuration.functionId
        : undefined;
      const resolution = functionId ? resolutions.get(functionId) : undefined;
      return {
        ...widget,
        ...(resolution ? {
          configuration: {
            ...widget.configuration,
            functionId: resolution.installedFunctionId,
            functionVersion: resolution.version,
          }
        } : {})
      };
    })
  };
}

function sameWorkshopDraftIdentity(
  existing: WorkshopDraftRecord,
  packaged: MarketplaceWorkshopModulePackage,
  projectId: string,
  resourceId: string
): boolean {
  return existing.projectId === projectId
    && existing.resourceId === resourceId
    && existing.resourceType === WORKSHOP_RESOURCE_TYPE
    && existing.appId === packaged.appId
    && existing.title === packaged.title;
}

function sameWorkshopDraftPayload(
  existing: WorkshopDraftRecord,
  desired: WorkshopDraftRecord
): boolean {
  return existing.projectId === desired.projectId
    && existing.resourceId === desired.resourceId
    && existing.resourceType === desired.resourceType
    && existing.appId === desired.appId
    && existing.title === desired.title
    && existing.purpose === desired.purpose
    && JSON.stringify(existing.payload) === JSON.stringify(desired.payload);
}

async function readProjectResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceWorkshopResourceRuntimeContext
) {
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

function ownsWorkshopProjectResource(
  resource: { resourceType: string; metadata?: Record<string, unknown> },
  installationId: string
): boolean {
  const metadata = resource.metadata ?? {};
  return resource.resourceType === WORKSHOP_RESOURCE_TYPE
    && metadata.artifactType === "workshop"
    && metadata.marketplaceInstallationId === installationId;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
