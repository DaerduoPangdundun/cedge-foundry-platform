import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {openSync,writeFileSync,closeSync} from "node:fs";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,type PlatformFreeApplicationConnectorReadSelection,type PlatformFreeApplicationConnectorReadBinding} from "#shared/applications";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformProjectService} from "../../projects/platform_project_contract.js";
import type {PlatformOperationRegistry} from "../../operations/platform_operation_registry.js";
import type {PlatformRuntimeServices} from "../../../core/runtime/platform_runtime_services.js";
import {hashApplicationRead as hash,readApplicationCanonical,applicationSourceAccess} from "../read-consumer/free_application_read_canonical.js";
import {resolvePlatformOperationProjectAuthority} from "../../operations/platform_operation_project_authority.js";
import {resolveDataConnectionOperationAuthority,requireDataConnectionOperationSource} from "../../../data_connection/public_operations/data_connection_operation_authority.js";
import {platformRuntimeSecretPath,readPlatformRuntimeSecretFile} from "../../../core/runtime/security/platform_runtime_secret_file.js";
import {readPublishedApplicationArtifact,type PublishedApplicationIdentity} from "../publication/free_application_published_artifact.js";
import {freeApplicationPublication} from "../publication/free_application_publication.js";

export interface FreeApplicationConnectorReadOptions {
 appRoot:string;namespace:string;auth():PlatformAuthService|undefined;projects():PlatformProjectService|undefined;
 operations():PlatformOperationRegistry|undefined;dataConnection():PlatformRuntimeServices["dataConnection"];
}
export type PreparedApplicationConnectorReadBinding=Omit<PlatformFreeApplicationConnectorReadBinding,"seal">;
export const connectorReadError=(message="The published connector alias or its current source is unavailable.",status=403):never=>{throw Object.assign(new Error(message),{status});};
export const CONNECTOR_SCHEMA_OPERATION="platform.data-connection.source.object.schema.v1";
export const CONNECTOR_PREVIEW_OPERATION="platform.data-connection.source.object.preview.v1";
export const CONNECTOR_OBJECTS_OPERATION="platform.data-connection.source.objects.list.v1";
export const connectorReadAction=(selection:PlatformFreeApplicationConnectorReadSelection)=>selection.operation.apiName===CONNECTOR_SCHEMA_OPERATION?"schema":selection.operation.apiName===CONNECTOR_PREVIEW_OPERATION?"preview":connectorReadError("Unsupported published connector read operation.",422);
export const connectorReadContext=(access:PlatformObjectSetAccessRequest)=>{
 if(!access.principal?.id||!access.organizationId||!access.spaceId)return connectorReadError();
 return {organizationId:access.organizationId,spaceId:access.spaceId,actor:access.principal.id,access,surface:"application" as const};
};
export function createFreeApplicationConnectorReadAuthority(options:FreeApplicationConnectorReadOptions){
 const preparedProofs=new WeakMap<object,string>();
 function key(create=false):string{
  const path=platformRuntimeSecretPath(options.appRoot,"application-connector-read-publication-key"),existing=readPlatformRuntimeSecretFile(path);
  if(existing)return /^[A-Za-z0-9_-]{43}$/u.test(existing)?existing:connectorReadError("Connector read publication secret is invalid.",503);
  if(!create)return connectorReadError("Connector read publication seal is unavailable.",503);
  const value=randomBytes(32).toString("base64url");try{const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,`${value}\n`,"utf8");}finally{closeSync(fd);}return value;}
  catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;return key(false);}
 }
 const seal=(identity:PublishedApplicationIdentity,binding:PreparedApplicationConnectorReadBinding,create=false)=>createHmac("sha256",key(create)).update("published-application-connector-read-v1\0"+hash({namespace:options.namespace,identity,binding})).digest("hex");
 async function nativeIdentity(access:PlatformObjectSetAccessRequest,name:string){
  const registry=options.operations(),entry=registry?.list(access,"application").find(item=>item.identity.apiName===name);
  if(!registry||!entry||entry.identity.owner.kind!=="platform"||entry.identity.owner.id!=="data-connection")return connectorReadError("Native connector reads are unavailable.",503);
  return entry.identity;
 }
 async function source(access:PlatformObjectSetAccessRequest,selection:PlatformFreeApplicationConnectorReadSelection){
  if(selection.kind!=="connector_read"||selection.target.kind!=="data_connection_source"||selection.target.resourceType!=="data-connection-source"||!selection.target.sourceId||!selection.target.resourceId||!selection.objectRef)return connectorReadError();
  const canonical=await readApplicationCanonical(access),scoped=applicationSourceAccess(canonical.access,selection.target),registry=options.operations();
  if(!registry||!options.dataConnection()||!options.projects())return connectorReadError("Native connector read services are unavailable.",503);
  connectorReadAction(selection);registry.assertContract(selection.operation,scoped,"application");
  if(selection.operation.owner.kind!=="platform"||selection.operation.owner.id!=="data-connection")return connectorReadError();
  const current=await resolveDataConnectionOperationAuthority(options,connectorReadContext(scoped)),selected=requireDataConnectionOperationSource(current,selection.target.sourceId);
  if(!selected.resources.some(item=>item.resourceId===selection.target.resourceId&&item.resourceType===selection.target.resourceType))return connectorReadError();
  const identity=await nativeIdentity(scoped,CONNECTOR_SCHEMA_OPERATION);
  const result=await registry.invoke(identity.apiName,{sourceId:selection.target.sourceId,objectRef:selection.objectRef},scoped,{surface:"application",expected:{version:identity.version,generation:identity.generation}});
  if(!result.ok)return connectorReadError("The selected connector object schema is unavailable.",409);
  const data=result.data as {authorityFingerprint?:unknown;value?:{sourceId?:unknown;objectRef?:unknown;fields?:unknown}};
  if(data.authorityFingerprint!==current.fingerprint||data.value?.sourceId!==selection.target.sourceId||data.value.objectRef!==selection.objectRef||!Array.isArray(data.value.fields))return connectorReadError("The native schema is not the selected connector object.",409);
  const after=await resolveDataConnectionOperationAuthority(options,connectorReadContext(scoped)),fresh=requireDataConnectionOperationSource(after,selection.target.sourceId);
  if(after.fingerprint!==current.fingerprint||fresh.revision!==selected.revision)return connectorReadError("Source authority changed during schema IO.",409);
  await canonical.revalidate();
  const stable={provider:"platform.free-application.connector-read.v1",revision:hash({source:selected.revision,target:selection.target,objectRef:selection.objectRef,fields:data.value.fields}),values:{sourceId:selection.target.sourceId,objectRef:selection.objectRef,sourceAuthorityRevision:selected.revision,schemaSha256:hash(data.value.fields)}};
  async function revalidate(){
   const head=await resolveDataConnectionOperationAuthority(options,connectorReadContext(scoped)),sourceHead=requireDataConnectionOperationSource(head,selection.target.sourceId);
   if(head.fingerprint!==current.fingerprint||sourceHead.revision!==selected.revision)return connectorReadError("Connector source authority changed after application IO.",409);
   await canonical.revalidate();
  }
  return {access:scoped,current,selected,stable,revalidate};
 }
 async function requireAuthor(access:PlatformObjectSetAccessRequest){
  const current=await resolvePlatformOperationProjectAuthority(options,connectorReadContext(access),{mode:"write",requireResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  if(current.resource?.status!=="active"&&current.resource?.status!=="draft")return connectorReadError("Connector authoring requires an active application or its draft.");
  return current;
 }
 async function prepareSelections(access:PlatformObjectSetAccessRequest,selections:readonly PlatformFreeApplicationConnectorReadSelection[]):Promise<PreparedApplicationConnectorReadBinding[]>{
  if(selections.length>16||new Set(selections.map(item=>item.alias)).size!==selections.length)return connectorReadError("Connector aliases must be unique and bounded.",422);
  const canonical=await readApplicationCanonical(access);await requireAuthor(canonical.access);const result:PreparedApplicationConnectorReadBinding[]=[],closing:Array<()=>Promise<void>>=[];
  for(const selection of selections){
   if(!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(selection.alias))return connectorReadError("Invalid connector read alias.",422);
   const value=await source(canonical.access,selection),base={...structuredClone(selection),authoritySnapshot:value.stable,requestPins:{sourceId:selection.target.sourceId,objectRef:selection.objectRef}},binding={...base,bindingSha256:hash(base)};
   preparedProofs.set(binding,hash({binding,organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.projectId,applicationResourceId:access.resourceId}));result.push(binding);closing.push(value.revalidate);
  }
  await requireAuthor(canonical.access);for(const close of closing)await close();await canonical.revalidate();return result;
 }
 function sealBindings(prepared:readonly PreparedApplicationConnectorReadBinding[],identity:PublishedApplicationIdentity){return prepared.map(binding=>{
  if(preparedProofs.get(binding)!==hash({binding,organizationId:identity.organizationId,spaceId:identity.spaceId,projectId:identity.projectId,applicationResourceId:identity.applicationResourceId}))return connectorReadError("Connector bindings require actual server preparation.",409);
  return {...structuredClone(binding),seal:seal(identity,binding,true)};
 });}
 async function publication(access:PlatformObjectSetAccessRequest,expected:{projectId:string;applicationResourceId:string;version:number;artifactSha256:string}){
  const canonical=await readApplicationCanonical(access);
  if(access.projectId!==expected.projectId||access.resourceId!==expected.applicationResourceId||access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)return connectorReadError();
  const auth=await resolvePlatformOperationProjectAuthority(options,connectorReadContext(canonical.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  const current=auth.resource&&freeApplicationPublication(auth.resource);if(!current)return connectorReadError();
  const identity={organizationId:access.organizationId!,spaceId:access.spaceId!,projectId:expected.projectId,applicationResourceId:expected.applicationResourceId,version:expected.version,artifactSha256:expected.artifactSha256,sourceTransactionId:current.sourceTransactionId};
  const actual=await readPublishedApplicationArtifact(options,canonical.access,identity);await canonical.revalidate();return {identity,publication:actual,access:canonical.access,revalidateCanonical:canonical.revalidate};
 }
 async function assertPublicationHead(access:PlatformObjectSetAccessRequest,expected:Awaited<ReturnType<typeof publication>>["publication"],originalCanonical?:()=>Promise<void>){
  const canonical=await readApplicationCanonical(access);
  const head=await resolvePlatformOperationProjectAuthority(options,connectorReadContext(canonical.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  if(hash(head.resource&&freeApplicationPublication(head.resource))!==hash(expected))return connectorReadError("Application publication changed after connector source IO.",409);
  // Keep the original caller/floor fence after the last parent resource IO.
  // Refreshing a new baseline here would accept a narrowed in-flight caller.
  await (originalCanonical??canonical.revalidate)();
 }
 async function selected(access:PlatformObjectSetAccessRequest,expected:Parameters<typeof publication>[1],alias:string){
  const current=await publication(access,expected),binding=current.publication.bridge.connectorReadOperationBindings?.find(item=>item.alias===alias);if(!binding)return connectorReadError("The connector alias is not published.");
  const {seal:signature,...prepared}=binding,{bindingSha256,...base}=prepared;
  if(hash(base)!==bindingSha256||!/^[a-f0-9]{64}$/u.test(signature)||!timingSafeEqual(Buffer.from(signature),Buffer.from(seal(current.identity,prepared))))return connectorReadError();
  const value=await source(current.access,binding);if(hash(value.stable)!==hash(binding.authoritySnapshot))return connectorReadError("Published connector source, object schema or installation changed.",409);
  const head=await publication(current.access,expected);if(hash(head.publication)!==hash(current.publication))return connectorReadError("Application publication changed during source IO.",409);
  await value.revalidate();
  await assertPublicationHead(current.access,current.publication,current.revalidateCanonical);
  return {...current,binding,source:value};
 }
 const resultSeal=(value:unknown)=>createHmac("sha256",key(false)).update("published-application-connector-result-v1\0"+hash({namespace:options.namespace,value})).digest("hex");
 return {prepareSelections,sealBindings,publication,selected,source,resultSeal,nativeIdentity,requireAuthor,assertPublicationHead};
}
