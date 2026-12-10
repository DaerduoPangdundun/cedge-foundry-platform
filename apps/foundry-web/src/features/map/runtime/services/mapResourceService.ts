import type {
  PlatformSavedObjectSetListResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type {
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  PlatformProjectResourceUpdateRequest
} from "#shared/projects";
import {
  apiFetch,
  apiGet,
  apiPatch,
  apiPost
} from "../../../../shared/api";
import {
  loadAllProjectResourceFiles,
  loadAllProjectResources
} from "../../../../shared/projectResourcePagination";
import { MAP_OVERLAY_RESOURCE_TYPE } from "../../model/overlays/mapOverlays";
import { MAP_RESOURCE_TYPE } from "../../model/resource/mapResource";
import { measureMapPerformance } from "./mapPerformance";

const MAP_RESOURCE_RETRY_DELAYS_MS = [250, 1_000, 3_000] as const;
const MAP_RESOURCE_MAX_RETRY_DELAY_MS = 5_000;
const MAP_RESOURCE_TRANSIENT_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

type RetriableApiError = {
  status?: unknown;
  retryAfterMs?: unknown;
};

export function loadMapResource(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceResponse> {
  return measureMapPerformance(
    "resource",
    { operation: "get" },
    () => apiGet<PlatformProjectResourceResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
      { signal }
    ),
    (response) => ({
      resourceType: response.resource.resourceType,
      status: response.resource.status
    })
  );
}

export async function loadMapResourceWithRetry(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceResponse> {
  return withMapReadRetry(
    () => loadMapResource(projectId, resourceId, signal),
    signal
  );
}

export async function withMapReadRetry<T>(
  load: () => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await load();
    } catch (error) {
      const delayMs = mapResourceRetryDelayMs(error, attempt);
      if (delayMs === null || signal?.aborted) throw error;
      await waitForMapResourceRetry(delayMs, signal);
    }
  }
}

export function mapResourceRetryDelayMs(error: unknown, attempt: number): number | null {
  const fallbackDelay = MAP_RESOURCE_RETRY_DELAYS_MS[attempt];
  if (fallbackDelay === undefined || isAbortError(error)) return null;
  const candidate = error && typeof error === "object"
    ? error as RetriableApiError
    : null;
  const status = typeof candidate?.status === "number" ? candidate.status : undefined;
  if (status !== undefined && !MAP_RESOURCE_TRANSIENT_STATUSES.has(status)) return null;
  const retryAfterMs = typeof candidate?.retryAfterMs === "number"
    && Number.isFinite(candidate.retryAfterMs)
    && candidate.retryAfterMs >= 0
    ? candidate.retryAfterMs
    : 0;
  return Math.min(
    MAP_RESOURCE_MAX_RETRY_DELAY_MS,
    Math.max(fallbackDelay, retryAfterMs)
  );
}

function waitForMapResourceRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timeoutId = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      globalThis.clearTimeout(timeoutId);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export async function loadMapResources(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  const resources = await measureMapPerformance(
    "resource",
    { operation: "list" },
    () => loadMapResourcePages(projectId, MAP_RESOURCE_TYPE, signal),
    (listed) => ({ resourceCount: listed.length })
  );
  return resources
    .filter((resource) => (
      resource.resourceType === MAP_RESOURCE_TYPE
      && resource.status !== "deleted"
    ))
    .sort((left, right) => (
      Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
      || left.name.localeCompare(right.name)
    ));
}

export async function loadMapOverlayResources(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return measureMapPerformance(
    "overlay_catalog",
    { operation: "list" },
    async () => (await loadMapResourcePages(
      projectId,
      MAP_OVERLAY_RESOURCE_TYPE,
      signal
    )).filter((resource) => (
      resource.projectId === projectId
      && resource.resourceType === MAP_OVERLAY_RESOURCE_TYPE
      && resource.status === "active"
    )),
    (resources) => ({ overlayCount: resources.length })
  );
}

export async function loadMapProjectFileResources(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  const supportedTypes = ["upload-files", "dataset", "pipeline-output"];
  const pages = await Promise.all(supportedTypes.map((resourceType) => (
    loadMapResourcePages(projectId, resourceType, signal)
  )));
  const unique = new Map<string, PlatformProjectResourceRecord>();
  pages.flat().forEach((resource) => unique.set(resource.resourceId, resource));
  return Array.from(unique.values());
}

async function loadMapResourcePages(
  projectId: string,
  resourceType: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: `Map project resources (${resourceType})`,
    filters: { resourceType },
    projectId,
    signal
  });
}

export async function loadMapResourceFiles(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceFileListResponse> {
  return loadAllProjectResourceFiles({
    context: "Map project resource files",
    maxFiles: 5_000,
    projectId,
    resourceId,
    signal
  });
}

export async function loadMapResourceFileText(
  projectId: string,
  resourceId: string,
  fileId: string,
  signal?: AbortSignal
): Promise<string> {
  const response = await apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files/${encodeURIComponent(fileId)}`,
    { signal }
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export function loadMapSavedObjectSets(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformSavedObjectSetListResponse> {
  const params = new URLSearchParams({
    projectId,
    scope: "project",
    limit: "100"
  });
  return apiGet<PlatformSavedObjectSetListResponse>(
    `/api/object-sets/saved?${params.toString()}`,
    { signal }
  );
}

export function loadMapSavedObjectSetPage(
  projectId: string,
  objectSetId: string,
  cursor?: string,
  signal?: AbortSignal
): Promise<PlatformSavedObjectSetResponse> {
  const params = new URLSearchParams({
    projectId,
    scope: "project",
    objectIdsLimit: "100"
  });
  if (cursor) params.set("objectIdsCursor", cursor);
  return apiGet<PlatformSavedObjectSetResponse>(
    `/api/object-sets/saved/${encodeURIComponent(objectSetId)}?${params.toString()}`,
    { signal }
  );
}

export function createMapResource(
  projectId: string,
  body: PlatformProjectResourceCreateRequest
): Promise<PlatformProjectResourceResponse> {
  return apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources`,
    body
  );
}

export function updateMapResource(
  projectId: string,
  resourceId: string,
  body: PlatformProjectResourceUpdateRequest
): Promise<PlatformProjectResourceResponse> {
  return apiPatch<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
    body
  );
}

export function copyMapResource(projectId: string, resourceId: string, body: { name: string; mapState: unknown }) {
  return apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/map-copies`,
    body
  );
}
