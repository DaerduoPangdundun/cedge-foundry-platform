import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {openSync,writeFileSync,closeSync} from "node:fs";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,type PlatformFreeApplicationReadSelection,type PlatformFreeApplicationReadBinding} from "#shared/applications";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformProjectService} from "../../projects/platform_project_contract.js";
import type {PlatformOperationRegistry} from "../../operations/platform_operation_registry.js";
import type {PlatformRuntimeServices,PlatformSqlStudioService} from "../../../core/runtime/platform_runtime_services.js";
import {hashApplicationRead,readApplicationCanonical,applicationSourceAccess} from "./free_application_read_canonical.js";
import {resolvePlatformOperationProjectAuthority} from "../../operations/platform_operation_project_authority.js";
import {resolveDataConnectionSourceResourceAuthority} from "../../../data_connection/scope/source_resource_authority.js";
import {platformRuntimeSecretPath,readPlatformRuntimeSecretFile} from "../../../core/runtime/security/platform_runtime_secret_file.js";
import {freeApplicationPublication} from "../publication/free_application_publication.js";
import {readPublishedApplicationArtifact,type PublishedApplicationIdentity} from "../publication/free_application_published_artifact.js";

export interface FreeApplicationReadOptions {
 appRoot:string;namespace:string;auth():PlatformAuthService|undefined;projects():PlatformProjectService|undefined;
 operations():PlatformOperationRegistry|undefined;sqlStudio():PlatformSqlStudioService|undefined;dataConnection():PlatformRuntimeServices["dataConnection"];
}
export type PreparedApplicationReadBinding=Omit<PlatformFreeApplicationReadBinding,"seal">;
export const applicationReadError=(message="The published read alias or its source is unavailable.",status=403):never=>{throw Object.assign(new Error(message),{status});};
const actions:Record<string,"inspect"|"preview"|"query">={"platform.sql.table.inspect.v1":"inspect","platform.sql.table.preview.v1":"preview","platform.sql.query.v1":"query"};
export const applicationReadAction=(selection:PlatformFreeApplicationReadSelection)=>actions[selection.operation.apiName]??applicationReadError("Unsupported application read operation.",422);
const context=(access:PlatformObjectSetAccessRequest)=>{if(!access.principal?.id||!access.organizationId||!access.spaceId)return applicationReadError();return {organizationId:access.organizationId,spaceId:access.spaceId,actor:access.principal.id,access,surface:"application" as const};};

