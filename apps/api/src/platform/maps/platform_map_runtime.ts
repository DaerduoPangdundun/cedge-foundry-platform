import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
  PlatformMapBasemapCatalogResponse,
  PlatformMapBasemapDefinition
} from "#shared/map-basemaps";
import type {
  PlatformRuntimeDependencyProbe,
  PlatformRuntimeDependencyProbeResult
} from "../../core/runtime/diagnostics/platform_runtime_dependency_health.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

export const PLATFORM_MAP_RUNTIME_POLICY_PATH_ENV = "PLATFORM_MAP_RUNTIME_POLICY_PATH";
const DEFAULT_POLICY_PATH = "config/platform-map-runtime.json";
const POLICY_SCHEMA_VERSION = "platform.map-runtime-policy/v4";
const HEALTH_SCHEMA_VERSION = "platform.map-runtime-health/v1";
const MAX_TILE_PROBES = 32;
const TILE_PROBE_CONCURRENCY = 4;

export interface PlatformMapRuntimePolicy {
  schemaVersion: typeof POLICY_SCHEMA_VERSION;
  policyPath: string;
  upstream: {
    baseUrlEnvironmentVariable: string;
    defaultBaseUrl: string;
    timeoutMs: number;
    healthPath: string;
    catalogPath: string;
  };
  tileSources: string[];
  baseMaps: {
    defaultId: string;
    entries: PlatformMapBasemapDefinition[];
  };
  objectTileSource: string;
  objectTileCache: {
    browserMaxAgeSeconds: number;
    staleWhileRevalidateSeconds: number;
  };
  fontStacks: string[];
  tileProbes: PlatformMapTileProbe[];
  geocoding?: PlatformMapGeocodingPolicy;
}

export interface PlatformMapTileProbe {
  source: string;
  z: number;
  x: number;
  y: number;
  minimumBytes: number;
}

interface PlatformMapGeocodingPolicyBase {
  baseUrlEnvironmentVariable: string;
  defaultBaseUrl: string;
  timeoutMs: number;
  limit: number;
  countryCodes: string[];
  language?: string;
}

export type PlatformMapGeocodingPolicy =
  | (PlatformMapGeocodingPolicyBase & {
      provider: "mapbox-v6";
      accessTokenEnvironmentVariable: string;
    })
  | (PlatformMapGeocodingPolicyBase & {
      provider: "nominatim-v1";
      userAgentEnvironmentVariable: string;
    });

export interface PlatformMapRuntimeHealth {
  schemaVersion: typeof HEALTH_SCHEMA_VERSION;
  status: "ready" | "degraded" | "unavailable";
  checkedAt: string;
  latencyMs: number;
  configuredTileSources: number;
  configuredFontStacks: number;
  catalogTileSources: number;
  catalogFontStacks: number;
  missingTileSources: string[];
  missingFontStacks: string[];
  configuredTileProbes: number;
  failedTileProbes: string[];
  reason?: string;
}

let cachedPolicy: PlatformMapRuntimePolicy | undefined;

export function platformMapRuntimePolicy(): PlatformMapRuntimePolicy {
  if (cachedPolicy) return cachedPolicy;
  const configuredPath = process.env[PLATFORM_MAP_RUNTIME_POLICY_PATH_ENV]?.trim() || DEFAULT_POLICY_PATH;
  const policyPath = resolve(process.cwd(), configuredPath);
  cachedPolicy = parsePlatformMapRuntimePolicy(
    JSON.parse(readFileSync(policyPath, "utf8")) as unknown,
    policyPath
  );
  return cachedPolicy;
}

