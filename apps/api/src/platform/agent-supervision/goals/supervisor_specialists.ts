import type { AgentGoalAssignment, AgentGoalScope, AgentGoalSpecialist, AgentGoalSpecialistCandidate, PlatformAgentDraftRecord } from "#shared/agents";
import type { PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentGoalState } from "./supervisor_repository.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { agentPublicationDigest, agentPublicationPin, assertAgentPublicationPin } from "../../agents/platform_agent_contract.js";

const fail = (message: string): never => { throw new PlatformAgentError(message, 400); };
const identifier = (value: unknown) => typeof value === "string" && !!value && value.trim() === value && value.length <= 200 && !value.includes("\0");
const strings = (value: unknown, min: number, max: number): value is string[] => Array.isArray(value) && value.length >= min && value.length <= max
  && value.every(identifier) && new Set(value).size === value.length;

export function validateSpecialistDefinitions(value: unknown): asserts value is AgentGoalSpecialist[] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > 8) return fail("A Goal supports at most 8 explicitly registered specialists");
  const ids = new Set<string>(), targets = new Set<string>();
  for (const item of value) {
    const d = item as AgentGoalSpecialist;
    if (!d || !identifier(d.id) || !/^[a-zA-Z0-9_-]+$/.test(d.id) || !identifier(d.agentId) || !identifier(d.resourceId)
      || !d.publication || !Number.isSafeInteger(d.publication.version) || d.publication.version < 1 || !/^[a-f0-9]{64}$/.test(d.publication.digest)
      || !strings(d.capabilities, 1, 8) || !strings(d.toolNames, 0, 64) || typeof d.description !== "string" || !d.description.trim() || d.description.length > 2000) fail("Invalid specialist manifest");
    if (Object.keys(d).some(key => !["id", "agentId", "resourceId", "publication", "capabilities", "description", "toolNames", "budget"].includes(key))) fail("Specialist manifest contains unsupported authority fields");
    if (d.budget && (!Number.isSafeInteger(d.budget.maxProviderCalls) || d.budget.maxProviderCalls < 1 || d.budget.maxProviderCalls > 1000
      || !Number.isSafeInteger(d.budget.maxTotalTokens) || d.budget.maxTotalTokens < 1000 || d.budget.maxTotalTokens > 10_000_000)) fail("Invalid specialist budget");
    if (ids.has(d.id) || targets.has(d.agentId)) fail("Specialist identities and target Agents must be unique");
    ids.add(d.id); targets.add(d.agentId);
  }
}

/** The parent publication is a capability ceiling, in addition to the original live credential. */
export function validateSpecialistCeiling(root: PlatformAgentDraftRecord, definition: AgentGoalSpecialist, child: PlatformAgentDraftRecord): void {
  if (child.agentId !== definition.agentId || child.resourceId !== definition.resourceId || child.agentId === root.agentId || child.resourceId === root.resourceId
    || child.projectId !== root.projectId || child.resourceType !== "runtime-agent"
    || child.projectBinding.projectId !== root.projectId || child.projectBinding.resourceId !== child.resourceId || child.projectBinding.resourceType !== "runtime-agent") fail("Specialist must have its own Agent resource in the same project");
  assertAgentPublicationPin(child, definition.publication);
  if (definition.toolNames.some(name => !root.toolNames.includes(name) || !child.toolNames.includes(name))) fail("Specialist tools exceed the parent or child publication");
  const subset = (items: unknown[] | undefined, allowed: unknown[] | undefined, label: string) => {
    const ceiling = new Set((allowed ?? []).map(agentPublicationDigest));
    if ((items ?? []).some(item => !ceiling.has(agentPublicationDigest(item)))) fail(`Specialist ${label} exceed the parent publication`);
  };
  subset(child.toolBindings?.filter(binding => definition.toolNames.includes(binding.toolName)), root.toolBindings, "tool bindings");
  subset(child.objectSetIds, root.objectSetIds, "ObjectSets");
  subset(child.variables, root.variables, "variables");
  subset(child.publishSettings?.knowledgeSources, root.publishSettings?.knowledgeSources, "knowledge sources");
  subset(child.publishSettings?.retrievalContexts, root.publishSettings?.retrievalContexts, "retrieval contexts");
}

