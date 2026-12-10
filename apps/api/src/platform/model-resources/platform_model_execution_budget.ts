import {createHash,randomUUID} from "node:crypto";
import {
  OpenAICompatibleChat, estimateLlmExecutionInput, isLlmProviderAttemptEvidence, withLlmExecutionBudget, withLlmProviderAttemptEvidence,
  type ChatCompletionOptions, type ChatCompletionResult, type ChatMessage, type LlmExecutionBudgetSnapshot,
  type LlmProviderAttemptEvidence, type ProviderConfig
} from "#agent";
import type {PlatformExecutionKernelPersistence,PlatformExecutionRecord} from "../executions/platform_execution_kernel.js";

type Tokens={inputTokens:number;outputTokens:number;totalTokens:number};
export const SUPERVISED_MODEL_ACCOUNTING_POLICY="supervised-model-ports-v1" as const;
export type ModelExecutionIdentity={organizationId:string;spaceId:string;functionId:string;runId:string;actor:string;expiresAt:string;artifactSha256:string;projectId?:string;parentExecution?:{namespace:string;executionId:string};accountingPolicy?:typeof SUPERVISED_MODEL_ACCOUNTING_POLICY};
export type ModelExecutionLimits={maxProviderCalls:number;maxInputTokens:number;maxOutputTokens:number;maxTotalTokens:number};
export const FUNCTION_MODEL_EXECUTION_LIMITS:Readonly<ModelExecutionLimits>=Object.freeze({maxProviderCalls:8,maxInputTokens:65_536,maxOutputTokens:32_768,maxTotalTokens:98_304});
type Report=Pick<LlmExecutionBudgetSnapshot,"httpAttempts"|"usage"|"unconfirmedAllowance"|"responsesWithUsage"|"responsesWithoutUsage">;
type Reservation={id:string;allowance:Tokens;createdAt:string;report?:Report;providerAttempt?:LlmProviderAttemptEvidence};
type State={schemaVersion:1;identity:ModelExecutionIdentity;limits:ModelExecutionLimits;reservations:Reservation[];admissionClosed?:true};
export type ModelExecutionBudgetSnapshot={providerCalls:number;usage:Tokens;pendingAllowance:Tokens;unconfirmedAllowance:Tokens;overLimit:boolean};
export const MODEL_EXECUTION_BUDGET_KIND="model.execution-budget";
const zero=():Tokens=>({inputTokens:0,outputTokens:0,totalTokens:0});
const fields=["inputTokens","outputTokens","totalTokens"] as const;
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
const modelBudgetExecutionId=(namespace:string,owner:ModelExecutionIdentity)=>
  "model-budget/"+hash([namespace,owner.organizationId,owner.spaceId,owner.functionId,owner.runId]);
const positive=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>0;
const tokens=(value:Tokens)=>Boolean(value&&fields.every(key=>Number.isSafeInteger(value[key])&&value[key]>=0)
  &&Number.isSafeInteger(value.inputTokens+value.outputTokens)&&value.totalTokens>=value.inputTokens+value.outputTokens);