export function parsePlatformMapRuntimePolicy(value: unknown, policyPath = "<memory>"): PlatformMapRuntimePolicy {
  const record = requiredRecord(value, "map runtime policy");
  if (record.schemaVersion !== POLICY_SCHEMA_VERSION) {
    throw new Error(`map runtime policy schemaVersion must be ${POLICY_SCHEMA_VERSION}`);
  }
  const upstream = requiredRecord(record.upstream, "map runtime policy upstream");
  const timeoutMs = requiredInteger(upstream.timeoutMs, "map runtime policy upstream.timeoutMs");
  if (timeoutMs < 100 || timeoutMs > 30_000) {
    throw new Error("map runtime policy upstream.timeoutMs must be between 100 and 30000");
  }
  const defaultBaseUrl = httpUrl(
    requiredText(upstream.defaultBaseUrl, "map runtime policy upstream.defaultBaseUrl"),
    "map runtime policy upstream.defaultBaseUrl"
  );
  const tileSources = identifierArray(record.tileSources, "map runtime policy tileSources");
  const baseMaps = parseBasemapPolicy(record.baseMaps, tileSources);
  const objectTileSource = requiredText(
    record.objectTileSource,
    "map runtime policy objectTileSource"
  );
  if (!/^[a-zA-Z0-9_.-]+$/u.test(objectTileSource)) {
    throw new Error("map runtime policy objectTileSource must be a source identifier");
  }
  if (tileSources.includes(objectTileSource)) {
    throw new Error("map runtime policy objectTileSource must not be a publicly proxied tileSource");
  }
  const objectTileCache = requiredRecord(
    record.objectTileCache,
    "map runtime policy objectTileCache"
  );
  const browserMaxAgeSeconds = boundedInteger(
    objectTileCache.browserMaxAgeSeconds,
    "map runtime policy objectTileCache.browserMaxAgeSeconds",
    0,
    300
  );
  const staleWhileRevalidateSeconds = boundedInteger(
    objectTileCache.staleWhileRevalidateSeconds,
    "map runtime policy objectTileCache.staleWhileRevalidateSeconds",
    0,
    3_600
  );
  const tileProbes = tileProbeArray(record.tileProbes, "map runtime policy tileProbes");
  if (tileProbes.some((probe) => !tileSources.includes(probe.source))) {
    throw new Error("map runtime policy tileProbes must reference configured tileSources");
  }
  const geocoding = parseGeocodingPolicy(record.geocoding);
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    policyPath,
    upstream: {
      baseUrlEnvironmentVariable: environmentVariableName(
        requiredText(
          upstream.baseUrlEnvironmentVariable,
          "map runtime policy upstream.baseUrlEnvironmentVariable"
        )
      ),
      defaultBaseUrl,
      timeoutMs,
      healthPath: absolutePath(upstream.healthPath, "map runtime policy upstream.healthPath"),
      catalogPath: absolutePath(upstream.catalogPath, "map runtime policy upstream.catalogPath")
    },
    tileSources,
    baseMaps,
    objectTileSource,
    objectTileCache: {
      browserMaxAgeSeconds,
      staleWhileRevalidateSeconds
    },
    fontStacks: textArray(record.fontStacks, "map runtime policy fontStacks"),
    tileProbes,
    ...(geocoding ? { geocoding } : {})
  };
}

export function platformMapBasemapCatalog(
  policy = platformMapRuntimePolicy()
): PlatformMapBasemapCatalogResponse {
  return {
    schemaVersion: "platform.map-basemap-catalog/v1",
    defaultId: policy.baseMaps.defaultId,
    basemaps: policy.baseMaps.entries.map((entry) => ({ ...entry }))
  };
}

export function platformMapRuntimeBaseUrl(policy = platformMapRuntimePolicy()): URL {
  const configured = process.env[policy.upstream.baseUrlEnvironmentVariable]?.trim() || policy.upstream.defaultBaseUrl;
  return new URL(httpUrl(configured, policy.upstream.baseUrlEnvironmentVariable));
}

export function platformMapGeocodingCredential(
  policy = platformMapRuntimePolicy()
): string | undefined {
  const geocoding = policy.geocoding;
  const environmentVariable = geocoding?.provider === "mapbox-v6"
    ? geocoding.accessTokenEnvironmentVariable
    : geocoding?.userAgentEnvironmentVariable;
  return environmentVariable ? process.env[environmentVariable]?.trim() || undefined : undefined;
}

