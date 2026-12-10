import type {PlatformOperationOwner} from "#shared/platform-operations";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import type {PlatformFreeApplicationConnectorReadConsumer,FreeApplicationConnectorReadScope} from "../connector-read-consumer/free_application_connector_read_consumer.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
export const FREE_APPLICATION_CONNECTOR_READ_OPERATIONS={catalog:"application.free-app.connector-read.catalog.v1",call:"application.free-app.connector-read.call.v1"} as const;
const id={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"},alias={type:"string",pattern:"^[A-Za-z][A-Za-z0-9_-]{0,63}$"},objectRef={type:"string",minLength:1,maxLength:1024};
const shape=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const operation=shape({operationId:id,apiName:id,version:id,contractDigest:sha,owner:shape({kind:{const:"platform"},id:{const:"data-connection"},version:id})});
const target=shape({kind:{const:"data_connection_source"},resourceId:id,resourceType:{const:"data-connection-source"},sourceId:id});
const pins={expectedApplicationVersion:{type:"integer",minimum:1},expectedArtifactSha256:sha};
const selection={kind:{const:"connector_read"},alias,operation,target,objectRef,rowLimit:{type:"integer",minimum:1,maximum:25}};
const execution=shape({actor:id,organizationId:id,spaceId:id,projectId:id,resourceId:id,resourceType:id,scopeAuthority:shape({provider:id,revision:id})},["actor","organizationId","spaceId"]);
export function freeApplicationConnectorReadOperationContributions(context:FreeApplicationContext,owner:PlatformOperationOwner,consumer:()=>PlatformFreeApplicationConnectorReadConsumer|undefined=()=>context.connectorReadConsumer):PlatformOperationContribution[]{
 const service=()=>consumer()??(()=>{throw new PlatformOperationError("application_connector_read_unavailable","Published connector reads are unavailable.",503);})();
 function scope(value:Readonly<Record<string,unknown>>,call:PlatformOperationContext):FreeApplicationConnectorReadScope{
  if(!call.access.projectId||!call.access.resourceId||call.access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)throw new PlatformOperationError("invalid_scope","An application resource is required.",403);
  return {projectId:call.access.projectId,applicationResourceId:call.access.resourceId,version:Number(value.expectedApplicationVersion),artifactSha256:String(value.expectedArtifactSha256),access:call.access,signal:call.signal};
 }
 const catalog=(value:Readonly<Record<string,unknown>>,call:PlatformOperationContext)=>value.sourceResourceId?service().catalog(call.access,{sourceResourceId:String(value.sourceResourceId),sourceId:String(value.sourceId)}):service().publishedCatalog(scope(value,call));
 return (Object.keys(FREE_APPLICATION_CONNECTOR_READ_OPERATIONS) as Array<keyof typeof FREE_APPLICATION_CONNECTOR_READ_OPERATIONS>).map(action=>({
  definition:{operationId:`free-app.connector-read.${action}`,apiName:FREE_APPLICATION_CONNECTOR_READ_OPERATIONS[action],version:"1.0.0",owner,title:`Published application connector read ${action}`,description:"Read the exact approved source object sealed into an actual published application.",scope:"project",effect:"read",execution:"sync",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],resultAccess:"custom",
   inputSchema:action==="call"?shape({...pins,alias,input:{type:"object",additionalProperties:true}}):{...shape({...pins,sourceResourceId:id,sourceId:id},[]),oneOf:[{required:["sourceResourceId","sourceId"],not:{anyOf:Object.keys(pins).map(key=>({required:[key]}))}},{required:Object.keys(pins),not:{anyOf:[{required:["sourceResourceId"]},{required:["sourceId"]}]}}]},
   outputSchema:action==="call"?shape({kind:{const:"application_connector_read_result"},applicationResourceId:id,applicationVersion:{type:"integer",minimum:1},artifactSha256:sha,alias,operation,sourceRevision:sha,value:{type:"object",additionalProperties:true},nativeWitness:shape({operation:shape({...operation.properties,generation:id}),execution,authorityFingerprint:sha}),receipt:sha,expiresAt:{type:"string",format:"date-time"}}):{type:"object",oneOf:[shape({items:{type:"array",maxItems:200,items:shape({kind:{const:"connector_read"},title:{type:"string",maxLength:10000},operation,target,objectRef,rowLimitMax:{const:25}})}}),shape({applicationResourceId:id,applicationVersion:{type:"integer",minimum:1},artifactSha256:sha,aliases:{type:"array",maxItems:16,items:shape({...selection,businessInputSchema:{type:"object"}},["alias","kind","operation","target","objectRef","businessInputSchema"])}})]}},
  isReady:()=>Boolean(consumer()?.isReady()&&context.projects&&context.auth),
  authorize:async(value,call)=>{if(!call.access.projectId||!call.access.resourceId||call.access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)throw new PlatformOperationError("invalid_scope","An application resource is required.",403);if(action==="call"||!value.sourceResourceId)scope(value,call);},
  execute:(value,call)=>action==="catalog"?catalog(value,call):service().call(scope(value,call),{alias:String(value.alias),input:value.input as Record<string,unknown>}),
  authorizeResult:async(value,data,call)=>{if(action==="call")await service().authorizeOutput(scope(value,call),{alias:String(value.alias),input:value.input as Record<string,unknown>},data);else if(hash(await catalog(value,call))!==hash(data))throw new PlatformOperationError("application_connector_catalog_changed","Connector read catalog changed.",409);}
 }));
}
