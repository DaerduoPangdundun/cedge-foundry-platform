import {AsyncLocalStorage} from "node:async_hooks";
import {createHash} from "node:crypto";
import {withLlmExecutionAccounting,withLlmExecutionBudget,type LlmExecutionAccounting,type ChatCompletionUsage,type LlmExecutionBudgetSnapshot} from "#agent";
import type {PlatformExecutionKernelPersistence} from "../executions/platform_execution_kernel.js";
import {createModelExecutionBudget,modelExecutionRemainingTime,ModelExecutionBudgetError,type ModelExecutionIdentity,type ModelExecutionLimits} from "./platform_model_execution_budget.js";

export type ModelExecutionReference={namespace:string;executionId:string};
export type ModelExecutionAuthority=Pick<ModelExecutionIdentity,"organizationId"|"spaceId"|"actor"|"projectId">;
type Context={kernel:PlatformExecutionKernelPersistence;namespace:string;identity:ModelExecutionIdentity;limits:ModelExecutionLimits;closeOnExit?:boolean;notAfter?:string};
type Budget=ReturnType<typeof createModelExecutionBudget>;
const execution=new AsyncLocalStorage<Context & {store:Budget;notAfter:string}>();
const zero=()=>({inputTokens:0,outputTokens:0,totalTokens:0});
function assertExecutionAuthority(owner:ModelExecutionAuthority,authority:ModelExecutionAuthority):void{
  if(!authority||typeof authority.actor!=="string"||!authority.actor.trim()
    ||owner.organizationId!==authority.organizationId||owner.spaceId!==authority.spaceId||owner.actor!==authority.actor||owner.projectId!==authority.projectId)
    throw new ModelExecutionBudgetError("Model execution authority must retain its original tenant, actor and project.",403);
}
function earliestDeadline(...values:(string|undefined)[]):string{
  const deadlines=values.filter((value):value is string=>value!==undefined);
  for(const expiresAt of deadlines)modelExecutionRemainingTime({expiresAt});
  return deadlines.reduce((one,two)=>Date.parse(one)<=Date.parse(two)?one:two);
}
async function withinExecutionDeadline<T>(identity:Pick<ModelExecutionIdentity,"expiresAt">,maxProviderCalls:number,run:()=>Promise<T>):Promise<T>{
  const maxWallClockMs=modelExecutionRemainingTime(identity);
  return maxWallClockMs===undefined?run():(await withLlmExecutionBudget({maxProviderCalls,maxWallClockMs},run)).result;
}
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
/** A canonical digest pins budget ownership; it does not grant publication access. */
export const modelExecutionArtifactDigest=(value:unknown)=>createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");

function observed(usage:ChatCompletionUsage|undefined):usage is Required<ChatCompletionUsage>{
  return Boolean(usage&&[usage.inputTokens,usage.outputTokens,usage.totalTokens].every(value=>Number.isSafeInteger(value)&&value!>=0)
    &&Number.isSafeInteger(usage.inputTokens!+usage.outputTokens!)&&usage.totalTokens!>=usage.inputTokens!+usage.outputTokens!);
}

/** One durable reservation per actual HTTP attempt, including automatic retries. */
export function modelExecutionAccounting(store:Budget):LlmExecutionAccounting{
  const reserve=async(input:number,output:number)=>{
    try{return await store.reserve(input,output);}catch(error){
      if(error instanceof ModelExecutionBudgetError&&error.status===429)error.name="AgentRuntimeTokenBudgetExceededError";
      throw error;
    }
  };
  return {open:async input=>{
    input.signal?.throwIfAborted();
    const allocated=[await reserve(input.inputTokens,input.maxOutputTokens)];
    const output=allocated[0]!.outputTokens;
    let prepared=0,finished=false;
    return {maxOutputTokens:output,
      async beforeHttp(signal){
        signal?.throwIfAborted();
        if(prepared>=allocated.length)allocated.push(await reserve(input.inputTokens,output));
        const allowance=allocated[prepared]!;
        // The request body is already encoded. A smaller retry allocation must
        // stop before dispatch rather than send the older, larger output cap.
        if(allowance.outputTokens<output){const error=new ModelExecutionBudgetError("The remaining execution allowance cannot fund another model attempt.",429);error.name="AgentRuntimeTokenBudgetExceededError";throw error;}
        signal?.throwIfAborted();prepared++;
      },
      async settle(outcome){
        if(finished)return;
        if(!Number.isSafeInteger(outcome.httpAttempts)||outcome.httpAttempts<0||outcome.httpAttempts>allocated.length||outcome.httpAttempts>prepared
          ||(outcome.providerAttempts?.length??0)>outcome.httpAttempts
          ||!Number.isSafeInteger(outcome.maxOutputTokens)||outcome.maxOutputTokens<1||outcome.maxOutputTokens>output)
          throw new ModelExecutionBudgetError("The SDK dispatch outcome does not match its durable reservation.",503);
        for(let index=0;index<allocated.length;index++){
          const sent=index<outcome.httpAttempts,known=sent&&index===outcome.httpAttempts-1&&observed(outcome.usage);
          const usage=known?{inputTokens:outcome.usage!.inputTokens!,outputTokens:outcome.usage!.outputTokens!,totalTokens:outcome.usage!.totalTokens!}:zero();
          const unknown=sent&&!known?{inputTokens:input.inputTokens,outputTokens:outcome.maxOutputTokens,totalTokens:input.inputTokens+outcome.maxOutputTokens}:zero();
          const report:LlmExecutionBudgetSnapshot={coverage:"shared_sdk_clients",logicalCalls:1,httpAttempts:sent?1:0,responsesWithUsage:known?1:0,responsesWithoutUsage:sent&&!known?1:0,usage,pendingAllowance:zero(),unconfirmedAllowance:unknown,mediaTextEstimateOnly:false};
          const after=await store.settle(allocated[index]!.id,report,outcome.providerAttempts?.[index]);
          if(after.overLimit&&index===allocated.length-1)throw new ModelExecutionBudgetError("The model reported usage beyond the persistent task budget.",429,{code:"MODEL_EXECUTION_BUDGET_EXCEEDED",requestSent:sent,budget:after});
        }
        finished=true;
      }
    };
  }};
}

