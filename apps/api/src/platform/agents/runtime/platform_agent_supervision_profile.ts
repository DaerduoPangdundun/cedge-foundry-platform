import type {PlatformAgentDraftRecord,PlatformAgentJobRecord} from "#shared/agents";

/** One deterministic profile for execution and the sealed model-budget owner. */
export function agentSupervisionRuntimeDraft(draft:PlatformAgentDraftRecord,role:PlatformAgentJobRecord["request"]["supervisionRole"]):PlatformAgentDraftRecord{
  return role&&role!=="worker"
    ? {...draft,instructions:"You are the Foundry goal supervisor. Follow the structured planning or evidence review instructions in the current input. Return only the requested JSON. Do not execute tools or claim unobserved outcomes.",toolNames:[],toolBindings:[],outputContract:undefined,
      publishSettings:draft.publishSettings?{...draft.publishSettings,knowledgeSources:[],retrievalContexts:[]}:undefined}
    : draft;
}
