/** Project-owned input definition carried by a published Action version. */
export interface ActionAgentInputDefinition {
  version: "1";
  instructions: string[];
  dataProperty: string;
  parameterIds: string[];
}

export function parseActionAgentInput(value: unknown, parameterIds: readonly string[]): ActionAgentInputDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("agentInput must be an object");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !["version", "instructions", "dataProperty", "parameterIds"].includes(key))
    || row.version !== "1") throw new Error("Invalid agentInput contract");
  if (!Array.isArray(row.instructions) || !row.instructions.length
    || row.instructions.some(text => typeof text !== "string" || !text.trim())) throw new Error("agentInput requires explicit instructions");
  if (typeof row.dataProperty !== "string" || !row.dataProperty.trim()
    || ["workflowId", "proposalId", "__proto__", "constructor", "prototype"].includes(row.dataProperty))
    throw new Error("Invalid agentInput data property");
  if (!Array.isArray(row.parameterIds) || !row.parameterIds.length
    || row.parameterIds.some(id => typeof id !== "string" || !id.trim() || !parameterIds.includes(id))
    || new Set(row.parameterIds).size !== row.parameterIds.length) throw new Error("agentInput requires unique declared parameter IDs");
  return {version: "1", instructions: [...row.instructions] as string[], dataProperty: row.dataProperty,
    parameterIds: [...row.parameterIds] as string[]};
}
