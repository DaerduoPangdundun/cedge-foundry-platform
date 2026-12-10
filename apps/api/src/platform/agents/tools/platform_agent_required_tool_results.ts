import type {RegisteredToolDescriptor} from "#shared";
import {PlatformAgentError} from "../models/platform_agent_model.js";
import type {AgentToolCallPreview} from "../runtime/platform_agent_runtime_types.js";

export function normalizeRequiredToolResults(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8 || value.some(name =>
    typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,127}$/.test(name)) || new Set(value).size !== value.length)
    throw new PlatformAgentError("requiredToolResults must contain at most 8 distinct exact tool names", 400);
  return [...value].sort();
}

export function assertRequiredToolResultsAvailable(names: string[], descriptors: Map<string, RegisteredToolDescriptor>): void {
  for (const name of names) {
    if (descriptors.get(name)?.permission !== "read")
      throw new PlatformAgentError(`Required result tool '${name}' must be available and configured as a read tool`, 400);
  }
}

// Only server-owned calls from this logical run count, including authorized
// durable continuation replay. User prose/history and attempted failed calls do
// not satisfy the prerequisite. This gate does not certify answer-value fidelity.
export function requiredToolResultEvidence(names: string[], calls: AgentToolCallPreview[]): {
  missing: string[]; results: Array<{toolName: string; resultId: string; sha256: string}>;
} {
  const results: Array<{toolName: string; resultId: string; sha256: string}> = [];
  for (const name of names) {
    const call = calls.find(call => {
      const preview = call.resultPreview;
      return call.name === name && call.ok === true && call.permission === "read"
        && !(preview && typeof preview === "object" && !Array.isArray(preview) && (preview as Record<string, unknown>).ok === false)
        && typeof call.resultRef?.resultId === "string" && call.resultRef.resultId.length > 0
        && typeof call.resultRef.sha256 === "string" && /^[a-f0-9]{64}$/i.test(call.resultRef.sha256);
    });
    if (call?.resultRef) results.push({toolName: name, resultId: call.resultRef.resultId, sha256: call.resultRef.sha256});
  }
  return {missing: names.filter(name => !results.some(result => result.toolName === name)), results};
}

export function requiredToolResultInstruction(names: string[]): string {
  return `This run explicitly requires successful sealed results from: ${names.join(", ")}. Before the final answer, obtain these results using supported tool calls and source-backed inputs. Failed calls or prose are not results. Do not invent input quantities to satisfy this requirement. After the results, deliver the complete requested answer, not only the last section. If evidence is unavailable, the run cannot complete.`;
}
