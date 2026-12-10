import type { AgentGoalEventRule, AgentGoalResponse, AgentGoalScope } from "#shared/agents";
import type { PlatformAgentOperationContext, PlatformAgentProjectResourceFilters, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalRepository, AgentGoalState } from "./supervisor_repository.js";
import type { AgentSupervisionOptions, AgentSupervisionService, SupervisorJobControl } from "./supervisor_contracts.js";
import { addGoalInput, controlGoal, createGoalState, goalEvent, goalView, reviseGoal, scheduleGoal, receiveGoalEvent, updateGoalPolicy } from "./supervisor_engine.js";
import { activeAssignment } from "./supervisor_model.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { capturePlatformModelAuthorityCredential, platformModelAccessHasAdditionalAuthority } from "../../model-resources/platform_model_access_context.js";
import { canonicalGoalConversation, goalScope, restoreGoalAuthority } from "./supervisor_authority.js";
import { createSupervisorWorkflow } from "./supervisor_workflow.js";
import { readGoalSessionManifest, reconcileGoalSessionManifest } from "./supervisor_sources.js";
import { baselineBusinessSource } from "./supervisor_business_sources.js";
import { createBusinessSourcePoller, readBusinessSource } from "./supervisor_business_polling.js";
import { describeGoalSpecialist, resolveGoalSpecialists } from "./supervisor_specialists.js";
import { createAgentSituationService } from "../situations/situation_service.js";
import {createSituationActionEvidenceAuthority} from "../situations/situation_action_evidence.js";
import type { AgentSituationRepository } from "../situations/situation_contracts.js";
import { createSituationWorkflow } from "../situations/situation_workflow.js";
import {createSituationResponseWorkflow} from "../situations/situation_response_workflow.js";
import { redactedGoalView } from "./supervisor_projection.js";
export type { AgentGoalRequest, AgentSupervisionJobRef, AgentSupervisionService } from "./supervisor_contracts.js";

