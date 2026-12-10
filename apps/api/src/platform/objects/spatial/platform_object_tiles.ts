import { createHash } from "node:crypto";
import {createBoundedHttpResponseReader} from "#shared/http-response";
import type {PlatformObjectReadExecutionOptions} from "../../../core/runtime/services/platform_runtime_object_services.js";
const tileResponseReader=createBoundedHttpResponseReader();
export const PLATFORM_OBJECT_TILE_MAX_BYTES=16*1024*1024;
import {assertNativeObjectTilePayload} from "./platform_object_tile_payload.js";
import {
  PLATFORM_MAP_OBJECT_TILE_FEATURE_LIMIT,
  PLATFORM_MAP_OBJECT_TILE_MAX_ZOOM,
  PLATFORM_MAP_OBJECT_TILE_MIN_ZOOM,
  PLATFORM_MAP_OBJECT_TILE_SOURCE_LAYER,
  type PlatformMapObjectTileCoverage,
  type PlatformMapObjectTileProviderResponse
} from "#shared/map-object-tiles";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectProviderRegistryResponse
} from "../../../core/runtime/platform_runtime_services.js";
import {
  platformMapRuntimeBaseUrl,
  platformMapRuntimePolicy
} from "../../maps/platform_map_runtime.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import type { PlatformObjectSetIndexRecord } from "../index/platform_object_index_persistence.js";
import type {
  PlatformMapObjectTileReadRequest,
  PlatformMapObjectTileReadResult
} from "#shared/map-object-tiles";

export class PlatformObjectTileError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export function platformObjectTileCacheControl(): string {
  const cache = platformMapRuntimePolicy().objectTileCache;
  return [
    "private",
    `max-age=${cache.browserMaxAgeSeconds}`,
    `stale-while-revalidate=${cache.staleWhileRevalidateSeconds}`
  ].join(", ");
}

export function platformMapObjectTileProviderResponse(
  objectSet: PlatformObjectSetIndexRecord,
  rawBindingIds: string[],
  coverage: PlatformMapObjectTileCoverage,
  access?: PlatformObjectSetAccessRequest
): PlatformMapObjectTileProviderResponse {
  assertPlatformObjectSetTileScope(objectSet, access);
  const objectTypeId = objectSet.objectTypeId?.trim();
  if (!objectTypeId) {
    throw new PlatformObjectTileError("Object tile provider requires one object type", 400);
  }
  const bindingIds = platformObjectTileBindingIds(rawBindingIds);
  if (objectSet.total > 0 && coverage.spatialFeatures === 0) {
    throw new PlatformObjectTileError("Object tile binding has no indexed spatial features", 409);
  }
  const providerId = createHash("sha256")
    .update(`${objectSet.objectSetId}\0${bindingIds.join("\0")}`)
    .digest("hex")
    .slice(0, 24);
  const sourceId = `object-tiles-${providerId}`;
  const query = platformObjectTileScopeQuery(access);
  query.set("objectSetVersion", objectSet.generatedAt);
  const suffix = query.size ? `?${query.toString()}` : "";
  const refreshAfterSeconds = Math.max(
    1,
    platformMapRuntimePolicy().objectTileCache.browserMaxAgeSeconds
  );
  return {
    ok: true,
    kind: "map_object_tile_provider",
    generatedAt: new Date().toISOString(),
    provider: {
      providerId,
      objectSetId: objectSet.objectSetId,
      objectSetGeneratedAt: objectSet.generatedAt,
      objectTypeId,
      bindingIds,
      sourceId,
      sourceLayer: PLATFORM_MAP_OBJECT_TILE_SOURCE_LAYER,
      urlTemplate: `/api/object-tiles/${encodeURIComponent(objectSet.objectSetId)}/${encodePlatformObjectTileBindingSet(bindingIds)}/{z}/{x}/{y}.mvt${suffix}`,
      minZoom: PLATFORM_MAP_OBJECT_TILE_MIN_ZOOM,
      maxZoom: PLATFORM_MAP_OBJECT_TILE_MAX_ZOOM,
      featureLimit: PLATFORM_MAP_OBJECT_TILE_FEATURE_LIMIT,
      refreshAfterSeconds,
      coverage
    }
  };
}

export function platformObjectTileBindingIds(values: readonly string[]): string[] {
  const bindingIds = [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort();
  if (!bindingIds.length || bindingIds.length > 32) {
    throw new PlatformObjectTileError("Object Tile provider requires between 1 and 32 spatial bindings", 400);
  }
  return bindingIds;
}

export function assertPlatformObjectTileBindingsSearchable(
  objectTypeId: string,
  bindingIds: readonly string[],
  registry: PlatformObjectProviderRegistryResponse | undefined
): void {
  const searchableBindingIds = new Set(
    (registry?.providers ?? [])
      .filter((provider) => provider.objectTypeId === objectTypeId)
      .flatMap((provider) => [
        ...(provider.spatial?.pointBindings ?? [])
          .filter((binding) => binding.searchable === true)
          .map((binding) => binding.bindingId),
        ...(provider.spatial?.shapeBindings ?? [])
          .filter((binding) => binding.searchable === true)
          .map((binding) => binding.bindingId)
      ])
  );
  const requested = platformObjectTileBindingIds(bindingIds);
  const unavailable = requested.filter((bindingId) => !searchableBindingIds.has(bindingId));
  if (unavailable.length) {
    throw new PlatformObjectTileError(
      `Object Tile bindings require published Searchable geometry: ${unavailable.join(", ")}`,
      409
    );
  }
}

export function encodePlatformObjectTileBindingSet(bindingIds: readonly string[]): string {
  return Buffer.from(JSON.stringify(platformObjectTileBindingIds(bindingIds)), "utf8").toString("base64url");
}

export function decodePlatformObjectTileBindingSet(value: string): string[] {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== "string")) {
      throw new Error("invalid binding set");
    }
    return platformObjectTileBindingIds(parsed);
  } catch (error) {
    if (error instanceof PlatformObjectTileError) throw error;
    throw new PlatformObjectTileError("Object Tile binding set is invalid", 400);
  }
}

