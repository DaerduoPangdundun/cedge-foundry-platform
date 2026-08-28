import { ApiError, apiGet } from "../../shared/api";
import type {
  PlatformProjectListResponse,
  PlatformProjectRecord,
  PlatformProjectResponse
} from "../../shared/types";

function normalizedProjectId(projectId: string | null | undefined): string | null {
  const value = projectId?.trim();
  return value || null;
}

function projectMatchesId(project: PlatformProjectRecord, projectId: string): boolean {
  return project.projectId === projectId;
}

export function workspaceProjectDirectoryReloadDelayMs(error: unknown, attempt: number): number {
  if (error instanceof ApiError && error.retryAfterMs !== undefined) {
    return Math.min(60_000, Math.max(1_000, error.retryAfterMs));
  }
  return Math.min(30_000, 1_000 * (2 ** Math.max(0, attempt - 1)));
}

/**
 * Load the visible project directory and, for an explicit deep link, resolve
 * that project directly when the directory request is unavailable or paged
 * without the requested project. The detail route remains tenant/permission
 * scoped by the API; an unresolved project is never synthesized locally.
 */
export async function loadWorkspaceProjectDirectory(
  routeProjectId?: string | null,
  options: { signal?: AbortSignal } = {}
): Promise<PlatformProjectRecord[]> {
  const get = <T>(path: string) => options.signal
    ? apiGet<T>(path, { signal: options.signal })
    : apiGet<T>(path);
  let projects: PlatformProjectRecord[] = [];
  let directoryError: unknown;
  try {
    const response = await get<PlatformProjectListResponse>("/api/projects");
    projects = response.items ?? [];
  } catch (error) {
    directoryError = error;
    // A direct project lookup below can still recover an authorized deep link.
  }

  const requestedProjectId = normalizedProjectId(routeProjectId);
  if (!requestedProjectId) {
    if (directoryError) throw directoryError;
    return projects;
  }
  if (projects.some((project) => projectMatchesId(project, requestedProjectId))) {
    return projects;
  }

  try {
    const response = await get<PlatformProjectResponse>(`/api/projects/${encodeURIComponent(requestedProjectId)}`);
    if (response.project) return [...projects, response.project];
  } catch (error) {
    if (directoryError) throw directoryError;
    // Keep the directory result. The caller will fail closed if the project
    // is not visible to the current session.
  }
  if (directoryError) throw directoryError;
  return projects;
}
