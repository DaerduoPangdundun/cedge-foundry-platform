import type {
  PlatformAgentDraftRecord,
  PlatformAgentJobPlan,
  PlatformAgentRunRequest,
  PlatformAgentToolBinding,
  PlatformAgentTraceEvent
} from "#shared/agents";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectService,
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import {
  executePlatformAgentPlanDag,
  type PlatformAgentPlanDagExecutionOptions
} from "../tools/platform_agent_plan_dag.js";
import {
  bindingObjectSchemaTypeIds,
  bindingObjectTypeIds
} from "./platform_agent_runtime_messages.js";
import {
  AGENT_QUERY_OBJECTS_TOOL,
  bindingAllowedObjectTypeIds,
  recordValue,
  runConfiguredEvidenceTools,
  runConfiguredLongTurnMemoryTools,
  runtimeCheckpoint,
  runtimeProgress,
  stringArray,
  stringValue
} from "./platform_agent_runtime_tools.js";
import type {
  AgentLongTurnMemoryRuntimeContext,
  AgentEvidenceRuntimeContext,
  AgentObjectSchemaContext,
  AgentObjectSchemaField,
  AgentObjectSchemaRuntimeContext,
  AgentPreModelRuntimeContext,
  AgentPreModelRuntimeDagResult,
  AgentToolCallPreview,
  PlatformAgentRuntimeHooks
} from "./platform_agent_runtime_types.js";
import { agentObjectReadAccess } from "../access/platform_agent_object_access.js";

function bindingObjectScope(
  draft: PlatformAgentDraftRecord,
  binding?: PlatformAgentToolBinding
): Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType"> {
  const config = recordValue(binding?.config);
  const projectId = stringValue(config.objectProjectId) ?? stringValue(config.dataProjectId) ?? draft.projectId;
  const resourceId = stringValue(config.objectResourceId)
    ?? stringValue(config.dataResourceId)
    ?? stringValue(config.datasetResourceId);
  const resourceType = stringValue(config.objectResourceType)
    ?? stringValue(config.dataResourceType)
    ?? stringValue(config.datasetResourceType);
  return {
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function agentObjectAccess(
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor">,
  scope: Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType">,
  verified: PlatformObjectSetAccessRequest | undefined
): PlatformObjectSetAccessRequest {
  return agentObjectReadAccess(request, scope, verified);
}

function requestedObjectTypeIdsFromToolArguments(toolArguments: Record<string, unknown>): string[] {
  return Array.from(new Set([
    stringValue(toolArguments.objectTypeId),
    ...stringArray(toolArguments.objectTypeIds)
  ].filter((value): value is string => Boolean(value))));
}

export function validateDynamicQueryObjectTypeSelection(
  toolName: string,
  binding: PlatformAgentToolBinding,
  toolArguments: Record<string, unknown>
): string | undefined {
  if (toolName !== AGENT_QUERY_OBJECTS_TOOL) return undefined;
  if (bindingObjectTypeIds(binding).length) return undefined;
  const allowedObjectTypeIds = bindingAllowedObjectTypeIds(binding);
  if (!allowedObjectTypeIds.length) return undefined;
  const requestedObjectTypeIds = requestedObjectTypeIdsFromToolArguments(toolArguments);
  if (!requestedObjectTypeIds.length) {
    return `Object query tool requires objectTypeId from allowedObjectTypeIds: ${allowedObjectTypeIds.join(", ")}.`;
  }
  const allowed = new Set(allowedObjectTypeIds);
  const rejected = requestedObjectTypeIds.filter((objectTypeId) => !allowed.has(objectTypeId));
  return rejected.length
    ? `Object query requested object type outside allowedObjectTypeIds: ${rejected.join(", ")}.`
    : undefined;
}

function objectSchemaRequests(
  bindings: PlatformAgentToolBinding[],
  draft: PlatformAgentDraftRecord
): Array<AgentObjectSchemaContext & Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType">> {
  const requests = new Map<string, AgentObjectSchemaContext & Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType">>();
  const add = (objectTypeId: string, scope: Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType">) => {
    const key = JSON.stringify([objectTypeId, scope.projectId ?? "", scope.resourceId ?? "", scope.resourceType ?? ""]);
    if (!requests.has(key)) {
      requests.set(key, { objectTypeId, fields: [], ...scope });
    }
  };
  for (const binding of bindings) {
    const scope = bindingObjectScope(draft, binding);
    for (const objectTypeId of bindingObjectSchemaTypeIds(binding)) add(objectTypeId, scope);
  }
  for (const variable of draft.variables) {
    if (variable.objectTypeId) add(variable.objectTypeId, bindingObjectScope(draft));
  }
  return [...requests.values()].slice(0, 5);
}