export function createFreeApplicationReadAuthority(options:FreeApplicationReadOptions){
 const preparedProofs=new WeakMap<object,string>();
 function key(create=false){
  const path=platformRuntimeSecretPath(options.appRoot,"application-read-publication-key"),existing=readPlatformRuntimeSecretFile(path);
  if(existing)return /^[A-Za-z0-9_-]{43}$/u.test(existing)?existing:applicationReadError("Read publication secret is invalid.",503);
  if(!create)return applicationReadError("Read publication seal is unavailable.",503);
  const value=randomBytes(32).toString("base64url");try{const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,`${value}\n`,"utf8");}finally{closeSync(fd);}return value;}
  catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;return key(false);}
 }
 const seal=(identity:PublishedApplicationIdentity,binding:PreparedApplicationReadBinding,create=false)=>createHmac("sha256",key(create)).update("published-application-sync-read-v1\0"+hashApplicationRead({namespace:options.namespace,identity,binding})).digest("hex");
 async function source(access:PlatformObjectSetAccessRequest,selection:PlatformFreeApplicationReadSelection,discovery=false){
  if(selection.kind!=="sql_read"||selection.target.kind!=="project_resource"||selection.target.resourceType!=="dataset"||!selection.target.resourceId)return applicationReadError();
  const scoped=applicationSourceAccess(access,selection.target),action=applicationReadAction(selection),registry=options.operations(),sql=options.sqlStudio(),dc=options.dataConnection(),projects=options.projects();
  if(!registry||!sql?.readSnapshot||!sql.queryReadOnly||!dc||!projects)return applicationReadError("Native SQL read services are unavailable.",503);
  registry.assertContract(selection.operation,scoped,"application");
  const authority=await resolvePlatformOperationProjectAuthority(options,context(scoped),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:["dataset"],allowedPrincipalSources:["verified_session"],requiredPermissions:["sql.read",...(action==="inspect"?[]:["sql.preview"])]});
  const scope={organizationId:scoped.organizationId!,spaceId:scoped.spaceId!,projectId:scoped.projectId!,actor:scoped.principal!.id,actorGroups:authority.principal.groups,sourceAccessMode:"read" as const};
  const data=authority.resource?.metadata?.dataConnection as {sourceId?:unknown;targetDatasetId?:unknown;targetObjectTypeId?:unknown;kind?:unknown}|undefined;
  if(data?.kind!=="data_connection.mirror_output_dataset"||typeof data.sourceId!=="string")return applicationReadError();
  const registryValue=await dc.registry(scope),definition=registryValue.sources.find(item=>item.id===data.sourceId);
  const proof=definition&&await resolveDataConnectionSourceResourceAuthority({source:definition,scope,projects,projectAccess:authority.projectAccess});
  if(!proof)return applicationReadError();
  const filters={...authority.projectAccess,projectId:scope.projectId,principal:authority.principal,resourceId:selection.target.resourceId,resourceType:"dataset"};
  const snapshot=await sql.readSnapshot(filters,{resourceIds:[selection.target.resourceId]});
  if(!snapshot.tables.length||snapshot.tables.some(table=>table.resourceId!==selection.target.resourceId||table.sourceId!==data.sourceId))return applicationReadError();
  if(!discovery&&action!=="query"&&(!selection.tableId||!snapshot.tables.some(table=>table.table.id===selection.tableId)))return applicationReadError("Select an exact native SQL table.",422);
  if(action==="query"&&selection.tableId!==undefined)return applicationReadError("A SQL query binds the selected Dataset, not an extra table pin.",422);
  async function revalidateSource(){
   // Reopen policy/installation/resource heads after row IO, without fetching
   // another potentially stale copy of the data merely to authorize it.
   const after=await resolvePlatformOperationProjectAuthority(options,context(scoped),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:["dataset"],allowedPrincipalSources:["verified_session"],requiredPermissions:["sql.read",...(action==="inspect"?[]:["sql.preview"])]});
   const currentScope={...scope,actorGroups:after.principal.groups},currentRegistry=await dc!.registry(currentScope),currentDefinition=currentRegistry.sources.find(item=>item.id===data!.sourceId);
   const currentProof=currentDefinition&&await resolveDataConnectionSourceResourceAuthority({source:currentDefinition,scope:currentScope,projects:projects!,projectAccess:after.projectAccess});
   if(!currentProof)return applicationReadError("SQL source authority is unavailable after data IO.");
   if(currentProof.revision!==proof!.revision||hashApplicationRead(after.resource)!==hashApplicationRead(authority.resource)||after.fingerprint!==authority.fingerprint)return applicationReadError("SQL source authority changed after data IO.",409);
  }
  await revalidateSource();
  const stable={provider:"platform.free-application.sql-read.v1",revision:hashApplicationRead({source:proof.revision,dataset:{resourceId:authority.resource!.resourceId,createdAt:authority.resource!.createdAt,binding:{kind:data.kind,sourceId:data.sourceId,targetDatasetId:data.targetDatasetId,targetObjectTypeId:data.targetObjectTypeId}},tables:snapshot.tables.map(item=>({sourceId:item.sourceId,tableId:item.table.id,name:item.table.name,columns:item.table.columns.map(({id,label,type})=>({id,label,type}))}))}),values:{sourceId:data.sourceId,sourceAuthorityRevision:proof.revision}};
  return {access:scoped,authority,snapshot,stable,filters,action,revalidateSource};
 }
 async function prepareSelections(access:PlatformObjectSetAccessRequest,selections:readonly PlatformFreeApplicationReadSelection[]):Promise<PreparedApplicationReadBinding[]>{
  if(selections.length>16||new Set(selections.map(s=>s.alias)).size!==selections.length)return applicationReadError("Read aliases must be unique and bounded.",422);
  const before=await readApplicationCanonical(access);
  await resolvePlatformOperationProjectAuthority(options,context(before.access),{mode:"write",requireResource:true,requireActiveResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  const result:PreparedApplicationReadBinding[]=[];
  for(const selection of selections){
   if(!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(selection.alias))return applicationReadError("Invalid read alias.",422);
   const value=await source(before.access,selection),pins:PreparedApplicationReadBinding["requestPins"]={datasetResourceId:selection.target.resourceId,...(value.action==="query"?{allowAdditionalDatasets:false}:{tableId:selection.tableId!})};
   const base={...structuredClone(selection),authoritySnapshot:value.stable,requestPins:pins},binding={...base,bindingSha256:hashApplicationRead(base)};
   preparedProofs.set(binding,hashApplicationRead({binding,organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.projectId,applicationResourceId:access.resourceId}));result.push(binding);
  }
  await before.revalidate();return result;
 }
 function sealBindings(prepared:readonly PreparedApplicationReadBinding[],identity:PublishedApplicationIdentity){return prepared.map(binding=>{
  if(preparedProofs.get(binding)!==hashApplicationRead({binding,organizationId:identity.organizationId,spaceId:identity.spaceId,projectId:identity.projectId,applicationResourceId:identity.applicationResourceId}))return applicationReadError("Read bindings require actual server preparation.",409);
  return {...structuredClone(binding),seal:seal(identity,binding,true)};
 });}
 async function publication(access:PlatformObjectSetAccessRequest,expected:{projectId:string;applicationResourceId:string;version:number;artifactSha256:string}){
  const before=await readApplicationCanonical(access);
  if(access.projectId!==expected.projectId||access.resourceId!==expected.applicationResourceId||access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)return applicationReadError();
  const authority=await resolvePlatformOperationProjectAuthority(options,context(before.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  const value=authority.resource&&freeApplicationPublication(authority.resource);if(!value)return applicationReadError();
  const identity={organizationId:access.organizationId!,spaceId:access.spaceId!,projectId:expected.projectId,applicationResourceId:expected.applicationResourceId,version:expected.version,artifactSha256:expected.artifactSha256,sourceTransactionId:value.sourceTransactionId};
  const actual=await readPublishedApplicationArtifact(options,before.access,identity);
  await before.revalidate();return {identity,publication:actual,access:before.access};
 }
 async function selected(access:PlatformObjectSetAccessRequest,expected:Parameters<typeof publication>[1],alias:string){
  const current=await publication(access,expected),binding=current.publication.bridge.readOperationBindings?.find(item=>item.alias===alias);
  if(!binding)return applicationReadError("The read alias is not published.");
  const {seal:signature,...prepared}=binding,{bindingSha256,...base}=prepared;
  if(hashApplicationRead(base)!==bindingSha256||!/^[a-f0-9]{64}$/u.test(signature)||!timingSafeEqual(Buffer.from(signature),Buffer.from(seal(current.identity,prepared))))return applicationReadError();
  const value=await source(current.access,binding);
  if(hashApplicationRead(value.stable)!==hashApplicationRead(binding.authoritySnapshot))return applicationReadError("Published SQL source or schema changed.",409);
  const appHead=await resolvePlatformOperationProjectAuthority(options,context(current.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
  if(hashApplicationRead(appHead.resource&&freeApplicationPublication(appHead.resource))!==hashApplicationRead(current.publication))return applicationReadError("Application publication changed after source IO.",409);
  return {...current,binding,source:value};
 }
 function resultSeal(value:unknown){return createHmac("sha256",key(false)).update("published-application-inline-read-result-v1\0"+hashApplicationRead({namespace:options.namespace,value})).digest("hex");}
 return {prepareSelections,sealBindings,publication,selected,source,resultSeal};
}
