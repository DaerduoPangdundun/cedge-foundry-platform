import { isDeepStrictEqual } from "node:util";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformAgentParameterInputValue } from "#shared/agents";
import type { PlatformSecretActor } from "#shared/secrets";
import type { PlatformLogicFunctionExecutionOptions } from "../core/runtime/services/platform_runtime_logic_service_options.js";
import type { PlatformLogicService,PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {readPlatformModelAccessContext} from "../platform/model-resources/platform_model_access_context.js";
import {logicNativeOutputUnavailableReason} from "../platform/logic/access/platform_logic_result_authority.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { issueLogicProjectExecutionRuntimeAuthority } from "../platform/logic/access/platform_logic_project_execution_credential.js";
import { logicFunctionResourceScope, logicFunctionVisibleInScope } from "../platform/logic/access/platform_logic_project_binding_model.js";
import { resolveWorkflowExecutionAccess,resolveWorkflowProjectAccess, type WorkflowExecutionAccess } from "./workflow_execution_access.js";
import type { WorkflowProjectScope } from "./workflow_catalog_service.js";
import { WorkflowRunError, workflowJson, type WorkflowInvocationCommand, type WorkflowRunCheckpoint } from "./workflow_run_model.js";
import type { WorkflowInvocationResult } from "./workflow_run_transitions.js";
import type {WorkflowNativeInvocationOptions,WorkflowOutputReceipt} from "./workflow_native_authority.js";

interface WorkflowInvocationServices { auth?: PlatformAuthService; projects?: PlatformProjectService; logic?: PlatformLogicService;objects?:PlatformObjectService; agents?: PlatformAgentStudioService; platformApiBaseUrl?: string }

/** Internal adapter; only dispatch a command committed by WorkflowRunStore under its current lease. */
export class WorkflowInvocationAdapter {
  constructor(private readonly services: WorkflowInvocationServices) {}
  async execute(scope: WorkflowProjectScope, checkpoint: WorkflowRunCheckpoint, command: WorkflowInvocationCommand, signal?: AbortSignal, nativeOptions?:WorkflowNativeInvocationOptions): Promise<WorkflowInvocationResult> {
    let dispatched = false;
    let execution: { kind: "agent" | "logic"; runId: string } | undefined;
    try {
      if(command.kind==="operation")throw new WorkflowRunError("native_operation_requires_driver");
      if (checkpoint.projectId !== scope.projectId || checkpoint.status !== "invoking" || checkpoint.pendingInvocation?.id !== command.id || !isDeepStrictEqual(checkpoint.pendingInvocation, command)) throw new WorkflowRunError("invocation_conflict");
      this.active(signal);
      const access = await resolveWorkflowExecutionAccess(scope, checkpoint.requesterId, command.kind === "logic" ? "logic.run" : "agent.run", this.services,nativeOptions);
      const credentialActor = this.credentialActor(scope, access);
      if (command.kind === "logic") {
        const definition = await this.logicDefinition(scope, command, access);
        if(logicNativeOutputUnavailableReason(definition))throw new WorkflowRunError("logic_output_authority_unavailable");
        const options = await this.logicOptions(scope, command, definition, access, signal);
        this.active(signal); dispatched = true;
        const { run } = await this.services.logic!.runFunction({ organizationId: scope.organizationId, spaceId: scope.spaceId, functionId: command.resourceId, version: command.version, input: structuredClone(command.inputs), actor: checkpoint.requesterId, credentialActor, mode: definition.execution.defaultMode }, options);
        if (run.functionId !== command.resourceId || run.functionVersion !== command.version || (run.projectId && run.projectId !== scope.projectId) || run.actor !== checkpoint.requesterId) throw new WorkflowRunError("execution_identity_mismatch");
        execution = { kind: "logic", runId: run.runId };
        if (run.status !== "completed" || run.proposalRequired) return { ok: false, code: run.proposalRequired ? "logic_review_required" : `logic_${run.status}`, retryable: false, effect: "unknown", execution };
        const stored=await this.readLogicOutput(scope,definition,run.runId,access);
        if(stored.status!=="completed"||stored.proposalRequired||!this.sameInputs(definition,command.inputs,stored.input)||hash(run.outputs)!==hash(stored.outputs))throw new WorkflowRunError("execution_identity_mismatch");
        const binding=definition.projectBinding;if(!binding?.resourceId||!binding.resourceType)throw new WorkflowRunError("resource_unavailable");
        const output=workflowJson(stored.outputs,256_000,24,true),outputReceipt:WorkflowOutputReceipt={kind:"logic",invocationId:command.id,nodeId:command.nodeId,workflowRunId:checkpoint.runId,
          functionId:definition.id,functionVersion:definition.version,definitionSha256:hash(definition),nativeRunId:stored.runId,outputsSha256:hash(output),inputsSha256:hash(command.inputs),nativeInputsSha256:hash(stored.input),
          projectId:scope.projectId,resourceId:binding.resourceId,resourceType:binding.resourceType,sourceProofVersion:"logic-native-output-v1",
          ...(definition.source?.artifact?{artifact:{buildId:definition.source.artifact.buildId,artifactSha256:definition.source.artifact.artifactSha256}}:{})};
        return { ok: true, output,outputReceipt, execution };
      }
      const agents = this.services.agents;
      if (!agents || !this.services.projects?.getResource) throw new WorkflowRunError("agent_runtime_unavailable");
      const { app } = await agents.getPublishedApp(command.resourceId, { ...scope, ...access.projectAccess });
      if (!app || app.agentId !== command.resourceId || app.projectId !== scope.projectId || app.resourceType !== "runtime-agent") throw new WorkflowRunError("agent_unavailable");
      if (String(app.version) !== command.version) throw new WorkflowRunError("agent_version_unavailable");
      await this.resource(scope, app.resourceId, app.resourceType, access);
      const inputs = this.agentInputs(command);
      this.active(signal); dispatched = true;
      const run = await agents.run(command.resourceId, { organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId, resourceId: app.resourceId, resourceType: app.resourceType, projectBinding: { projectId: scope.projectId, resourceId: app.resourceId, resourceType: app.resourceType }, actor: checkpoint.requesterId, credentialActor, ...inputs }, { principal: access.principal, objectAccess: access.objectAccess, projectAccess: access.projectAccess, expectedPublishedVersion: app.version }, { runtime: { signal } });
      if (run.agentId !== command.resourceId || run.projectId !== scope.projectId || run.resourceId !== app.resourceId || run.audit.actor !== checkpoint.requesterId || String(run.audit.publishedVersion) !== command.version) throw new WorkflowRunError("execution_identity_mismatch");
      execution = { kind: "agent", runId: run.runId };
      if (run.status !== "completed") return { ok: false, code: `agent_${run.status}`, retryable: false, effect: "unknown", execution };
      return { ok: true, output: workflowJson({ answer: run.answer, structuredOutput: run.structuredOutput ?? null, parameterUpdates: run.parameterUpdates ?? {} }, 256_000, 24, true), execution };
    } catch (error) {
      const status = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 500;
      return { ok: false, code: error instanceof WorkflowRunError ? error.code : dispatched ? "invocation_failed" : "invocation_preflight_failed", retryable: !dispatched && !(error instanceof WorkflowRunError) && status >= 500, effect: dispatched ? "unknown" : "not_committed", ...(execution ? { execution } : {}) };
    }
  }
  /** Reopen the exact native output and every source under the supplied original credential, never by requester ID alone. */
  async authorizeOutput(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,nodeId:string,output:unknown,receipt:WorkflowOutputReceipt,objectAccess:PlatformObjectSetAccessRequest):Promise<void> {
    if(!receipt||receipt.kind!=="logic"||receipt.sourceProofVersion!=="logic-native-output-v1"||receipt.workflowRunId!==checkpoint.runId||receipt.nodeId!==nodeId||receipt.projectId!==scope.projectId||receipt.outputsSha256!==hash(output))throw new WorkflowRunError("logic_output_authority_unavailable");
    const pending=checkpoint.pendingInvocation;
    const recorded=checkpoint.events.some(event=>event.type==="execution_recorded"&&event.nodeId===nodeId&&event.invocationId===receipt.invocationId&&event.externalRunId===receipt.nativeRunId&&event.externalKind==="logic");
    if(!recorded&&(!pending||pending.kind!=="logic"||pending.id!==receipt.invocationId||pending.nodeId!==nodeId||pending.resourceId!==receipt.functionId||pending.version!==receipt.functionVersion||hash(pending.inputs)!==receipt.inputsSha256))throw new WorkflowRunError("execution_identity_mismatch");
    const options:WorkflowNativeInvocationOptions={access:objectAccess,origin:{kind:"native_http",action:"result",version:"1.0.0"}};
    const access=await resolveWorkflowProjectAccess(scope,checkpoint.requesterId,"read",this.services,undefined,options);
    const command:WorkflowInvocationCommand={id:receipt.invocationId,nodeId,attempt:checkpoint.attempts[nodeId]??1,kind:"logic",resourceId:receipt.functionId,version:receipt.functionVersion,inputs:{}};
    const definition=await this.logicDefinition(scope,command,access);
    if(hash(definition)!==receipt.definitionSha256||definition.projectBinding?.resourceId!==receipt.resourceId||definition.projectBinding.resourceType!==receipt.resourceType)throw new WorkflowRunError("logic_version_unavailable");
    const artifact=definition.source?.artifact;
    if(hash(artifact?{buildId:artifact.buildId,artifactSha256:artifact.artifactSha256}:null)!==hash(receipt.artifact??null))throw new WorkflowRunError("logic_version_unavailable");
    const run=await this.readLogicOutput(scope,definition,receipt.nativeRunId,access);
    if(run.status!=="completed"||run.proposalRequired||hash(run.outputs)!==receipt.outputsSha256||hash(run.input)!==receipt.nativeInputsSha256)throw new WorkflowRunError("execution_identity_mismatch");
    await resolveWorkflowProjectAccess(scope,checkpoint.requesterId,"read",this.services,undefined,options);
  }
  private readLogicOutput(scope:WorkflowProjectScope,definition:LogicFunctionDefinition,runId:string,access:WorkflowExecutionAccess) {
    if(!this.services.logic?.authorizeRunOutput)throw new WorkflowRunError("logic_output_authority_unavailable");
    return this.services.logic.authorizeRunOutput(runId,definition,access.objectAccess);
  }
  private sameInputs(definition:LogicFunctionDefinition,expected:Record<string,unknown>,actual:Record<string,unknown>) {
    const identity=(value:unknown,type:string):unknown=>Array.isArray(value)?value.map(item=>identity(item,type)):value&&typeof value==="object"?{objectTypeId:(value as Record<string,unknown>).objectTypeId??type,objectId:(value as Record<string,unknown>).objectId}:value;
    const normalize=(input:Record<string,unknown>)=>Object.fromEntries(Object.entries(input).map(([key,value])=>{const parameter=definition.inputs.find(item=>item.id===key);return [key,parameter?.objectTypeId&&(parameter.type==="object"||parameter.type==="object_set")?identity(value,parameter.objectTypeId):value];}));
    return hash(normalize(expected))===hash(normalize(actual));
  }
  private active(signal?: AbortSignal) { if (signal?.aborted) throw new WorkflowRunError("invocation_cancelled"); }
  private credentialActor(scope: WorkflowProjectScope, access: WorkflowExecutionAccess): PlatformSecretActor {
    const teamIds = access.user.groups;
    return { userId: access.user.userId, username: access.user.username, displayName: access.user.displayName, organizationId: scope.organizationId, spaceId: scope.spaceId, ...(teamIds[0] ? { teamId: teamIds[0], teamIds } : {}) };
  }
  private async resource(scope: WorkflowProjectScope, id: string, type: string | undefined, access: WorkflowExecutionAccess) {
    if (!this.services.projects?.getResource) throw new WorkflowRunError("resource_authority_unavailable");
    const resource = (await this.services.projects.getResource(scope.projectId, id, access.projectAccess)).resource;
    if (!resource || resource.projectId !== scope.projectId || resource.resourceId !== id || resource.status !== "active" || (type && resource.resourceType !== type)) throw new WorkflowRunError("resource_unavailable");
  }
  private async logicDefinition(scope: WorkflowProjectScope, command: WorkflowInvocationCommand, access: WorkflowExecutionAccess): Promise<LogicFunctionDefinition> {
    const logic = this.services.logic;
    if (!logic?.listFunctionVersions) throw new WorkflowRunError("logic_runtime_unavailable");
    const versions = await logic.listFunctionVersions(command.resourceId, { ...scope, ...access.projectAccess });
    const version = versions.find(item => item.version === command.version && item.functionId === command.resourceId && item.definition.id === command.resourceId && item.definition.version === command.version);
    const definition = version?.definition;
    if (!definition || definition.status === "draft" || definition.status === "deprecated" || !logicFunctionVisibleInScope(definition, { projectId: scope.projectId })) throw new WorkflowRunError("logic_version_unavailable");
    if (logicFunctionResourceScope(definition) === "project") {
      const binding = definition.projectBinding;
      if (!binding?.resourceId || binding.projectId !== scope.projectId) throw new WorkflowRunError("resource_unavailable");
      await this.resource(scope, binding.resourceId, binding.resourceType, access);
    }
    return structuredClone(definition);
  }
  private async logicOptions(scope: WorkflowProjectScope, command: WorkflowInvocationCommand, definition: LogicFunctionDefinition, access: WorkflowExecutionAccess, signal?: AbortSignal): Promise<PlatformLogicFunctionExecutionOptions> {
    const authority = definition.execution.scope === "project_scoped" ? await issueLogicProjectExecutionRuntimeAuthority({ definition, projects: this.services.projects, initiatingPrincipal: access.principal, tenant: scope }) : undefined;
    const modelAccess=readPlatformModelAccessContext(access.objectAccess);
    if(!modelAccess)throw new WorkflowRunError("original_credential_forbidden");
    const options: PlatformLogicFunctionExecutionOptions = { capabilityMode:"pure",principal: authority?.principal ?? access.principal, objectAccess: authority?.objectAccess ?? access.objectAccess,
      modelPrincipal:access.principal,modelAccess,expectedDefinitionSha256:hash(definition),caller:definition.projectBinding?{projectId:scope.projectId,resourceId:definition.projectBinding.resourceId,resourceType:definition.projectBinding.resourceType??"runtime-logic"}:undefined,
      expectedProjectBinding: definition.projectBinding ? structuredClone(definition.projectBinding) : null, ...(authority ? { projectCredential: authority.projectCredential } : {}), signal };
    const artifact = definition.source?.artifact;
    if (definition.runtime?.deployment !== "deployed") return options;
    if (!artifact) throw new WorkflowRunError("logic_broker_unavailable");
    if (!this.services.platformApiBaseUrl || !this.services.auth) throw new WorkflowRunError("logic_broker_unavailable");
    const url = new URL(this.services.platformApiBaseUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new WorkflowRunError("logic_broker_unavailable");
    const grant = this.services.auth.issueFunctionRuntimeToken(access.user, { functionId: definition.id, runId: command.id, tenant: { organizationId: scope.organizationId, spaceId: scope.spaceId }, ...(authority ? { projectScope: { kind: "project_scope", projectId: authority.projectCredential.projectId, principalId: authority.projectCredential.principalId } } : {}) });
    const client = { baseUrl: url.origin, accessToken: grant.token };
    return { ...options, brokerClient: { ...client, functionId: definition.id, buildId: artifact.buildId, artifactSha256: artifact.artifactSha256 }, ...(definition.platformSdk ? { platformClient: { ...client, scopes: grant.scopes } } : {}) };
  }
  private agentInputs(command: WorkflowInvocationCommand) {
    const parameterInputs: Record<string, PlatformAgentParameterInputValue> = {};
    if (Object.hasOwn(command.inputs, "input") && typeof command.inputs.input !== "string") throw new WorkflowRunError("invalid_agent_inputs");
    for (const [key, value] of Object.entries(command.inputs)) {
      if (key === "input") continue;
      if (typeof value === "string") parameterInputs[key] = { type: "string", value };
      else if (value && typeof value === "object" && !Array.isArray(value) && value.type === "objectSet" && typeof value.ontology === "string" && value.objectSet && typeof value.objectSet === "object" && !Array.isArray(value.objectSet)) parameterInputs[key] = value as unknown as PlatformAgentParameterInputValue;
      else throw new WorkflowRunError("invalid_agent_inputs");
    }
    return { ...(typeof command.inputs.input === "string" ? { input: command.inputs.input } : {}), parameterInputs };
  }
}