const isZero=(value:Tokens)=>fields.every(key=>value[key]===0);
function validateReport(report:Report,allowance:Tokens):void{
  if(![0,1].includes(report.httpAttempts)||!tokens(report.usage)||!tokens(report.unconfirmedAllowance)
    ||![0,1].includes(report.responsesWithUsage)||![0,1].includes(report.responsesWithoutUsage)
    ||report.responsesWithUsage+report.responsesWithoutUsage!==report.httpAttempts)
    throw new ModelExecutionBudgetError("Stored model usage is invalid.",503);
  if(report.httpAttempts===0&&(!isZero(report.usage)||!isZero(report.unconfirmedAllowance))
    ||report.responsesWithUsage===1&&!isZero(report.unconfirmedAllowance)
    ||report.responsesWithUsage===0&&!isZero(report.usage))
    throw new ModelExecutionBudgetError("Model usage does not match its dispatch outcome.",503);
  if(report.responsesWithoutUsage===1&&(report.unconfirmedAllowance.inputTokens!==allowance.inputTokens
    ||report.unconfirmedAllowance.outputTokens<1||report.unconfirmedAllowance.outputTokens>allowance.outputTokens
    ||report.unconfirmedAllowance.totalTokens!==report.unconfirmedAllowance.inputTokens+report.unconfirmedAllowance.outputTokens))
    throw new ModelExecutionBudgetError("An unknown model response must retain its reserved allowance.",503);
}
const add=(target:Tokens,value:Tokens)=>{for(const key of fields){target[key]+=value[key];if(!Number.isSafeInteger(target[key]))throw new Error("Model budget accounting exceeds the supported range.");}};
export class ModelExecutionBudgetError extends Error {
  constructor(message:string,readonly status:number,readonly details:Record<string,unknown>={}){super(message);this.name="ModelExecutionBudgetError";}
}
/** Bound the current request by the original execution's absolute expiry. */
export function modelExecutionRemainingTime(identity:Pick<ModelExecutionIdentity,"expiresAt">):number|undefined{
  const expires=Date.parse(identity.expiresAt),remaining=expires-Date.now();
  if(!Number.isFinite(expires)||remaining<=0)throw new ModelExecutionBudgetError("The original model execution authority has expired.",403);
  // Node timers above this limit wrap to 1ms. Distant sentinels need no timer.
  return remaining<=2_147_483_647?Math.max(1,Math.floor(remaining)):undefined;
}
function identityValue(identity:ModelExecutionIdentity):ModelExecutionIdentity{
  for(const key of ["organizationId","spaceId","functionId","runId","actor"] as const)if(typeof identity[key]!=="string"||!identity[key].trim()||identity[key].length>512)throw new ModelExecutionBudgetError("A verified model execution identity is required.",403);
  if(!Number.isFinite(Date.parse(identity.expiresAt))||!/^[a-f0-9]{64}$/u.test(identity.artifactSha256)||identity.projectId!==undefined&&(!identity.projectId.trim()||identity.projectId.length>512))throw new ModelExecutionBudgetError("The model execution binding is invalid.",403);
  if(identity.accountingPolicy!==undefined&&identity.accountingPolicy!==SUPERVISED_MODEL_ACCOUNTING_POLICY)throw new ModelExecutionBudgetError("The model accounting coverage is invalid.",403);
  if(identity.parentExecution!==undefined&&(!identity.parentExecution.namespace?.trim()||identity.parentExecution.namespace.length>512||!/^model-budget\/[a-f0-9]{64}$/u.test(identity.parentExecution.executionId)))throw new ModelExecutionBudgetError("The parent model execution binding is invalid.",403);
  return {organizationId:identity.organizationId,spaceId:identity.spaceId,functionId:identity.functionId,runId:identity.runId,actor:identity.actor,expiresAt:identity.expiresAt,artifactSha256:identity.artifactSha256,...(identity.projectId?{projectId:identity.projectId}:{}),...(identity.parentExecution?{parentExecution:{namespace:identity.parentExecution.namespace,executionId:identity.parentExecution.executionId}}:{}),...(identity.accountingPolicy?{accountingPolicy:identity.accountingPolicy}:{})};
}
function limitsValue(limits:ModelExecutionLimits):ModelExecutionLimits{
  if(![limits.maxProviderCalls,limits.maxInputTokens,limits.maxOutputTokens,limits.maxTotalTokens].every(positive)||limits.maxProviderCalls>256)throw new ModelExecutionBudgetError("The server model budget policy is invalid.",503);
  return {maxProviderCalls:limits.maxProviderCalls,maxInputTokens:limits.maxInputTokens,maxOutputTokens:limits.maxOutputTokens,maxTotalTokens:limits.maxTotalTokens};
}
function summarize(state:State):ModelExecutionBudgetSnapshot{
  const result:ModelExecutionBudgetSnapshot={providerCalls:0,usage:zero(),pendingAllowance:zero(),unconfirmedAllowance:zero(),overLimit:false};
  for(const reservation of state.reservations){
    if(!reservation.id||!tokens(reservation.allowance))throw new ModelExecutionBudgetError("Stored model budget reservations are invalid.",503);
    if (reservation.providerAttempt !== undefined && (reservation.report?.httpAttempts !== 1 || !isLlmProviderAttemptEvidence(reservation.providerAttempt))) {
      throw new ModelExecutionBudgetError("Stored model provider attempt evidence is invalid.", 503);
    }
    if(reservation.report){const report=reservation.report;validateReport(report,reservation.allowance);
      result.providerCalls+=report.httpAttempts;add(result.usage,report.usage);add(result.unconfirmedAllowance,report.unconfirmedAllowance);
    }else{result.providerCalls++;add(result.pendingAllowance,reservation.allowance);}
  }
  result.overLimit=result.providerCalls>state.limits.maxProviderCalls||fields.some((key,index)=>result.usage[key]+result.pendingAllowance[key]+result.unconfirmedAllowance[key]>[state.limits.maxInputTokens,state.limits.maxOutputTokens,state.limits.maxTotalTokens][index]!);
  return result;
}

