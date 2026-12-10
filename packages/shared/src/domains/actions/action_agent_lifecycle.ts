/** Business state names and continuation identity owned by a project Action version. */
export interface ActionAgentLifecycleDefinition {
  version: "1";
  processIdentityParameterId: string;
  initialProcessKind: string;
  states: {initial: string; running: string; completed: string; attention: string};
  revision?: {workflowId: string; enqueueKeyPrefix: string; processKind: string};
}

export function parseActionAgentLifecycle(value: unknown, parameterIds: readonly string[]): ActionAgentLifecycleDefinition {
  const record = (value: unknown, keys: string[]): Record<string, unknown> => {
    if (!value || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).some(key => !keys.includes(key))) throw new Error("Invalid agentLifecycle contract");
    return value as Record<string, unknown>;
  };
  const nonempty = (value: unknown): string => {
    if (typeof value !== "string" || !value.trim()) throw new Error("agentLifecycle requires explicit identities and states");
    return value;
  };
  const row = record(value, ["version", "processIdentityParameterId", "initialProcessKind", "states", "revision"]);
  if (row.version !== "1") throw new Error("Invalid agentLifecycle version");
  const identity = nonempty(row.processIdentityParameterId);
  if (!parameterIds.includes(identity)) throw new Error("agentLifecycle identity must reference a declared Action parameter");
  const states = record(row.states, ["initial", "running", "completed", "attention"]);
  const resolved = {initial: nonempty(states.initial), running: nonempty(states.running),
    completed: nonempty(states.completed), attention: nonempty(states.attention)};
  if (new Set(Object.values(resolved)).size !== 4) throw new Error("agentLifecycle states must be distinct");
  const initialProcessKind = nonempty(row.initialProcessKind);
  let revision: ActionAgentLifecycleDefinition["revision"];
  if (row.revision !== undefined) {
    const source = record(row.revision, ["workflowId", "enqueueKeyPrefix", "processKind"]);
    revision = {workflowId: nonempty(source.workflowId), enqueueKeyPrefix: nonempty(source.enqueueKeyPrefix), processKind: nonempty(source.processKind)};
    if (revision.processKind === initialProcessKind) throw new Error("agentLifecycle process kinds must be distinct");
  }
  return {version: "1", processIdentityParameterId: identity, initialProcessKind, states: resolved, ...(revision ? {revision} : {})};
}
