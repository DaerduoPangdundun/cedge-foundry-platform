import type {PlatformObjectAggregationMetric,PlatformObjectSetAccessRequest} from "#shared/objects";
import type {SpatialBounds} from "#shared/spatial";
import type {MapTileService} from "./map_tile_contract.js";
export interface MapReadScope {actor:string;organizationId:string;spaceId:string;projectId:string;resourceId?:string;resourceType?:string;objectAccess:PlatformObjectSetAccessRequest;signal?:AbortSignal}
export interface MapReadPins {expectedMapSha256?:string;expectedSourceSha256?:string}
export type MapReadRequest = ({action:"catalog";limit?:number}|{action:"inspect"}|{action:"layers"}
 | {action:"features";layerId:string;geometryBindingId?:string;bounds?:SpatialBounds;limit?:number;cursor?:string}
 | {action:"aggregate";layerId:string;geometryBindingId?:string;bounds?:SpatialBounds;metric:PlatformObjectAggregationMetric}) & MapReadPins;
export interface MapReadResponse {kind:"map_read";action:MapReadRequest["action"];mapSha256:string;sourceSha256:string;value:Record<string,unknown>}
export interface PlatformMapService extends Partial<MapTileService> {read(request:MapReadRequest,scope:MapReadScope):Promise<MapReadResponse>}