async function collectAgentObjectSchemaContext(
  bindings: PlatformAgentToolBinding[],
  draft: PlatformAgentDraftRecord,
  objects: PlatformObjectService | undefined,
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor">,
  objectAccess: PlatformObjectSetAccessRequest | undefined
): Promise<AgentObjectSchemaContext[]> {
  if (!objects) return [];
  const contexts: AgentObjectSchemaContext[] = [];
  for (const schemaRequest of objectSchemaRequests(bindings, draft)) {
    const { objectTypeId, fields: _fields, ...scope } = schemaRequest;
    try {
      const response = await objects.query({
        objectTypeId,
        limit: 5,
        ...scope
      }, agentObjectAccess(request, scope, objectAccess));
      const fields = objectSchemaFields(response.items);
      contexts.push({ objectTypeId, fields });
    } catch {
      contexts.push({ objectTypeId, fields: [] });
    }
  }
  return contexts;
}

export async function runAgentPreModelRuntimeContext(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  request: PlatformAgentRunRequest,
  tools: PlatformToolService | undefined,
  objects: PlatformObjectService | undefined,
  bindings: PlatformAgentToolBinding[],
  previousToolCalls: AgentToolCallPreview[],
  trace: PlatformAgentTraceEvent[],
  hooks?: PlatformAgentRuntimeHooks,
  objectAccess?: PlatformObjectSetAccessRequest
): Promise<AgentPreModelRuntimeContext> {
  const schemaBindings = draft.executionMode === "evidence_first"
    ? bindings.filter((binding) => binding.phase !== "evidence")
    : bindings;
  const [schemaContext, memoryContext] = await Promise.all([
    runAgentObjectSchemaRuntimeContext(
      draft,
      request,
      objects,
      schemaBindings,
      hooks,
      objectAccess
    ),
    runAgentLongTurnMemoryRuntimeContext(
      draft,
      input,
      variables,
      tools,
      bindings,
      previousToolCalls,
      trace,
      hooks
    )
  ]);
  const evidenceContext = await runAgentEvidenceRuntimeContext(
    draft,
    input,
    variables,
    tools,
    bindings,
    previousToolCalls.concat(memoryContext.configuredLongTurnMemoryToolCalls),
    trace,
    hooks,
    request
  );
  return {
    objectSchemas: schemaContext.objectSchemas,
    configuredLongTurnMemoryToolCalls: memoryContext.configuredLongTurnMemoryToolCalls,
    configuredEvidenceToolCalls: evidenceContext.configuredEvidenceToolCalls
  };
}

export async function runAgentPreModelRuntimeDag(input: {
  plan: PlatformAgentJobPlan;
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables: Record<string, unknown> | undefined;
  request: PlatformAgentRunRequest;
  tools: PlatformToolService | undefined;
  objects: PlatformObjectService | undefined;
  bindings: PlatformAgentToolBinding[];
  previousToolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  hooks?: PlatformAgentRuntimeHooks;
  objectAccess?: PlatformObjectSetAccessRequest;
  maxParallelNodes?: number;
  now?: PlatformAgentPlanDagExecutionOptions["now"];
  onPlanUpdate?: PlatformAgentPlanDagExecutionOptions["onPlanUpdate"];
}): Promise<AgentPreModelRuntimeDagResult> {
  let objectSchemas: AgentObjectSchemaContext[] = [];
  let configuredLongTurnMemoryToolCalls: AgentToolCallPreview[] = [];
  let configuredEvidenceToolCalls: AgentToolCallPreview[] = [];
  const dag = await executePlatformAgentPlanDag(input.plan, {
    "agent-plan:schema": async () => {
      const context = await runAgentObjectSchemaRuntimeContext(
        input.draft,
        input.request,
        input.objects,
        input.draft.executionMode === "evidence_first"
          ? input.bindings.filter((binding) => binding.phase !== "evidence")
          : input.bindings,
        input.hooks,
        input.objectAccess
      );
      objectSchemas = context.objectSchemas;
      return {
        status: "completed",
        message: `Collected ${objectSchemas.length} ontology object schema context item(s).`
      };
    },
    "agent-plan:memory": async () => {
      const context = await runAgentLongTurnMemoryRuntimeContext(
        input.draft,
        input.userInput,
        input.variables,
        input.tools,
        input.bindings,
        input.previousToolCalls,
        input.trace,
        input.hooks
      );
      configuredLongTurnMemoryToolCalls = context.configuredLongTurnMemoryToolCalls;
      return {
        status: "completed",
        message: configuredLongTurnMemoryToolCalls.length
          ? `Retrieved ${configuredLongTurnMemoryToolCalls.length} configured long-turn memory result(s).`
          : "No configured long-turn memory retrieval was required."
      };
    }
  }, {
    maxParallelNodes: input.maxParallelNodes ?? 2,
    maxWaves: 1,
    stopOnFailure: true,
    ...(input.now ? { now: input.now } : {}),
    ...(input.onPlanUpdate ? { onPlanUpdate: input.onPlanUpdate } : {})
  });
  configuredEvidenceToolCalls = await runConfiguredEvidenceTools(
    input.draft,
    input.userInput,
    input.variables,
    input.tools,
    input.bindings,
    input.previousToolCalls.concat(configuredLongTurnMemoryToolCalls),
    input.trace,
    input.hooks,
    input.request
  );
  return {
    objectSchemas,
    configuredLongTurnMemoryToolCalls,
    configuredEvidenceToolCalls,
    dag
  };
}

