import type { PlatformAgentDraftRecord, PlatformAgentRetrievalContextBinding, PlatformAgentRunRequest } from "#shared/agents";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformAgentStudioServiceOptions } from "../platform_agent_contract.js";
import type { PlatformAgentRuntimeHooks } from "../runtime/platform_agent_runtime_types.js";
import { recordValue, stringValue } from "../runtime/platform_agent_runtime_tools.js";

const RETRIEVAL_DECORATOR = "AipAgentsContextRetrieval";
const RETRIEVAL_OUTPUT = "retrievedPrompt";

export type FunctionRetrievalLoadResult = {
  text?: string;
  trace: Record<string, unknown>;
  resultCount: number;
};

function functionScope(
  context: PlatformAgentRetrievalContextBinding,
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentRunRequest,
  storage: PlatformStorageOptions
): Record<string, string> | null {
  const requestRecord = recordValue(request);
  const requestBinding = recordValue(requestRecord.projectBinding);
  const draftRecord = recordValue(draft);
  const draftBinding = recordValue(draftRecord.projectBinding);
  const credentialActor = recordValue(requestRecord.credentialActor);
  const projectId = stringValue(context.projectId)
    ?? stringValue(requestRecord.projectId)
    ?? stringValue(requestBinding.projectId)
    ?? stringValue(draftRecord.projectId)
    ?? stringValue(draftBinding.projectId);
  if (!projectId) return null;
  const resourceId = stringValue(context.resourceId)
    ?? stringValue(requestRecord.resourceId)
    ?? stringValue(requestBinding.resourceId)
    ?? stringValue(draftRecord.resourceId)
    ?? stringValue(draftBinding.resourceId);
  const resourceType = stringValue(context.resourceType)
    ?? stringValue(requestRecord.resourceType)
    ?? stringValue(requestBinding.resourceType)
    ?? stringValue(draftRecord.resourceType)
    ?? stringValue(draftBinding.resourceType);
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    organizationId: stringValue(requestRecord.organizationId)
      ?? stringValue(credentialActor.organizationId)
      ?? stringValue(storage.namespace)
      ?? "platform",
    spaceId: stringValue(requestRecord.spaceId)
      ?? stringValue(credentialActor.spaceId)
      ?? "platform-default"
  };
}

function functionContractError(definition: LogicFunctionDefinition): string | null {
  if (definition.functionInterface?.decorator !== RETRIEVAL_DECORATOR) {
    return `Function ${definition.id} is not published with the ${RETRIEVAL_DECORATOR} interface.`;
  }
  if (!definition.inputs.some((input) => input.id === "messages" && input.required)) {
    return "AIP Agents context retrieval Functions must declare a required messages input.";
  }
  const output = definition.outputs.find((candidate) => candidate.id === RETRIEVAL_OUTPUT);
  if (!output || output.type !== "string") {
    return "AIP Agents context retrieval Functions must return a string retrievedPrompt output.";
  }
  return null;
}

function selectedFunctionVariables(
  context: PlatformAgentRetrievalContextBinding,
  draft: PlatformAgentDraftRecord,
  variables: Record<string, unknown> | undefined,
  definition: LogicFunctionDefinition
): Record<string, unknown> {
  const values = recordValue(variables);
  const selected = new Set(context.applicationVariableIds ?? []);
  const normalizedIdentifier = (value: string) => value.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const input = Object.fromEntries(draft.variables
    .filter((variable) => selected.has(variable.variableId))
    .flatMap((variable) => {
      const target = [variable.variableId, variable.name]
        .flatMap((candidate) => [candidate, normalizedIdentifier(candidate)])
        .map((candidate) => definition.inputs.find((inputDefinition) =>
          inputDefinition.id === candidate || normalizedIdentifier(inputDefinition.id) === candidate
        )?.id)
        .find((candidate): candidate is string => Boolean(candidate));
      if (!target) return [];
      const value = values[variable.variableId] ?? values[variable.name] ?? variable.defaultValue;
      return value === undefined ? [] : [[target, value]];
    }));
  return input;
}

function renderedFunctionContext(
  context: PlatformAgentRetrievalContextBinding,
  definition: LogicFunctionDefinition,
  prompt: string,
  maxContextChars: number
): { text: string; truncated: boolean } {
  const rendered = [
    `### ${context.title}`,
    `Retrieval source: published Function ${definition.id} (AIP Agents context retrieval).`,
    prompt.trim()
  ].filter(Boolean).join("\n");
  return rendered.length <= maxContextChars
    ? { text: rendered, truncated: false }
    : { text: `${rendered.slice(0, maxContextChars)}...`, truncated: true };
}

export async function loadFunctionRetrievalContext(input: {
  context: PlatformAgentRetrievalContextBinding;
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables?: Record<string, unknown>;
  request: PlatformAgentRunRequest;
  options: PlatformAgentStudioServiceOptions;
  storage: PlatformStorageOptions;
  hooks?: PlatformAgentRuntimeHooks;
  objectAccess?: PlatformObjectSetAccessRequest;
}): Promise<FunctionRetrievalLoadResult> {
  const scope = functionScope(input.context, input.draft, input.request, input.storage);
  const traceBase = {
    contextId: input.context.contextId,
    title: input.context.title,
    sourceType: input.context.sourceType,
    functionId: input.context.functionId
  };
  if (!scope) {
    return {
      trace: { ...traceBase, status: "skipped", reason: "missing_project_scope" },
      resultCount: 0
    };
  }
  if (!input.options.logic || !input.context.functionId) {
    return {
      trace: { ...traceBase, status: "skipped", reason: "logic_service_unavailable" },
      resultCount: 0
    };
  }
  try {
    const definition = await input.options.logic.getFunction(input.context.functionId, scope);
    if (!definition) throw new Error("configured retrieval Function is not available in the current project scope");
    const contractError = functionContractError(definition);
    if (contractError) throw new Error(contractError);
    const response = await input.options.logic.runFunction({
      functionId: definition.id,
      version: definition.version,
      input: {
        messages: [{ role: "user", content: input.userInput }],
        ...selectedFunctionVariables(input.context, input.draft, input.variables, definition)
      },
      mode: "read_only",
      dryRun: false,
      actor: input.request.actor,
      credentialActor: input.request.credentialActor,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId
    }, {
      signal: input.hooks?.signal,
      principal: input.objectAccess?.principal,
      objectAccess: input.objectAccess,
      caller: {
        resourceId: input.draft.resourceId,
        resourceType: input.draft.resourceType,
        projectId: input.draft.projectId
      }
    });
    if (response.run.status !== "completed") {
      throw new Error(response.run.problems[0]?.message || `retrieval Function ended with status ${response.run.status}`);
    }
    const prompt = response.run.outputs[RETRIEVAL_OUTPUT];
    if (typeof prompt !== "string") throw new Error("retrieval Function returned a non-string retrievedPrompt output");
    const maxContextChars = Number.isFinite(input.context.maxContextChars)
      ? Math.max(1_000, Math.min(20_000, Math.floor(Number(input.context.maxContextChars))))
      : 10_000;
    const rendered = renderedFunctionContext(input.context, definition, prompt, maxContextChars);
    return {
      text: rendered.text,
      resultCount: prompt.trim() ? 1 : 0,
      trace: {
        ...traceBase,
        status: "completed",
        functionVersion: definition.version,
        resultCount: prompt.trim() ? 1 : 0,
        maxContextChars,
        truncated: rendered.truncated,
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
      }
    };
  } catch (error) {
    return {
      trace: {
        ...traceBase,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
      },
      resultCount: 0
    };
  }
}
