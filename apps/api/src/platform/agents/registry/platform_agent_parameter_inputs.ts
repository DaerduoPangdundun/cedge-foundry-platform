import type {
  PlatformAgentDraftRecord,
  PlatformAgentParameterInputValue,
  PlatformAgentRunRequest,
  PlatformAgentTestRunRequest
} from "#shared/agents";
import { PlatformAgentError } from "../models/platform_agent_model.js";
import { normalizeStructuredAgentParameters } from "./platform_agent_structured_parameters.js";

type AgentParameterRequest = Pick<
  PlatformAgentRunRequest | PlatformAgentTestRunRequest,
  "parameterInputs" | "variables"
>;

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function normalizedParameterValue(
  variable: PlatformAgentDraftRecord["variables"][number],
  input: PlatformAgentParameterInputValue
): unknown {
  if (variable.kind === "string") {
    if (input.type !== "string" || typeof input.value !== "string") {
      throw new PlatformAgentError(
        `InvalidParameterType: '${variable.variableId}' expects string but received '${input.type}'.`,
        400
      );
    }
    return input.value;
  }
  if (
    input.type !== "objectSet" ||
    typeof input.ontology !== "string" ||
    !input.ontology.trim() ||
    !recordValue(input.objectSet)
  ) {
    throw new PlatformAgentError(
      `InvalidParameterType: '${variable.variableId}' expects an objectSet with ontology and objectSet fields.`,
      400
    );
  }
  return {
    type: "objectSet",
    ontology: input.ontology.trim(),
    objectSet: input.objectSet
  };
}

export function runtimeVariablesFromParameterInputs(
  draft: PlatformAgentDraftRecord,
  request: AgentParameterRequest
): Record<string, unknown> | undefined {
  if (request.parameterInputs !== undefined && request.variables !== undefined) {
    throw new PlatformAgentError(
      "Provide parameterInputs or legacy variables, not both.",
      400
    );
  }
  if (request.parameterInputs === undefined) return normalizeStructuredAgentParameters(draft, request.variables);
  const inputs = recordValue(request.parameterInputs);
  if (!inputs) {
    throw new PlatformAgentError("parameterInputs must be an object map.", 400);
  }
  const normalized: Record<string, unknown> = {};
  for (const [parameterId, rawInput] of Object.entries(inputs)) {
    const variable = draft.variables.find((candidate) => candidate.variableId === parameterId);
    if (!variable) {
      throw new PlatformAgentError(
        `InvalidParameter: '${parameterId}' is not configured for this agent.`,
        400
      );
    }
    const input = recordValue(rawInput) as PlatformAgentParameterInputValue | null;
    if (!input || (input.type !== "string" && input.type !== "objectSet")) {
      throw new PlatformAgentError(
        `InvalidParameterType: '${parameterId}' must use a supported parameter value type.`,
        400
      );
    }
    normalized[parameterId] = normalizedParameterValue(variable, input);
  }
  return normalizeStructuredAgentParameters(draft, normalized);
}
