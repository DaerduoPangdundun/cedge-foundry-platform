import type {PlatformOperationOwner} from "#shared/platform-operations";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import type {PlatformFreeApplicationReadConsumer,FreeApplicationReadScope} from "../read-consumer/free_application_read_consumer.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
export const FREE_APPLICATION_BOUND_READ_OPERATIONS={catalog:"application.free-app.read.catalog.v1",call:"application.free-app.read.call.v1"} as const;
const id={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"};
const shape=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const operation=shape({operationId:id,apiName:id,version:id,contractDigest:sha,owner:shape({kind:{const:"platform"},id,version:id})});
const target=shape({kind:{const:"project_resource"},resourceId:id,resourceType:{const:"dataset"}});
const pins={expectedApplicationVersion:{type:"integer",minimum:1},expectedArtifactSha256:sha};
const selection={alias:{type:"string",pattern:"^[A-Za-z][A-Za-z0-9_-]{0,63}$"},kind:{const:"sql_read"},operation,target,tableId:id,rowLimit:{type:"integer",minimum:1,maximum:1000},timeoutMs:{type:"integer",minimum:100,maximum:30000}};
export function freeApplicationBoundReadOperationContributions(context:FreeApplicationContext,owner:PlatformOperationOwner,consumer:()=>PlatformFreeApplicationReadConsumer|undefined=()=>context.readConsumer):PlatformOperationContribution[]{
 const service=()=>consumer()??(()=>{throw new PlatformOperationError("application_read_unavailable","Published application reads are unavailable.",503);})();
 function scope(value:Readonly<Record<string,unknown>>,call:PlatformOperationContext):FreeApplicationReadScope{
  if(!call.access.projectId||!call.access.resourceId||call.access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)throw new PlatformOperationError("invalid_scope","An application resource is required.",403);
  return {projectId:call.access.projectId,applicationResourceId:call.access.resourceId,version:Number(value.expectedApplicationVersion),artifactSha256:String(value.expectedArtifactSha256),access:call.access,signal:call.signal};
 }
 async function catalog(value:Readonly<Record<string,unknown>>,call:PlatformOperationContext){
  scope(value,call);return value.sourceResourceId?service().catalog(call.access,{sourceResourceId:String(value.sourceResourceId)}):service().publishedCatalog(scope(value,call));
 }
 return (Object.keys(FREE_APPLICATION_BOUND_READ_OPERATIONS) as Array<keyof typeof FREE_APPLICATION_BOUND_READ_OPERATIONS>).map(action=>({
  definition:{operationId:`free-app.read.${action}`,apiName:FREE_APPLICATION_BOUND_READ_OPERATIONS[action],version:"1.0.0",owner,title:`Published application read ${action}`,description:"Read a sealed application alias through its actual native synchronous source operation.",scope:"project",effect:"read",execution:"sync",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],resultAccess:"custom",
   inputSchema:action==="call"?shape({...pins,alias:selection.alias,input:{type:"object",additionalProperties:true}}):{...shape({...pins,sourceResourceId:id},[]),oneOf:[{required:["sourceResourceId"],not:{anyOf:Object.keys(pins).map(key=>({required:[key]}))}},{required:Object.keys(pins),not:{required:["sourceResourceId"]}}]},
   outputSchema:action==="call"?shape({kind:{const:"application_read_result"},applicationResourceId:id,applicationVersion:{type:"integer",minimum:1},artifactSha256:sha,alias:selection.alias,operation,sourceRevision:sha,value:{type:"object",additionalProperties:true},receipt:sha,expiresAt:{type:"string",format:"date-time"}}):{type:"object",oneOf:[shape({items:{type:"array",maxItems:3,items:shape({kind:{const:"sql_read"},title:{type:"string",maxLength:4096},operation,target,tables:{type:"array",maxItems:100,items:shape({tableId:id,name:{type:"string",maxLength:4096},columns:{type:"array",maxItems:500,items:{type:"object"}}})}})}}),shape({applicationResourceId:id,applicationVersion:{type:"integer",minimum:1},artifactSha256:sha,aliases:{type:"array",maxItems:16,items:shape({...selection,businessInputSchema:{type:"object"}},["alias","kind","operation","target","businessInputSchema"])}})]}},
  isReady:()=>Boolean(consumer()?.isReady()&&context.projects&&context.auth),
  authorize:async(value,call)=>{scope(value,call);},
  execute:(value,call)=>action==="catalog"?catalog(value,call):service().call(scope(value,call),{alias:String(value.alias),input:value.input as Record<string,unknown>}),
  authorizeResult:async(value,data,call)=>{if(action==="call")await service().authorizeOutput(scope(value,call),{alias:String(value.alias),input:value.input as Record<string,unknown>},data);else if(hash(await catalog(value,call))!==hash(data))throw new PlatformOperationError("application_read_catalog_changed","Read catalog changed.",409);}
 }));
}
