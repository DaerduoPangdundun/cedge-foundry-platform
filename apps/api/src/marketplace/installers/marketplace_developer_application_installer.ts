import type {
  MarketplaceInstallationPreflightIssue,
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { marketplaceResourceKey } from "../packages/marketplace_resource_manifest.js";
import {
  marketplaceInstallationParentFolderId,
  marketplaceProjectAccess,
  type MarketplaceProjectAccessRuntimeContext,
} from "../core/marketplace_project_access.js";
import { developerApplicationHostingInputId } from "../products/marketplace_product_authoring.js";

export interface MarketplaceDeveloperApplicationRuntimeContext extends MarketplaceProjectAccessRuntimeContext {
  developerApplications?: DeveloperApplicationService;
}

export async function preflightMarketplaceDeveloperApplications(
  product: MarketplaceProduct,
  inputValues: Record<string, string>,
  context: MarketplaceDeveloperApplicationRuntimeContext
): Promise<MarketplaceInstallationPreflightIssue[]> {
  const packages = product.content.developerApplicationPackages ?? [];
  if (!packages.length) return [];
  if (!context.developerApplications) {
    return [{
      code: "developer_application_registry_unavailable",
      message: "Developer Application outputs require the Developer Console application registry."
    }];
  }
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  for (const packaged of packages) {
    if (!packaged.applicationId.trim() || packaged.package?.schemaVersion !== 1) {
      issues.push({
        code: "developer_application_definition_invalid",
        message: "A Developer Application output does not contain a supported portable package."
      });
      continue;
    }
    const website = packaged.package.website;
    if (!website) continue;
    const field = website.domainType === "custom_domain" ? "customDomain" : "subdomain";
    const inputId = developerApplicationHostingInputId(packaged.applicationId, field);
    if (!inputValues[inputId]?.trim()) {
      issues.push({
        code: website.domainType === "custom_domain"
          ? "developer_application_custom_domain_missing"
          : "developer_application_host_missing",
        inputId,
        message: website.domainType === "custom_domain"
          ? `Developer Application '${packaged.package.application.displayName}' requires a target custom domain.`
          : `Developer Application '${packaged.package.application.displayName}' requires a target Foundry hosting subdomain.`
      });
    }
  }
  return issues;
}

export async function materializeMarketplaceDeveloperApplications(
  product: MarketplaceProduct,
  installationId: string,
  projectId: string,
  inputValues: Record<string, string>,
  tenant: PlatformTenantScope,
  context: MarketplaceDeveloperApplicationRuntimeContext,
  sourceInstallation?: MarketplaceInstallation
): Promise<ReadonlyMap<string, {
  status: "materialized" | "failed" | "pending";
  resolvedResourceId?: string;
  reason?: string;
}>> {
  const packages = product.content.developerApplicationPackages ?? [];
  const states = new Map<string, {
    status: "materialized" | "failed" | "pending";
    resolvedResourceId?: string;
    reason?: string;
  }>();
  if (!packages.length) return states;
  const service = context.developerApplications;
  if (!service) throw new Error("Developer Application registry is unavailable.");
  const access = marketplaceProjectAccess(context);
  for (const packaged of packages) {
    const parentFolderId = marketplaceInstallationParentFolderId(context, packaged.applicationId);
    const targetApplicationId = sourceInstallation?.resourceStates?.find((state) =>
      state.kind === "developer_application"
      && state.resourceId === packaged.applicationId
      && state.status === "materialized"
    )?.resolvedResourceId;
    const website = packaged.package.website;
    const subdomain = website?.domainType === "enrollment_subdomain"
      ? inputValues[developerApplicationHostingInputId(packaged.applicationId, "subdomain")]?.trim()
      : undefined;
    const customDomain = website?.domainType === "custom_domain"
      ? inputValues[developerApplicationHostingInputId(packaged.applicationId, "customDomain")]?.trim()
      : undefined;
    const installed = await service.installMarketplacePackage({
      projectId,
      installationId,
      package: packaged.package,
      ...(parentFolderId
        ? { parentFolderId }
        : {}),
      ...(context.installationTarget?.ontologyId
        ? { ontologyId: context.installationTarget.ontologyId }
        : {}),
      ...(context.installationTarget?.securityMarkingIds?.length
        ? { securityMarkingIds: context.installationTarget.securityMarkingIds }
        : {}),
      ...(targetApplicationId ? { targetApplicationId } : {}),
      ...(subdomain ? { subdomain } : {}),
      ...(customDomain ? { customDomain } : {})
    }, {
      actor: access.actor!,
      actorGroups: access.actorGroups,
      actorPermissions: access.actorPermissions,
      ...(access.actorMarkingIds?.length ? { actorMarkingIds: access.actorMarkingIds } : {}),
      projectId,
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId
    });
    states.set(marketplaceResourceKey("developer_application", packaged.applicationId), {
      status: "materialized",
      resolvedResourceId: installed.application.applicationId
    });
  }
  return states;
}

export async function marketplaceDeveloperApplicationTemplateParameters(
  product: MarketplaceProduct,
  states: ReadonlyMap<string, { resolvedResourceId?: string }>,
  projectId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceDeveloperApplicationRuntimeContext
): Promise<{
  APPLICATION_CLIENT_ID: string;
  APPLICATION_PACKAGE_NAME: string;
  APPLICATION_RID: string;
} | undefined> {
  const packaged = product.content.developerApplicationPackages?.[0];
  const service = context.developerApplications;
  if (!packaged || !service) return undefined;
  const applicationId = states.get(
    marketplaceResourceKey("developer_application", packaged.applicationId)
  )?.resolvedResourceId;
  if (!applicationId) return undefined;
  const access = marketplaceProjectAccess(context);
  const serviceContext = {
    actor: access.actor!,
    actorGroups: access.actorGroups,
    actorPermissions: access.actorPermissions,
    ...(access.actorMarkingIds?.length ? { actorMarkingIds: access.actorMarkingIds } : {}),
    projectId,
    ...tenant
  };
  const [application, clients] = await Promise.all([
    service.get(applicationId, serviceContext),
    service.listAuthorizationClients(applicationId, 1, serviceContext)
  ]);
  if (!application || !clients[0]) return undefined;
  return {
    APPLICATION_CLIENT_ID: clients[0].clientId,
    APPLICATION_PACKAGE_NAME: application.slug,
    APPLICATION_RID: `ri.developer-applications.${projectId}.${application.applicationId}`
  };
}
