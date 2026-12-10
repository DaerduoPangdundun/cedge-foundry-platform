import {z} from "zod";
import {OpenAICompatibleChat,type ChatCompletionResult,type ChatMessage,type ProviderConfig} from "#agent";
import type {RegisteredToolDescriptor} from "#shared";
import type {PlatformProjectResourceRecord} from "#shared/projects";
import type {PlatformObjectSetPrincipal} from "#shared/objects";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import type {PlatformToolRun,PlatformModelResourceRegistryService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformStorageOptions} from "../../core/persistence/platform_storage.js";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformProjectAccessOptions,PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformAgentStudioService,PlatformAgentProviderUsageLedger,PlatformAgentProviderUsageScope} from "../../platform/agents/platform_agent_contract.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {createAipLlmProviderConfig,type AipLlmProviderConfigResolution} from "../../aip_control/aip_control.js";
import {createPlatformAgentPersistenceProviderUsageLedger} from "../../platform/agents/models/platform_agent_provider_usage_ledger.js";
import {estimateLlmCost} from "../../platform/agents/runtime/platform_agent_runtime_limits.js";
import {freeApplicationPublication} from "../../platform/applications/publication/free_application_publication.js";
import {freeApplicationJobRequestSchema,assertFreeApplicationJobRequest,FREE_APPLICATION_RESERVED_INPUT} from "../../platform/applications/jobs/free_application_job_contract.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {objectAccessFromAgentInput,projectAccessFromAgentInput,projectIdFromAgentInput,recordValue,toolCall} from "./platform_core_runtime_tool_helpers.js";
import {PLATFORM_AGENT_PLAN_READONLY_TASK_TOOL as TOOL} from "./platform_core_runtime_readonly_task_descriptor.js";
import {readonlyTaskPlanIntentSchema,readonlyTaskPlanCandidateContracts,readonlyTaskPlanModelReply,READONLY_TASK_PLAN_LEGACY_PROMPT,READONLY_TASK_PLAN_INTENT_PROMPT,type ReadonlyTaskPlanCandidateContract} from "./platform_core_runtime_readonly_task_intent.js";