export function platformMapGeocodingBaseUrl(
  policy = platformMapRuntimePolicy()
): URL | undefined {
  const geocoding = policy.geocoding;
  if (!geocoding) return undefined;
  const configured = process.env[geocoding.baseUrlEnvironmentVariable]?.trim()
    || geocoding.defaultBaseUrl;
  return new URL(httpUrl(configured, geocoding.baseUrlEnvironmentVariable));
}

export async function inspectPlatformMapRuntime(
  policy = platformMapRuntimePolicy(),
  now: () => Date = () => new Date(),
  clock: () => number = () => performance.now()
): Promise<PlatformMapRuntimeHealth> {
  const startedAt = clock();
  const checkedAt = now().toISOString();
  try {
    const baseUrl = platformMapRuntimeBaseUrl(policy);
    const [healthResponse, catalogResponse] = await Promise.all([
      fetch(new URL(policy.upstream.healthPath, baseUrl), {
        signal: AbortSignal.timeout(policy.upstream.timeoutMs)
      }),
      fetch(new URL(policy.upstream.catalogPath, baseUrl), {
        signal: AbortSignal.timeout(policy.upstream.timeoutMs)
      })
    ]);
    if (!healthResponse.ok || !catalogResponse.ok) {
      return unavailableHealth(
        policy,
        checkedAt,
        elapsedMs(clock, startedAt),
        `upstream_status:${healthResponse.status}/${catalogResponse.status}`
      );
    }
    const catalog = requiredRecord(await catalogResponse.json(), "Martin catalog");
    const tiles = requiredRecord(catalog.tiles, "Martin catalog tiles");
    const fonts = requiredRecord(catalog.fonts, "Martin catalog fonts");
    const requiredTileSources = [...policy.tileSources, policy.objectTileSource];
    const missingTileSources = requiredTileSources.filter((source) => !(source in tiles));
    const missingFontStacks = policy.fontStacks.filter((font) => !(font in fonts));
    const failedTileProbes = missingTileSources.length
      ? policy.tileProbes.map(tileProbeIdentity)
      : (await mapWithConcurrency(policy.tileProbes, TILE_PROBE_CONCURRENCY, async (probe) => {
          const response = await fetch(
            new URL(`/${probe.source}/${probe.z}/${probe.x}/${probe.y}`, baseUrl),
            { signal: AbortSignal.timeout(policy.upstream.timeoutMs) }
          );
          if (!response.ok) return tileProbeIdentity(probe);
          const bytes = await response.arrayBuffer();
          return bytes.byteLength >= probe.minimumBytes ? undefined : tileProbeIdentity(probe);
        })).filter((identity): identity is string => Boolean(identity));
    const catalogIncomplete = missingTileSources.length > 0 || missingFontStacks.length > 0;
    const contentIncomplete = failedTileProbes.length > 0;
    return {
      schemaVersion: HEALTH_SCHEMA_VERSION,
      status: catalogIncomplete || contentIncomplete ? "degraded" : "ready",
      checkedAt,
      latencyMs: elapsedMs(clock, startedAt),
      configuredTileSources: requiredTileSources.length,
      configuredFontStacks: policy.fontStacks.length,
      catalogTileSources: Object.keys(tiles).length,
      catalogFontStacks: Object.keys(fonts).length,
      missingTileSources,
      missingFontStacks,
      configuredTileProbes: policy.tileProbes.length,
      failedTileProbes,
      ...(catalogIncomplete
        ? { reason: "catalog_contract_incomplete" }
        : contentIncomplete
          ? { reason: "tile_content_contract_incomplete" }
          : {})
    };
  } catch (error) {
    return unavailableHealth(
      policy,
      checkedAt,
      elapsedMs(clock, startedAt),
      error instanceof Error ? error.message : String(error)
    );
  }
}