/** Apply the same identity and settlement checks to an execution read by a usage reviewer. */
export function readModelExecutionBudgetEvidence(record: Pick<PlatformExecutionRecord<unknown>,
  "organizationId" | "spaceId" | "projectId" | "namespace" | "executionId" | "status" | "body">) {
  const state = record.body as State | undefined;
  if (!state || state.schemaVersion !== 1 || !state.identity || !state.limits || !Array.isArray(state.reservations)
    || state.reservations.length > 256 || !["open", "closed"].includes(record.status)
    || (state.admissionClosed !== undefined && state.admissionClosed !== true)
    || Boolean(state.admissionClosed) !== (record.status === "closed")) {
    throw new ModelExecutionBudgetError("Stored model budget evidence has an unsupported state.", 503);
  }
  const identity = identityValue(state.identity);
  limitsValue(state.limits);
  if (identity.organizationId !== record.organizationId || identity.spaceId !== record.spaceId
    || identity.projectId !== record.projectId || modelBudgetExecutionId(record.namespace, identity) !== record.executionId) {
    throw new ModelExecutionBudgetError("Stored model budget evidence has a different execution binding.", 503);
  }
  summarize(state);
  const seen = new Set<string>();
  for (const reservation of state.reservations) {
    const createdAt = Date.parse(reservation.createdAt);
    if (typeof reservation.id !== "string" || seen.has(reservation.id) || !Number.isFinite(createdAt)
      || new Date(createdAt).toISOString() !== reservation.createdAt) {
      throw new ModelExecutionBudgetError("Stored model budget evidence has an invalid reservation identity or time.", 503);
    }
    seen.add(reservation.id);
  }
  return { identity, reservations: state.reservations };
}

/** Uses the existing execution kernel's atomic CAS. Pending inference is never
 * released by a lease timeout or by constructing another service instance. */
