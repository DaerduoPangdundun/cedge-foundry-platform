import type {
  PlatformAgentApplicationVariable,
  PlatformAgentPublishedFunctionSummary
} from "#shared/agents";

import type {
  LogicFunctionDefinition,
  OntologyActionTypeCreateRequest
} from "../../../shared/types";
import { uniqueNonEmptyStrings } from "./agentStudioModel";
import type {
  ApplyActionToolConfig,
  QueryObjectsToolConfig
} from "./types";

export function publishedFunctionObjectTypeIds(
  agentVariables: PlatformAgentApplicationVariable[],
  queryObjectsToolConfig: QueryObjectsToolConfig,
  applyActionToolConfig: ApplyActionToolConfig
): string[] {
  return uniqueNonEmptyStrings([
    ...agentVariables.map((variable) => variable.objectTypeId),
    ...queryObjectsToolConfig.objectTypeIds,
    ...queryObjectsToolConfig.allowedObjectTypeIds,
    applyActionToolConfig.objectTypeId
  ]);
}

export function actionTypeRequestFromPublishedFunction({
  agentVariables,
  objectTypeIds,
  publishedFunction,
  userInputLabel,
  resourceName,
  title
}: {
  agentVariables: PlatformAgentApplicationVariable[];
  objectTypeIds: string[];
  publishedFunction: PlatformAgentPublishedFunctionSummary;
  userInputLabel: string;
  resourceName: string;
  title: string;
}): OntologyActionTypeCreateRequest {
  return {
    kind: "actionType",
    source: "aipLogicPublishedFunction",
    title,
    publishedFunction: {
      functionId: publishedFunction.functionId,
      title,
      version: publishedFunction.version,
      publishedAt: publishedFunction.publishedAt,
      ...(objectTypeIds.length ? { objectTypeIds } : {}),
      inputs: [
        {
          id: "userInput",
          label: userInputLabel,
          type: "string",
          required: true
        },
        {
          id: "sessionRid",
          label: "Session RID",
          type: "string",
          required: false
        },
        ...agentVariables
          .filter((variable) => !["userInput", "sessionRid", "markdownResponse"].includes(variable.variableId))
          .map((variable) => ({
            id: variable.variableId,
            label: variable.name || variable.variableId,
            type: variable.kind === "objectSet" ? "object_set" : "string",
            required: false
          }))
      ],
      projectId: publishedFunction.projectId,
      resourceId: publishedFunction.resourceId,
      resourceType: publishedFunction.resourceType,
      resourceName
    },
    returnTo: {
      section: "aipLogic",
      projectId: publishedFunction.projectId,
      functionId: publishedFunction.functionId
    }
  };
}

export function logicFunctionDefinitionFromPublishedFunction({
  agentDescription,
  agentName,
  agentVariables,
  objectTypeIds,
  publishedFunction
}: {
  agentDescription: string;
  agentName: string;
  agentVariables: PlatformAgentApplicationVariable[];
  objectTypeIds: string[];
  publishedFunction: PlatformAgentPublishedFunctionSummary;
}): LogicFunctionDefinition {
  const variableParameters = agentVariables
    .filter((variable) => !["userInput", "sessionRid", "markdownResponse"].includes(variable.variableId))
    .map((variable) => ({
      id: variable.variableId,
      label: { default: variable.name || variable.variableId },
      type: variable.kind === "objectSet" ? "object_set" as const : "string" as const,
      required: false,
      ...(variable.description ? { description: { default: variable.description } } : {})
    }));
  return {
    id: publishedFunction.functionId,
    title: { default: publishedFunction.functionName || agentName },
    description: { default: publishedFunction.description || agentDescription || publishedFunction.apiName },
    version: publishedFunction.version,
    status: "beta",
    inputs: [
      {
        id: "userInput",
        label: { default: "User input" },
        type: "string",
        required: true
      },
      {
        id: "sessionRid",
        label: { default: "Session RID" },
        type: "string",
        required: false
      },
      ...variableParameters
    ],
    outputs: [
      {
        id: "markdownResponse",
        label: { default: "Markdown response" },
        type: "string",
        required: true
      },
      {
        id: "sessionRid",
        label: { default: "Session RID" },
        type: "string",
        required: true
      },
      ...variableParameters
    ],
    blocks: [
      {
        id: "agent-runtime",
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
      objectTypeIds,
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: publishedFunction.ontologyId,
      objectTypeIds,
      surfaces: ["api", "agent_tool", "workshop", "mcp_server"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [`agent-eval:${publishedFunction.functionId}`],
    tags: uniqueNonEmptyStrings([
      "agent-published-function",
      "agent-studio",
      "published-agent",
      `agent:${publishedFunction.agentId}`,
      `api:${publishedFunction.apiName}`
    ]),
    projectBinding: {
      projectId: publishedFunction.projectId,
      resourceId: publishedFunction.resourceId,
      resourceType: publishedFunction.resourceType
    },
    updatedAt: publishedFunction.publishedAt ?? new Date().toISOString()
  };
}
