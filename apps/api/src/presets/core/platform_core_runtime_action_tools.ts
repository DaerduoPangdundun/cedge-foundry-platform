import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import {
  actionAuthorizationUsesPrincipalConstraints,
  actionAuthorizationUsesSecurityConstraints,
  type ActionAuthorizationDefinition,
  type ActionTypeDefinition,
  type ActionTypeRegistryResponse
} from "#shared/actions";
import type { McpToolSurfaceRecord, McpToolSurfaceResponse } from "#shared/mcp";
import {
  PLATFORM_AGENT_APPLY_ACTION_TOOL,
  PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL,
  PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL,
  PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL,
  PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL
} from "./platform_core_runtime_seed.js";
import type { PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import { settlePlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";
import {
  booleanValue,
  firstStringValue,
  localizedTextValue,
  numberLimit,
  objectAccessFromAgentInput,
  objectTypeFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  queryFromAgentInput,
  recordArray,
  recordValue,
  stringArrayValue,
  stringValue,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

function actionProjectId(action: unknown): string | undefined {
  const record = recordValue(action);
  return stringValue(record.projectId) ?? stringValue(recordValue(record.projectBinding).projectId);
}

function actionAcceptsObjectType(action: unknown, objectTypeId: string): boolean {
  const record = recordValue(action);
  const ontology = recordValue(record.ontology);
  return stringArrayValue(record.objectTypes).includes(objectTypeId)
    || stringValue(ontology.primaryObjectType) === objectTypeId
    || stringArrayValue(ontology.affectedObjectTypes).includes(objectTypeId)
    || stringArrayValue(ontology.effectObjectTypes).includes(objectTypeId);
}

function actionToolSummary(action: unknown) {
  const record = recordValue(action);
  const binding = recordValue(record.projectBinding);
  return {
    id: stringValue(record.id) ?? "",
    title: record.title,
    description: record.description,
    ...(stringValue(record.projectId) ?? stringValue(binding.projectId) ? { projectId: stringValue(record.projectId) ?? stringValue(binding.projectId) } : {}),
    ...(stringValue(record.resourceId) ?? stringValue(binding.resourceId) ? { resourceId: stringValue(record.resourceId) ?? stringValue(binding.resourceId) } : {}),
    ...(stringValue(record.resourceType) ?? stringValue(binding.resourceType) ? { resourceType: stringValue(record.resourceType) ?? stringValue(binding.resourceType) } : {}),
    ...(Object.keys(binding).length ? { projectBinding: binding } : {}),
    operation: record.operation,
    objectTypes: stringArrayValue(record.objectTypes),
    parameters: recordArray(record.parameters).map((parameter) => ({
      id: stringValue(parameter.id),
      label: parameter.label,
      type: parameter.type,
      required: parameter.required
    })),
    requiredParameters: recordArray(record.parameters)
      .filter((parameter) => parameter.required === true)
      .map((parameter) => stringValue(parameter.id))
      .filter((id): id is string => Boolean(id)),
    effectKinds: Array.from(new Set(recordArray(record.effects).map((effect) => stringValue(effect.kind)).filter((kind): kind is string => Boolean(kind)))),
    executionMode: record.executionMode,
    executorSupported: Boolean(recordValue(record.executor).supported),
    approvalRequired: record.approvalRequired,
    roleProtected: actionAuthorizationUsesPrincipalConstraints({
      allowedRoles: stringArrayValue(recordValue(record.authorization).allowedRoles),
      allowedGroups: stringArrayValue(recordValue(record.authorization).allowedGroups),
      approvalRoles: stringArrayValue(recordValue(record.authorization).approvalRoles),
      approvalGroups: stringArrayValue(recordValue(record.authorization).approvalGroups),
      deniedRoles: stringArrayValue(recordValue(record.authorization).deniedRoles)
    } satisfies ActionAuthorizationDefinition),
    markingProtected: Boolean(
      recordValue(recordValue(record.authorization).accessConstraints).enabled === true
      || stringArrayValue(recordValue(record.authorization).requiredActorMarkings).length
      || stringArrayValue(recordValue(record.authorization).allowedObjectMarkings).length
      || stringArrayValue(recordValue(record.authorization).blockedObjectMarkings).length
    ),
    riskLevel: record.riskLevel
  };
}

function actionIdentityKey(action: ActionTypeDefinition): string {
  return [
    action.id,
    action.projectId ?? action.projectBinding?.projectId ?? "",
    action.resourceId ?? action.projectBinding?.resourceId ?? "",
    action.resourceType ?? action.projectBinding?.resourceType ?? ""
  ].join("\n");
}

function combineActionRegistries(registries: ActionTypeRegistryResponse[]): ActionTypeDefinition[] {
  const byKey = new Map<string, ActionTypeDefinition>();
  for (const registry of registries) {
    for (const action of registry.actionTypes) {
      byKey.set(actionIdentityKey(action), action);
    }
  }
  return Array.from(byKey.values()).sort((left, right) =>
    (left.projectId ?? left.projectBinding?.projectId ?? "").localeCompare(right.projectId ?? right.projectBinding?.projectId ?? "") ||
    left.id.localeCompare(right.id)
  );
}

function actionCatalogSummary(actionTypes: ActionTypeDefinition[]) {
  return {
    actionTypes: actionTypes.length,
    executorV0Supported: actionTypes.filter((action) => action.executionMode === "executor_v0" && action.executor?.supported).length,
    blocked: actionTypes.filter((action) => action.executionMode === "blocked").length,
    approvalRequired: actionTypes.filter((action) => action.approvalRequired).length,
    roleProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesPrincipalConstraints(action.authorization)
    ).length,
    markingProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesSecurityConstraints(action.authorization)
    ).length
  };
}

function mcpToolIdentityKey(tool: McpToolSurfaceRecord): string {
  return [
    tool.id,
    tool.projectBinding?.projectId ?? "",
    tool.projectBinding?.resourceId ?? "",
    tool.projectBinding?.resourceType ?? ""
  ].join("\n");
}

function combineMcpToolSurfaces(surfaces: McpToolSurfaceResponse[]): McpToolSurfaceRecord[] {
  const byKey = new Map<string, McpToolSurfaceRecord>();
  for (const surface of surfaces) {
    for (const tool of surface.tools) {
      byKey.set(mcpToolIdentityKey(tool), tool);
    }
  }
  return Array.from(byKey.values()).sort((left, right) =>
    left.kind.localeCompare(right.kind) ||
    left.name.localeCompare(right.name) ||
    left.id.localeCompare(right.id)
  );
}

function mcpToolCatalogSummary(tools: McpToolSurfaceRecord[]) {
  const countKind = (kind: McpToolSurfaceRecord["kind"]) => tools.filter((tool) => tool.kind === kind).length;
  return {
    total: tools.length,
    ontologyObjectQueries: countKind("ontology_object_query"),
    ontologyActions: countKind("ontology_action"),
    logicFunctions: countKind("logic_function"),
    agentFunctions: countKind("agent_function"),
    runtimeTools: countKind("runtime_tool"),
    readOnly: tools.filter((tool) => tool.governance.permission === "read").length,
    writeCapable: tools.filter((tool) => tool.governance.permission === "write").length
  };
}

function mcpToolSummary(tool: McpToolSurfaceRecord) {
  return {
    id: tool.id,
    name: tool.name,
    title: localizedTextValue(tool.title) ?? tool.name,
    description: localizedTextValue(tool.description),
    kind: tool.kind,
    sourceKind: tool.source.kind,
    sourceId: tool.source.id,
    ...(tool.source.toolboxId ? { toolboxId: tool.source.toolboxId } : {}),
    ...(tool.source.actionTypeId ? { actionTypeId: tool.source.actionTypeId } : {}),
    ...(tool.source.functionId ? { functionId: tool.source.functionId } : {}),
    ...(tool.source.objectTypeId ? { objectTypeId: tool.source.objectTypeId } : {}),
    ...(tool.projectBinding?.projectId ? { projectId: tool.projectBinding.projectId } : {}),
    ...(tool.projectBinding?.resourceId ? { resourceId: tool.projectBinding.resourceId } : {}),
    ...(tool.projectBinding?.resourceType ? { resourceType: tool.projectBinding.resourceType } : {}),
    permission: tool.governance.permission,
    executionMode: tool.governance.executionMode,
    approvalRequired: tool.governance.approvalRequired,
    destructive: tool.governance.destructive,
    inputCount: tool.schema.inputs.length,
    outputCount: tool.schema.outputs.length,
    objectTypeIds: tool.ontology?.objectTypeIds.slice(0, 12) ?? [],
    endpoints: tool.endpoints.slice(0, 4).map((endpoint) => ({
      method: endpoint.method,
      path: endpoint.path
    })),
    tags: tool.tags.slice(0, 8)
  };
}

export function createApplyActionToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies
): PlatformToolRun {
  const record = recordValue(input);
  const actions = dependencies.actions?.();
  const actionTypeId = stringValue(record.actionTypeId);
  const agentProjectId = projectIdFromAgentInput(input);
  const agentResourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const agentResourceType = firstStringValue(record.resourceType, recordValue(record.projectBinding).resourceType);
  const registry = agentProjectId
    ? actions?.registryForScope({
        projectId: agentProjectId,
        ...(agentResourceId ? { resourceId: agentResourceId } : {}),
        ...(agentResourceType ? { resourceType: agentResourceType } : {})
      }, objectAccessFromAgentInput(input, agentProjectId, agentResourceId, agentResourceType))
    : actions?.registry(objectAccessFromAgentInput(input, undefined, undefined, undefined));
  const visibleActions = registry?.actionTypes
    .filter((action) => {
      const projectId = actionProjectId(action);
      return !agentProjectId || !projectId || projectId === agentProjectId;
    }) ?? [];
  const availableActionTypes = visibleActions.map(actionToolSummary);
  const selectedAction = actionTypeId
    ? visibleActions.find((action) => action.id === actionTypeId) ?? null
    : visibleActions[0] ?? null;
  const selected = selectedAction ? actionToolSummary(selectedAction) : null;
  const selectedObjectTypeId = stringValue(record.objectTypeId) ?? selected?.objectTypes[0];
  const objectTypeMismatch = Boolean(
    selectedAction &&
    selectedObjectTypeId &&
    !actionAcceptsObjectType(selectedAction, selectedObjectTypeId)
  );
  const ok = Boolean(selected && !objectTypeMismatch);
  const error = objectTypeMismatch && selected
    ? `Action type ${selected.id} does not accept ontology object type ${selectedObjectTypeId}.`
    : undefined;
  return {
    tool: PLATFORM_AGENT_APPLY_ACTION_TOOL,
    call: toolCall(
      PLATFORM_AGENT_APPLY_ACTION_TOOL,
      input,
      error
        ? error
        : selected
        ? `Prepared governed action proposal for ${selected.id}.`
        : actionTypeId
          ? `Configured action type ${actionTypeId} is not installed; direct write execution was not attempted.`
          : "No action type is installed; direct write execution was not attempted."
    ),
    result: {
      ok,
      mode: "proposal_only",
      selectedActionType: selected,
      availableActionTypes,
      ...(error ? { error } : {}),
      target: {
        objectTypeId: selectedObjectTypeId,
        objectId: stringValue(record.objectId)
      },
      parameters: record.parameters ?? {},
      proposal: ok && selected ? {
        actionTypeId: selected.id,
        operation: selected.operation,
        objectTypeId: selectedObjectTypeId,
        objectId: stringValue(record.objectId),
        parameters: record.parameters ?? {}
      } : null,
      approvalRequired: true,
      note: "Agent Studio records the write intent only. A governed approval/execution workflow must perform the write."
    }
  };
}

