import type {
  PlatformAssetEdgeKind,
  PlatformAssetGraphLineageRequest,
  PlatformAssetGraphQueryRequest,
  PlatformAssetGraphQueryScope,
  PlatformAssetGraphSource,
  PlatformAssetGraphTraversalDirection,
  PlatformAssetGraphVisibilityMode,
  PlatformAssetGraphVisibilityRequest,
  PlatformAssetKind,
  PlatformAssetImpactRequest
} from "#shared/asset-graph";
import { platformAssetGraphSchema } from "../platform/assets/platform_asset_ontology.js";

const ASSET_GRAPH_SCHEMA = platformAssetGraphSchema();
const ASSET_GRAPH_NODE_KINDS = new Set(ASSET_GRAPH_SCHEMA.nodeKinds.map((descriptor) => descriptor.kind));
const ASSET_GRAPH_EDGE_KINDS = new Set(ASSET_GRAPH_SCHEMA.edgeKinds.map((descriptor) => descriptor.kind));
const ASSET_GRAPH_SOURCES = new Set(ASSET_GRAPH_SCHEMA.nodeKinds.map((descriptor) => descriptor.owningRegistry));
const ASSET_GRAPH_SCOPES = new Set(["live", "latest_persisted"]);
const ASSET_GRAPH_DIRECTIONS = new Set(["upstream", "downstream", "both"]);
const ASSET_GRAPH_VISIBILITY_MODES = new Set(ASSET_GRAPH_SCHEMA.visibility.modes);
const MAX_ASSET_GRAPH_LIMIT = 5_000;
const MAX_ASSET_GRAPH_DEPTH = 64;

export interface AssetGraphParameterValidation {
  ok: boolean;
  errors: string[];
}

export type AssetGraphParameterErrorBody = {
  error: "invalid asset graph query parameters";
  errors: string[];
};

export interface AssetGraphBuildRouteRequest {
  locale?: string;
  limit: number;
  persist?: boolean;
  visibility?: PlatformAssetGraphVisibilityRequest;
}

export interface AssetGraphValidationRouteRequest extends AssetGraphBuildRouteRequest {
  scope?: PlatformAssetGraphQueryScope;
}

export function assetGraphParameterError(
  validation: AssetGraphParameterValidation
): AssetGraphParameterErrorBody {
  return {
    error: "invalid asset graph query parameters",
    errors: validation.errors
  };
}

export function validateAssetGraphParams(
  params: URLSearchParams,
  options: { nodeKinds?: boolean; edgeKinds?: boolean; sources?: boolean; direction?: boolean }
): AssetGraphParameterValidation {
  const errors: string[] = [];
  validateEnum(params, ["scope"], ASSET_GRAPH_SCOPES, errors);
  validateEnum(params, ["visibility", "visibilityMode"], ASSET_GRAPH_VISIBILITY_MODES, errors);
  validatePositiveInteger(params, ["limit"], MAX_ASSET_GRAPH_LIMIT, errors);
  validatePositiveInteger(params, ["depth"], MAX_ASSET_GRAPH_DEPTH, errors);
  if (options.nodeKinds) validateEnumList(params, ["kind", "nodeKind", "nodeKinds"], ASSET_GRAPH_NODE_KINDS, errors);
  if (options.edgeKinds) validateEnumList(params, ["edgeKind", "edgeKinds"], ASSET_GRAPH_EDGE_KINDS, errors);
  if (options.sources) validateEnumList(params, ["source", "sources"], ASSET_GRAPH_SOURCES, errors);
  if (options.direction) validateEnum(params, ["direction"], ASSET_GRAPH_DIRECTIONS, errors);
  return { ok: errors.length === 0, errors };
}

export function assetGraphBuildRouteRequest(
  url: URL,
  visibility?: PlatformAssetGraphVisibilityRequest
): AssetGraphBuildRouteRequest {
  const locale = textParam(url.searchParams.get("locale"));
  return {
    ...(locale ? { locale } : {}),
    limit: numberParam(url.searchParams.get("limit"), 200, MAX_ASSET_GRAPH_LIMIT),
    ...(boolParam(url.searchParams.get("persist"), false) ? { persist: true } : {}),
    ...(visibility ? { visibility } : {})
  };
}

export function assetGraphValidationRouteRequest(
  url: URL,
  visibility?: PlatformAssetGraphVisibilityRequest
): AssetGraphValidationRouteRequest {
  const scope = queryScope(url.searchParams.get("scope"));
  return {
    ...assetGraphBuildRouteRequest(url, visibility),
    ...(scope ? { scope } : {})
  };
}