export async function withPersistentModelExecution<T>(context:Context,run:()=>Promise<T>):Promise<T>{
  const parent=execution.getStore();
  if(parent){
    assertExecutionAuthority(parent.identity,context.identity);
    if(parent.namespace!==context.namespace)throw new ModelExecutionBudgetError("A nested model execution cannot change its budget namespace.",403);
    const notAfter=earliestDeadline(parent.notAfter,context.identity.expiresAt,context.notAfter);
    // Keep root ledger ownership intact while the current branch carries its narrowest mandate.
    return withinExecutionDeadline({expiresAt:notAfter},context.limits.maxProviderCalls,()=>execution.run({...parent,notAfter},run));
  }
  const notAfter=earliestDeadline(context.identity.expiresAt,context.notAfter);
  const store=createModelExecutionBudget(context.kernel,context.namespace,context.identity,context.limits);
  await store.ensure();
  try{
    return await withinExecutionDeadline({expiresAt:notAfter},context.limits.maxProviderCalls,()=>execution.run({...context,store,notAfter},()=>withLlmExecutionAccounting(modelExecutionAccounting(store),run)));
  }
  finally{if(context.closeOnExit)await store.closeAdmission();}
}

/** Only the server's active scope can attach this pointer to a signed grant. */
export function currentModelExecutionReference(authority:ModelExecutionAuthority):ModelExecutionReference|undefined{
  const current=execution.getStore();
  if(!current)return undefined;
  assertExecutionAuthority(current.identity,authority);
  modelExecutionRemainingTime({expiresAt:current.notAfter});
  return {namespace:current.namespace,executionId:current.store.executionId};
}

/** The signer may narrow this ceiling, never extend the ancestor's authority. */
export function currentModelExecutionGrant(authority:ModelExecutionAuthority):{reference:ModelExecutionReference;notAfter:string}|undefined{
  const reference=currentModelExecutionReference(authority);
  return reference?{reference,notAfter:execution.getStore()!.notAfter}:undefined;
}

/** A signed reference can reopen an existing ledger, never create another one. */
export async function withReferencedModelExecution<T>(input:{kernel:PlatformExecutionKernelPersistence|undefined;namespace:string;reference:ModelExecutionReference;tenant:{organizationId:string;spaceId:string};authority:Pick<ModelExecutionAuthority,"actor"|"projectId">;notAfter?:string},run:()=>Promise<T>):Promise<T>{
  const {kernel,reference}=input;
  if(!kernel?.compareAndSetExecution||reference.namespace!==input.namespace||!/^model-budget\/[a-f0-9]{64}$/u.test(reference.executionId))
    throw new ModelExecutionBudgetError("The delegated task budget is unavailable.",403);
  const parent=execution.getStore();
  if(parent&&(parent.namespace!==reference.namespace||parent.store.executionId!==reference.executionId))throw new ModelExecutionBudgetError("A delegated execution cannot replace its active root budget binding.",409);
  const record=await kernel.getExecution<{schemaVersion:number;identity:ModelExecutionIdentity;limits:ModelExecutionLimits}>(reference.namespace,reference.executionId,input.tenant);
  if(!record||record.kindId!=="model.execution-budget"||record.body?.schemaVersion!==1
    ||record.organizationId!==input.tenant.organizationId||record.spaceId!==input.tenant.spaceId
    ||record.body.identity?.organizationId!==input.tenant.organizationId||record.body.identity.spaceId!==input.tenant.spaceId)
    throw new ModelExecutionBudgetError("The delegated task budget does not exist in this tenant.",403);
  if(!input.authority)throw new ModelExecutionBudgetError("Delegated model execution requires its verified actor and project authority.",403);
  assertExecutionAuthority(record.body.identity,{organizationId:input.tenant.organizationId,spaceId:input.tenant.spaceId,actor:input.authority.actor,projectId:input.authority.projectId});
  const context={kernel,namespace:reference.namespace,identity:record.body.identity,limits:record.body.limits,notAfter:input.notAfter};
  const store=createModelExecutionBudget(kernel,context.namespace,context.identity,context.limits);
  if(store.executionId!==reference.executionId)throw new ModelExecutionBudgetError("The delegated task budget binding changed.",409);
  await store.snapshot();
  return withPersistentModelExecution(context,run);
}
