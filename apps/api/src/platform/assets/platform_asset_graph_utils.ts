import type {
  PlatformAssetGraphVisibilityRequest
} from "#shared/asset-graph";
import { normalizePlatformPrincipal } from "../identity/access/platform_principal.js";
import { VISIBILITY_MODES } from "./platform_asset_ontology_schema.js";

export function boundedAssetGraphLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value ?? 100) : 100, 500));
}

export function boundedAssetGraphDepth(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value ?? 3) : 3, 8));
}

export function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

export function normalizeAssetGraphVisibilityRequest(
  request?: PlatformAssetGraphVisibilityRequest
): Required<Pick<PlatformAssetGraphVisibilityRequest, "mode">> & Pick<PlatformAssetGraphVisibilityRequest, "principal"> {
  const mode = request?.mode && VISIBILITY_MODES.includes(request.mode) ? request.mode : "full";
  const principal = normalizePlatformPrincipal(request?.principal);
  return {
    mode,
    ...(principal ? { principal } : {})
  };
}