export function assertPlatformObjectSetTileScope(
  objectSet: PlatformObjectSetIndexRecord,
  access?: PlatformObjectSetAccessRequest
): void {
  const requestScope = normalizedScope(objectSet.request);
  const accessScope = normalizedScope(access);
  if (
    requestScope.projectId !== accessScope.projectId
    || requestScope.resourceId !== accessScope.resourceId
    || requestScope.resourceType !== accessScope.resourceType
    || requestScope.scope !== accessScope.scope
  ) {
    throw new PlatformObjectTileError("Object tile provider was not materialized for this access scope", 404);
  }
}

export function validatePlatformObjectTileCoordinate(z: number, x: number, y: number): void {
  if (!Number.isInteger(z) || z < PLATFORM_MAP_OBJECT_TILE_MIN_ZOOM || z > PLATFORM_MAP_OBJECT_TILE_MAX_ZOOM) {
    throw new PlatformObjectTileError("Object tile zoom is out of range", 400);
  }
  const dimension = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= dimension || y >= dimension) {
    throw new PlatformObjectTileError("Object tile coordinate is out of range", 400);
  }
}

export async function readPlatformObjectSetTileFromMartin(
  request: PlatformMapObjectTileReadRequest,
  namespace: string,
  tenantScope: PlatformTenantScope,
  objectSet: PlatformObjectSetIndexRecord,
  options:PlatformObjectReadExecutionOptions={}
): Promise<PlatformMapObjectTileReadResult> {
  options.signal?.throwIfAborted();await options.authorize?.();options.signal?.throwIfAborted();
  validatePlatformObjectTileCoordinate(request.z, request.x, request.y);
  const tenant = platformTenantScope(tenantScope);
  const policy = platformMapRuntimePolicy();
  const upstream = new URL(
    `/${policy.objectTileSource}/${request.z}/${request.x}/${request.y}`,
    platformMapRuntimeBaseUrl(policy)
  );
  upstream.searchParams.set("organizationId", tenant.organizationId);
  upstream.searchParams.set("spaceId", tenant.spaceId);
  upstream.searchParams.set("namespace", namespace);
  upstream.searchParams.set("objectSetId", request.objectSetId);
  upstream.searchParams.set("objectSetGeneratedAt", objectSet.generatedAt);
  const securityContextDigest = objectSet.request.securityContextDigest?.trim();
  if (!securityContextDigest) {
    throw new PlatformObjectTileError("Object tile authorization context is unavailable", 404);
  }
  upstream.searchParams.set("securityContextDigest", securityContextDigest);
  upstream.searchParams.set("bindingIds", JSON.stringify(platformObjectTileBindingIds(request.bindingIds)));
  let response: Response;
  const timeout=AbortSignal.timeout(policy.upstream.timeoutMs),signal=options.signal?AbortSignal.any([options.signal,timeout]):timeout;
  try {
    response = await fetch(upstream, {
      signal,redirect:"error"
    });
  } catch {
    if(options.signal?.aborted)options.signal.throwIfAborted();
    throw new PlatformObjectTileError("Martin Object Tile service is unavailable", 502);
  }
  if (!response.ok && response.status !== 204) {
    await response.body?.cancel().catch(()=>undefined);
    throw new PlatformObjectTileError(
      response.status === 404
        ? "Martin Object Tile source is not registered"
        : `Martin Object Tile request failed (${response.status})`,
      response.status === 404 ? 503 : 502
    );
  }
  const content=await tileResponseReader.bytes(response,PLATFORM_OBJECT_TILE_MAX_BYTES,"Object tile",{signal});
  await options.authorize?.();options.signal?.throwIfAborted();
  const mediaType=response.headers.get("content-type")?.split(";",1)[0]?.trim().toLowerCase();
  if(mediaType&&!["application/vnd.mapbox-vector-tile","application/x-protobuf","application/protobuf","application/octet-stream"].includes(mediaType))
    throw new PlatformObjectTileError("Martin returned a non-vector tile media type",502);
  assertNativeObjectTilePayload(content);
  return {
    content,
    objectSetGeneratedAt: objectSet.generatedAt,
    ...(response.headers.get("etag") ? { etag: response.headers.get("etag") ?? undefined } : {})
  };
}

function platformObjectTileScopeQuery(access?: PlatformObjectSetAccessRequest): URLSearchParams {
  const params = new URLSearchParams();
  const scope = normalizedScope(access);
  if (scope.projectId) params.set("projectId", scope.projectId);
  if (scope.resourceId) params.set("resourceId", scope.resourceId);
  if (scope.resourceType) params.set("resourceType", scope.resourceType);
  if (scope.scope === "all") params.set("scope", "all");
  return params;
}

function normalizedScope(value?: {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: "all" | "global" | "project";
}): {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope: "all" | "global" | "project";
} {
  const projectId = text(value?.projectId);
  const resourceId = text(value?.resourceId);
  const resourceType = text(value?.resourceType);
  return {
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    scope: value?.scope ?? (projectId ? "project" : "global")
  };
}

function text(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