const identifier=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u);
const sourceSchema=freeApplicationJobRequestSchema.shape.sources;
const candidateSchema=z.object({id:identifier,title:z.string().trim().min(1).max(120),description:z.string().max(600),steps:freeApplicationJobRequestSchema.shape.steps}).strict();
export const readonlyTaskPlanRequestSchema=z.object({modelId:z.string().trim().min(1).max(200),instructions:z.string().trim().min(1).max(4000),sources:sourceSchema,candidates:z.array(candidateSchema).min(1).max(16),intent:readonlyTaskPlanIntentSchema.optional()}).strict();
export type ReadonlyTaskPlanRequest=z.infer<typeof readonlyTaskPlanRequestSchema>;
const bindingSchema=z.object({resourceId:z.string().trim().min(1).max(200),version:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict();
const prohibitedSemantics=new Set(["quantity","qty","unitprice","price","amount","currency","total","lineamount"]);
function assertCandidateInput(value:unknown,depth=0):void{
  if(depth>16)throw new Error("Task candidate inputs exceed their supported depth.");
  if(Array.isArray(value)){for(const item of value)assertCandidateInput(item,depth+1);return;}
  if(!value||typeof value!=="object")return;
  for(const [key,item]of Object.entries(value)){
    if(FREE_APPLICATION_RESERVED_INPUT.has(key)||key==="applicationBinding"||prohibitedSemantics.has(key.toLowerCase()))throw new Error("Task candidates cannot provide permissions, quantities or prices.");
    assertCandidateInput(item,depth+1);
  }
}
export interface ReadonlyTaskPlanDependencies{
  appRoot:string;storage:PlatformStorageOptions;persistence?:PlatformPersistenceService;
  projects:()=>PlatformProjectService|undefined;
  agents:()=>Pick<PlatformAgentStudioService,"getPublishedApp">|undefined;
  auth:()=>Pick<PlatformAuthService,"resolveObjectSecurityPrincipal">|undefined;
  modelResources:()=>Pick<PlatformModelResourceRegistryService,"registry">|undefined;
  describeTool:(name:string)=>RegisteredToolDescriptor|null|undefined;
  /** Internal test/service injection; never read from the caller's JSON. */
  resolveProvider?:typeof createAipLlmProviderConfig;
  chatFactory?:(config:ProviderConfig)=>Pick<OpenAICompatibleChat,"completeWithTools">;
  providerUsageLedger?:PlatformAgentProviderUsageLedger;
}
type Authority={projectId:string;actor:string;access:PlatformProjectAccessOptions;modelPrincipal:PlatformObjectSetPrincipal;applicationVersion:number;applicationSha256:string;agentId:string;agentResourceId:string;agentVersion:number;allowedModelIds:string[];sources:Array<{fileId:string;sha256:string;resourceId:string}>;candidateContracts?:ReadonlyTaskPlanCandidateContract[]};
class TaskPlanningServiceUnavailableError extends Error{}
async function authorize(input:unknown,request:ReadonlyTaskPlanRequest,dependencies:ReadonlyTaskPlanDependencies):Promise<Authority>{
  const record=recordValue(input),initial=projectAccessFromAgentInput(input),projectId=projectIdFromAgentInput(input),binding=bindingSchema.parse(record.applicationBinding),actor=initial.actor;
  if(!projectId||!actor||record.actor!==actor)throw new Error("Task planning requires the authenticated application actor and project.");
  const auth=dependencies.auth();if(!auth?.resolveObjectSecurityPrincipal)throw new TaskPlanningServiceUnavailableError("Task planning identity services are unavailable.");
  const modelPrincipal=objectAccessFromAgentInput(input,projectId,undefined,undefined)?.principal;
  if(!modelPrincipal||modelPrincipal.id!==actor)throw new Error("Task planning requires the original verified model principal.");
  const fresh=await auth.resolveObjectSecurityPrincipal(actor,{organizationId:initial.organizationId!,spaceId:initial.spaceId!});
  if(!fresh||fresh.id!==actor)throw new Error("Task planning actor is unavailable.");
  const principal=intersectPlatformPrincipal(fresh,modelPrincipal);
  const permissions=principal.permissions??[],access:PlatformProjectAccessOptions={...initial,actorGroups:principal.groups,actorPermissions:permissions,actorMarkingIds:principal.markingIds,...(permissions.includes("project.manage")?projectManageAccessElevation(actor):{})};
  const projects=dependencies.projects(),agents=dependencies.agents();
  if(!projects?.getResource||!projects.getProject||!projects.listResourceFiles||!agents?.getPublishedApp)throw new TaskPlanningServiceUnavailableError("Task planning application services are unavailable.");
  if(!(await projects.getProject(projectId,access)).project)throw new Error("Task planning project access is unavailable.");
  const resource=(await projects.getResource(projectId,binding.resourceId,access)).resource,publication=resource&&freeApplicationPublication(resource);
  if(!resource||resource.status!=="active"||!publication||publication.version!==binding.version)throw new Error("Task planning application publication changed.");
  const bridge=publication.bridge;
  if(!bridge.agent||!bridge.tools.includes(TOOL.name)||bridge.tools.length>16||bridge.resourceIds.length>100||record.agentId!==bridge.agent.agentId||record.resourceId!==bridge.agent.resourceId||record.resourceType!=="runtime-agent")throw new Error("Task planning is outside the current application's Agent binding.");
  const agentResource=(await projects.getResource(projectId,bridge.agent.resourceId,access)).resource;
  if(!agentResource||agentResource.status!=="active"||agentResource.resourceType!=="runtime-agent")throw new Error("Task planning Agent access is unavailable.");
  const published=(await agents.getPublishedApp(bridge.agent.agentId,{...access,projectId,resourceId:bridge.agent.resourceId,resourceType:"runtime-agent"})).app;
  if(!published||published.version!==bridge.agent.version||published.projectId!==projectId||published.resourceId!==bridge.agent.resourceId)throw new Error("Task planning Agent publication changed.");
  if(bridge.tools.some(name=>!published.toolNames.includes(name)))throw new Error("Task planning application tools changed.");
  const config=recordValue(published.toolBindings?.find(item=>item.toolName===TOOL.name)?.config);
  const allowedModelIds=z.array(z.string().trim().min(1).max(200)).min(1).max(8).parse(config.allowedModelIds);
  if(!allowedModelIds.includes(request.modelId))throw new Error("The selected model is outside the published task planning model allowlist.");
  const resourceIds=[...new Set(bridge.resourceIds)];
  for(const id of resourceIds){const bound:PlatformProjectResourceRecord|undefined|null=(await projects.getResource(projectId,id,access)).resource;if(!bound||bound.status!=="active"||bound.resourceId!==id||bound.projectId!==projectId)throw new Error("Task planning source access changed.");}
  const sources:Authority["sources"]=[];
  for(const source of request.sources){let match:Authority["sources"][number]|undefined;
    for(const resourceId of resourceIds){let cursor:string|undefined;const seen=new Set<string>();
      for(let pageNumber=0;pageNumber<20;pageNumber++){
        const page=await projects.listResourceFiles(projectId,resourceId,{...access,limit:200,...(cursor?{cursor}:{})});
        const file=page.items.find(item=>item.fileId===source.fileId);
        if(file){if(file.sha256!==source.sha256)throw new Error("Task planning source SHA256 changed.");if(match&&match.resourceId!==resourceId)throw new Error("Task planning source identity is ambiguous.");match={...source,resourceId};break;}
        cursor=page.page.nextCursor??undefined;if(!cursor)break;if(seen.has(cursor))throw new Error("Task planning source directory repeated a cursor.");seen.add(cursor);if(pageNumber===19)throw new Error("Task planning source directory exceeds its supported page limit.");
      }
    }
    if(!match)throw new Error("Task planning source is outside the current application resources.");sources.push(match);
  }
  for(const candidate of request.candidates){
    assertFreeApplicationJobRequest({idempotencyKey:"00000000-0000-4000-8000-000000000000",title:candidate.title,sources:request.sources,steps:candidate.steps,metadata:{}});
    for(const step of candidate.steps){if(step.tool===TOOL.name||!bridge.tools.includes(step.tool)||!published.toolNames.includes(step.tool)||dependencies.describeTool(step.tool)?.permission!=="read")throw new Error("Task candidates must use currently published read-only tools.");
      for(const value of [step.input,step.fallbackInput].filter(Boolean)){assertCandidateInput(value);const parameters=recordValue(value);if(typeof parameters.fileId==="string"){const source=request.sources.find(item=>item.fileId===parameters.fileId);if(!source)throw new Error("Task candidate source is undeclared.");for(const key of ["expectedSourceSha256","sourceSha256"]){if(parameters[key]!==undefined&&parameters[key]!==source.sha256)throw new Error("Task candidate source SHA256 differs from its declared source.");}}}
    }
  }
  return {projectId,actor,access,modelPrincipal:structuredClone(modelPrincipal),applicationVersion:publication.version,applicationSha256:publication.artifact.sha256,agentId:bridge.agent.agentId,agentResourceId:bridge.agent.resourceId,agentVersion:bridge.agent.version,allowedModelIds,sources,
    ...(request.intent?{candidateContracts:readonlyTaskPlanCandidateContracts(request.intent,request.candidates,dependencies.describeTool)}:{})};
}
export async function createPlanReadonlyTaskToolRun(input:unknown,dependencies:ReadonlyTaskPlanDependencies,options:{signal?:AbortSignal}={}):Promise<PlatformToolRun>{
  const completed=(result:Record<string,unknown>,summary:string):PlatformToolRun=>({tool:TOOL,call:toolCall(TOOL,input,summary),result});
  let stage:"authority"|"model"|"proposal"|"revalidation"="authority";
  try{
    options.signal?.throwIfAborted();const raw=recordValue(input),request=readonlyTaskPlanRequestSchema.parse({modelId:raw.modelId,instructions:raw.instructions,sources:raw.sources,candidates:raw.candidates,...(raw.intent!==undefined?{intent:raw.intent}:{})});
    if(Buffer.byteLength(JSON.stringify(request))>16*1024||new Set(request.candidates.map(item=>item.id)).size!==request.candidates.length||new Set(request.sources.map(item=>item.fileId)).size!==request.sources.length)throw new Error("Task planning candidates or source references exceed their bounded contract.");
    const authority=await authorize(input,request,dependencies),tenant={organizationId:authority.access.organizationId!,spaceId:authority.access.spaceId!};
    stage="model";
    const modelResources=dependencies.modelResources();if(!modelResources)throw new Error("The tenant model resource registry is unavailable.");
    const resolution:AipLlmProviderConfigResolution=await (dependencies.resolveProvider??createAipLlmProviderConfig)({appRoot:dependencies.appRoot,storage:dependencies.storage,persistence:dependencies.persistence,modelId:request.modelId,enforceAccess:true,actor:{userId:authority.actor,...tenant},tenant,modelResources,
      modelAccess:{actorId:authority.actor,...tenant,principal:authority.modelPrincipal,resolvePrincipal:(actor,scope)=>dependencies.auth()?.resolveObjectSecurityPrincipal?.(actor,scope)??Promise.resolve(null)}});
    if(!resolution.selectedModel||resolution.selectedModel.id!==request.modelId||resolution.selectedModel.status!=="enabled")throw new Error("The selected registered model is unavailable.");
    let ledger=dependencies.providerUsageLedger;const persistence=dependencies.persistence?.agents;
    if(!ledger&&persistence?.loadAgentProviderUsageState&&persistence.withAgentProviderUsageState)ledger=createPlatformAgentPersistenceProviderUsageLedger({loadAgentProviderUsageState:persistence.loadAgentProviderUsageState.bind(persistence),withAgentProviderUsageState:persistence.withAgentProviderUsageState.bind(persistence)});
    const namespace=dependencies.storage.namespace?.trim();if(!ledger||!namespace)throw new Error("The governed model usage ledger is unavailable.");
    const usageScope:PlatformAgentProviderUsageScope={namespace,projectId:authority.projectId,resourceId:authority.agentResourceId,resourceType:"runtime-agent",...tenant,userId:authority.actor,agentId:authority.agentId,provider:resolution.selectedModel.provider,model:resolution.selectedModel.model,rateLimits:resolution.selectedModel.rateLimits};
    const reserved=await ledger.reserveProviderCall(usageScope);if(!reserved.allowed)throw new Error("The governed model usage budget does not allow this request.");
    const controller=new AbortController(),abort=()=>controller.abort(options.signal?.reason),timer=setTimeout(()=>controller.abort(new Error("Task planning model request timed out.")),90_000);
    options.signal?.addEventListener("abort",abort,{once:true});if(options.signal?.aborted)abort();
    let response:ChatCompletionResult;
    try{
      const config={...resolution.config,temperature:0,maxTokens:Math.min(1024,resolution.config.maxTokens),timeoutMs:90_000,maxRetries:1,thinkingMode:"disabled" as const};
      const chat=(dependencies.chatFactory??(config=>new OpenAICompatibleChat(config)))(config);
      const messages:ChatMessage[]=[{role:"system",content:request.intent?READONLY_TASK_PLAN_INTENT_PROMPT:READONLY_TASK_PLAN_LEGACY_PROMPT},
        {role:"user",content:JSON.stringify({instructions:request.instructions,sources:authority.sources,candidates:request.candidates,
          ...(request.intent?{intent:request.intent,candidateContracts:authority.candidateContracts}:{})})}];
      response=await chat.completeWithTools(messages,{signal:controller.signal,thinkingMode:"disabled",toolChoice:"none",responseFormat:{type:"json_object"}});
      const recorded=await ledger.recordProviderUsage({...usageScope,usage:response.usage,cost:estimateLlmCost(response.usage,resolution.selectedModel.pricing)});
      if(!recorded.allowed)throw new Error("The governed model usage budget was exceeded.");
      controller.signal.throwIfAborted();
    }finally{clearTimeout(timer);options.signal?.removeEventListener("abort",abort);await ledger.releaseProviderCall?.(usageScope);}
    stage="proposal";if(response.toolCalls.length||response.finishReason==="length"||response.content.length>8192)throw new Error("The model did not return a complete bounded task proposal.");
    const reply=readonlyTaskPlanModelReply(JSON.parse(response.content),request.candidates,request.intent,authority.candidateContracts);
    stage="revalidation";options.signal?.throwIfAborted();const current=await authorize(input,request,dependencies);
    if(JSON.stringify(current)!==JSON.stringify(authority))throw new Error("Task planning publication or source authorization changed during inference.");
    return completed({ok:true,kind:"readonly_task_plan",status:"proposal",executed:false,model:{id:resolution.selectedModel.id,provider:resolution.selectedModel.provider,model:resolution.selectedModel.model},application:{version:authority.applicationVersion,artifactSha256:authority.applicationSha256,agentVersion:authority.agentVersion},sources:authority.sources,selectedCandidateIds:reply.selectedCandidateIds,candidates:reply.selectedCandidateIds.map(id=>request.candidates.find(item=>item.id===id)!),summary:reply.summary,uncoveredInstructions:reply.uncoveredInstructions,
      ...('intentReview' in reply?{intentReview:reply.intentReview}:{}),instructionsExecuted:false,...(response.usage?{usage:response.usage}:{})},"Created a bounded read-only task proposal for human review; no task has executed.");
  }catch(error){if(options.signal?.aborted)throw error;
    const errorMessage=stage==="model"?"The selected model or governed usage budget is unavailable. No task has executed.":error instanceof z.ZodError?"The task planning request or model proposal violates its bounded contract.":error instanceof SyntaxError?"The model returned an invalid JSON task proposal.":error instanceof Error?error.message:"Task planning failed.";
    return completed({ok:false,kind:"readonly_task_plan",status:stage==="model"||error instanceof TaskPlanningServiceUnavailableError?"unavailable":stage==="revalidation"?"access_changed":"rejected",executed:false,instructionsExecuted:false,error:errorMessage},"Task planning did not produce an executable proposal.");
  }
}
