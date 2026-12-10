import { randomUUID } from "node:crypto";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentDraftRecord,
  PlatformAgentPublishedFunctionSummary,
  PlatformAgentPublishFunctionSettings,
  PlatformAgentRunRecord
} from "#shared/agents";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicBlockRunStatus,
  LogicRunStatus,
  LogicPublicationSurface
} from "#shared/logic";
import {
  agentFunctionApiNameFromName,
  nextAgentPublishedFunctionVersion,
  PlatformAgentError,
  stringValue
} from "../models/platform_agent_model.js";

const AGENT_PUBLISHED_FUNCTION_BLOCK_ID = "agent-runtime";
const AGENT_PUBLISHED_FUNCTION_TAG = "agent-published-function";
const AGENT_PUBLISHED_FUNCTION_EVAL_PREFIX = "agent-eval:";
const DEFAULT_AGENT_FUNCTION_PUBLICATION_SURFACES: LogicPublicationSurface[] = ["api", "agent_tool", "workshop", "mcp_server"];
const AGENT_FUNCTION_RESERVED_PARAMETER_IDS = new Set(["userInput", "sessionRid", "markdownResponse"]);
const AGENT_FUNCTION_SESSION_RID_PATTERN = /^ri\.aip-agents\.\.session\.[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function uniquePublishedFunctionStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function logicDefinitionTitle(definition: LogicFunctionDefinition): string {
  return typeof definition.title === "string" ? definition.title : definition.title.default;
}

function agentFunctionVariableParameters(variables: PlatformAgentApplicationVariable[]) {
  return variables
    .filter((variable) => !AGENT_FUNCTION_RESERVED_PARAMETER_IDS.has(variable.variableId))
    .map((variable) => ({
      id: variable.variableId,
      label: { default: variable.name || variable.variableId },
      type: variable.kind === "objectSet" ? "object_set" as const : "string" as const,
      required: false,
      ...(variable.description ? { description: { default: variable.description } } : {})
    }));
}

export function platformAgentPublishedFunctionSummary(
  draft: PlatformAgentDraftRecord,
  settings: PlatformAgentPublishFunctionSettings,
  publishedAt: string,
  publishedBy: string
): PlatformAgentPublishedFunctionSummary | undefined {
  if (!settings.enabled) return undefined;
  const ontologyId = stringValue(settings.ontologyId, draft.projectId);
  const functionName = stringValue(settings.functionName, `${draft.name} Function`);
  const apiName = stringValue(settings.apiName, agentFunctionApiNameFromName(functionName, draft.agentId));
  const description = stringValue(settings.description, draft.description);
  return {
    functionId: `agent-function:${draft.agentId}:${apiName}`,
    agentId: draft.agentId,
    ontologyId,
    functionName,
    apiName,
    description,
    version: nextAgentPublishedFunctionVersion(draft.publishedFunction?.version),
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    projectBinding: draft.projectBinding,
    publicationSurfaces: draft.publishedFunction?.publicationSurfaces ?? DEFAULT_AGENT_FUNCTION_PUBLICATION_SURFACES,
    publishedAt,
    publishedBy
  };
}

export function agentPublishedFunctionDefinition(draft: PlatformAgentDraftRecord): LogicFunctionDefinition | null {
  const publishedFunction = draft.publishedFunction;
  if (draft.status !== "published" || !publishedFunction) return null;
  const variableParameters = agentFunctionVariableParameters(draft.variables);
  return {
    id: publishedFunction.functionId,
    title: { default: publishedFunction.functionName },
    description: { default: publishedFunction.description || draft.description || `Published Agent Studio function for ${draft.name}.` },
    version: publishedFunction.version,
    status: "beta",
    inputs: [
      {
        id: "userInput",
        label: { default: "User input" },
        type: "string",
        required: true,
        description: { default: "Natural-language request passed to the published chatbot." }
      },
      {
        id: "sessionRid",
        label: { default: "Session RID" },
        type: "string",
        required: false,
        description: { default: "Optional AIP Chatbot session RID used to continue an existing conversation." }
      },
      ...variableParameters
    ],
    outputs: [
      {
        id: "markdownResponse",
        label: { default: "Markdown response" },
        type: "string",
        required: true,
        description: { default: "Final Markdown response returned by the published chatbot." }
      },
      {
        id: "sessionRid",
        label: { default: "Session RID" },
        type: "string",
        required: true,
        description: { default: "AIP Chatbot session RID returned for this and subsequent Function executions." }
      },
      ...variableParameters
    ],
    blocks: [
      {
        id: AGENT_PUBLISHED_FUNCTION_BLOCK_ID,
        kind: "execute_function",
        label: { default: "Run published agent" },
        description: { default: "Delegates this Function call to the published Agent Studio runtime." },
        outputKey: "markdownResponse",
        functionId: publishedFunction.functionId
      }
    ],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: publishedFunction.ontologyId,
      objectTypeIds: [],
      surfaces: publishedFunction.publicationSurfaces ?? DEFAULT_AGENT_FUNCTION_PUBLICATION_SURFACES
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [`${AGENT_PUBLISHED_FUNCTION_EVAL_PREFIX}${publishedFunction.functionId}`],
    tags: uniquePublishedFunctionStrings([
      AGENT_PUBLISHED_FUNCTION_TAG,
      "agent-studio",
      "published-agent",
      `agent:${draft.agentId}`,
      `api:${publishedFunction.apiName}`
    ]),
    projectBinding: {
      projectId: publishedFunction.projectId,
      resourceId: publishedFunction.resourceId,
      resourceType: publishedFunction.resourceType
    },
    updatedAt: publishedFunction.publishedAt || draft.updatedAt
  };
}

export function agentFunctionInputText(input: Record<string, unknown>): string {
  const userInput = stringValue(input.userInput, "");
  if (userInput) return userInput;
  const query = stringValue(input.query, "");
  if (query) return query;
  const question = stringValue(input.question, "");
  if (question) return question;
  const message = stringValue(input.message, "");
  if (message) return message;
  const textInput = stringValue(input.input, "");
  if (textInput) return textInput;
  return "Run the published platform agent.";
}

export function agentFunctionSession(input: Record<string, unknown>): { sessionRid: string; continuing: boolean } {
  if (!Object.prototype.hasOwnProperty.call(input, "sessionRid") || input.sessionRid === null || input.sessionRid === undefined) {
    return { sessionRid: `ri.aip-agents..session.${randomUUID()}`, continuing: false };
  }
  if (typeof input.sessionRid !== "string" || !AGENT_FUNCTION_SESSION_RID_PATTERN.test(input.sessionRid)) {
    throw new PlatformAgentError(
      "sessionRid must use the format ri.aip-agents..session.{uuid}; omit it or use null to start a new session",
      400
    );
  }
  return { sessionRid: input.sessionRid, continuing: true };
}

export function agentFunctionVariables(
  input: Record<string, unknown>,
  definitions: PlatformAgentApplicationVariable[] = []
): Record<string, unknown> | undefined {
  const variables = { ...recordValue(input.variables) };
  for (const definition of definitions) {
    if (Object.prototype.hasOwnProperty.call(input, definition.variableId)) {
      variables[definition.variableId] = input[definition.variableId];
    }
  }
  return Object.keys(variables).length ? variables : undefined;
}

export function logicRunRecordFromAgentRun(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  agentRun: PlatformAgentRunRecord
): LogicFunctionRunRecord {
  const startedAt = agentRun.createdAt || agentRun.generatedAt;
  const completedAt = agentRun.generatedAt;
  const runId = randomUUID();
  const logicStatus: LogicRunStatus = agentRun.status === "completed" ? "completed" : "failed";
  const blockStatus: LogicBlockRunStatus = logicStatus === "completed" ? "completed" : "failed";
  const applicationVariableOutputs = Object.fromEntries(
    Object.entries(agentRun.parameterUpdates ?? {}).map(([variableId, update]) => [variableId, update.value])
  );
  const agentRunProblems = agentRun.status === "completed"
    ? []
    : [{
        id: `${runId}.agent-status`,
        severity: "error" as const,
        code: `agent_run_${agentRun.status}`,
        message: agentRun.llm.error ?? `Published agent run ended with status ${agentRun.status}.`,
        blockId: AGENT_PUBLISHED_FUNCTION_BLOCK_ID,
        details: {
          agentRunId: agentRun.runId,
          agentRunStatus: agentRun.status
        }
      }];
  return {
    runId,
    functionId: definition.id,
    functionVersion: definition.version,
    projectId: agentRun.projectId,
    resourceId: agentRun.resourceId,
    status: logicStatus,
    mode: request.mode ?? definition.execution.defaultMode,
    actor: request.actor,
    startedAt,
    completedAt,
    input: request.input,
    outputs: {
      markdownResponse: agentRun.answer,
      sessionRid: agentRun.conversationId,
      ...applicationVariableOutputs,
      // Keep the legacy alias in run records while published signatures use markdownResponse.
      answer: agentRun.answer,
      agentRunId: agentRun.runId
    },
    blocks: [
      {
        blockId: AGENT_PUBLISHED_FUNCTION_BLOCK_ID,
        kind: "execute_function",
        status: blockStatus,
        label: "Run published agent",
        summary: logicStatus === "completed"
          ? `Published agent ${agentRun.agentId} returned an answer.`
          : `Published agent ${agentRun.agentId} did not complete.`,
        startedAt,
        completedAt,
        inputPreview: agentRun.input,
        outputKey: "markdownResponse",
        outputPreview: {
          markdownResponse: agentRun.answer,
          sessionRid: agentRun.conversationId,
          runId: agentRun.runId,
          toolCalls: agentRun.audit.toolCalls
        },
        diagnostics: agentRunProblems
      }
    ],
    trace: [
      {
        id: `${runId}.start`,
        kind: "run",
        label: logicDefinitionTitle(definition),
        status: logicStatus,
        startedAt,
        completedAt
      },
      {
        id: `${runId}.agent`,
        kind: "block",
        label: "Published agent runtime",
        blockId: AGENT_PUBLISHED_FUNCTION_BLOCK_ID,
        status: blockStatus,
        startedAt,
        completedAt,
        detail: agentRun.agentId,
        inputPreview: agentRun.input,
        outputPreview: agentRun.answer
      },
      {
        id: `${runId}.answer`,
        kind: "output",
        label: "Answer",
        status: blockStatus,
        startedAt,
        completedAt,
        outputPreview: agentRun.answer
      }
    ],
    problems: agentRunProblems,
    proposalRequired: false,
    audit: {
      toolCalls: agentRun.audit.toolCalls,
      actionProposals: 0,
      llmBlocks: agentRun.llm.used ? 1 : 0
    }
  };
}
