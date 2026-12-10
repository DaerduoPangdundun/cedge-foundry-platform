import type {LogicFunctionDefinition,LogicFunctionRunRecord,LogicFunctionRunRequest} from "#shared/logic";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {StaticLogicServiceOptions} from "../support/platform_logic_service_options.js";
import type {LogicExecutionRuntime} from "../execution/platform_logic_execution.js";
import {executeLogicRun} from "../execution/platform_logic_execution.js";
import {executeIsolatedLogicFunction,type LogicIsolatedArtifactExecutor} from "../execution/platform_logic_isolated_execution.js";
import {functionUsesIsolatedExecutor,withFunctionExecutionTimeout} from "../functions/platform_logic_function_management.js";
import {logicNativeClosedNodeUnavailableReason,LogicResultAuthorityError} from "./platform_logic_result_authority.js";
import {authorizeLogicNativeArtifact} from "./platform_logic_native_artifact_authority.js";
import {withLogicGraphSourceAuthority} from "./platform_logic_graph_source_authority.js";
import {logicRequestWithResolvedOntologyInputs} from "../models/platform_logic_ontology_inputs.js";
import {issueLogicProjectExecutionRuntimeAuthority} from "./platform_logic_project_execution_credential.js";
import {publicNativeLogicRun,type InternalLogicFunctionRunRecord} from "../execution/platform_logic_native_output_proof.js";
import {logicRunWithCaller} from "../execution/platform_logic_run_input_audit.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {readPlatformModelAccessContext,copyPlatformModelAccessContext,capturePlatformModelAuthorityCredential,platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import type {OntologyNativeSourceReceipt} from "../../../ontology/sources/ontology_object_source_authority.js";
import {nativeLogicApplicationOrigin} from "../support/platform_logic_native_application_origin.js";
import type {NativePureCodeExecutionProof} from "../../../code/build/code_build_capabilities.js";