export async function runAgentObjectSchemaRuntimeContext(
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentRunRequest,
  objects: PlatformObjectService | undefined,
  bindings: PlatformAgentToolBinding[],
  hooks?: PlatformAgentRuntimeHooks,
  objectAccess?: PlatformObjectSetAccessRequest
): Promise<AgentObjectSchemaRuntimeContext> {
  await runtimeCheckpoint(hooks);
  await runtimeProgress(hooks, {
    phase: "schema_context",
    status: "running",
    message: hooks?.resumeSchemaContext
      ? "Reusing ontology object schema context checkpoint."
      : "Collecting ontology object schema context."
  });
  const objectSchemas = hooks?.resumeSchemaContext
    ?? await collectAgentObjectSchemaContext(bindings, draft, objects, request, objectAccess);
  if (!hooks?.resumeSchemaContext) {
    await hooks?.schemaContext?.(objectSchemas);
  }
  await runtimeProgress(hooks, {
    phase: "schema_context",
    status: hooks?.resumeSchemaContext ? "skipped" : "completed",
    message: hooks?.resumeSchemaContext
      ? `Reused ${objectSchemas.length} ontology object schema context checkpoint item(s).`
      : `Collected ${objectSchemas.length} ontology object schema context item(s).`
  });
  return { objectSchemas };
}

export async function runAgentLongTurnMemoryRuntimeContext(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  tools: PlatformToolService | undefined,
  bindings: PlatformAgentToolBinding[],
  previousToolCalls: AgentToolCallPreview[],
  trace: PlatformAgentTraceEvent[],
  hooks?: PlatformAgentRuntimeHooks
): Promise<AgentLongTurnMemoryRuntimeContext> {
  return {
    configuredLongTurnMemoryToolCalls: await runConfiguredLongTurnMemoryTools(
      draft,
      input,
      variables,
      tools,
      bindings,
      previousToolCalls,
      trace,
      hooks
    )
  };
}

export async function runAgentEvidenceRuntimeContext(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  tools: PlatformToolService | undefined,
  bindings: PlatformAgentToolBinding[],
  previousToolCalls: AgentToolCallPreview[],
  trace: PlatformAgentTraceEvent[],
  hooks?: PlatformAgentRuntimeHooks,
  request?: Pick<PlatformAgentRunRequest, "actor" | "credentialActor">
): Promise<AgentEvidenceRuntimeContext> {
  return {
    configuredEvidenceToolCalls: await runConfiguredEvidenceTools(
      draft,
      input,
      variables,
      tools,
      bindings,
      previousToolCalls,
      trace,
      hooks,
      request
    )
  };
}

function objectSchemaFields(records: PlatformObjectRecord[]): AgentObjectSchemaField[] {
  const samples = new Map<string, unknown[]>();
  for (const record of records) {
    for (const [field, value] of Object.entries(record.properties)) {
      const values = samples.get(field) ?? [];
      if (value !== undefined && value !== null && value !== "" && values.length < 3) values.push(value);
      samples.set(field, values);
    }
  }
  return Array.from(samples.entries())
    .map(([name, values]) => ({
      name,
      type: inferredFieldType(values),
      ...(values.length ? { sample: values[0] } : {})
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function inferredFieldType(values: unknown[]): string {
  const value = values.find((item) => item !== undefined && item !== null);
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:$|[T\s])/.test(value)) return "date";
  if (Array.isArray(value)) return "array";
  if (value && typeof value === "object") return "object";
  return "string";
}
