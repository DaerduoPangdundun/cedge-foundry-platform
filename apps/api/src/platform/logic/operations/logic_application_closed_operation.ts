import type {PlatformOperationContribution,PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import type {LogicOperationServices} from "./logic_operation_contract.js";
import {LOGIC_OPERATION_OWNER,logicOperationInputSchema} from "./logic_operation_contract.js";
import {logicProjectAuthority,resolveLogicPublication,publicLogicRun} from "./logic_publication_authority.js";
import {isNativeLogicPurePlan} from "../access/platform_logic_native_pure_authority.js";
import {requireNativeLogicApplicationOrigin} from "../support/platform_logic_native_application_origin.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";

export const LOGIC_APPLICATION_CLOSED_COMPUTE_OPERATION="platform.logic.function.application.compute.v2";
const text={type:"string",minLength:1,maxLength:512},sha={type:"string",pattern:"^[a-f0-9]{64}$"},shape=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
export const nativeLogicPurePlanSchema=shape({kind:{const:"logic-native-plan-v2"},rootFunctionId:text,rootVersion:text,nodes:{type:"array",minItems:1,maxItems:16,items:shape({functionId:text,version:text,definitionSha256:sha,projectId:text,resourceId:text,resourceType:text,executionScope:{enum:["user_scoped","project_scoped"]}})},edges:{type:"array",maxItems:64,items:shape({parentFunctionId:text,parentVersion:text,blockId:text,childFunctionId:text,childVersion:text})}});
const unavailable=():never=>{throw new PlatformOperationError("logic_native_closed_unavailable","Closed native Function authority is unavailable.",403);};

/** Plan JSON consists only of immutable request pins. The native owner must
 * reauthenticate and revalidate every node before issuing its private brand. */
export function logicApplicationClosedComputeOperation(services:LogicOperationServices):PlatformOperationContribution {
 async function prepare(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,purpose:"compute"|"read"){
  const origin=await requireNativeLogicApplicationOrigin(context.access);if(origin.planSha256!==hash(input.nativePlan)||origin.inputsSha256!==hash(input.input??{}))return unavailable();
  const authority=await logicProjectAuthority(services,context,true),logic=services.logic();
  if(!authority.principal.permissions?.includes("logic.run")||!logic?.prepareNativePurePublication||!logic.computeNativePureFunction||!logic.authorizeNativePureRunOutput||!isNativeLogicPurePlan(input.nativePlan))return unavailable();
  const value=await resolveLogicPublication(services,context,input,true);if(!value.definition||input.nativePlan.rootFunctionId!==value.definition.id||input.nativePlan.rootVersion!==value.definition.version)return unavailable();
  const plan=await logic.prepareNativePurePublication(value.definition,context.access,input.nativePlan,purpose);return{logic,plan};
 }
 const basic=logicOperationInputSchema("preview"),properties=basic.properties as Record<string,unknown>;
 return{definition:{operationId:"platform.logic.function.application.compute.v2",apiName:LOGIC_APPLICATION_CLOSED_COMPUTE_OPERATION,version:"2.0.0",owner:LOGIC_OPERATION_OWNER,title:"Compute a closed native Function dependency plan",description:"Exact transitive pure Graph/Code computation with original caller, native child receipts and project execution authority.",effect:"compute",execution:"sync",scope:"project",resourceTypes:["runtime-logic","code-repository"],projectAccess:"write",resultAccess:"custom",requiredPermissions:["logic.run"],allowedPrincipalSources:["verified_session"],surfaces:["application"],inputSchema:shape({...properties,nativePlan:nativeLogicPurePlanSchema}),outputSchema:shape({run:shape({runId:text,functionId:text,functionVersion:text,status:text,mode:text,startedAt:text,completedAt:text},["runId","functionId","functionVersion","status","mode","startedAt"]),outputs:{type:"object"},outputsSha256:sha,nativePlanSha256:sha,expiresAt:{type:"string",format:"date-time"}},["run","outputs","outputsSha256","nativePlanSha256"])},
  isReady:()=>Boolean(services.logic()?.computeNativePureFunction&&services.logic()?.prepareNativePurePublication&&services.logic()?.authorizeNativePureRunOutput&&services.auth()&&services.projects()),
  authorize:async(input,context)=>{await prepare(input,context,"compute");},
  execute:async(input,context)=>{const {logic,plan}=await prepare(input,context,"compute"),response=await logic.computeNativePureFunction!(plan,structuredClone(input.input as Record<string,unknown>??{}),context.access,context.signal),run=await logic.authorizeNativePureRunOutput!(response.run.runId,plan,context.access,context.signal);return{run:publicLogicRun(run),outputs:run.outputs,outputsSha256:hash(run.outputs),nativePlanSha256:hash(plan),...(response.expiresAt?{expiresAt:response.expiresAt}:{})};},
  authorizeResult:async(input,data,context)=>{const {logic,plan}=await prepare(input,context,"read"),saved=data as {run?:{runId?:string};outputs?:unknown;outputsSha256?:string;nativePlanSha256?:string;expiresAt?:string};if(!saved.run?.runId||saved.nativePlanSha256!==hash(plan)||saved.expiresAt&&Date.parse(saved.expiresAt)<=Date.now())return unavailable();const run=await logic.authorizeNativePureRunOutput!(saved.run.runId,plan,context.access,context.signal);if(hash(run.outputs)!==saved.outputsSha256||hash(saved.outputs)!==saved.outputsSha256||hash(saved.run)!==hash(publicLogicRun(run)))return unavailable();}
 };
}
