import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {openSync,writeFileSync,closeSync} from "node:fs";
import type {PlatformFreeApplicationLogicBinding,PlatformFreeApplicationLogicSelection} from "#shared/applications";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {LogicFunctionId} from "#shared/logic";
import type {PlatformOperationResult} from "#shared/platform-operations";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformRuntimeServices} from "../../../core/runtime/platform_runtime_services.js";
import {platformRuntimeSecretPath,readPlatformRuntimeSecretFile} from "../../../core/runtime/security/platform_runtime_secret_file.js";
import {resolvePlatformOperationProjectAuthority} from "../../operations/platform_operation_project_authority.js";
import {logicNativeOutputUnavailableReason} from "../../logic/access/platform_logic_result_authority.js";
import {LOGIC_APPLICATION_CLOSED_COMPUTE_OPERATION} from "../../logic/operations/logic_application_closed_operation.js";
import {bindNativeLogicApplicationOrigin} from "../../logic/support/platform_logic_native_application_origin.js";
import {isNativeLogicPurePlan,type NativeLogicPurePlan} from "../../logic/access/platform_logic_native_pure_authority.js";
import {LOGIC_APPLICATION_COMPUTE_OPERATION} from "../../logic/operations/logic_application_operation.js";
import {hashApplicationRead as hash,readApplicationCanonical,applicationSourceAccess} from "../read-consumer/free_application_read_canonical.js";
import {readPublishedApplicationArtifact,type PublishedApplicationIdentity} from "../publication/free_application_published_artifact.js";
import {freeApplicationPublication} from "../publication/free_application_publication.js";
import {freeApplicationLogicSelections} from "../access/free_application_logic_policy.js";

export interface FreeApplicationLogicOptions {appRoot:string;namespace:string;auth():PlatformAuthService|undefined;projects():PlatformRuntimeServices["projects"];operations():NonNullable<PlatformRuntimeServices["tools"]>["operations"];logic():PlatformRuntimeServices["logic"]}
export interface FreeApplicationLogicScope {projectId:string;applicationResourceId:string;version:number;artifactSha256:string;access:PlatformObjectSetAccessRequest;signal?:AbortSignal}
type NativeBinding=PlatformFreeApplicationLogicBinding & {nativePlan?:NativeLogicPurePlan};
type Prepared=Omit<NativeBinding,"seal">;
function planOf(value:unknown):NativeLogicPurePlan|undefined {if(!value||typeof value!=="object"||!("nativePlan" in value)||value.nativePlan===undefined)return undefined;if(!isNativeLogicPurePlan(value.nativePlan))return fail();return value.nativePlan;}
const fail=(message="The published application calculation is unavailable.",status=403):never=>{throw Object.assign(new Error(message),{status});};
function nativeResourceType(value:string):"runtime-logic"|"code-repository"{if(value==="runtime-logic")return "runtime-logic";if(value==="code-repository")return "code-repository";return fail();}
const context=(access:PlatformObjectSetAccessRequest)=>{if(!access.principal?.id||!access.organizationId||!access.spaceId)return fail();return{actor:access.principal.id,organizationId:access.organizationId,spaceId:access.spaceId,access,surface:"application" as const};};
const nativeInput=(binding:PlatformFreeApplicationLogicBinding,input:Record<string,unknown>)=>({functionId:binding.functionId,version:binding.version,definitionSha256:binding.definitionSha256,input,...(planOf(binding)?{nativePlan:planOf(binding)}:{})});