export function assetGraphQueryRouteRequest(
  url: URL,
  fallbackScope: PlatformAssetGraphQueryScope,
  visibility?: PlatformAssetGraphVisibilityRequest
): PlatformAssetGraphQueryRequest {
  const params = url.searchParams;
  const q = textParam(params.get("q"));
  const nodeIds = splitParams(params, "nodeId", "nodeIds");
  const nodeKinds = splitParams(params, "kind", "nodeKind", "nodeKinds");
  const edgeKinds = splitParams(params, "edgeKind", "edgeKinds");
  const sources = splitParams(params, "source", "sources");
  const sourceIds = splitParams(params, "sourceId", "sourceIds");
  const from = textParam(params.get("from"));
  const to = textParam(params.get("to"));
  return {
    scope: queryScope(params.get("scope")) ?? fallbackScope,
    ...(q ? { q } : {}),
    ...(nodeIds.length ? { nodeIds } : {}),
    ...(nodeKinds.length ? { nodeKinds: nodeKinds as PlatformAssetKind[] } : {}),
    ...(edgeKinds.length ? { edgeKinds: edgeKinds as PlatformAssetEdgeKind[] } : {}),
    ...(sources.length ? { sources: sources as PlatformAssetGraphSource[] } : {}),
    ...(sourceIds.length ? { sourceIds } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    includeNeighbors: boolParam(params.get("includeNeighbors"), true),
    ...(visibility ? { visibility } : {}),
    limit: numberParam(params.get("limit"), 100, MAX_ASSET_GRAPH_LIMIT)
  };
}

export function assetGraphLineageRouteRequest(
  url: URL,
  fallbackScope: PlatformAssetGraphQueryScope,
  visibility?: PlatformAssetGraphVisibilityRequest
): PlatformAssetGraphLineageRequest | null {
  const params = url.searchParams;
  const nodeId = textParam(params.get("nodeId")) ?? textParam(params.get("id")) ?? textParam(params.get("root"));
  if (!nodeId) return null;
  const edgeKinds = splitParams(params, "edgeKind", "edgeKinds");
  return {
    scope: queryScope(params.get("scope")) ?? fallbackScope,
    nodeId,
    direction: traversalDirection(params.get("direction"), "both"),
    depth: numberParam(params.get("depth"), 3, MAX_ASSET_GRAPH_DEPTH),
    ...(edgeKinds.length ? { edgeKinds: edgeKinds as PlatformAssetEdgeKind[] } : {}),
    includeRoot: boolParam(params.get("includeRoot"), true),
    ...(visibility ? { visibility } : {}),
    limit: numberParam(params.get("limit"), 100, MAX_ASSET_GRAPH_LIMIT)
  };
}

export function assetImpactRouteRequest(
  url: URL,
  fallbackScope: PlatformAssetGraphQueryScope,
  visibility?: PlatformAssetGraphVisibilityRequest
): PlatformAssetImpactRequest | null {
  const params = url.searchParams;
  const nodeId = textParam(params.get("nodeId")) ?? textParam(params.get("id")) ?? textParam(params.get("root"));
  if (!nodeId) return null;
  const edgeKinds = splitParams(params, "edgeKind", "edgeKinds");
  return {
    scope: queryScope(params.get("scope")) ?? fallbackScope,
    nodeId,
    direction: traversalDirection(params.get("direction"), "downstream"),
    depth: numberParam(params.get("depth"), 3, MAX_ASSET_GRAPH_DEPTH),
    ...(edgeKinds.length ? { edgeKinds: edgeKinds as PlatformAssetEdgeKind[] } : {}),
    ...(visibility ? { visibility } : {}),
    limit: numberParam(params.get("limit"), 100, MAX_ASSET_GRAPH_LIMIT)
  };
}

export function assetGraphVisibilityRequest(
  url: URL,
  principal?: PlatformAssetGraphVisibilityRequest["principal"]
): PlatformAssetGraphVisibilityRequest | undefined {
  const mode = visibilityMode(url.searchParams.get("visibility") ?? url.searchParams.get("visibilityMode"));
  return mode || principal ? {
    ...(mode ? { mode } : {}),
    ...(principal ? { principal } : {})
  } : undefined;
}

export function defaultAssetGraphQueryScope(hasPersistedAssetGraph: boolean): PlatformAssetGraphQueryScope {
  return hasPersistedAssetGraph ? "latest_persisted" : "live";
}

function numberParam(value: string | null, fallback: number, maximum: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

function textParam(value: string | null): string | undefined {
  const text = value?.trim();
  return text || undefined;
}

function boolParam(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return !["false", "0", "no"].includes(value.toLowerCase());
}

function splitParam(value: string | null): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitParams(params: URLSearchParams, ...names: string[]): string[] {
  return Array.from(new Set(names.flatMap((name) => splitParam(params.get(name)))));
}

function queryScope(value: string | null): PlatformAssetGraphQueryScope | undefined {
  return value === "live" || value === "latest_persisted" ? value : undefined;
}

function traversalDirection(
  value: string | null,
  fallback: PlatformAssetGraphTraversalDirection
): PlatformAssetGraphTraversalDirection {
  return value === "upstream" || value === "downstream" || value === "both" ? value : fallback;
}

function visibilityMode(value: string | null): PlatformAssetGraphVisibilityMode | undefined {
  return value === "full" || value === "internal" || value === "public" ? value : undefined;
}

function validateEnum(
  params: URLSearchParams,
  names: string[],
  allowed: Set<string>,
  errors: string[]
): void {
  for (const name of names) {
    const value = textParam(params.get(name));
    if (value && !allowed.has(value)) {
      errors.push(`${name} must be one of: ${Array.from(allowed).join(", ")}`);
    }
  }
}

function validatePositiveInteger(
  params: URLSearchParams,
  names: string[],
  maximum: number,
  errors: string[]
): void {
  for (const name of names) {
    const value = params.get(name);
    if (value === null || value.trim() === "") continue;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      errors.push(`${name} must be a positive integer`);
    } else if (parsed > maximum) {
      errors.push(`${name} must be at most ${maximum}`);
    }
  }
}

function validateEnumList(
  params: URLSearchParams,
  names: string[],
  allowed: Set<string>,
  errors: string[]
): void {
  for (const name of names) {
    for (const value of splitParam(params.get(name))) {
      if (!allowed.has(value)) {
        errors.push(`${name} contains unsupported value '${value}'. Allowed values: ${Array.from(allowed).join(", ")}`);
      }
    }
  }
}