export function createListActionTypesToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies
): PlatformToolRun {
  const record = recordValue(input);
  const actions = dependencies.actions?.();
  const limit = numberLimit(record.limit, 8, 50);
  const projectLimit = numberLimit(record.projectLimit, 8, 20);
  const scope = stringValue(record.scope);
  const accountScope = scope === "account" || scope === "all" || scope === "cross_project";
  const projectIds = accountScope
    ? projectIdsFromAgentInput(input).slice(0, projectLimit)
    : [projectIdFromAgentInput(input)].filter((projectId): projectId is string => Boolean(projectId));
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = firstStringValue(record.resourceType, recordValue(record.projectBinding).resourceType);
  const objectTypeId = objectTypeFromAgentInput(input);
  const operation = stringValue(record.operation);

  if (!actions) {
    return {
      tool: PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL, input, "Action Type registry is unavailable."),
      result: {
        ok: false,
        kind: "action_type_catalog",
        error: "core.actions unavailable",
        actionTypes: []
      }
    };
  }

  const registryReads = projectIds.length
    ? projectIds.map((projectId) => actions.registryForScope({
        projectId,
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {})
      }, objectAccessFromAgentInput(input, projectId, !accountScope ? resourceId : undefined, !accountScope ? resourceType : undefined)))
    : [actions.registry(objectAccessFromAgentInput(input, undefined, undefined, undefined))];
  const filteredActions = combineActionRegistries(registryReads)
    .filter((action) => !objectTypeId || actionAcceptsObjectType(action, objectTypeId))
    .filter((action) => !operation || action.operation === operation);
  const summary = actionCatalogSummary(filteredActions);
  const actionTypes = filteredActions.slice(0, limit).map(actionToolSummary);
  return {
    tool: PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL,
    call: toolCall(
      PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL,
      input,
      `Listed ${actionTypes.length} governed action type(s).`
    ),
    result: {
      ok: true,
      kind: "action_type_catalog",
      scope: projectIds.length ? "visible_projects" : "global",
      ...(projectIds.length ? { projectIds } : {}),
      filters: {
        ...(objectTypeId ? { objectTypeId } : {}),
        ...(operation ? { operation } : {}),
        ...(resourceId && !accountScope ? { resourceId } : {}),
        ...(resourceType && !accountScope ? { resourceType } : {})
      },
      summary,
      actionCount: filteredActions.length,
      actionTypes,
      governance: registryReads[0]?.governance,
      gaps: Array.from(new Set(registryReads.flatMap((registry) => registry.gaps))).slice(0, 8),
      nextActions: Array.from(new Set(registryReads.flatMap((registry) => registry.nextActions))).slice(0, 8)
    }
  };
}

