import type {
  PlatformAgentApplicationVariable,
  PlatformAgentParameterValueUpdate,
  PlatformAgentTestRunResponse
} from "#shared/agents";

type AgentToolCall = PlatformAgentTestRunResponse["toolCalls"][number];

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function typedUpdate(
  variable: PlatformAgentApplicationVariable,
  value: unknown
): PlatformAgentParameterValueUpdate | null {
  if (variable.kind === "string") {
    return typeof value === "string"
      ? { type: "string", value }
      : null;
  }
  if (typeof value === "string") return { type: "objectSet", value };
  const record = recordValue(value);
  const objectSetRid = [record.objectSetRid, record.savedObjectSetId, record.rid]
    .find((candidate): candidate is string => typeof candidate === "string");
  return objectSetRid ? { type: "objectSet", value: objectSetRid } : null;
}

export function parameterUpdatesFromToolCalls(
  variables: PlatformAgentApplicationVariable[],
  toolCalls: AgentToolCall[]
): Record<string, PlatformAgentParameterValueUpdate> | undefined {
  const updates: Record<string, PlatformAgentParameterValueUpdate> = {};
  for (const call of toolCalls) {
    if (call.name !== "agent.update_application_variable" || call.ok === false) continue;
    const patch = recordValue(recordValue(call.resultPreview).patch);
    if (!Object.prototype.hasOwnProperty.call(patch, "value")) continue;
    const variable = variables.find((candidate) => (
      candidate.variableId === patch.variableId ||
      (typeof patch.name === "string" && candidate.name === patch.name)
    ));
    if (!variable || variable.accessMode !== "READ_WRITE") continue;
    const update = typedUpdate(variable, patch.value);
    if (update) updates[variable.variableId] = update;
  }
  return Object.keys(updates).length ? updates : undefined;
}