export function platformMapRuntimeDependencyProbe(
  policy = platformMapRuntimePolicy()
): PlatformRuntimeDependencyProbe {
  return {
    id: "map-tile-service",
    kind: "tile_service",
    required: false,
    run: async (): Promise<PlatformRuntimeDependencyProbeResult> => {
      const health = await inspectPlatformMapRuntime(policy);
      return {
        status: health.status === "ready"
          ? "ready"
          : health.status === "degraded"
            ? "degraded"
            : "unavailable",
        ...(health.status === "ready"
          ? {}
          : {
              reason: "probe_failed" as const,
              message: health.reason ?? "map tile service contract is not ready"
            }),
        metadata: {
          policySchemaVersion: policy.schemaVersion,
          configuredTileSources: health.configuredTileSources,
          configuredFontStacks: health.configuredFontStacks,
          catalogTileSources: health.catalogTileSources,
          catalogFontStacks: health.catalogFontStacks,
          missingTileSources: health.missingTileSources.length,
          missingFontStacks: health.missingFontStacks.length,
          configuredTileProbes: health.configuredTileProbes,
          failedTileProbes: health.failedTileProbes.length
        }
      };
    }
  };
}

function unavailableHealth(
  policy: PlatformMapRuntimePolicy,
  checkedAt: string,
  latencyMs: number,
  reason: string
): PlatformMapRuntimeHealth {
  return {
    schemaVersion: HEALTH_SCHEMA_VERSION,
    status: "unavailable",
    checkedAt,
    latencyMs,
    configuredTileSources: policy.tileSources.length + 1,
    configuredFontStacks: policy.fontStacks.length,
    catalogTileSources: 0,
    catalogFontStacks: 0,
    // Object tiles are intentionally private and are not publicly proxied by
    // mapUpstreamPath, but they are still a required part of Map readiness.
    // Report them here so health consumers do not mistake an unavailable
    // upstream for a healthy basemap with only public sources missing.
    missingTileSources: [...policy.tileSources, policy.objectTileSource],
    missingFontStacks: [...policy.fontStacks],
    configuredTileProbes: policy.tileProbes.length,
    failedTileProbes: policy.tileProbes.map(tileProbeIdentity),
    reason: reason.replace(/\s+/g, " ").trim().slice(0, 500) || "probe_failed"
  };
}

function elapsedMs(clock: () => number, startedAt: number): number {
  return Math.max(0, Math.round(clock() - startedAt));
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}

function requiredInteger(value: unknown, field: string): number {
  if (!Number.isInteger(value)) throw new Error(`${field} must be an integer`);
  return value as number;
}

function absolutePath(value: unknown, field: string): string {
  const path = requiredText(value, field);
  if (!/^\/[A-Za-z0-9/_-]*$/.test(path)) throw new Error(`${field} must be a bounded absolute path`);
  return path;
}

function environmentVariableName(value: string): string {
  if (!/^[A-Z][A-Z0-9_]{2,100}$/.test(value)) {
    throw new Error("map runtime policy upstream.baseUrlEnvironmentVariable must be an uppercase environment variable name");
  }
  return value;
}