export function createModelExecutionBudget(kernel:PlatformExecutionKernelPersistence|undefined,namespace:string,identity:ModelExecutionIdentity,limits:ModelExecutionLimits=FUNCTION_MODEL_EXECUTION_LIMITS,now:()=>number=Date.now){
  if(!kernel?.compareAndSetExecution)throw new ModelExecutionBudgetError("Persistent model budget storage is unavailable.",503);
  if(!namespace.trim()||namespace.length>512)throw new ModelExecutionBudgetError("The model budget namespace is unavailable.",503);
  const store=kernel,owner=identityValue(identity),policy=limitsValue(limits),scope={organizationId:owner.organizationId,spaceId:owner.spaceId};
  const executionId=modelBudgetExecutionId(namespace,owner);
  let ready:Promise<void>|undefined;
  const initialize=()=>ready??=store.registerKind({...scope,namespace,kindId:MODEL_EXECUTION_BUDGET_KIND,displayName:"Model execution budget",scope:"mixed",lifecycle:"task",allowedStatuses:["open","closed"],terminalStatuses:["closed"],defaultMaxAttempts:1,metadata:{internal:true,purpose:"model_budget_accounting"}});
  function readState(record:PlatformExecutionRecord<State>|null):State{
    if(!record)return {schemaVersion:1,identity:owner,limits:policy,reservations:[]};
    const value=record.body;
    if(record.kindId!==MODEL_EXECUTION_BUDGET_KIND||record.organizationId!==owner.organizationId||record.spaceId!==owner.spaceId||record.namespace!==namespace||record.executionId!==executionId||record.projectId!==owner.projectId||value?.schemaVersion!==1||hash(value.identity)!==hash(owner)||hash(value.limits)!==hash(policy)||!Array.isArray(value.reservations)||value.reservations.length>256)throw new ModelExecutionBudgetError("The persistent model budget binding or policy changed.",409);
    if(!["open","closed"].includes(record.status)||value.admissionClosed!==undefined&&value.admissionClosed!==true||Boolean(value.admissionClosed)!==(record.status==="closed"))throw new ModelExecutionBudgetError("The model budget admission state is invalid.",409);
    summarize(value);return structuredClone(value);
  }
  async function mutate<T>(change:(state:State)=>T):Promise<T>{
    await initialize();
    for(let attempt=0;attempt<32;attempt++){
      const record=await store.getExecution<State>(namespace,executionId,scope),state=readState(record),result=change(state),stamp=new Date(now()).toISOString();
      const saved=await store.compareAndSetExecution!({...scope,namespace,executionId,kindId:MODEL_EXECUTION_BUDGET_KIND,...(owner.projectId?{projectId:owner.projectId}:{}),correlationId:owner.runId,status:state.admissionClosed?"closed":"open",attempt:1,maxAttempts:1,queuedAt:record?.queuedAt??stamp,startedAt:record?.startedAt??stamp,...(state.admissionClosed?{finishedAt:record?.finishedAt??stamp}:{}),changedAt:stamp,changedBy:owner.actor,body:state,metadata:{internal:true,purpose:"model_budget_accounting"}},record?.revision??null);
      if(saved)return result;
    }
    throw new ModelExecutionBudgetError("Persistent model budget contention exceeded its retry limit.",503);
  }
  return {
    executionId,
    /** Establish the sealed owner before a delegated Function receives a reference. */
    async ensure(){await mutate(()=>undefined);},
    /** Close new spending; already reserved requests must still report their actual outcomes. */
    async closeAdmission(){return mutate(state=>{state.admissionClosed=true;return summarize(state);});},
    async reserve(inputTokens:number,requestedOutput:number){
      if(!positive(inputTokens)||!positive(requestedOutput))throw new ModelExecutionBudgetError("A valid model token allowance is required.",400);
      const id=randomUUID();
      return mutate(state=>{
        if(state.admissionClosed)throw new ModelExecutionBudgetError("The model budget admission is closed.",403);
        if(now()>=Date.parse(owner.expiresAt))throw new ModelExecutionBudgetError("The verified model execution has expired.",403);
        const before=summarize(state),used=(key:keyof Tokens)=>before.usage[key]+before.pendingAllowance[key]+before.unconfirmedAllowance[key];
        const availableInput=policy.maxInputTokens-used("inputTokens"),availableTotal=policy.maxTotalTokens-used("totalTokens");
        const output=Math.min(requestedOutput,policy.maxOutputTokens-used("outputTokens"),availableTotal-inputTokens);
        if(before.providerCalls>=policy.maxProviderCalls||inputTokens>availableInput||output<1||state.reservations.length>=256)throw new ModelExecutionBudgetError("The persistent execution model budget is exhausted.",429,{code:"MODEL_EXECUTION_BUDGET_EXCEEDED",budget:before});
        state.reservations.push({id,createdAt:new Date(now()).toISOString(),allowance:{inputTokens,outputTokens:output,totalTokens:inputTokens+output}});
        return {id,outputTokens:output,availableInputTokens:availableInput,availableTotalTokens:availableTotal,snapshot:summarize(state)};
      });
    },
    async settle(id:string,report:LlmExecutionBudgetSnapshot,providerAttempt?:LlmProviderAttemptEvidence){
      const value:Report={httpAttempts:report.httpAttempts,usage:report.usage,unconfirmedAllowance:report.unconfirmedAllowance,responsesWithUsage:report.responsesWithUsage,responsesWithoutUsage:report.responsesWithoutUsage};
      if(report.coverage!=="shared_sdk_clients"||!tokens(report.pendingAllowance)||fields.some(key=>report.pendingAllowance[key]!==0))throw new ModelExecutionBudgetError("The model call did not yield a settled single-attempt budget.",503);
      if (providerAttempt !== undefined && (value.httpAttempts !== 1 || !isLlmProviderAttemptEvidence(providerAttempt))) {
        throw new ModelExecutionBudgetError("Model provider attempt evidence is invalid for this settlement.", 503);
      }
      return mutate(state=>{
        const reservation=state.reservations.find(item=>item.id===id);if(!reservation)throw new ModelExecutionBudgetError("The model budget reservation is unavailable.",409);
        validateReport(value,reservation.allowance);
        if(reservation.report&&hash(reservation.report)!==hash(value))throw new ModelExecutionBudgetError("The model budget settlement changed.",409);
        if (providerAttempt && reservation.providerAttempt && hash(providerAttempt) !== hash(reservation.providerAttempt)) {
          throw new ModelExecutionBudgetError("The model provider attempt evidence changed.", 409);
        }
        if (providerAttempt && !reservation.providerAttempt) reservation.providerAttempt = structuredClone(providerAttempt);
        reservation.report=structuredClone(value);return summarize(state);
      });
    },
    async snapshot(){await initialize();return summarize(readState(await store.getExecution<State>(namespace,executionId,scope)));}
  };
}

