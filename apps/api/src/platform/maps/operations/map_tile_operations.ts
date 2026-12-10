import type {MapOperationServices} from "./map_operations.js";
import type {MapTileSelection,MapTileWindowRequest} from "../map_tile_contract.js";
import {MAP_TILE_WINDOW_BYTES} from "../map_tile_contract.js";
import type {PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from "#shared/platform-operations";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {MapReadError,mapDigest,mapRecord,MAP_RESOURCE_TYPES} from "../map_definition.js";
import {PLATFORM_OBJECT_TILE_MAX_BYTES} from "../../objects/spatial/platform_object_tiles.js";
export const MAP_TILE_OPERATIONS={inspect:"platform.maps.layer.tiles.inspect.v1",window:"platform.maps.layer.tile.read-window.v1"} as const;
const provider="platform.maps.native-tile-selection.v1",sha={type:"string",pattern:"^[a-f0-9]{64}$"},id={type:"string",minLength:1,maxLength:512};
export function mapTileOperationContributions(services:MapOperationServices):PlatformOperationContribution[]{
 const owner={kind:"platform" as const,id:"maps",version:"1.0.0"};
 const scope=(context:PlatformOperationContext)=>({actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId!,resourceId:context.access.resourceId,resourceType:context.access.resourceType,objectAccess:context.access,signal:context.signal});
 const fingerprint=(action:string,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext)=>mapDigest({action,input,actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId,resourceId:context.access.resourceId,resourceType:context.access.resourceType});
 const current=async(context:PlatformOperationContext)=>{const maps=services.maps();if(!maps)throw new PlatformOperationError("maps_unavailable","Native Maps are unavailable.",503);return maps.read({action:"layers"},scope(context));};
 const grant=async(target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext)=>{
  if(target.kind!=="project_resource"||!MAP_RESOURCE_TYPES.includes(target.resourceType as typeof MAP_RESOURCE_TYPES[number])||target.resourceId!==context.access.resourceId||target.resourceType!==context.access.resourceType)throw new PlatformOperationError("map_target_forbidden","Map tiles require their exact active Map resource.",403);
  const result=await current(context),values={actorId:context.actor,projectId:context.access.projectId!,resourceId:context.access.resourceId!,mapSha256:result.mapSha256,sourceSha256:result.sourceSha256};
  const authority={provider,revision:mapDigest(values),values};if(requested&&mapDigest(requested)!==mapDigest(authority))throw new PlatformOperationError("map_grant_changed","Map source authority changed.",409);return authority;
 };
 return (Object.keys(MAP_TILE_OPERATIONS) as Array<keyof typeof MAP_TILE_OPERATIONS>).map(action=>{
  const native=async(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext)=>{
   const maps=services.maps(),method=action==="inspect"?maps?.inspectTile:maps?.readTileWindow;
   if(!method)throw new PlatformOperationError("map_tiles_unavailable","Native Map tile reading is unavailable.",503);
   return {requestFingerprint:fingerprint(action,input,context),...await method.call(maps,input as unknown as MapTileSelection&MapTileWindowRequest,scope(context))};
  };
  return {definition:{operationId:MAP_TILE_OPERATIONS[action].replace(/\.v1$/u,""),apiName:MAP_TILE_OPERATIONS[action],version:"1.0.0",owner,title:`Maps native tiles ${action}`,
   description:"Read an exact existing native tile snapshot bound to the current Map, Dataset source receipt and geometry. Byte windows preserve the whole tile SHA and EOF.",
   scope:"project",projectAccess:"read",resultAccess:"custom",effect:"read",execution:"sync",allowedPrincipalSources:["verified_session","api_key","mcp_oauth"],requiredPermissions:[],surfaces:["http","mcp"],
   sdk:{target:"project_resource",authority:{provider},requestPins:{expectedMapSha256:"mapSha256",expectedSourceSha256:"sourceSha256"}},inputSchema:inputSchema(action),outputSchema:outputSchema(action)},
   isReady:()=>Boolean(services.maps()?.inspectTile&&services.maps()?.readTileWindow&&services.projects()&&services.auth()?.resolveObjectSecurityPrincipal),
   authorize:(_input,context)=>safe(async()=>{await current(context);}),authorizeTarget:(target,context)=>safe(async()=>{await grant(target,undefined,context);}),resolveSdkGrant:(target,requested,context)=>safe(()=>grant(target,requested,context)),
   execute:(input,context)=>safe(()=>native(input,context)),authorizeResult:(input,saved,context)=>safe(async()=>{
    const record=mapRecord(saved);if(!record||record.requestFingerprint!==fingerprint(action,input,context))throw new PlatformOperationError("map_tile_result_forbidden","Map tile result belongs to another request or principal.",403);
    const actual=await native(input,context);if(mapDigest(record)!==mapDigest(actual))throw new PlatformOperationError("map_tile_result_changed","Native tile bytes, source or selection changed; read a current window.",409);
   })};
 });
}
function inputSchema(action:"inspect"|"window"){
 const properties:Record<string,unknown>={layerId:id,geometryBindingId:id,objectSetId:id,objectSetGeneratedAt:{type:"string",minLength:1,maxLength:128},expectedMapSha256:sha,expectedSourceSha256:sha};
 const required=["layerId","objectSetId","objectSetGeneratedAt","expectedMapSha256","expectedSourceSha256"];
 if(action==="window"){
  Object.assign(properties,{z:{type:"integer",minimum:0,maximum:22},x:{type:"integer",minimum:0,maximum:4194303},y:{type:"integer",minimum:0,maximum:4194303},offset:{type:"integer",minimum:0,maximum:Number.MAX_SAFE_INTEGER},limit:{type:"integer",minimum:1,maximum:MAP_TILE_WINDOW_BYTES},expectedSelectionSha256:sha,expectedTileSha256:sha,expectedTotalBytes:{type:"integer",minimum:0,maximum:PLATFORM_OBJECT_TILE_MAX_BYTES}});
  required.push("z","x","y");
 }
 return {type:"object",additionalProperties:false,required,properties};
}
function outputSchema(action:"inspect"|"window"){
 const bytes={type:"integer",minimum:0,maximum:PLATFORM_OBJECT_TILE_MAX_BYTES},properties:Record<string,unknown>={requestFingerprint:sha,kind:{const:action==="inspect"?"map_tile_provider":"map_tile_byte_window"},mapSha256:sha,sourceSha256:sha,selectionSha256:sha,
  layerId:id,geometryBindingId:id,objectTypeId:id,objectSetId:id,objectSetGeneratedAt:{type:"string",minLength:1,maxLength:128}};
 if(action==="inspect")properties.provider={type:"object"};
 else Object.assign(properties,{z:{type:"integer",minimum:0,maximum:22},x:{type:"integer",minimum:0,maximum:4194303},y:{type:"integer",minimum:0,maximum:4194303},mediaType:{const:"application/vnd.mapbox-vector-tile"},tileSha256:sha,totalBytes:bytes,offset:bytes,returnedBytes:{type:"integer",minimum:0,maximum:MAP_TILE_WINDOW_BYTES},contentBase64:{type:"string",maxLength:Math.ceil(MAP_TILE_WINDOW_BYTES/3)*4},eof:{type:"boolean"},nextOffset:{anyOf:[bytes,{type:"null"}]},continuation:{anyOf:[inputSchema("window"),{type:"null"}]}});
 return {type:"object",additionalProperties:false,required:Object.keys(properties),properties};
}
async function safe<T>(task:()=>Promise<T>):Promise<T>{try{return await task();}catch(error){if(error instanceof PlatformOperationError)throw error;if(error instanceof MapReadError)throw new PlatformOperationError(error.code,error.publicMessage,error.status);
 const status=(error as {status?:number})?.status;throw new PlatformOperationError("map_tile_source_unavailable","Native Map tile source or authority is unavailable.",typeof status==="number"&&status>=400&&status<=599?status:409);}}