export async function resolveGoalSpecialists(agents: PlatformAgentStudioService, scope: AgentGoalScope, root: PlatformAgentDraftRecord,
  definitions: AgentGoalSpecialist[] | undefined, actorGroups?: string[]): Promise<NonNullable<AgentGoalState["authority"]["specialists"]>> {
  validateSpecialistDefinitions(definitions);
  const result: NonNullable<AgentGoalState["authority"]["specialists"]> = [];
  for (const definition of definitions ?? []) {
    const snapshot = await agents.get(definition.agentId, { organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId,
      resourceId: definition.resourceId, resourceType: "runtime-agent", actor: scope.actor, actorGroups });
    if (!snapshot) throw new PlatformAgentError("Published specialist is unavailable in the authorized project", 404);
    validateSpecialistCeiling(root, definition, snapshot);
    result.push({ id: definition.id, snapshot: structuredClone(snapshot) });
  }
  return result;
}

/** Scheduling resolves an identifier through immutable host-owned registrations, never through model-supplied Agent IDs. */
export function assignmentAgent(state: AgentGoalState, assignment: Pick<AgentGoalAssignment, "role" | "specialistId">) {
  const definition = assignment.specialistId ? state.goal.specialists?.find(item => item.id === assignment.specialistId) : undefined;
  const snapshot = assignment.specialistId ? state.authority.specialists?.find(item => item.id === assignment.specialistId)?.snapshot : state.authority.snapshot;
  if (!snapshot || assignment.specialistId && (!definition || assignment.role !== "worker")) return fail("Assignment refers to an unregistered specialist");
  return { snapshot, definition, filters: { organizationId: state.goal.organizationId, spaceId: state.goal.spaceId, projectId: state.goal.projectId,
    agentId: definition ? snapshot.agentId : state.goal.agentId, resourceId: definition ? snapshot.resourceId : state.goal.resourceId,
    resourceType: "runtime-agent" as const, actor: state.goal.actor, projectBinding: snapshot.projectBinding } };
}

export function assignmentDisabledTools(state: AgentGoalState, assignment: Pick<AgentGoalAssignment, "role" | "specialistId">): string[] | undefined {
  const { snapshot, definition } = assignmentAgent(state, assignment);
  return assignment.role !== "worker" ? snapshot.toolNames : definition || state.authority.allowedToolNames
    ? snapshot.toolNames.filter(name => definition&&!definition.toolNames.includes(name)||state.authority.allowedToolNames&&!state.authority.allowedToolNames.includes(name)) : undefined;
}

/** Supply the authoritative pin without exposing the specialist's private instructions or requiring client-side canonical hashing. */
export function describeGoalSpecialist(root: PlatformAgentDraftRecord, child: PlatformAgentDraftRecord): AgentGoalSpecialistCandidate {
  const candidate: AgentGoalSpecialistCandidate = { agentId: child.agentId, resourceId: child.resourceId, name: child.name,
    description: child.description, publication: agentPublicationPin(child), allowedToolNames: root.toolNames.filter(name => child.toolNames.includes(name)), compatible: true };
  try { validateSpecialistCeiling(root, { id: "candidate", agentId: child.agentId, resourceId: child.resourceId,
    publication: candidate.publication, capabilities: ["candidate"], description: "candidate", toolNames: candidate.allowedToolNames }, child); }
  catch { candidate.compatible = false; candidate.reason = "Specialist configuration exceeds the parent publication or project boundary"; candidate.allowedToolNames = []; }
  return candidate;
}
