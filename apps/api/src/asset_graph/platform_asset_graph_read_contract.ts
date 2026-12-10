import type {PlatformAssetGraphNode, PlatformAssetGraphEdge, PlatformAssetGraphResponse, PlatformAssetKind} from "#shared/asset-graph";
import type {AipModelAccessContext} from "../aip_control/aip_model_access.js";
export interface AssetGraphProjectionRequest {
  organizationId: string; spaceId: string; projectId: string; resourceId?: string; resourceType?: string;
  consumer: AipModelAccessContext;
  selection?: {scope?: "live" | "latest_persisted"; expectedRevision?: string};
}
export interface AssetGraphProjectionCoverage {
  complete: boolean;
  supportedKinds: PlatformAssetKind[];
  unsupportedKinds: PlatformAssetKind[];
  limitations: string[];
}
export interface AssetGraphProjectProjection {
  projectId: string; revision: string; graph: PlatformAssetGraphResponse; coverage: AssetGraphProjectionCoverage;
}
export type AssetGraphPublicNode = Pick<PlatformAssetGraphNode, "id" | "kind" | "sourceId" | "label" | "status">;
export type AssetGraphPublicEdge = Pick<PlatformAssetGraphEdge, "id" | "from" | "to" | "kind" | "label">;