export async function createListMcpToolsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies
): Promise<PlatformToolRun> {
  const record = recordValue(input);
  const mcp = dependencies.mcp?.();
  const limit = numberLimit(record.limit, 12, 80);
  const projectLimit = numberLimit(record.projectLimit, 8, 20);
  const scope = stringValue(record.scope);
  const accountScope = scope === "account" || scope === "all" || scope === "cross_project";
  const projectIds = accountScope
    ? projectIdsFromAgentInput(input).slice(0, projectLimit)
    : [projectIdFromAgentInput(input)].filter((projectId): projectId is string => Boolean(projectId));
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = firstStringValue(record.resourceType, recordValue(record.projectBinding).resourceType);
  const includeRuntimeTools = booleanValue(record.includeRuntimeTools, false);
  const kind = stringValue(record.kind);
  const permission = stringValue(record.permission);

  if (!mcp) {
    return {
      tool: PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL, input, "MCP tool-surface service is unavailable."),
      result: {
        ok: false,
        kind: "mcp_tool_catalog",
        error: "core.mcp unavailable",
        tools: []
      }
    };
  }

  const surfaceScopes: Array<Parameters<typeof mcp.toolSurface>[0]> = projectIds.length
    ? projectIds.map((projectId) => ({
        scope: "project" as const,
        projectId,
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {}),
        includeRuntimeTools
      }))
    : [{
        scope: "global" as const,
        includeRuntimeTools
      }];
  const surfaceResults = await settlePlatformCoreCatalogFanout(
    surfaceScopes,
    (surfaceScope) => mcp.toolSurface(surfaceScope)
  );
  const surfaces: McpToolSurfaceResponse[] = [];
  const errors: string[] = [];
  for (const result of surfaceResults) {
    if (result.status === "fulfilled") {
      surfaces.push(result.value);
    } else {
      errors.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
    }
  }
  const filteredTools = combineMcpToolSurfaces(surfaces)
    .filter((tool) => !kind || ["all", "any", "*"].includes(kind.toLowerCase()) || tool.kind === kind)
    .filter((tool) => !permission || ["all", "any", "*"].includes(permission.toLowerCase()) || tool.governance.permission === permission);
  const tools = filteredTools.slice(0, limit).map(mcpToolSummary);
  return {
    tool: PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL,
    call: toolCall(
      PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL,
      input,
      `Listed ${tools.length} MCP tool surface(s).`
    ),
    result: {
      ok: errors.length === 0,
      kind: "mcp_tool_catalog",
      scope: projectIds.length ? "visible_projects" : "global",
      ...(projectIds.length ? { projectIds } : {}),
      includeRuntimeTools,
      filters: {
        ...(kind ? { kind } : {}),
        ...(permission ? { permission } : {}),
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {})
      },
      summary: mcpToolCatalogSummary(filteredTools),
      toolCount: filteredTools.length,
      tools,
      gaps: Array.from(new Set(surfaces.flatMap((surface) => surface.gaps))).slice(0, 8),
      nextActions: Array.from(new Set(surfaces.flatMap((surface) => surface.nextActions))).slice(0, 8),
      ...(errors.length ? { errors } : {})
    }
  };
}

