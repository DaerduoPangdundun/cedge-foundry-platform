import type {
  MarketplaceInstallRequest,
  MarketplaceInstallationPreflightIssue,
  MarketplaceProductInstallationMode,
  MarketplaceResolvedInstallationTarget
} from "#shared/marketplace";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  marketplaceProjectAccess,
  type MarketplaceProjectAccessRuntimeContext
} from "../core/marketplace_project_access.js";

export interface MarketplaceInstallationTargetRuntimeContext
  extends MarketplaceProjectAccessRuntimeContext {
  projectResources?: Pick<PlatformProjectService, "getResource">;
}

export interface MarketplaceInstallationTargetResolution {
  target: MarketplaceResolvedInstallationTarget;
  issues: MarketplaceInstallationPreflightIssue[];
}

/** Resolve destination controls only from the authenticated tenant and project boundary. */
export async function resolveMarketplaceInstallationTarget(
  request: MarketplaceInstallRequest,
  projectId: string,
  tenant: PlatformTenantScope,
  context: MarketplaceInstallationTargetRuntimeContext,
  installationMode: MarketplaceProductInstallationMode = "production"
): Promise<MarketplaceInstallationTargetResolution> {
  const folderId = safeOptionalId(request.target?.folderId);
  const requestedOntologyId = safeOptionalId(request.target?.ontologyId);
  const ontologyId = requestedOntologyId ?? `ri.ontology.main.ontology.${projectId}`;
  const securityMarkingIds = uniqueStrings(request.target?.securityMarkingIds);
  const installationSuffix = safeOptionalLabel(request.target?.installationSuffix, 40);
  const ontologyInstallPrefix = safeOptionalLabel(request.target?.ontologyInstallPrefix, 40);
  const ontologyInstallPrefixMode = request.target?.ontologyInstallPrefixMode === "display_and_api_name"
    ? "display_and_api_name" as const
    : "display_name" as const;
  const access = folderId || securityMarkingIds.length
    ? marketplaceProjectAccess(context)
    : context.projectAccess;
  const target: MarketplaceResolvedInstallationTarget = {
    projectId,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    ...(folderId ? { folderId } : {}),
    ontologyId,
    ...(securityMarkingIds.length ? { securityMarkingIds } : {}),
    ...(installationSuffix ? { installationSuffix } : {}),
    ...(ontologyInstallPrefix ? { ontologyInstallPrefix, ontologyInstallPrefixMode } : {}),
    ...(request.target?.lockProject === true && installationMode !== "bootstrap"
      ? { lockProject: true }
      : {}),
    preserveSourceOntologyApiNames: request.target?.preserveSourceOntologyApiNames === true
  };
  const issues: MarketplaceInstallationPreflightIssue[] = [];

  if (requestedOntologyId && requestedOntologyId !== `ri.ontology.main.ontology.${projectId}`) {
    issues.push({
      code: "installation_target_ontology_invalid",
      message: `Target Ontology '${requestedOntologyId}' is outside project '${projectId}'.`
    });
  }

  if (request.target?.installationSuffix !== undefined && !installationSuffix) {
    issues.push({
      code: "installation_target_suffix_invalid",
      message: "Installation suffix must be 1-40 printable characters."
    });
  }
  if (request.target?.ontologyInstallPrefix !== undefined && !ontologyInstallPrefix) {
    issues.push({
      code: "ontology_install_prefix_invalid",
      message: "Ontology install prefix must be 1-40 printable characters."
    });
  } else if (
    ontologyInstallPrefix
    && ontologyInstallPrefixMode === "display_and_api_name"
    && !/^[A-Za-z][A-Za-z0-9_]*$/u.test(ontologyInstallPrefix)
  ) {
    issues.push({
      code: "ontology_install_prefix_invalid",
      message: "An Ontology API-name prefix must start with a letter and contain only letters, numbers, or underscores."
    });
  }

  const grantedMarkings = new Set(uniqueStrings(access?.actorMarkingIds));
  const forbiddenMarkings = securityMarkingIds.filter((markingId) => !grantedMarkings.has(markingId));
  if (forbiddenMarkings.length) {
    issues.push({
      code: "installation_target_security_marking_forbidden",
      message: `The acting principal is not granted target security markings: ${forbiddenMarkings.join(", ")}.`
    });
  }

  if (folderId) {
    if (!context.projectResources?.getResource) {
      issues.push({
        code: "installation_target_registry_unavailable",
        message: "Target folder selection requires the project resource registry."
      });
    } else {
      try {
        const resource = (await context.projectResources.getResource(projectId, folderId, access!)).resource;
        if (
          resource.projectId !== projectId
          || resource.kind !== "folder"
          || resource.status === "archived"
          || resource.status === "deleted"
        ) {
          issues.push({
            code: "installation_target_folder_not_found",
            message: `Target folder '${folderId}' is not an active folder in project '${projectId}'.`
          });
        }
      } catch {
        issues.push({
          code: "installation_target_folder_not_found",
          message: `Target folder '${folderId}' was not found in project '${projectId}'.`
        });
      }
    }
  }
  return { target, issues };
}

function safeOptionalId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized && /^[A-Za-z0-9_.:-]+$/u.test(normalized) ? normalized : undefined;
}

function safeOptionalLabel(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized && normalized.length <= maxLength && !/[\u0000-\u001f\u007f]/u.test(normalized)
    ? normalized
    : undefined;
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean))].sort();
}
