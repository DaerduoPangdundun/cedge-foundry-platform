import {timingSafeEqual} from "node:crypto";
import type {PlatformFreeApplicationConnectorReadSelection} from "#shared/applications";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity,PlatformOperationResult} from "#shared/platform-operations";
import type {FreeApplicationNativeScope} from "../native-consumer/free_application_native_consumer.js";
import {readApplicationCanonical,applicationSourceAccess,hashApplicationRead as hash} from "../read-consumer/free_application_read_canonical.js";
import {createFreeApplicationConnectorReadAuthority,connectorReadAction,connectorReadError,connectorReadContext,CONNECTOR_SCHEMA_OPERATION,CONNECTOR_PREVIEW_OPERATION,CONNECTOR_OBJECTS_OPERATION,type FreeApplicationConnectorReadOptions} from "./free_application_connector_read_authority.js";
import {resolveDataConnectionOperationAuthority,requireDataConnectionOperationSource} from "../../../data_connection/public_operations/data_connection_operation_authority.js";

export type FreeApplicationConnectorReadScope=FreeApplicationNativeScope;
export interface FreeApplicationConnectorReadResult {
 kind:"application_connector_read_result";applicationResourceId:string;applicationVersion:number;artifactSha256:string;alias:string;
 operation:PlatformFreeApplicationConnectorReadSelection["operation"];sourceRevision:string;value:unknown;expiresAt:string;receipt:string;
 nativeWitness:{operation:PlatformOperationIdentity;execution:NonNullable<PlatformOperationResult["execution"]>;authorityFingerprint:string};
}
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
export function createFreeApplicationConnectorReadConsumer(options:FreeApplicationConnectorReadOptions){
 const authority=createFreeApplicationConnectorReadAuthority(options);
 function businessSchema(binding:PlatformFreeApplicationConnectorReadSelection){return {type:"object",additionalProperties:false,properties:connectorReadAction(binding)==="preview"?{limit:{type:"integer",minimum:1,maximum:binding.rowLimit??25}}:{},required:[]};}
 function input(binding:PlatformFreeApplicationConnectorReadSelection,request:unknown){
  if(!object(request)||Object.keys(request).some(key=>key!=="limit"||connectorReadAction(binding)!=="preview"))return connectorReadError("Connector read input cannot replace published source or object pins.",422);
  const pins={sourceId:binding.target.sourceId,objectRef:binding.objectRef};
  if(connectorReadAction(binding)==="schema")return pins;
  const limit=request.limit??binding.rowLimit??25;
  if(!Number.isSafeInteger(limit)||Number(limit)<1||Number(limit)>Math.min(binding.rowLimit??25,25))return connectorReadError("Invalid bounded connector preview.",422);
  return {...pins,limit:Number(limit)};
 }
 function receiptData(selected:Awaited<ReturnType<typeof authority.selected>>,canonical:Awaited<ReturnType<typeof readApplicationCanonical>>,args:unknown,output:Omit<FreeApplicationConnectorReadResult,"receipt">){return {identity:selected.identity,bindingSha256:selected.binding.bindingSha256,canonicalReference:canonical.reference,principalFloor:canonical.floor,inputSha256:hash(args),output};}
 async function call(scope:FreeApplicationConnectorReadScope,request:{alias:string;input:Record<string,unknown>}):Promise<FreeApplicationConnectorReadResult>{
  scope.signal?.throwIfAborted();const canonical=await readApplicationCanonical(scope.access),selected=await authority.selected(canonical.access,scope,request.alias),args=input(selected.binding,request.input),registry=options.operations();
  if(!registry)return connectorReadError("Native connector registry is unavailable.",503);
  const identity=registry.resolveResultOriginIdentity(selected.binding.operation,selected.source.access,"application");
  const native=await registry.invoke(identity.apiName,args,selected.source.access,{surface:"application",expected:{version:identity.version,generation:identity.generation},signal:scope.signal});
  if(!native.ok||!native.execution)return connectorReadError("The native connector read was refused.",409);
  const data=native.data as {authorityFingerprint?:unknown;value?:unknown};
  if(typeof data.authorityFingerprint!=="string"||data.authorityFingerprint!==selected.source.current.fingerprint||!object(data.value)||data.value.sourceId!==selected.binding.target.sourceId||data.value.objectRef!==selected.binding.objectRef)return connectorReadError("The native result is not the selected source object.",409);
  const after=await authority.selected(canonical.access,scope,request.alias);
  if(hash(after.binding)!==hash(selected.binding)||after.source.stable.revision!==selected.source.stable.revision||after.source.current.fingerprint!==selected.source.current.fingerprint)return connectorReadError("Published application or connector authority changed during execution.",409);
  await canonical.revalidate();await authority.assertPublicationHead(canonical.access,selected.publication,canonical.revalidate);scope.signal?.throwIfAborted();
  const expiresAt=Math.min(Date.now()+10*60*1000,canonical.expiresAt?Date.parse(canonical.expiresAt):Infinity);
  if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())return connectorReadError();
  const output:Omit<FreeApplicationConnectorReadResult,"receipt">={kind:"application_connector_read_result",applicationResourceId:scope.applicationResourceId,applicationVersion:scope.version,artifactSha256:scope.artifactSha256,alias:request.alias,operation:selected.binding.operation,sourceRevision:selected.source.stable.revision,value:data.value,nativeWitness:{operation:native.operation,execution:native.execution,authorityFingerprint:data.authorityFingerprint},expiresAt:new Date(expiresAt).toISOString()};
  if(Buffer.byteLength(JSON.stringify({...output,receipt:"0".repeat(64)}))>384*1024)return connectorReadError("Application connector read exceeds its inline limit.",413);
  return {...output,receipt:authority.resultSeal(receiptData(selected,canonical,args,output))};
 }
 async function authorizeOutput(scope:FreeApplicationConnectorReadScope,request:{alias:string;input:Record<string,unknown>},value:unknown){
  if(!object(value)||typeof value.receipt!=="string"||!/^[a-f0-9]{64}$/u.test(value.receipt))return connectorReadError();
  const canonical=await readApplicationCanonical(scope.access),selected=await authority.selected(canonical.access,scope,request.alias),args=input(selected.binding,request.input),{receipt,...body}=value;
  if(body.kind!=="application_connector_read_result"||body.applicationResourceId!==scope.applicationResourceId||body.applicationVersion!==scope.version||body.artifactSha256!==scope.artifactSha256||body.alias!==request.alias||hash(body.operation)!==hash(selected.binding.operation)||body.sourceRevision!==selected.source.stable.revision||typeof body.expiresAt!=="string"||!Number.isFinite(Date.parse(body.expiresAt))||Date.parse(body.expiresAt)<=Date.now()||!object(body.nativeWitness))return connectorReadError("Stored application connector read is no longer current.",409);
  const expected=authority.resultSeal(receiptData(selected,canonical,args,body as unknown as Omit<FreeApplicationConnectorReadResult,"receipt">));
  if(!timingSafeEqual(Buffer.from(receipt),Buffer.from(expected)))return connectorReadError("Application connector receipt differs from its actual producer.",409);
  // The original actual native witness is authenticated above. It never
  // supplies a primary credential; the current original canonical caller does.
  const witness=body.nativeWitness as unknown as FreeApplicationConnectorReadResult["nativeWitness"],registry=options.operations();if(!registry)return connectorReadError();
  const original:PlatformOperationResult={kind:"platform_operation_result",operation:witness.operation,execution:witness.execution,ok:true,data:{authorityFingerprint:witness.authorityFingerprint,value:body.value}};
  await registry.authorizeResult(selected.binding.operation.apiName,args,original,selected.source.access,{surface:"application",signal:scope.signal});
  const after=await authority.selected(canonical.access,scope,request.alias);
  if(hash(after.binding)!==hash(selected.binding)||after.source.current.fingerprint!==selected.source.current.fingerprint)return connectorReadError("Application connector authority changed during result authorization.",409);
  await canonical.revalidate();await authority.assertPublicationHead(canonical.access,selected.publication,canonical.revalidate);scope.signal?.throwIfAborted();
 }
 async function catalog(access:PlatformObjectSetAccessRequest,query:{sourceResourceId:string;sourceId:string}){
  const canonical=await readApplicationCanonical(access);await authority.requireAuthor(canonical.access);
  const target={kind:"data_connection_source" as const,resourceId:query.sourceResourceId,resourceType:"data-connection-source" as const,sourceId:query.sourceId},scoped=applicationSourceAccess(canonical.access,target),registry=options.operations();if(!registry)return connectorReadError();
  const current=await resolveDataConnectionOperationAuthority(options,connectorReadContext(scoped)),selected=requireDataConnectionOperationSource(current,query.sourceId);
  if(!selected.resources.some(resource=>resource.resourceId===query.sourceResourceId&&resource.resourceType===target.resourceType))return connectorReadError();
  const identity=await authority.nativeIdentity(scoped,CONNECTOR_OBJECTS_OPERATION),native=await registry.invoke(identity.apiName,{sourceId:query.sourceId,limit:100},scoped,{surface:"application",expected:{version:identity.version,generation:identity.generation}});
  if(!native.ok)return connectorReadError("Native approved-object discovery is unavailable.",409);
  const data=native.data as {authorityFingerprint?:unknown;value?:{sourceId?:unknown;items?:Array<{objectRef:string;name:string}>}};
  if(data.authorityFingerprint!==current.fingerprint||data.value?.sourceId!==query.sourceId||!Array.isArray(data.value.items))return connectorReadError();
  const items=[];
  for(const name of [CONNECTOR_SCHEMA_OPERATION,CONNECTOR_PREVIEW_OPERATION]){
   const {generation,...operation}=await authority.nativeIdentity(scoped,name);
   for(const item of data.value.items)items.push({kind:"connector_read" as const,title:item.name,operation,target,objectRef:item.objectRef,rowLimitMax:25});
  }
  const after=await resolveDataConnectionOperationAuthority(options,connectorReadContext(scoped));requireDataConnectionOperationSource(after,query.sourceId);
  if(after.fingerprint!==current.fingerprint)return connectorReadError("Source authority changed during connector catalog IO.",409);
  await authority.requireAuthor(canonical.access);await canonical.revalidate();return {items};
 }
 async function publishedCatalog(scope:FreeApplicationConnectorReadScope){
  const current=await authority.publication(scope.access,scope),aliases=[];
  for(const item of current.publication.bridge.connectorReadOperationBindings??[]){await authority.selected(scope.access,scope,item.alias);const {seal,authoritySnapshot,bindingSha256,requestPins,...binding}=item;aliases.push({...binding,businessInputSchema:businessSchema(binding)});}
  await authority.assertPublicationHead(current.access,current.publication,current.revalidateCanonical);
  return {applicationResourceId:scope.applicationResourceId,applicationVersion:scope.version,artifactSha256:scope.artifactSha256,aliases};
 }
 return {...authority,catalog,publishedCatalog,businessSchema,call,authorizeOutput,isReady:()=>Boolean(options.auth()&&options.projects()&&options.operations()&&options.dataConnection())};
}
export type PlatformFreeApplicationConnectorReadConsumer=ReturnType<typeof createFreeApplicationConnectorReadConsumer>;