export interface NativeLogicPureNode {functionId:string;version:string;definitionSha256:string;projectId:string;resourceId:string;resourceType:string;executionScope:"user_scoped"|"project_scoped"}
export interface NativeLogicPureEdge {parentFunctionId:string;parentVersion:string;blockId:string;childFunctionId:string;childVersion:string}
/** Serializable publication pins, not an execution credential. */
export interface NativeLogicPurePlan {kind:"logic-native-plan-v2";rootFunctionId:string;rootVersion:string;nodes:NativeLogicPureNode[];edges:NativeLogicPureEdge[]}
export interface NativeLogicPureChildReceipt extends NativeLogicPureEdge {parentRunId:string;ordinal:number;runId:string;inputsSha256:string;outputsSha256:string}
export interface NativeLogicClosedOutputProof {
 kind:"logic-native-closed-v2";runId:string;actor:string;organizationId:string;spaceId:string;projectId:string;resourceId:string;
 functionId:string;functionVersion:string;definitionSha256:string;inputsSha256:string;outputsSha256:string;
 originalAuthoritySha256:string;planSha256:string;children:NativeLogicPureChildReceipt[];
 sourceReceipt?:Readonly<OntologyNativeSourceReceipt>;execution?:Readonly<NativePureCodeExecutionProof>;
 parentInvocation?:{parentRunId:string;parentFunctionId:string;parentVersion:string;blockId:string;ordinal:number};
 executionScope:"user_scoped"|"project_scoped";projectAuthority?:{principalId:string;importedResourceIds:string[];expiresAt:string};
}
const plans=new WeakMap<object,{owner:object;authority:string;planSha256:string;definitions:Map<string,LogicFunctionDefinition>}>();
const deny=(message="Native pure Function authority is unavailable.",status=403):never=>{throw Object.assign(new LogicResultAuthorityError(),{message,status});};
const key=(id:string,version:string)=>`${id}\0${version}`;
export function isNativeLogicPurePlan(value:unknown):value is NativeLogicPurePlan {
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const p=value as Record<string,unknown>,text=(v:unknown)=>typeof v==="string"&&v.length>0&&v.length<=512;
 if(Object.keys(p).some(k=>!["kind","rootFunctionId","rootVersion","nodes","edges"].includes(k))||p.kind!=="logic-native-plan-v2"||!text(p.rootFunctionId)||!text(p.rootVersion)||!Array.isArray(p.nodes)||!p.nodes.length||p.nodes.length>16||!Array.isArray(p.edges)||p.edges.length>64)return false;
 return p.nodes.every(n=>n&&typeof n==="object"&&Object.keys(n).length===7&&["functionId","version","projectId","resourceId","resourceType"].every(k=>text(n[k]))&&/^[a-f0-9]{64}$/u.test(n.definitionSha256)&&["user_scoped","project_scoped"].includes(n.executionScope))
  &&p.edges.every(e=>e&&typeof e==="object"&&Object.keys(e).length===5&&["parentFunctionId","parentVersion","blockId","childFunctionId","childVersion"].every(k=>text(e[k])));
}
async function caller(access:PlatformObjectSetAccessRequest){
 const model=readPlatformModelAccessContext(access);if(!model||model.authorizeModel||platformModelAccessHasAdditionalAuthority(access)||access.principal?.source!=="verified_session"||access.principal.id!==model.actorId||!access.projectId||!access.organizationId||!access.spaceId)return deny();
 const first=await capturePlatformModelAuthorityCredential(access);if(first?.reference.kind!=="session")return deny();
 const principal=await model.resolvePrincipal(model.actorId,model);if(!principal)return deny();
 const effective=intersectPlatformPrincipal(intersectPlatformPrincipal(principal,model.principal),access.principal);
 const authority=hash({reference:first.reference,principal:effective,projectId:access.projectId,organizationId:access.organizationId,spaceId:access.spaceId,applicationOrigin:nativeLogicApplicationOrigin(first)});
 const original={...access,principal:effective};copyPlatformModelAccessContext(access,original);
 async function revalidate(){const current=await capturePlatformModelAuthorityCredential(access),fresh=await model!.resolvePrincipal(model!.actorId,model!);if(!current||current.reference.kind!=="session"||!fresh||current.expiresAt&&Date.parse(current.expiresAt)<=Date.now()||hash({reference:current.reference,principal:intersectPlatformPrincipal(intersectPlatformPrincipal(fresh,model!.principal),access.principal!),projectId:access.projectId,organizationId:access.organizationId,spaceId:access.spaceId,applicationOrigin:nativeLogicApplicationOrigin(current)})!==authority)return deny();}
 await revalidate();return{access:original,authority,revalidate,expiresAt:first.expiresAt};
}
export interface NativeLogicPureOwnerPorts {
 resolveDefinition(id:string,version:string|undefined,access:PlatformObjectSetAccessRequest):Promise<LogicFunctionDefinition>;
 persist(run:LogicFunctionRunRecord,tenant:{organizationId?:string;spaceId?:string}):Promise<void>;
 read(id:string,access:PlatformObjectSetAccessRequest):Promise<LogicFunctionRunRecord|null>;
 executor(tenant:{organizationId?:string;spaceId?:string}):LogicIsolatedArtifactExecutor|undefined;
 runtime:LogicExecutionRuntime;
}

