/** Project-owned triggers consumed only after an Action has executed. */
export interface ActionAutomationDefinition {
  version: "1";
  agent?: {
    workflowId: string;
    submitterPrincipalId: string;
    agentPrincipalId: string;
    agentId: string;
    resourceId: string;
    enabledAfter: string;
    recoveryAttemptLimit?: number;
  };
  relatedRecord?: {
    workflowId: string;
    intakePrincipalId: string;
    applicationObjectTypeId: string;
    operationsProjectId: string;
    operationsPrincipalId: string;
    createActionTypeId: string;
    operationsDatasetResourceId: string;
    sourceIdentityParameterId: string;
    sourceIdentityPropertyId: string;
    targetIdentityParameterId: string;
    targetIdentityColumn: string;
    targetSourceProjectColumn: string;
  };
}

function record(value: unknown, allowed: string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !allowed.includes(key))) throw new Error(`${label} contains unknown fields`);
  return result;
}

export function parseActionAutomation(value: unknown, parameters: string[]): ActionAutomationDefinition {
  const row = record(value, ["version", "agent", "relatedRecord"], "automation");
  if (row.version !== "1") throw new Error("Unsupported automation version");
  const requiredStrings = (value: unknown, keys: string[], optional: string[], label: string) => {
    const item = record(value, [...keys, ...optional], label);
    for (const key of keys) if (typeof item[key] !== "string" || !(item[key] as string).trim()
      || item[key] !== (item[key] as string).trim()) throw new Error(`${label} requires ${key}`);
    return item;
  };
  if (row.agent !== undefined) {
    const agent = requiredStrings(row.agent, ["workflowId", "submitterPrincipalId", "agentPrincipalId", "agentId", "resourceId", "enabledAfter"], ["recoveryAttemptLimit"], "automation.agent");
    if (!Number.isFinite(Date.parse(agent.enabledAfter as string))) throw new Error("Invalid Agent activation timestamp");
    if (agent.recoveryAttemptLimit !== undefined && (!Number.isInteger(agent.recoveryAttemptLimit)
      || Number(agent.recoveryAttemptLimit) < 3 || Number(agent.recoveryAttemptLimit) > 5)) throw new Error("Invalid Agent recovery attempt limit");
  }
  if (row.relatedRecord !== undefined) {
    const related = requiredStrings(row.relatedRecord, ["workflowId", "intakePrincipalId", "applicationObjectTypeId",
      "operationsProjectId", "operationsPrincipalId", "createActionTypeId", "operationsDatasetResourceId",
      "sourceIdentityParameterId", "sourceIdentityPropertyId", "targetIdentityParameterId", "targetIdentityColumn", "targetSourceProjectColumn"], [], "automation.relatedRecord");
    if (!parameters.includes(related.sourceIdentityParameterId as string)) throw new Error("Related record identity must use a declared Action parameter");
    if (related.targetIdentityColumn === related.targetSourceProjectColumn) throw new Error("Related record identity and project columns must differ");
  }
  return structuredClone(row) as unknown as ActionAutomationDefinition;
}
