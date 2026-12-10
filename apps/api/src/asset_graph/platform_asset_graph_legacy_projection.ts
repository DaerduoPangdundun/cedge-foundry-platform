import type {AipModelAccessContext} from "../aip_control/aip_model_access.js";
import type {PlatformAssetGraphServiceRequest} from "../core/runtime/platform_runtime_services.js";
import type {AssetGraphProjectionRequest} from "./platform_asset_graph_read_contract.js";
import {assetGraphReadError} from "./platform_asset_graph_projection_authority.js";
const consumers = new WeakMap<object, AipModelAccessContext>();
/** In-process transport capability; a JSON request cannot supply or serialize original credential authority. */
export function bindAssetGraphReadConsumer<T extends object>(request: T, consumer: AipModelAccessContext): T {consumers.set(request, consumer); return request;}
export function assetGraphLegacyProjectionRequest(request: PlatformAssetGraphServiceRequest, scope?: "live" | "latest_persisted"): AssetGraphProjectionRequest {
  const consumer = consumers.get(request), selection = request.projectScope;
  if (!consumer || !selection?.projectId || !selection.organizationId || !selection.spaceId) return assetGraphReadError();
  if (request.persist) return assetGraphReadError("Project graph persistence requires a dedicated native publication contract.", 409);
  return {projectId: selection.projectId, organizationId: selection.organizationId, spaceId: selection.spaceId,
    ...(selection.resourceId ? {resourceId: selection.resourceId, resourceType: selection.resourceType} : {}), consumer, selection: {scope: scope ?? "live"}};
}
export function publicLegacyAssetGraphResult<T extends {kernel?: unknown; storage?: unknown; provenance: {visibility?: unknown}; query?: {visibility?: unknown}}>(value: T): T {
  const result = {...value, provenance: {...value.provenance}};
  delete result.kernel; delete result.storage; delete result.provenance.visibility;
  if (result.query) {result.query = {...result.query}; delete result.query.visibility;}
  return result;
}
