import type {PlatformMapService,MapReadRequest} from "../map_read_contract.js";
import {mapTileOperationContributions} from "./map_tile_operations.js";
import type {PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from "#shared/platform-operations";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution,type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import type {PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {MapReadError,mapDigest,mapRecord,MAP_RESOURCE_TYPES} from "../map_definition.js";
export const MAP_OPERATIONS={catalog:"platform.maps.catalog.v1",inspect:"platform.maps.inspect.v1",layers:"platform.maps.layers.list.v1",features:"platform.maps.layer.features.v1",aggregate:"platform.maps.layer.spatial.aggregate.v1"} as const;
type Action=keyof typeof MAP_OPERATIONS;
export type MapOperationServices=PlatformOperationAuthorityServices&{maps():PlatformMapService|undefined};
const provider="platform.maps.current-native-snapshot.v1",sha={type:"string",pattern:"^[a-f0-9]{64}$"};
export function mapOperationContributions(services:MapOperationServices):PlatformOperationOwnerContribution{
 const owner={kind:"platform" as const,id:"maps",version:"1.0.0"};
 const service=()=>{const maps=services.maps();if(!maps)throw new PlatformOperationError("maps_unavailable","Native Maps service is unavailable.",503);return maps;};
 const scope=(context:PlatformOperationContext)=>({actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId!,
  resourceId:context.access.resourceId,resourceType:context.access.resourceType,objectAccess:context.access,signal:context.signal});
 const fingerprint=(action:Action,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext)=>mapDigest({action,input,actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId,resourceId:context.access.resourceId,resourceType:context.access.resourceType});
 const native=async(action:Action,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext)=>({requestFingerprint:fingerprint(action,input,context),...await service().read({action,...input} as MapReadRequest,scope(context))});
 async function grant(action:Action,target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext){
  if(action==="catalog"?target.kind!=="project":target.kind!=="project_resource"||!MAP_RESOURCE_TYPES.includes(target.resourceType as typeof MAP_RESOURCE_TYPES[number])||target.resourceId!==context.access.resourceId||target.resourceType!==context.access.resourceType)
   throw new PlatformOperationError("map_target_forbidden","Maps require their real project or exact native Map resource.",403);
  const current=await native(action==="catalog"?"catalog":"layers",{},context),values={actorId:context.actor,projectId:context.access.projectId!,
   resourceId:context.access.resourceId??null,mapSha256:current.mapSha256,sourceSha256:current.sourceSha256};
  const result={provider,revision:mapDigest(values),values};if(requested&&mapDigest(requested)!==mapDigest(result))throw new PlatformOperationError("map_grant_changed","Map definition, sources or visible geometry changed; select a current grant.",409);return result;
 }
 return {owner,operations:[...(Object.keys(MAP_OPERATIONS) as Action[]).map((action):PlatformOperationContribution=>({
  definition:{operationId:MAP_OPERATIONS[action].replace(/\.v1$/u,""),apiName:MAP_OPERATIONS[action],version:"1.0.0",owner,title:`Maps ${action}`,
   description:"Read the exact current Map definition and source-authorized native spatial data. No ObjectSet materialization, functions, models or external URL dispatch.",
   scope:"project",projectAccess:"read",resultAccess:"custom",effect:"read",execution:"sync",allowedPrincipalSources:["verified_session","api_key","mcp_oauth"],requiredPermissions:[],surfaces:["http","mcp"],
   sdk:{target:action==="catalog"?"project":"project_resource",authority:{provider},requestPins:{expectedMapSha256:"mapSha256",expectedSourceSha256:"sourceSha256"}},inputSchema:inputSchema(action),
   outputSchema:{type:"object",additionalProperties:false,required:["requestFingerprint","kind","action","mapSha256","sourceSha256","value"],properties:{requestFingerprint:sha,kind:{const:"map_read"},action:{const:action},mapSha256:sha,sourceSha256:sha,value:{type:"object"}}}},
  isReady:()=>Boolean(services.maps()?.read&&services.projects()&&services.auth()?.resolveObjectSecurityPrincipal),
  authorize:(_input,context)=>safe(async()=>{await native(action==="catalog"?"catalog":"layers",{},context);}),
  authorizeTarget:(target,context)=>safe(async()=>{await grant(action,target,undefined,context);}),
  resolveSdkGrant:(target,requested,context)=>safe(()=>grant(action,target,requested,context)),
  execute:(input,context)=>safe(()=>native(action,input,context)),
  authorizeResult:(input,saved,context)=>safe(async()=>{
   const record=mapRecord(saved);if(!record)throw new PlatformOperationError("map_result_invalid","Invalid native Map result.",409);
   if(record.requestFingerprint!==fingerprint(action,input,context))throw new PlatformOperationError("map_result_forbidden","Map result belongs to a different request or principal.",403);
   const current=await native(action==="catalog"?"catalog":"layers",{...(input.expectedMapSha256?{expectedMapSha256:input.expectedMapSha256}:{}),...(input.expectedSourceSha256?{expectedSourceSha256:input.expectedSourceSha256}:{})},context);
   if(record.mapSha256!==current.mapSha256||record.sourceSha256!==current.sourceSha256)throw new PlatformOperationError("map_result_changed","Map source or current visibility changed; refresh this result.",409);
  })
 })),...mapTileOperationContributions(services)]};
}
function inputSchema(action:Action){
 const id={type:"string",minLength:1,maxLength:512},properties:Record<string,unknown>={expectedMapSha256:sha,expectedSourceSha256:sha},required:string[]=[];
 if(action==="catalog")properties.limit={type:"integer",minimum:1,maximum:100};
 if(action==="features"||action==="aggregate"){
  properties.layerId=id;properties.geometryBindingId=id;required.push("layerId");properties.bounds={type:"object",additionalProperties:false,required:["west","south","east","north"],properties:{west:{type:"number",minimum:-180,maximum:180},east:{type:"number",minimum:-180,maximum:180},south:{type:"number",minimum:-90,maximum:90},north:{type:"number",minimum:-90,maximum:90}}};
  if(action==="aggregate"){properties.metric={type:"object",additionalProperties:false,required:["operation"],properties:{operation:{enum:["count","sum","average","median","min","max","cardinality"]},propertyId:id}};required.push("metric","bounds");}
  else{properties.limit={type:"integer",minimum:1,maximum:200};properties.cursor={type:"string",minLength:1,maxLength:8192};}
 }
 return {type:"object",additionalProperties:false,properties,required};
}
async function safe<T>(work:()=>Promise<T>):Promise<T>{try{return await work();}catch(error){if(error instanceof PlatformOperationError)throw error;if(error instanceof MapReadError)throw new PlatformOperationError(error.code,error.publicMessage,error.status);
 const status=(error as {status?:number})?.status;throw new PlatformOperationError("map_source_unavailable","Native Maps or current source authority is unavailable.",typeof status==="number"&&status>=400&&status<=599?status:409);}}