export async function completeWithModelExecutionBudget(options:{kernel:PlatformExecutionKernelPersistence|undefined;namespace:string;identity:ModelExecutionIdentity;config:ProviderConfig;messages:ChatMessage[];completionOptions:ChatCompletionOptions;limits?:ModelExecutionLimits}):Promise<ChatCompletionResult>{
  const {config,messages,completionOptions}=options,store=createModelExecutionBudget(options.kernel,options.namespace,options.identity,options.limits),estimate=estimateLlmExecutionInput(messages,completionOptions);
  if(estimate.media)throw new ModelExecutionBudgetError("Persistent Function chat budgets require text inputs.",400);
  const reservation=await store.reserve(estimate.inputTokens,Math.min(config.maxTokens,completionOptions.maxOutputTokens??config.maxTokens));
  const providerAttempts: LlmProviderAttemptEvidence[] = [];
  let settled=false,entered=false;
  try{
    const maxWallClockMs=modelExecutionRemainingTime(options.identity);
    const result = await withLlmProviderAttemptEvidence(providerAttempts, () => withLlmExecutionBudget({
      maxProviderCalls: 1,
      maxInputTokens: reservation.availableInputTokens,
      maxOutputTokens: reservation.outputTokens,
      maxTotalTokens: reservation.availableTotalTokens,
      ...(maxWallClockMs !== undefined ? { maxWallClockMs } : {}),
      ...(completionOptions.signal ? { signal: completionOptions.signal } : {})
    }, () => {
      entered = true;
      return new OpenAICompatibleChat({ ...config, maxRetries: 1 })
        .completeWithTools(messages, { ...completionOptions, maxOutputTokens: reservation.outputTokens });
    }));
    const after=await store.settle(reservation.id,result.budget, providerAttempts[0]);settled=true;
    if(after.overLimit)throw new ModelExecutionBudgetError("The model reported usage beyond the persistent execution budget.",429,{code:"MODEL_EXECUTION_BUDGET_EXCEEDED",requestSent:true,budget:after});
    return result.result;
  }catch(error){
    const report=(error as {details?:{sharedModelBudget?:LlmExecutionBudgetSnapshot}})?.details?.sharedModelBudget??(!entered?{coverage:"shared_sdk_clients" as const,logicalCalls:0,httpAttempts:0,responsesWithUsage:0,responsesWithoutUsage:0,usage:zero(),pendingAllowance:zero(),unconfirmedAllowance:zero(),mediaTextEstimateOnly:false}:undefined);
    // No durable settlement means the pending allowance remains occupied. A
    // crash or database failure cannot silently turn into a fresh allowance.
    if(!settled&&report)await store.settle(reservation.id,report, providerAttempts[0]);
    throw error;
  }
}
