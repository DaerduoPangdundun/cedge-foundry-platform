import type {
  MarketplaceOntologyEditAuthorization,
  MarketplaceUninstallJob,
  MarketplaceUninstallRequest,
  MarketplaceUninstallResource
} from "#shared/marketplace";
import type { PlatformOntologyAuthorization } from "../../core/runtime/platform_runtime_services.js";

export class MarketplaceUninstallOntologyAuthorizationError extends Error {
  readonly status = 403;
}

export function marketplaceUninstallRequiresOntologyEdit(
  resources: readonly MarketplaceUninstallResource[]
): boolean {
  return resources.some((resource) =>
    resource.kind === "ontology_object_type" || resource.kind === "action_type"
  );
}

export function requireMarketplaceUninstallOntologyAuthorization(
  requestedBy: string,
  resources: readonly MarketplaceUninstallResource[],
  authorization: PlatformOntologyAuthorization | undefined,
  authorizedAt: string
): MarketplaceOntologyEditAuthorization | undefined {
  if (!marketplaceUninstallRequiresOntologyEdit(resources)) return undefined;
  const actor = requestedBy.trim();
  if (
    !actor
    || !authorization
    || authorization.principalId !== actor
    || (authorization.source !== "verified_session" && authorization.source !== "api_key")
    || !authorization.capabilities.edit
  ) {
    throw new MarketplaceUninstallOntologyAuthorizationError(
      "marketplace uninstall containing ontology resources requires verified ontology edit capability"
    );
  }
  return {
    principalId: actor,
    source: authorization.source,
    authorizedAt
  };
}

export function requireRecordedMarketplaceUninstallOntologyAuthorization(
  job: MarketplaceUninstallJob,
  request: MarketplaceUninstallRequest | undefined
): void {
  if (!marketplaceUninstallRequiresOntologyEdit(job.resources)) return;
  const jobAuthorization = job.ontologyEditAuthorization;
  const requestAuthorization = request?.ontologyEditAuthorization;
  if (
    !request
    || request.uninstallId !== job.uninstallId
    || request.installationId !== job.installationId
    || request.projectId !== job.projectId
    || request.requestedBy !== job.requestedBy
    || !sameOntologyResources(job.resources, request.resources)
    || !jobAuthorization
    || !requestAuthorization
    || jobAuthorization.principalId !== job.requestedBy
    || requestAuthorization.principalId !== job.requestedBy
    || jobAuthorization.source !== requestAuthorization.source
    || jobAuthorization.authorizedAt !== requestAuthorization.authorizedAt
  ) {
    throw new MarketplaceUninstallOntologyAuthorizationError(
      "marketplace uninstall ontology cleanup requires matching persisted ontology edit authorization evidence"
    );
  }
}

function sameOntologyResources(
  left: readonly MarketplaceUninstallResource[],
  right: readonly MarketplaceUninstallResource[]
): boolean {
  const ontologyKeys = (resources: readonly MarketplaceUninstallResource[]) => resources
    .filter((resource) => resource.kind === "ontology_object_type" || resource.kind === "action_type")
    .map((resource) => `${resource.kind}:${resource.resourceId}`)
    .sort();
  const leftKeys = ontologyKeys(left);
  const rightKeys = ontologyKeys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index]);
}