/** Public commands authorize first; synchronous aggregate mutations commit before durable effects run. */
export function createAgentSupervisionService(namespace: string, repo: AgentGoalRepository, agents: () => PlatformAgentStudioService, options: AgentSupervisionOptions, situationRepository?: AgentSituationRepository,jobControl?:SupervisorJobControl): AgentSupervisionService {
  const situationWork=situationRepository?createSituationWorkflow(namespace,situationRepository,repo,agents,options):undefined;
  const responseWork=situationRepository?createSituationResponseWorkflow(namespace,situationRepository,repo,agents,options):undefined;
  const workflow = createSupervisorWorkflow(namespace, repo, agents, options,situationWork?.gate,jobControl);
  const pollBusinessSources = createBusinessSourcePoller(namespace, repo, options);
  const situations = situationRepository ? createAgentSituationService(namespace, situationRepository, agents, options,undefined,true,repo) : undefined;
  async function authorize(agentId: string, request: PlatformAgentProjectResourceFilters): Promise<AgentGoalScope> {
    if (options.supervisionEnabled === false) throw new PlatformAgentError("Agent supervision is disabled", 403);
    const scope = goalScope(agentId, request), draft = await agents().get(agentId, request);
    if (!draft || draft.projectId !== scope.projectId || draft.resourceId !== scope.resourceId) throw new PlatformAgentError("Agent not found", 404);
    return scope;
  }
  const response = async(state: AgentGoalState,context?:PlatformAgentOperationContext):Promise<AgentGoalResponse> => ({ ok: true, kind: "agent_goal",
    view:state.authority.caseBinding&&!await situationWork?.gate.readable(state,context)?redactedGoalView(state):goalView(state) });
  const cancelThenRead = async (scope: AgentGoalScope, id: string,context?:PlatformAgentOperationContext) => {
    await workflow.cancel(await workflow.read(scope, id)); return response(await workflow.read(scope, id),context);
  };
  return {
    ...(situations ? { situations } : {}),
    ...(situationRepository?{actionEvidenceOrigin:createSituationActionEvidenceAuthority(namespace,repo,situationRepository,agents,options)}:{}),
    ...(situationWork?{reconcileSituations:async(filters,isCurrent)=>{await situationWork.reconcile(filters,isCurrent);await responseWork?.reconcile(filters,isCurrent);}}:{}),
    inspectSpecialist: async (agentId, request, child) => {
      const scope = await authorize(agentId, request), root = await agents().get(agentId, request);
      if (!root) throw new PlatformAgentError("Agent not found", 404);
      agentPublicationPin(root);
      const target = await agents().get(child.agentId, { organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId,
        resourceId: child.resourceId, resourceType: "runtime-agent", actor: scope.actor, actorGroups: request.actorGroups });
      if (!target) throw new PlatformAgentError("Specialist not found", 404);
      return describeGoalSpecialist(root, target);
    },
    create: async (agentId, request, context) => {
      const scope = await authorize(agentId, request), draft = await agents().get(agentId, request);
      if (!draft) throw new PlatformAgentError("Agent not found", 404);
      agentPublicationPin(draft);
      if (!request.clientRequestId?.trim()) throw new PlatformAgentError("Request identity required", 400);
      if (!context?.objectAccess || platformModelAccessHasAdditionalAuthority(context.objectAccess)) throw new PlatformAgentError("Goal requires a restorable original model credential", 403);
      const credential = await capturePlatformModelAuthorityCredential(context.objectAccess);
      if (!credential) throw new PlatformAgentError("Goal requires a restorable original credential", 403);
      const conversationId = await canonicalGoalConversation(agents(), scope, request, request.conversationId, request.sessionId, true);
      const specialistDefinitions = structuredClone(request.specialists);
      const specialists = await resolveGoalSpecialists(agents(), scope, draft, specialistDefinitions, credential.principal.groups);
      const state = createGoalState(scope, { ...request, conversationId, specialists: specialistDefinitions }, {
        snapshot: structuredClone(draft), credential, credentialActor: request.credentialActor,
        ...(specialists.length ? { specialists } : {}),
        serializeWorkers: draft.toolNames.some(name => (context.tools ?? options.tools)?.describe(name)?.permission !== "read")
      });
      const manifest = await readGoalSessionManifest(agents(), state);
      if (manifest) reconcileGoalSessionManifest(state, manifest, true);
      scheduleGoal(state);
      try { return response(await repo.create(namespace, state, request.clientRequestId)); }
      catch (error) { throw new PlatformAgentError(error instanceof Error ? error.message : "Goal creation conflict", 409); }
    },
    get: async (agent, id, request,context) => response(await workflow.read(await authorize(agent, request), id),context),
    list: async (agent, conversation, request,context) => {
      const scope = await authorize(agent, request), canonical = await canonicalGoalConversation(agents(), scope, request, conversation);
      return Promise.all((await repo.list(namespace, scope, canonical)).map(state=>response(state,context)));
    },
    input: async (agent, id, request, input,context) => {
      const scope = await authorize(agent, request);
      const initial=await workflow.read(scope,id);
      if(initial.authority.caseBinding&&!await situationWork?.gate.readable(initial,context))throw new PlatformAgentError("Current subject access is required for investigation inputs",403);
      const receipt = await repo.change(namespace, scope, id, state => addGoalInput(state, input));
      return { ...await cancelThenRead(scope, id,context), inputId: receipt.id, accepted: true };
    },
    revise: async (agent, id, request, input,context) => {
      const scope = await authorize(agent, request);
      if((await workflow.read(scope,id)).authority.caseBinding)throw new PlatformAgentError("Case investigation scope and budget are frozen; request a new investigation",409);
      await repo.change(namespace, scope, id, state => reviseGoal(state, input.objective, input.expectedRevision, input.budget, input.criteria));
      return cancelThenRead(scope, id,context);
    },
    command: async (agent, id, request, command, revision,context) => {
      const scope = await authorize(agent, request);
      if (command === "resume") {
        const initial=await workflow.read(scope,id);await restoreGoalAuthority(initial, options);
        if(initial.authority.caseBinding&&(!await situationWork?.gate.allowed(initial)||!await situationWork?.gate.readable(initial,context)))throw new PlatformAgentError("Situation mandate or current subject access is unavailable",403);
      }
      await repo.change(namespace, scope, id, state => controlGoal(state, command, revision));
      return cancelThenRead(scope, id,context);
    },
    policy: async (agent, id, request, policy,context) => {
      const scope = await authorize(agent, request);
      const initial = await workflow.read(scope, id), proposed = structuredClone(initial);
      if(initial.authority.caseBinding)throw new PlatformAgentError("Case investigation source policy is frozen",409);
      updateGoalPolicy(proposed, policy.mode, policy.rules, policy.expectedRevision);
      const baselines: Array<{ rule: AgentGoalEventRule; snapshot: Awaited<ReturnType<typeof readBusinessSource>> }> = [];
      if (policy.mode !== "off") for (const rule of policy.rules.filter(rule => rule.enabled && rule.eventType === "business.situation.changed")) {
        baselines.push({ rule, snapshot: await readBusinessSource(initial, rule, options) });
      }
      await repo.change(namespace, scope, id, state => {
        if (state.goal.policyVersion !== initial.goal.policyVersion) throw new PlatformAgentError("Goal policy changed during source validation", 409);
        updateGoalPolicy(state, policy.mode, policy.rules, policy.expectedRevision);
        for (const baseline of baselines) baselineBusinessSource(state, baseline.rule, baseline.snapshot);
      });
      return cancelThenRead(scope, id,context);
    },
    receive: async (scope, event) => {
      if (options.supervisionEnabled === false) return;
      const states = await repo.list(namespace, scope);
      for (const state of states) if (!event.sessionId || state.goal.sessionId === event.sessionId) {
        await repo.change(namespace, scope, state.goal.goalId, current => receiveGoalEvent(current, event));
        await workflow.cancel(await workflow.read(scope, state.goal.goalId));
      }
    },
    advance: async request => {
      if (!request.organizationId || !request.spaceId || options.supervisionEnabled === false) return;
      const states = await repo.list(namespace, { organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId });
      for (const state of states.slice(0, 20)) try { await workflow.advanceOne(state); }
        catch (error) {
          await repo.change(namespace, state.goal, state.goal.goalId, current => {
            current.goal.attention = error instanceof Error ? error.message : String(error);
            if (!current.assignments.some(activeAssignment)) current.goal.status = "blocked";
            goalEvent(current, "supervisor.error", current.goal.attention);
          });
        }
    },
    pollBusinessSources: async (request, isCurrent) => {
      if (!request.organizationId || !request.spaceId || options.supervisionEnabled === false) return;
      const tenant = { organizationId: request.organizationId, spaceId: request.spaceId, projectId: request.projectId };
      const lanes = await Promise.allSettled([
        (async () => {
          const states = await repo.list(namespace, tenant);
          await pollBusinessSources(states, isCurrent);
        })(),
        ...(situations ? [situations.poll(request, isCurrent)] : [])
      ]);
      const errors = lanes.flatMap(lane => lane.status === "rejected" ? [lane.reason] : []);
      if (errors.length) throw new AggregateError(errors, "Agent source reconciliation failed");
    },
    pendingJobs: workflow.pendingJobs,
    peekJobRef:workflow.peekJobRef,
    validateJobRef: workflow.validateJobRef,
    validateJob: workflow.validateJob,
  };
}
