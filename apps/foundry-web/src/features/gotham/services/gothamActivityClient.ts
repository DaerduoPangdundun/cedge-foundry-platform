import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationActivityResponse
} from "#shared/applications";
import { apiGet } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import { operationalWorkshopBinding } from "../../operational-app/model/operationalApplication";

export interface GothamActivityQuery {
  limit?: number;
  from?: string;
  to?: string;
  cursor?: string;
}

export function gothamActivityPath(
  application: PlatformApplicationSummary,
  query: number | GothamActivityQuery = 100
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  const normalizedQuery = typeof query === "number" ? { limit: query } : query;
  const limit = normalizedQuery.limit ?? 100;
  const path = withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/activity`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("limit", String(Math.max(1, Math.min(Math.floor(limit), 200))));
  if (normalizedQuery.from) url.searchParams.set("from", normalizedQuery.from);
  if (normalizedQuery.to) url.searchParams.set("to", normalizedQuery.to);
  if (normalizedQuery.cursor) url.searchParams.set("cursor", normalizedQuery.cursor);
  return `${url.pathname}${url.search}`;
}

export function gothamActivityMatchesApplication(
  activity: PlatformOperationalApplicationActivityResponse,
  application: PlatformApplicationSummary
): boolean {
  const binding = operationalWorkshopBinding(application);
  return Boolean(
    binding
    && activity.applicationId === application.applicationId
    && activity.applicationVersion === application.version
    && activity.scope.projectId === binding.projectId
    && activity.scope.resourceId === binding.resourceId
    && activity.scope.resourceType === binding.resourceType
  );
}

export async function loadGothamActivity(
  application: PlatformApplicationSummary,
  signal?: AbortSignal,
  query?: GothamActivityQuery
): Promise<PlatformOperationalApplicationActivityResponse> {
  const path = gothamActivityPath(application, query ?? 100);
  if (!path) throw new Error("The selected application does not have a supported activity binding.");
  return apiGet<PlatformOperationalApplicationActivityResponse>(path, { signal });
}