export function createNativeLogicPureOwner(options:StaticLogicServiceOptions,ports:NativeLogicPureOwnerPorts){
 const owner={};
 async function resource(definition:LogicFunctionDefinition,original:Awaited<ReturnType<typeof caller>>){
  const b=definition.projectBinding,p=original.access.principal;if(!b||b.projectId!==original.access.projectId||!b.resourceId||!options.projects?.getResource||!p)return deny();
  const access={organizationId:original.access.organizationId,spaceId:original.access.spaceId,actor:p.id,actorGroups:p.groups??[],actorPermissions:p.permissions??[],actorMarkingIds:p.markingIds??[]};
  const project=(await options.projects.getProject(b.projectId,access)).project;
  const actual=(await options.projects.getResource(b.projectId,b.resourceId,access)).resource;
  if(!project||project.status!=="active")return deny();
  if(!actual||actual.status!=="active"||actual.resourceType!==(b.resourceType??"runtime-logic"))return deny();
  await original.revalidate();
 }
 async function source(definition:LogicFunctionDefinition,original:Awaited<ReturnType<typeof caller>>){await resource(definition,original);await authorizeLogicNativeArtifact(options,definition,original.access);await original.revalidate();}
 async function projectAuthority(definition:LogicFunctionDefinition,original:Awaited<ReturnType<typeof caller>>){
  const issued=await issueLogicProjectExecutionRuntimeAuthority({definition,projects:options.projects,initiatingPrincipal:original.access.principal!,tenant:original.access}),resourceId=definition.projectBinding?.resourceId;
  if(!resourceId||!issued.projectCredential.importedResourceIds.includes(resourceId))return deny();
  // Pure Code has no Object/SDK/data brokers. Attenuate the genuine issuer's
  // import ceiling to this exact Function; unrelated imports are not sources.
  return{...issued,projectCredential:{...issued.projectCredential,importedResourceIds:[resourceId]}};
 }
 async function prepare(definition:LogicFunctionDefinition,access:PlatformObjectSetAccessRequest,expected?:NativeLogicPurePlan,purpose:"compute"|"read"="compute"):Promise<NativeLogicPurePlan>{
  const original=await caller(access);if(expected&&!isNativeLogicPurePlan(expected))return deny();
  const nodes:NativeLogicPureNode[]=[],edges:NativeLogicPureEdge[]=[],definitions=new Map<string,LogicFunctionDefinition>(),visiting=new Set<string>();
  async function visit(id:string,version:string,depth:number){
   if(depth>4||visiting.has(id))return deny("Native Function dependency cycle or depth exceeds its boundary.",409);
   const existing=nodes.find(n=>n.functionId===id);if(existing){if(existing.version!==version)return deny();return;}
   if(nodes.length>=16)return deny("Native Function dependency closure exceeds its boundary.",413);
   const actual=await ports.resolveDefinition(id,version,original.access);if(actual.id!==id||actual.version!==version)return deny();
   const reason=logicNativeClosedNodeUnavailableReason(actual);if(reason)return deny(reason,409);
   const b=actual.projectBinding;if(!b||b.projectId!==access.projectId||!b.resourceId)return deny();
   if(purpose==="compute"||id===definition.id)await source(actual,original);
   const node:NativeLogicPureNode={functionId:id,version,definitionSha256:hash(actual),projectId:b.projectId,resourceId:b.resourceId,resourceType:b.resourceType??"runtime-logic",executionScope:actual.execution.scope==="project_scoped"?"project_scoped":"user_scoped"};
   nodes.push(node);definitions.set(id,structuredClone(actual));visiting.add(id);
   for(const block of actual.blocks.filter(b=>b.kind==="execute_function")){
    if(!block.functionId||block.toolName||edges.length>=64)return deny();
    const edge=expected?.edges.find(e=>e.parentFunctionId===id&&e.parentVersion===version&&e.blockId===block.id);
    if(expected&&!edge)return deny("Published native dependency edge changed.",409);
    const child=await ports.resolveDefinition(block.functionId,edge?.childVersion,original.access);
    const selected={parentFunctionId:id,parentVersion:version,blockId:block.id,childFunctionId:child.id,childVersion:child.version};
    if(edge&&hash(edge)!==hash(selected))return deny();edges.push(selected);await visit(child.id,child.version,depth+1);
   }
   visiting.delete(id);
  }
  await visit(definition.id,definition.version,0);const root=definitions.get(definition.id);if(!root||hash(root)!==hash(definition))return deny("Exact native Function definition changed.",409);
  const plan:NativeLogicPurePlan={kind:"logic-native-plan-v2",rootFunctionId:definition.id,rootVersion:definition.version,nodes:nodes.sort((a,b)=>key(a.functionId,a.version).localeCompare(key(b.functionId,b.version))),edges:edges.sort((a,b)=>hash(a).localeCompare(hash(b)))};
  if(expected&&hash(expected)!==hash(plan))return deny("Published native Function dependency closure changed.",409);
  await original.revalidate();plan.nodes.forEach(Object.freeze);plan.edges.forEach(Object.freeze);Object.freeze(plan.nodes);Object.freeze(plan.edges);Object.freeze(plan);plans.set(plan,{owner,authority:original.authority,planSha256:hash(plan),definitions});return plan;
 }
 function admitted(plan:NativeLogicPurePlan,original:Awaited<ReturnType<typeof caller>>){const proof=plans.get(plan);if(!proof||proof.owner!==owner||proof.authority!==original.authority||proof.planSha256!==hash(plan))return deny();return proof;}
 async function run(plan:NativeLogicPurePlan,input:Record<string,unknown>,access:PlatformObjectSetAccessRequest,signal?:AbortSignal){
  const original=await caller(access),prepared=admitted(plan,original);if(!original.access.principal?.permissions?.includes("logic.run"))return deny();
  const definitions=new Map(prepared.definitions),tenant={organizationId:access.organizationId,spaceId:access.spaceId};let count=0,persistedBytes=0,expiresAt=original.expiresAt?Date.parse(original.expiresAt):Infinity;
  async function invoke(definition:LogicFunctionDefinition,business:Record<string,unknown>,depth:number,parentSignal?:AbortSignal,parentInvocation?:NativeLogicClosedOutputProof["parentInvocation"]):Promise<InternalLogicFunctionRunRecord>{
   parentSignal?.throwIfAborted();if(++count>64||depth>4)return deny("Native child invocation budget exceeded.",413);
   const expected=definitions.get(definition.id);if(!expected||hash(expected)!==hash(definition))return deny();
   const actual=await ports.resolveDefinition(definition.id,definition.version,original.access);if(hash(actual)!==hash(expected))return deny();await source(actual,original);
   const project=actual.execution.scope==="project_scoped"?await projectAuthority(actual,original):undefined;
   await original.revalidate();if(project)expiresAt=Math.min(expiresAt,Date.parse(project.projectCredential.expiresAt));
   const check=async()=>{parentSignal?.throwIfAborted();if(Date.now()>=expiresAt)return deny("Native original execution authority expired.",401);await source(actual,original);if(project){const current=await projectAuthority(actual,original);if(current.principal.id!==project.principal.id||hash(current.projectCredential.importedResourceIds)!==hash(project.projectCredential.importedResourceIds))return deny();await original.revalidate();}};
   const request:LogicFunctionRunRequest={...tenant,functionId:actual.id,version:actual.version,input:structuredClone(business),actor:original.access.principal!.id,mode:"read_only",dryRun:true},children:NativeLogicPureChildReceipt[]=[];
   let childFailure:unknown,childOrdinal=0,run:LogicFunctionRunRecord,receipt:Readonly<OntologyNativeSourceReceipt>|undefined,execution:Readonly<NativePureCodeExecutionProof>|undefined;
   if(functionUsesIsolatedExecutor(actual)){
    const executor=ports.executor(tenant);if(!executor)return deny("Native isolated executor is unavailable.",503);
    run=await executeIsolatedLogicFunction(actual,request,"read_only",executor,{preview:false,capabilityMode:"pure",principal:project?.principal??original.access.principal,projectCredential:project?.projectCredential,signal:parentSignal});
    execution=(run as InternalLogicFunctionRunRecord).nativeOutputAuthority?.execution;if(!execution)return deny();
   }else{
    run=await withLogicGraphSourceAuthority(options,actual,request,original.access,async(sourceReceipt,sourceAccess,objects)=>{
     receipt=sourceReceipt;const resolved=await logicRequestWithResolvedOntologyInputs(actual,request,objects??options.objects,{tenant,principal:sourceAccess?.principal??original.access.principal,objectAccess:sourceAccess??original.access});
     return withFunctionExecutionTimeout(actual,false,parentSignal,currentSignal=>executeLogicRun(actual,resolved,"read_only",{...ports.runtime,tools:undefined,llm:undefined,embeddings:undefined,speech:undefined,vectorStore:undefined,actionProposals:undefined,objects:objects??options.objects,depth,tenant,principal:original.access.principal,objectAccess:sourceAccess??original.access,functionsById:definitions,signal:currentSignal,executeNativeFunction:async(child,childRequest,mode,_runtime,site)=>{
      if(mode!=="read_only")return deny();const edge=plan.edges.find(e=>e.parentFunctionId===site.parentFunctionId&&e.parentVersion===site.parentVersion&&e.blockId===site.blockId);if(!edge||child.id!==edge.childFunctionId||child.version!==edge.childVersion)return deny();
      await check();const ordinal=childOrdinal++;let record:InternalLogicFunctionRunRecord;try{record=await invoke(child,childRequest.input,depth+1,currentSignal,{...site,ordinal});}catch(error){childFailure=error;throw error;}if(record.status!=="completed")return deny("Native child computation did not complete.",422);
      if(!site.parentRunId)return deny();children.push({...edge,parentRunId:site.parentRunId,ordinal,runId:record.runId,inputsSha256:hash(record.input),outputsSha256:hash(record.outputs)});await check();return record;
     }}));
    });
   }
   if(run.status!=="completed")throw Object.assign(new LogicResultAuthorityError(),{status:422,cause:{functionId:actual.id,problems:run.problems,blocks:run.blocks,childFailure:childFailure instanceof Error?{message:childFailure.message,stack:childFailure.stack,cause:childFailure.cause}:childFailure}});await check();
   const b=actual.projectBinding!,proof:NativeLogicClosedOutputProof={kind:"logic-native-closed-v2",runId:run.runId,actor:request.actor!,organizationId:tenant.organizationId!,spaceId:tenant.spaceId!,projectId:b.projectId,resourceId:b.resourceId,functionId:actual.id,functionVersion:actual.version,definitionSha256:hash(actual),inputsSha256:hash(run.input),outputsSha256:hash(run.outputs),originalAuthoritySha256:original.authority,planSha256:hash(plan),children:children.map(c=>{if(c.parentRunId!==run.runId)return deny();return c;}),...(parentInvocation?{parentInvocation}:{}),executionScope:project?"project_scoped":"user_scoped",...(receipt?{sourceReceipt:structuredClone(receipt)}:{}),...(execution?{execution:structuredClone(execution)}:{}),...(project?{projectAuthority:{principalId:project.projectCredential.principalId,importedResourceIds:project.projectCredential.importedResourceIds,expiresAt:project.projectCredential.expiresAt}}:{})};
   const record:InternalLogicFunctionRunRecord={...logicRunWithCaller(run,{projectId:b.projectId,resourceId:b.resourceId,resourceType:b.resourceType??"runtime-logic"}),nativeOutputAuthority:proof};const recordBytes=Buffer.byteLength(JSON.stringify(record));persistedBytes+=recordBytes;if(recordBytes>512*1024||persistedBytes>4*1024*1024)return deny("Native Function invocation records exceed their byte boundary.",413);await ports.persist(record,tenant);await check();return record;
  }
  const root=definitions.get(plan.rootFunctionId);if(!root)return deny();const record=await invoke(root,input,0,signal);await original.revalidate();return{ok:true as const,run:publicNativeLogicRun(record),expiresAt:Number.isFinite(expiresAt)?new Date(expiresAt).toISOString():undefined};
 }
 async function authorize(runId:string,plan:NativeLogicPurePlan,access:PlatformObjectSetAccessRequest,signal?:AbortSignal){
  const original=await caller(access);admitted(plan,original);const seen=new Set<string>();
  async function visit(id:string,nodeId:string,version:string,depth:number,expectedParent?:NativeLogicClosedOutputProof["parentInvocation"]){
   signal?.throwIfAborted();if(depth>4||seen.has(id)||seen.size>=64)return deny();seen.add(id);
   const node=plan.nodes.find(n=>n.functionId===nodeId&&n.version===version);if(!node)return deny();
   const definition=await ports.resolveDefinition(nodeId,version,original.access);if(hash(definition)!==node.definitionSha256||logicNativeClosedNodeUnavailableReason(definition))return deny();
   await source(definition,original);const run=await ports.read(id,original.access),proof=(run as InternalLogicFunctionRunRecord|null)?.nativeOutputAuthority;
   if(!run||!proof||proof.kind!=="logic-native-closed-v2"||run.status!=="completed"||run.mode!=="read_only"||run.actor!==original.access.principal?.id||run.functionId!==nodeId||run.functionVersion!==version||run.projectId!==node.projectId||run.resourceId!==node.resourceId||proof.runId!==id||proof.actor!==run.actor||proof.organizationId!==access.organizationId||proof.spaceId!==access.spaceId||proof.projectId!==node.projectId||proof.resourceId!==node.resourceId||proof.functionId!==nodeId||proof.functionVersion!==version||proof.definitionSha256!==hash(definition)||proof.inputsSha256!==hash(run.input)||proof.outputsSha256!==hash(run.outputs)||proof.planSha256!==hash(plan)||proof.originalAuthoritySha256!==original.authority||hash(proof.parentInvocation??null)!==hash(expectedParent??null))return deny();
   const project=definition.execution.scope==="project_scoped"?await projectAuthority(definition,original):undefined;
   if(project?(proof.executionScope!=="project_scoped"||!proof.projectAuthority||proof.projectAuthority.principalId!==project.principal.id||!Number.isFinite(Date.parse(proof.projectAuthority.expiresAt))||Date.parse(proof.projectAuthority.expiresAt)<=Date.now()||hash(proof.projectAuthority.importedResourceIds)!==hash(project.projectCredential.importedResourceIds)):proof.projectAuthority!==undefined||proof.executionScope!=="user_scoped")return deny();
   await original.revalidate();
   const matches=await withLogicGraphSourceAuthority(options,definition,{input:run.input},original.access,async actual=>actual?Boolean(proof.sourceReceipt&&actual.sourceSha256===proof.sourceReceipt.sourceSha256&&actual.producerViewSha256===proof.sourceReceipt.producerViewSha256&&actual.organizationId===proof.sourceReceipt.organizationId&&actual.spaceId===proof.sourceReceipt.spaceId&&actual.projectId===proof.sourceReceipt.projectId):proof.sourceReceipt===undefined);if(!matches)return deny();
   if(functionUsesIsolatedExecutor(definition)){const e=proof.execution,a=definition.source?.artifact;if(!e||e.kind!=="code-native-pure-v1"||e.status!=="succeeded"||e.buildId!==a?.buildId||e.artifactSha256!==a.artifactSha256||e.entrypoint!==a.entrypoint||e.functionName!==a.functionName)return deny();}else if(proof.execution)return deny();
   const references=run.blocks.filter(b=>b.nestedFunctionRun);if(!Array.isArray(proof.children)||proof.children.length>64||new Set(proof.children.map(c=>c.ordinal)).size!==proof.children.length||proof.children.some(c=>!Number.isSafeInteger(c.ordinal)||c.ordinal<0)||references.length!==proof.children.length)return deny();
   for(const child of proof.children){const edge=plan.edges.find(e=>e.parentFunctionId===nodeId&&e.parentVersion===version&&e.blockId===child.blockId),reference=references.find(b=>b.blockId===child.blockId&&b.nestedFunctionRun?.runId===child.runId);if(!edge||!reference||child.parentRunId!==id||hash(edge)!==hash({parentFunctionId:child.parentFunctionId,parentVersion:child.parentVersion,blockId:child.blockId,childFunctionId:child.childFunctionId,childVersion:child.childVersion}))return deny();const actual=await visit(child.runId,child.childFunctionId,child.childVersion,depth+1,{parentRunId:id,parentFunctionId:nodeId,parentVersion:version,blockId:child.blockId,ordinal:child.ordinal});if(hash(actual.input)!==child.inputsSha256||hash(actual.outputs)!==child.outputsSha256)return deny();}
   await source(definition,original);await original.revalidate();return run;
  }
  const run=await visit(runId,plan.rootFunctionId,plan.rootVersion,0);await original.revalidate();return publicNativeLogicRun(run);
 }
 return{prepare,run,authorize};
}