function httpUrl(value: string, field: string): string {
  const url = new URL(value.endsWith("/") ? value : `${value}/`);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${field} must be an HTTP(S) URL without embedded credentials`);
  }
  return url.toString();
}

function identifierArray(value: unknown, field: string): string[] {
  const values = textArray(value, field);
  if (values.some((item) => !/^[a-z][a-z0-9_]{1,100}$/.test(item))) {
    throw new Error(`${field} must contain only lower-case platform identifiers`);
  }
  return values;
}

function textArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.length) throw new Error(`${field} must be a non-empty array`);
  const values = value.map((item, index) => requiredText(item, `${field}[${index}]`));
  if (new Set(values).size !== values.length) throw new Error(`${field} must not contain duplicates`);
  return values;
}

function parseBasemapPolicy(
  value: unknown,
  tileSources: readonly string[]
): PlatformMapRuntimePolicy["baseMaps"] {
  const record = requiredRecord(value, "map runtime policy baseMaps");
  if (!Array.isArray(record.entries) || !record.entries.length || record.entries.length > 50) {
    throw new Error("map runtime policy baseMaps.entries must contain between 1 and 50 entries");
  }
  const entries = record.entries.map((value, index): PlatformMapBasemapDefinition => {
    const field = `map runtime policy baseMaps.entries[${index}]`;
    const entry = requiredRecord(value, field);
    const id = requiredText(entry.id, `${field}.id`);
    if (!/^[a-z][a-z0-9_.-]{1,100}$/u.test(id)) {
      throw new Error(`${field}.id must be a bounded lower-case identifier`);
    }
    const label = requiredText(entry.label, `${field}.label`);
    if (label.length > 100) throw new Error(`${field}.label must not exceed 100 characters`);
    const labels = parseBasemapLabels(entry.labels, `${field}.labels`);
    if (entry.kind === "platform-vector") {
      if (entry.theme !== "light" && entry.theme !== "dark") {
        throw new Error(`${field}.theme must be light or dark`);
      }
      return { id, label, ...(labels ? { labels } : {}), kind: entry.kind, theme: entry.theme };
    }
    if (entry.kind !== "raster") {
      throw new Error(`${field}.kind must be platform-vector or raster`);
    }
    const source = requiredText(entry.source, `${field}.source`);
    if (!tileSources.includes(source)) {
      throw new Error(`${field}.source must reference a configured tileSource`);
    }
    const tileSize = requiredInteger(entry.tileSize, `${field}.tileSize`);
    if (tileSize !== 256 && tileSize !== 512) {
      throw new Error(`${field}.tileSize must be 256 or 512`);
    }
    const minZoom = boundedInteger(entry.minZoom, `${field}.minZoom`, 0, 19);
    const maxZoom = boundedInteger(entry.maxZoom, `${field}.maxZoom`, 0, 19);
    if (minZoom > maxZoom) throw new Error(`${field}.minZoom must not exceed maxZoom`);
    const attribution = optionalText(entry.attribution);
    if (attribution && attribution.length > 500) {
      throw new Error(`${field}.attribution must not exceed 500 characters`);
    }
    return {
      id, label, ...(labels ? { labels } : {}), kind: entry.kind, source, tileSize, minZoom, maxZoom,
      ...(attribution ? { attribution } : {})
    };
  });
  const ids = entries.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) {
    throw new Error("map runtime policy baseMaps.entries must not contain duplicate ids");
  }
  const defaultId = requiredText(record.defaultId, "map runtime policy baseMaps.defaultId");
  if (!ids.includes(defaultId)) {
    throw new Error("map runtime policy baseMaps.defaultId must reference a configured basemap");
  }
  return { defaultId, entries };
}

function parseBasemapLabels(value: unknown, field: string): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  const record = requiredRecord(value, field);
  const entries = Object.entries(record);
  if (!entries.length || entries.length > 20) {
    throw new Error(`${field} must contain between 1 and 20 locale labels`);
  }
  return Object.fromEntries(entries.map(([locale, value]) => {
    if (!/^[a-z]{2}(?:-[A-Z]{2})?$/u.test(locale)) {
      throw new Error(`${field} keys must be bounded language tags`);
    }
    const label = requiredText(value, `${field}.${locale}`);
    if (label.length > 100) throw new Error(`${field}.${locale} must not exceed 100 characters`);
    return [locale, label];
  }));
}

function parseGeocodingPolicy(value: unknown): PlatformMapGeocodingPolicy | undefined {
  if (value === undefined || value === null) return undefined;
  const record = requiredRecord(value, "map runtime policy geocoding");
  if (record.provider !== "mapbox-v6" && record.provider !== "nominatim-v1") {
    throw new Error(
      "map runtime policy geocoding.provider must be mapbox-v6 or nominatim-v1"
    );
  }
  const timeoutMs = boundedInteger(
    record.timeoutMs,
    "map runtime policy geocoding.timeoutMs",
    100,
    30_000
  );
  const limit = boundedInteger(record.limit, "map runtime policy geocoding.limit", 1, 10);
  const countryCodes = optionalTextArray(
    record.countryCodes,
    "map runtime policy geocoding.countryCodes"
  );
  if (countryCodes.some((code) => !/^[a-z]{2}$/u.test(code))) {
    throw new Error("map runtime policy geocoding.countryCodes must contain ISO alpha-2 codes");
  }
  const language = optionalText(record.language);
  if (language && !/^[a-z]{2}(?:-[A-Z]{2})?$/u.test(language)) {
    throw new Error("map runtime policy geocoding.language must be a bounded language tag");
  }
  const base = {
    baseUrlEnvironmentVariable: environmentVariableName(
      requiredText(
        record.baseUrlEnvironmentVariable,
        "map runtime policy geocoding.baseUrlEnvironmentVariable"
      )
    ),
    defaultBaseUrl: httpUrl(
      requiredText(record.defaultBaseUrl, "map runtime policy geocoding.defaultBaseUrl"),
      "map runtime policy geocoding.defaultBaseUrl"
    ),
    timeoutMs,
    limit,
    countryCodes,
    ...(language ? { language } : {})
  };
  if (record.provider === "mapbox-v6") {
    return {
      ...base,
      provider: record.provider,
      accessTokenEnvironmentVariable: environmentVariableName(
        requiredText(
          record.accessTokenEnvironmentVariable,
          "map runtime policy geocoding.accessTokenEnvironmentVariable"
        )
      )
    };
  }
  return {
    ...base,
    provider: record.provider,
    userAgentEnvironmentVariable: environmentVariableName(
      requiredText(
        record.userAgentEnvironmentVariable,
        "map runtime policy geocoding.userAgentEnvironmentVariable"
      )
    )
  };
}

function optionalTextArray(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  const values = value.map((item, index) => requiredText(item, `${field}[${index}]`));
  if (new Set(values).size !== values.length) throw new Error(`${field} must not contain duplicates`);
  return values;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function tileProbeArray(value: unknown, field: string): PlatformMapTileProbe[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_TILE_PROBES) {
    throw new Error(`${field} must contain between 1 and ${MAX_TILE_PROBES} entries`);
  }
  const probes = value.map((item, index) => {
    const probe = requiredRecord(item, `${field}[${index}]`);
    const source = requiredText(probe.source, `${field}[${index}].source`);
    if (!/^[a-z][a-z0-9_]{1,100}$/.test(source)) {
      throw new Error(`${field}[${index}].source must be a lower-case platform identifier`);
    }
    const z = boundedInteger(probe.z, `${field}[${index}].z`, 0, 22);
    const maximumCoordinate = (2 ** z) - 1;
    return {
      source,
      z,
      x: boundedInteger(probe.x, `${field}[${index}].x`, 0, maximumCoordinate),
      y: boundedInteger(probe.y, `${field}[${index}].y`, 0, maximumCoordinate),
      minimumBytes: boundedInteger(probe.minimumBytes, `${field}[${index}].minimumBytes`, 1, 10_000_000)
    };
  });
  const identities = probes.map(tileProbeIdentity);
  if (new Set(identities).size !== identities.length) throw new Error(`${field} must not contain duplicates`);
  return probes;
}

function boundedInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  const integer = requiredInteger(value, field);
  if (integer < minimum || integer > maximum) {
    throw new Error(`${field} must be between ${minimum} and ${maximum}`);
  }
  return integer;
}

function tileProbeIdentity(probe: PlatformMapTileProbe): string {
  return `${probe.source}/${probe.z}/${probe.x}/${probe.y}`;
}