/** Foreground only. No durable delegation, queue, worker, or reconstructed actor. */
export function createFreeApplicationLogicConsumer(options:FreeApplicationLogicOptions){
 const prepared=new WeakMap<object,string>();
 function key(create=false):string{
  const path=platformRuntimeSecretPath(options.appRoot,"application-logic-publication-key"),existing=readPlatformRuntimeSecretFile(path);
  if(existing)return /^[A-Za-z0-9_-]{43}$/u.test(existing)?existing:fail("Calculation publication secret is invalid.",503);
  if(!create)return fail("Calculation publication seal is unavailable; republish this application.",409);
  const value=randomBytes(32).toString("base64url");try{const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,`${value}\n`,"utf8");}finally{closeSync(fd);}return value;}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;return key();}
 }
 const sign=(domain:string,value:unknown,create=false)=>createHmac("sha256",key(create)).update(domain+"\0"+hash({namespace:options.namespace,value})).digest("hex");
 const matches=(left:string,right:string)=>/^[a-f0-9]{64}$/u.test(left)&&timingSafeEqual(Buffer.from(left),Buffer.from(right));
 async function source(access:PlatformObjectSetAccessRequest,selection:PlatformFreeApplicationLogicSelection,expectedPlan?:NativeLogicPurePlan,purpose:"compute"|"read"="compute"){
  const projects=options.projects();if(!projects?.getResource||!access.projectId)return fail();
  const actual=(await projects.getResource(access.projectId,selection.resourceId,{organizationId:access.organizationId,spaceId:access.spaceId,actor:access.principal?.id,actorGroups:access.principal?.groups,actorPermissions:access.principal?.permissions,actorMarkingIds:access.principal?.markingIds})).resource;
  if(!actual||actual.resourceType!=="runtime-logic"&&actual.resourceType!=="code-repository")return fail();
  const resourceType=nativeResourceType(actual.resourceType);
  const scoped={...applicationSourceAccess(access,{resourceId:selection.resourceId,resourceType:actual.resourceType}),mode:"use" as const},registry=options.operations(),logic=options.logic();
  if(!registry||!logic?.listFunctionVersions||!logic.authorizeRunOutput)return fail("Native Function computation is unavailable.",503);
  const authority=await resolvePlatformOperationProjectAuthority(options,context(scoped),{mode:"write",requireResource:true,requireActiveResource:true,resourceTypes:["runtime-logic","code-repository"],allowedPrincipalSources:["verified_session"],requiredPermissions:["logic.run"]});
  const versions=await logic.listFunctionVersions(selection.functionId as LogicFunctionId,{...authority.projectAccess,projectId:scoped.projectId,resourceId:selection.resourceId,resourceType:actual.resourceType});
  const candidates=versions.filter(item=>item.definition.id===selection.functionId&&item.definition.version===selection.version);
  if(candidates.length!==1)return fail("Select one exact immutable published Function version.",409);
  const definition=candidates[0]!.definition;
  if(!definition.projectBinding||definition.projectBinding.projectId!==scoped.projectId||definition.projectBinding.resourceId!==selection.resourceId)return fail();
  const reason=logicNativeOutputUnavailableReason(definition),closed=Boolean(expectedPlan)||Boolean(reason&&(definition.execution.scope==="project_scoped"||definition.blocks.some(block=>block.kind==="execute_function")));
  if(reason&&!closed)return fail(reason,409);
  if(closed&&!logic.prepareNativePurePublication)return fail("Closed native Function computation is unavailable",503);
  const nativePlan=closed?await logic.prepareNativePurePublication!(definition,scoped,expectedPlan,purpose):undefined;
  if(definition.source?.kind==="code_repository"){if(!logic.authorizeFunctionSource)return fail("Native Code source authorization is unavailable.",503);await logic.authorizeFunctionSource(definition,scoped);}
  const entry=registry.list(scoped,"application").find(item=>item.identity.apiName===(nativePlan?LOGIC_APPLICATION_CLOSED_COMPUTE_OPERATION:LOGIC_APPLICATION_COMPUTE_OPERATION));if(!entry)return fail("Native application computation is not registered.",503);
  const identity=registry.resolveResultOriginIdentity(entry.identity,scoped,"application");
  if(!identity)return fail("Application Function computation is not registered.",503);
  return{access:scoped,resourceType,definition,definitionSha256:hash(definition),identity,nativePlan};
 }
 async function requireAuthor(access:PlatformObjectSetAccessRequest){const authority=await resolvePlatformOperationProjectAuthority(options,context(access),{mode:"write",requireResource:true,resourceTypes:["runtime-free-application"],allowedPrincipalSources:["verified_session"]});if(!authority.resource||!["draft","active"].includes(authority.resource.status))return fail();}
 async function prepareSelections(access:PlatformObjectSetAccessRequest,selections:readonly PlatformFreeApplicationLogicSelection[]):Promise<Prepared[]>{
  const canonical=await readApplicationCanonical(access);await requireAuthor(canonical.access);
  const validated=freeApplicationLogicSelections({resourceIds:[...new Set(selections.map(item=>item.resourceId))],publicConfiguration:{readonlyFunctions:selections}});
  if(selections.length>8||new Set(selections.map(item=>item.key)).size!==selections.length)return fail("Calculation aliases must be unique and bounded.",422);
  const bindings:Prepared[]=[];
  for(const selection of validated){const current=await source(canonical.access,selection),{generation,...operation}=current.identity,base={...structuredClone(selection),resourceType:current.resourceType,operation,definitionSha256:current.definitionSha256,...(current.nativePlan?{nativePlan:current.nativePlan}:{})},binding={...base,bindingSha256:hash(base)};prepared.set(binding,hash({binding,organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.projectId,applicationResourceId:access.resourceId}));bindings.push(binding);}
  await requireAuthor(canonical.access);await canonical.revalidate();return bindings;
 }
 function sealBindings(bindings:readonly Prepared[],identity:PublishedApplicationIdentity){return bindings.map(binding=>{if(prepared.get(binding)!==hash({binding,organizationId:identity.organizationId,spaceId:identity.spaceId,projectId:identity.projectId,applicationResourceId:identity.applicationResourceId}))return fail("Calculation bindings require actual server preparation.",409);return{...structuredClone(binding),seal:sign(binding.nativePlan?"app-logic-publication-v2":"app-logic-publication-v1",{identity,binding},true)};});}
 async function publication(scope:FreeApplicationLogicScope){
  const canonical=await readApplicationCanonical(scope.access);if(scope.access.projectId!==scope.projectId||scope.access.resourceId!==scope.applicationResourceId||scope.access.resourceType!=="runtime-free-application")return fail();
  const authority=await resolvePlatformOperationProjectAuthority(options,context(canonical.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:["runtime-free-application"],allowedPrincipalSources:["verified_session"]}),value=authority.resource&&freeApplicationPublication(authority.resource);if(!value)return fail();
  const identity:PublishedApplicationIdentity={organizationId:scope.access.organizationId!,spaceId:scope.access.spaceId!,projectId:scope.projectId,applicationResourceId:scope.applicationResourceId,version:scope.version,artifactSha256:scope.artifactSha256,sourceTransactionId:value.sourceTransactionId};
  const actual=await readPublishedApplicationArtifact(options,canonical.access,identity);await canonical.revalidate();return{canonical,identity,actual};
 }
 async function selected(scope:FreeApplicationLogicScope,key:string,purpose:"compute"|"read"="compute",input?:Record<string,unknown>){
  const current=await publication(scope),binding=current.actual.bridge.logicOperationBindings?.find(item=>item.key===key);if(!binding)return fail("This calculation has no server-sealed provenance. Republish the application.",409);
  const {seal,...base}=binding,{bindingSha256,...intent}=base;if(hash(intent)!==bindingSha256||!matches(seal,sign(planOf(binding)?"app-logic-publication-v2":"app-logic-publication-v1",{identity:current.identity,binding:base})))return fail();
  const native=await source(current.canonical.access,binding,planOf(binding),purpose),{generation,...identity}=native.identity;
  if(native.access.resourceType!==binding.resourceType||native.definitionSha256!==binding.definitionSha256||hash(identity)!==hash(binding.operation))return fail("Published calculation or native operation changed; republish the application.",409);
  const boundedNative={...native,access:planOf(binding)&&input!==undefined?originAccess(scope,current,binding,native.access,input):native.access};
  return{...current,binding,native:boundedNative};
 }
 function originAccess(scope:FreeApplicationLogicScope,current:Awaited<ReturnType<typeof publication>>,binding:PlatformFreeApplicationLogicBinding,access:PlatformObjectSetAccessRequest,input:Record<string,unknown>){
  return bindNativeLogicApplicationOrigin(access,{organizationId:scope.access.organizationId!,spaceId:scope.access.spaceId!,projectId:scope.projectId,applicationResourceId:scope.applicationResourceId,applicationVersion:scope.version,artifactSha256:scope.artifactSha256,alias:binding.key,bindingSha256:binding.bindingSha256,planSha256:hash(planOf(binding)),inputsSha256:hash(input)},async()=>{
   await current.canonical.revalidate();const authority=await resolvePlatformOperationProjectAuthority(options,context(current.canonical.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:["runtime-free-application"],allowedPrincipalSources:["verified_session"]});
   if(hash(authority.resource&&freeApplicationPublication(authority.resource))!==hash(current.actual))return fail("Application changed during native source IO",409);await current.canonical.revalidate();
  });
 }
 async function finalFence(scope:FreeApplicationLogicScope,current:Awaited<ReturnType<typeof selected>>,input:Record<string,unknown>,native:PlatformOperationResult){
  const closing=await source(current.canonical.access,current.binding,planOf(current.binding),"read");const {generation,...identity}=closing.identity;
  if(closing.definitionSha256!==current.binding.definitionSha256||hash(identity)!==hash(current.binding.operation))return fail("Calculation changed during output IO.",409);
  await readPublishedApplicationArtifact(options,current.canonical.access,current.identity);
  // App artifact IO cannot precede the last native source/output validation.
  const closingAccess=planOf(current.binding)?originAccess(scope,current,current.binding,closing.access,input):closing.access;
  await options.operations()!.authorizeResult(current.native.identity.apiName,nativeInput(current.binding,input),native,closingAccess,{surface:"application",signal:scope.signal});
  const head=await resolvePlatformOperationProjectAuthority(options,context(current.canonical.access),{mode:"read",requireResource:true,requireActiveResource:true,resourceTypes:["runtime-free-application"],allowedPrincipalSources:["verified_session"]});
  if(hash(head.resource&&freeApplicationPublication(head.resource))!==hash(current.actual))return fail("Application publication changed during native output IO.",409);
  await current.canonical.revalidate();scope.signal?.throwIfAborted();
 }
 const receiptData=(canonical:Awaited<ReturnType<typeof readApplicationCanonical>>,request:unknown,result:unknown)=>({canonical:canonical.reference,floor:canonical.floor,request,result});
 async function call(scope:FreeApplicationLogicScope,request:{key:string;input:Record<string,unknown>}){
  const current=await selected(scope,request.key,"compute",request.input),registry=options.operations()!,args=nativeInput(current.binding,request.input);scope.signal?.throwIfAborted();
  const native=await registry.invoke(current.native.identity.apiName,args,current.native.access,{surface:"application",expected:{version:current.native.identity.version,generation:current.native.identity.generation},signal:scope.signal});
  if(!native.ok)return fail("The native pure Function did not complete.",422);
  await registry.authorizeResult(current.native.identity.apiName,args,native,current.native.access,{surface:"application",signal:scope.signal});
  await finalFence(scope,current,request.input,native);
  const nativeExpiresAt=native.data&&typeof native.data==="object"&&"expiresAt" in native.data&&typeof native.data.expiresAt==="string"?Date.parse(native.data.expiresAt):Infinity;
  const result={kind:"application_logic_compute_result" as const,applicationResourceId:scope.applicationResourceId,applicationVersion:scope.version,artifactSha256:scope.artifactSha256,key:request.key,nativeResult:native,expiresAt:new Date(Math.min(Date.now()+600000,current.canonical.expiresAt?Date.parse(current.canonical.expiresAt):Infinity,nativeExpiresAt)).toISOString()};
  if(Buffer.byteLength(JSON.stringify(result))>384*1024)return fail("Calculation output exceeds its inline byte budget.",413);
  return{...result,receipt:sign(planOf(current.binding)?"app-logic-result-v2":"app-logic-result-v1",receiptData(current.canonical,request,result))};
 }
 async function authorizeOutput(scope:FreeApplicationLogicScope,request:{key:string;input:Record<string,unknown>},value:unknown){
  if(!value||typeof value!=="object"||Array.isArray(value))return fail();const {receipt,...body}=value as Record<string,unknown>;
  const current=await selected(scope,request.key,"read",request.input);if(typeof receipt!=="string"||!matches(receipt,sign(planOf(current.binding)?"app-logic-result-v2":"app-logic-result-v1",receiptData(current.canonical,request,body))))return fail("Calculation result does not match its native producer.",409);
  if(body.kind!=="application_logic_compute_result"||body.applicationResourceId!==scope.applicationResourceId||body.applicationVersion!==scope.version||body.artifactSha256!==scope.artifactSha256||body.key!==request.key||typeof body.expiresAt!=="string"||!Number.isFinite(Date.parse(body.expiresAt))||Date.parse(body.expiresAt)<=Date.now())return fail();
  await options.operations()!.authorizeResult(current.native.identity.apiName,nativeInput(current.binding,request.input),body.nativeResult as PlatformOperationResult,current.native.access,{surface:"application",signal:scope.signal});await finalFence(scope,current,request.input,body.nativeResult as PlatformOperationResult);
 }
 async function publishedCatalog(scope:FreeApplicationLogicScope){const value=await publication(scope),aliases=[];for(const binding of value.actual.bridge.logicOperationBindings??[]){await selected(scope,binding.key,"read");aliases.push({key:binding.key,functionId:binding.functionId,resourceId:binding.resourceId,version:binding.version,definitionSha256:binding.definitionSha256,operation:binding.operation});}await value.canonical.revalidate();return{aliases};}
 return{prepareSelections,sealBindings,call,authorizeOutput,publishedCatalog,isReady:()=>Boolean(options.auth()?.resolveModelAuthorityCredential&&options.projects()&&options.operations()&&options.logic()?.authorizeRunOutput)};
}
export type PlatformFreeApplicationLogicConsumer=ReturnType<typeof createFreeApplicationLogicConsumer>;
