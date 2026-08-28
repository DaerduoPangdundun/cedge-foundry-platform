import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationBootstrapResponse
} from "#shared/applications";
import { apiGet } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import { operationalWorkshopBinding } from "../../operational-app/model/operationalApplication";

export function gothamBootstrapPath(application: PlatformApplicationSummary): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/bootstrap`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export function gothamBootstrapMatchesApplication(
  bootstrap: PlatformOperationalApplicationBootstrapResponse,
  application: PlatformApplicationSummary
): boolean {
  const binding = operationalWorkshopBinding(application);
  return Boolean(
    binding
    && bootstrap.application?.applicationId === application.applicationId
    && bootstrap.scope.projectId === binding.projectId
    && bootstrap.scope.resourceId === binding.resourceId
    && bootstrap.scope.resourceType === binding.resourceType
  );
}

export async function loadGothamBootstrap(
  application: PlatformApplicationSummary,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationBootstrapResponse> {
  const path = gothamBootstrapPath(application);
  if (!path) throw new Error("The selected application does not have a supported operational runtime binding.");
  return apiGet<PlatformOperationalApplicationBootstrapResponse>(path, { signal });
}
