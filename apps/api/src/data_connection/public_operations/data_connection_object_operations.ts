import type {PlatformOperationOwner,PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from "#shared/platform-operations";
import type {DataConnectionSourceSchemaResponse} from "#shared/data-connection";
import type {PlatformOperationContribution,PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash} from "../../platform/operations/platform_operation_project_authority.js";
import {connectionUnavailable,requireDataConnectionOperationSource,resolveDataConnectionOperationAuthority,type DataConnectionOperationServices} from "./data_connection_operation_authority.js";

export const DATA_CONNECTION_OBJECT_OPERATIONS={
 objects:"platform.data-connection.source.objects.list.v1",
 schema:"platform.data-connection.source.object.schema.v1",
 preview:"platform.data-connection.source.object.preview.v1"
} as const;
type Action=keyof typeof DATA_CONNECTION_OBJECT_OPERATIONS;
const id={type:"string",minLength:1,maxLength:200},objectRef={type:"string",minLength:1,maxLength:1024};
const limit={type:"integer",minimum:1,maximum:100};
const shape=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const field=shape({name:{type:"string",maxLength:10000},type:{type:"string",maxLength:10000},nullable:{type:"boolean"}},["name","type"]);
const fields={type:"array",maxItems:2000,items:field};
function inputSchema(action:Action){
 return action==="objects"?shape({sourceId:id,query:id,limit},["sourceId"])
  :action==="schema"?shape({sourceId:id,objectRef})
  :shape({sourceId:id,objectRef,limit,fieldNames:{type:"array",maxItems:100,uniqueItems:true,items:id}},["sourceId","objectRef"]);
}
function outputSchema(action:Action){
 const value=action==="objects"?shape({sourceId:id,items:{type:"array",maxItems:100,items:shape({objectRef,name:{type:"string",maxLength:10000},type:{type:"string",maxLength:10000}},["objectRef","name"])}})
  :action==="schema"?shape({sourceId:id,objectRef,fields,rowCount:{type:"integer",minimum:0},actionable:{type:"boolean"}},["sourceId","objectRef","fields","actionable"])
  :shape({sourceId:id,objectRef,fields,rows:{type:"array",maxItems:100,items:{type:"array",maxItems:2000,items:{type:"string",maxLength:10000}}},rowCount:{type:"integer",minimum:0},masked:{type:"boolean"},actionable:{type:"boolean"}});
 return shape({authorityFingerprint:{type:"string",pattern:"^[a-f0-9]{64}$"},value});
}
const publicFields=(response:Pick<DataConnectionSourceSchemaResponse,"fields">)=>response.fields.map(item=>({name:item.name,type:item.type,...(item.nullable===undefined?{}:{nullable:item.nullable})}));

/** Source containers and approved vendor objects remain separate identities.
 * Remote rows are live reads, not an immutable snapshot. Saved results reopen
 * the exact native query and compare its safe value and current authority. */
export function dataConnectionObjectOperationContributions(services:DataConnectionOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution[]{
 async function read(action:Action,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext){
  context.signal?.throwIfAborted();
  const current=await resolveDataConnectionOperationAuthority(services,context);
  const selected=requireDataConnectionOperationSource(current,input.sourceId),source=selected.source;
  const count=Number(input.limit??25);let value:Record<string,unknown>;
  if(action==="objects"){
   if(!current.service.discoverSources)return connectionUnavailable("Native object discovery is unavailable.",503);
   const response=await current.service.discoverSources({...current.scope,sourceId:source.id,sourceTypeId:source.kind,limit:count,...(typeof input.query==="string"?{query:input.query}:{}),requestedBy:current.actor});
   if(!response.ok||response.sources.length>count)return connectionUnavailable("Native object discovery was refused or exceeded its bound.",409);
   value={sourceId:source.id,items:response.sources.map(item=>({objectRef:item.objectRef,name:item.name,...(item.type===undefined?{}:{type:item.type})}))};
  }else if(action==="schema"){
   if(!current.service.connectorObjectSchema)return connectionUnavailable("Native object schema is unavailable.",503);
   const response=await current.service.connectorObjectSchema(String(input.objectRef),source.kind,current.scope,source.id);
   if(!response?.ok)return connectionUnavailable("The approved source object schema is unavailable.",403);
   value={sourceId:source.id,objectRef:input.objectRef,fields:publicFields(response),...(response.rowCount===undefined?{}:{rowCount:response.rowCount}),actionable:response.provenance.actionable};
  }else{
   if(!current.service.connectorObjectPreview)return connectionUnavailable("Native object preview is unavailable.",503);
   const response=await current.service.connectorObjectPreview(String(input.objectRef),source.kind,{limit:count,...(input.fieldNames?{fieldNames:input.fieldNames as string[]}: {})},current.scope,source.id);
   if(!response?.ok)return connectionUnavailable("The approved source object preview is unavailable.",403);
   if(response.rows.length>count)return connectionUnavailable("Native object preview exceeded its requested bound.",503);
   value={sourceId:source.id,objectRef:input.objectRef,fields:publicFields(response),rows:response.rows,rowCount:response.rowCount,masked:response.masked,actionable:response.provenance.actionable};
  }
  const after=await resolveDataConnectionOperationAuthority(services,context);requireDataConnectionOperationSource(after,source.id);
  if(after.fingerprint!==current.fingerprint)return connectionUnavailable("Source authority changed during the object read.",409);
  context.signal?.throwIfAborted();return {authorityFingerprint:current.fingerprint,value};
 }
 async function grant(target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext){
  if(target.kind!=="data_connection_source"||target.resourceType!=="data-connection-source")return connectionUnavailable();
  const current=await resolveDataConnectionOperationAuthority(services,context),selected=requireDataConnectionOperationSource(current,target.sourceId);
  if(!selected.resources.some(resource=>resource.resourceId===target.resourceId&&resource.resourceType===target.resourceType))return connectionUnavailable();
  const snapshot={provider:"platform.data-connection.source.v1",revision:selected.revision,values:{sourceId:selected.source.id}};
  if(requested&&hash(requested)!==hash(snapshot))return connectionUnavailable("SDK source contract changed.",403);
  return snapshot;
 }
 return (Object.keys(DATA_CONNECTION_OBJECT_OPERATIONS) as Action[]).map(action=>({
  definition:{operationId:DATA_CONNECTION_OBJECT_OPERATIONS[action].replace(/\.v1$/u,""),apiName:DATA_CONNECTION_OBJECT_OPERATIONS[action],version:"1.0.0",owner,
   title:action==="objects"?"List approved objects in a data source":action==="schema"?"Read an approved source object schema":"Preview an approved source object",
   description:"Read the actual native provider's approved objects under the current physical Source resource, source policy and installation epoch. Remote previews are live values, not immutable snapshots.",
   scope:"project",projectAccess:"read",effect:"read",execution:"sync",resultAccess:"custom",requiredPermissions:[],
   allowedPrincipalSources:["verified_session","api_key","mcp_oauth"],surfaces:["http","mcp","workflow","application"],
   sdk:{target:"data_connection_source",authority:{provider:"platform.data-connection.source.v1"},requestPins:{sourceId:"sourceId"}},inputSchema:inputSchema(action),outputSchema:outputSchema(action)},
  isReady:()=>Boolean(services.auth()?.resolveObjectSecurityPrincipal&&services.projects()&&services.dataConnection()?.[action==="objects"?"discoverSources":action==="schema"?"connectorObjectSchema":"connectorObjectPreview"]),
  authorize:async(input,context)=>{requireDataConnectionOperationSource(await resolveDataConnectionOperationAuthority(services,context),input.sourceId);},
  authorizeTarget:async(target,context)=>{await grant(target,undefined,context);},resolveSdkGrant:(target,requested,context)=>grant(target,requested,context),
  execute:(input,context)=>safe(()=>read(action,input,context)),
  authorizeResult:async(input,output,context)=>{const current=await safe(()=>read(action,input,context));if(hash(current)!==hash(output))return connectionUnavailable("Source object data or current authority changed; refresh this result.",409);}
 }));
}
async function safe<T>(run:()=>Promise<T>):Promise<T>{try{return await run();}catch(error){const status=(error as {status?:number})?.status;return connectionUnavailable("Native source object access is unavailable.",typeof status==="number"&&status>=400&&status<=599?status:503);}}
