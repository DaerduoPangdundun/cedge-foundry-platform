import type {PlatformObjectTileSnapshotWitness} from "../objects/spatial/platform_object_tile_witness.js";
import {withOntologyNativeSourceReceipt} from "../../ontology/sources/ontology_object_source_authority.js";
import {createHash} from "node:crypto";
import type {PlatformObjectQueryRequest,PlatformObjectFilterExpression} from "#shared/objects";
import type {MapReadScope} from "./map_read_contract.js";
import {MAP_TILE_WINDOW_BYTES,type MapTileSelection,type MapTileService} from "./map_tile_contract.js";
import {mapDenied,mapDigest} from "./map_definition.js";
import {mapSourceAuthority,refreshMapScope,type MapServiceDependencies} from "./map_source_authority.js";
import {geometryBinding,layerFilter} from "./map_layer_selection.js";
import {validatePlatformObjectTileCoordinate} from "../objects/spatial/platform_object_tiles.js";

// Explicitly omit only transport pagination and the native server-owned security digest.
function businessQuery(query:Readonly<PlatformObjectQueryRequest>){
 const {limit:_limit,cursor:_cursor,objectIdsLimit:_idsLimit,objectIdsCursor:_idsCursor,securityContextDigest:_security,...business}=query;
 // The native tile owner treats a project-scoped request with no explicit
 // scope as project scope. Preserve explicit global/all and resource fences.
 return {...business,...(business.scope===undefined&&business.projectId?{scope:"project" as const}:{})};
}
export function createMapTileService(deps:MapServiceDependencies):MapTileService {
 async function withSelection<T>(request:MapTileSelection,scope:MapReadScope,read:(selected: {source:Awaited<ReturnType<typeof mapSourceAuthority>>;selection:{objectSetId:string;objectSetGeneratedAt:string;bindingIds:string[]};witness:PlatformObjectTileSnapshotWitness;identity:Record<string,unknown>;authorize:()=>Promise<void>;finish:()=>Promise<void>})=>Promise<T>):Promise<T>{
  const source=await mapSourceAuthority(deps,scope);
  if(request.expectedMapSha256!==source.mapSha256||request.expectedSourceSha256!==source.sourceSha256)return mapDenied("Map tile source selection changed.",409);
  const layer=source.sources.find(item=>item.plan.id===request.layerId);
  if(!layer?.available||!layer.type)return mapDenied("The exact Map tile layer is unavailable.",404);
  const type=layer.type;
  const result=await withOntologyNativeSourceReceipt({objects:source.objects,projects:source.projects},{registry:source.metadata.registry,types:[type],access:source.current.dataAccess,projectAccess:source.current.authority.projectAccess},async receipt=>{
  const geometry=geometryBinding(layer,request.geometryBindingId);
  if(geometry.searchable!==true)return mapDenied("Map tiles require a published Searchable geometry binding.",422);
  let filterExpression=layerFilter(layer,geometry);
  if(layer.membership){
   const membership:PlatformObjectFilterExpression={kind:"object_ids",objectIds:[...layer.membership.objectIds]};
   filterExpression=filterExpression?{kind:"group",operator:"and",clauses:[filterExpression,membership]}:membership;
  }
  const expected:PlatformObjectQueryRequest={objectTypeId:type.id,projectId:scope.projectId,scope:"project",...(filterExpression?{filterExpression}:{})};
  const selection={objectSetId:request.objectSetId,objectSetGeneratedAt:request.objectSetGeneratedAt,bindingIds:[geometry.bindingId]};
  // Native IO fences renew original credentials/current target ACL. The strict
  // Dataset receipt encloses IO; its full index/files/schema proof is followed
  // by the final Map/source check below instead of recursively replayed here.
  const reauthorize=async()=>{const after=await refreshMapScope(deps,scope);if(after.authoritySha256!==source.current.authoritySha256||mapDigest(after.authority.project)!==mapDigest(source.current.authority.project))return mapDenied("Map tile original source or authority changed.",409);};
  if(!source.objects.readExistingObjectTileSnapshotWitness)return mapDenied("Native tile selection witness is unavailable.",503);
  const witness=await source.objects.readExistingObjectTileSnapshotWitness(selection,source.current.dataAccess,{signal:scope.signal,authorize:reauthorize});
  if(!witness||witness.objectTypeId!==type.id||mapDigest(businessQuery(witness.query))!==mapDigest(expected))return mapDenied("Native tile snapshot does not represent this exact Map layer query and membership.",409);
  const selectionSha256=mapDigest({mapSha256:source.mapSha256,sourceSha256:source.sourceSha256,layerId:layer.plan.id,geometryBindingId:geometry.bindingId,
   objectSetId:witness.objectSetId,objectSetGeneratedAt:witness.generatedAt,recordSha256:witness.recordSha256,membershipSha256:witness.membershipSha256,nativeSourceSha256:receipt.sourceSha256,producerViewSha256:receipt.producerViewSha256});
  const identity={layerId:layer.plan.id,geometryBindingId:geometry.bindingId,objectTypeId:type.id,objectSetId:witness.objectSetId,
   objectSetGeneratedAt:witness.generatedAt,mapSha256:source.mapSha256,sourceSha256:source.sourceSha256,selectionSha256};
  return read({source,selection,witness,identity,authorize:reauthorize,finish:async()=>{await witness.revalidate();await reauthorize();scope.signal?.throwIfAborted();}});
  });
  const final=await mapSourceAuthority(deps,scope);if(final.deliverySha256!==source.deliverySha256)return mapDenied("Map tile sources or current authority changed during native IO.",409);scope.signal?.throwIfAborted();return result;
 }
 return {
  async inspectTile(request,scope){
   return withSelection(request,scope,async selected=>{
   const objects=selected.source.objects;
   if(!objects.readExistingObjectTileProvider)return mapDenied("Native tile provider is unavailable.",503);
   const provider=await objects.readExistingObjectTileProvider(selected.selection,selected.source.current.dataAccess,{signal:scope.signal,authorize:selected.authorize});
   if(!provider||provider.provider.objectSetId!==request.objectSetId||provider.provider.objectSetGeneratedAt!==request.objectSetGeneratedAt)return mapDenied("Native tile provider changed its snapshot.",409);
   await selected.finish();return {kind:"map_tile_provider",...selected.identity,provider:provider.provider};
   });
  },
  async readTileWindow(request,scope){
   validatePlatformObjectTileCoordinate(request.z,request.x,request.y);
   const offset=request.offset??0,limit=request.limit??MAP_TILE_WINDOW_BYTES;
   if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>MAP_TILE_WINDOW_BYTES)return mapDenied("Map tile window requires a safe byte offset and at most 192 KiB.",400);
   if(offset>0&&(!request.expectedSelectionSha256||!request.expectedTileSha256||!Number.isSafeInteger(request.expectedTotalBytes)))return mapDenied("Continuing a Map tile requires its exact source, whole SHA and byte count.",400);
   return withSelection(request,scope,async selected=>{
   if(request.expectedSelectionSha256&&request.expectedSelectionSha256!==selected.identity.selectionSha256)return mapDenied("Map tile selection changed.",409);
   if(!selected.source.objects.objectTile)return mapDenied("Native tile byte reader is unavailable.",503);
   const tile=await selected.source.objects.objectTile({...selected.selection,z:request.z,x:request.x,y:request.y},selected.source.current.dataAccess,{signal:scope.signal,authorize:selected.authorize});
   if(!tile||tile.objectSetGeneratedAt!==request.objectSetGeneratedAt)return mapDenied("Native tile byte snapshot is unavailable.",409);
   const bytes=tile.content,totalBytes=bytes.byteLength,tileSha256=createHash("sha256").update(bytes).digest("hex");
   if(request.expectedTileSha256&&request.expectedTileSha256!==tileSha256||request.expectedTotalBytes!==undefined&&request.expectedTotalBytes!==totalBytes)return mapDenied("Whole native tile content changed between windows.",409);
   if(offset>totalBytes)return mapDenied("Map tile byte offset is past EOF.",416);
   const window=bytes.subarray(offset,Math.min(totalBytes,offset+limit)),next=offset+window.byteLength,eof=next===totalBytes;
   await selected.finish();
   return {kind:"map_tile_byte_window",...selected.identity,z:request.z,x:request.x,y:request.y,mediaType:"application/vnd.mapbox-vector-tile",
    tileSha256,totalBytes,offset,returnedBytes:window.byteLength,contentBase64:Buffer.from(window).toString("base64"),eof,nextOffset:eof?null:next,
    continuation:eof?null:{layerId:selected.identity.layerId,geometryBindingId:selected.identity.geometryBindingId,objectSetId:request.objectSetId,objectSetGeneratedAt:request.objectSetGeneratedAt,
     expectedMapSha256:selected.identity.mapSha256,expectedSourceSha256:selected.identity.sourceSha256,expectedSelectionSha256:selected.identity.selectionSha256,expectedTileSha256:tileSha256,expectedTotalBytes:totalBytes,z:request.z,x:request.x,y:request.y,offset:next,limit}};
   });
  }
 };
}
