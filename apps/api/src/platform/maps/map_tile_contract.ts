import type {MapReadScope} from "./map_read_contract.js";
export const MAP_TILE_WINDOW_BYTES=192*1024;
export interface MapTileSelection {
 layerId:string;geometryBindingId?:string;objectSetId:string;objectSetGeneratedAt:string;
 expectedMapSha256:string;expectedSourceSha256:string;
}
export interface MapTileWindowRequest extends MapTileSelection {
 z:number;x:number;y:number;offset?:number;limit?:number;
 expectedSelectionSha256?:string;expectedTileSha256?:string;expectedTotalBytes?:number;
}
export interface MapTileService {
 inspectTile(selection:MapTileSelection,scope:MapReadScope):Promise<Record<string,unknown>>;
 readTileWindow(request:MapTileWindowRequest,scope:MapReadScope):Promise<Record<string,unknown>>;
}