export function createUpdateApplicationVariableToolRun(input: unknown): PlatformToolRun {
  const record = recordValue(input);
  const applicationVariables = recordArray(record.applicationVariables).map((variable) => ({
    variableId: stringValue(variable.variableId),
    name: stringValue(variable.name),
    kind: stringValue(variable.kind),
    accessMode: stringValue(variable.accessMode),
    objectTypeId: stringValue(variable.objectTypeId),
    savedObjectSetId: stringValue(variable.savedObjectSetId),
    defaultValue: variable.defaultValue
  }));
  const variableId = stringValue(record.variableId);
  const name = stringValue(record.name);
  const selectedVariable = applicationVariables.find((variable) =>
    (variableId && variable.variableId === variableId) ||
    (name && variable.name === name)
  ) ?? null;
  const writableVariable = selectedVariable?.accessMode === "READ_WRITE"
    ? selectedVariable
    : null;
  const patchVariableId = writableVariable?.variableId;
  const patchName = writableVariable?.name;
  return {
    tool: PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL,
    call: toolCall(
      PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL,
      input,
      patchVariableId || patchName
        ? `Prepared application variable update for ${patchVariableId ?? patchName}.`
        : "Prepared application variable update proposal."
    ),
    result: {
      ok: Boolean(writableVariable),
      mode: "host_application_patch",
      ...(writableVariable ? {
        patch: {
          variableId: patchVariableId,
          name: patchName,
          value: record.value ?? record.defaultValue ?? writableVariable.defaultValue ?? null
        }
      } : {}),
      selectedVariable,
      availableVariables: applicationVariables,
      note: writableVariable
        ? "The hosting application owns state mutation; this tool returns the proposed patch."
        : "Application variables are fail-closed. Select a configured READ_WRITE variable before requesting an update."
    }
  };
}

export function createRequestClarificationToolRun(input: unknown): PlatformToolRun {
  const record = recordValue(input);
  const query = queryFromAgentInput(input);
  const reason = stringValue(record.reason) ?? "The request needs a missing constraint, target object, or action parameter.";
  return {
    tool: PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL,
    call: toolCall(PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL, input, "Clarification requested before continuing."),
    result: {
      ok: true,
      clarificationRequired: true,
      query,
      reason,
      question: stringValue(record.question) ?? "Can you provide the missing target, constraint, or expected output?"
    }
  };
}
