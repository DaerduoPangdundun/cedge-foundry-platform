import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import type { LogicFunctionDefinition } from "#shared/logic";
import type {
  PlatformAssetEdgeKind,
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphQueryScope,
  PlatformAssetGraphResponse,
  PlatformAssetGraphSource,
  PlatformAssetGraphVisibilityMode,
  PlatformAssetKind
} from "#shared/asset-graph";
import type { PipelineGraphEdge, PipelineGraphNode, PipelineGraphResponse, PipelineWorkspaceResponse } from "#shared/pipeline";
import type { PlatformModelAsset, PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { verifiedAgentObjectAccess } from "../../platform/agents/access/platform_agent_object_access.js";
import { principalHasAnyRoleOrPermission } from "../../platform/identity/access/platform_principal.js";
import {
  PLATFORM_AGENT_CALL_FUNCTION_TOOL,
  PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
  PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
  PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
  PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
  PLATFORM_AGENT_LIST_PIPELINES_TOOL,
  PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL
} from "./platform_core_runtime_seed.js";
import type {
  PlatformCoreAssetGraphOperations,
  PlatformCoreDataConnectionOperations,
  PlatformCoreToolRunOptions,
  PlatformCoreToolServiceDependencies,
  PlatformCoreWorkflowLineageOperations
} from "./platform_core_runtime_tool_types.js";
import {
  mapPlatformCoreCatalogFanout,
  settlePlatformCoreCatalogFanout
} from "./platform_core_runtime_concurrency.js";
import {
  booleanValue,
  firstStringValue,
  localizedTextValue,
  numberLimit,
  objectAccessFromAgentInput,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  queryFromAgentInput,
  recordArray,
  recordValue,
  resourceTypeFromAgentInput,
  statusFilterValue,
  stringArrayValue,
  stringValue,
  tenantScopeFromAgentInput,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

const PLATFORM_ASSET_GRAPH_SOURCE_IDS = new Set<string>([
  "platform.asset-graph",
  "runtime.capabilities",
  "runtime.business-capabilities",
  "runtime.navigation",
  "runtime.scenarios",
  "ontology.registry",
  "actions.registry",
  "tools.registry",
  "data-connection.registry",
  "applications.registry",
  "objects.providers",
  "objects.saved-object-sets"
]);

function logicResourceIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  const toolConfig = recordValue(record.toolConfig);
  return stringValue(record.logicResourceId)
    ?? stringValue(record.functionResourceId)
    ?? stringValue(toolConfig.logicResourceId)
    ?? stringValue(toolConfig.functionResourceId);
}

function logicFunctionVisibleForAgent(definition: unknown, projectId?: string, resourceId?: string): boolean {
  const binding = recordValue(recordValue(definition).projectBinding);
  const functionProjectId = stringValue(binding.projectId);
  const functionResourceId = stringValue(binding.resourceId);
  if (projectId && functionProjectId && functionProjectId !== projectId) return false;
  if (resourceId && functionResourceId && functionResourceId !== resourceId) return false;
  return true;
}

function logicFunctionVisibleForProjectIds(definition: LogicFunctionDefinition, projectIds: string[]): boolean {
  const functionProjectId = definition.projectBinding?.projectId;
  return !projectIds.length || !functionProjectId || projectIds.includes(functionProjectId);
}

function logicParameterSummary(parameter: LogicFunctionDefinition["inputs"][number]) {
  return {
    id: parameter.id,
    label: localizedTextValue(parameter.label) ?? parameter.id,
    type: parameter.type,
    required: parameter.required,
    ...(parameter.objectTypeId ? { objectTypeId: parameter.objectTypeId } : {})
  };
}

function logicFunctionSummary(definition: LogicFunctionDefinition) {
  return {
    functionId: definition.id,
    title: localizedTextValue(definition.title) ?? definition.id,
    description: localizedTextValue(definition.description),
    status: definition.status,
    version: definition.version,
    projectBinding: definition.projectBinding,
    inputCount: definition.inputs.length,
    outputCount: definition.outputs.length,
    inputs: definition.inputs.slice(0, 12).map(logicParameterSummary),
    outputs: definition.outputs.slice(0, 12).map(logicParameterSummary),
    objectTypeIds: definition.publication?.objectTypeIds ?? definition.ontologyBinding.objectTypeIds ?? [],
    publicationSurfaces: definition.publication?.surfaces ?? [],
    execution: definition.execution,
    toolBindings: definition.toolBindings.map((binding) => binding.toolName).slice(0, 12),
    actionBindings: definition.actionBindings.map((binding) => binding.actionTypeId).slice(0, 12),
    evalSuiteIds: definition.evalSuiteIds.slice(0, 12),
    tags: definition.tags.slice(0, 12),
    updatedAt: definition.updatedAt
  };
}

function valueForKey(record: Record<string, unknown>, key: string): unknown {
  if (Object.prototype.hasOwnProperty.call(record, key)) return record[key];
  const normalizedKey = normalizeLogicInputKey(key);
  const matchingKey = Object.keys(record).find((candidate) => normalizeLogicInputKey(candidate) === normalizedKey);
  return matchingKey ? record[matchingKey] : undefined;
}

function normalizeLogicInputKey(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/gi, "");
}

function valueForLogicParameter(
  record: Record<string, unknown>,
  parameter: LogicFunctionDefinition["inputs"][number]
): unknown {
  const label = localizedTextValue(parameter.label);
  const candidateKeys = [parameter.id, label].filter((value): value is string => Boolean(value));
  for (const key of candidateKeys) {
    const value = valueForKey(record, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

function applicationVariableValueForLogicInput(
  value: unknown,
  parameter: LogicFunctionDefinition["inputs"][number]
): unknown {
  if (!Array.isArray(value)) return undefined;
  const parameterKeys = [parameter.id, localizedTextValue(parameter.label)]
    .filter((candidate): candidate is string => Boolean(candidate))
    .map(normalizeLogicInputKey);
  for (const item of value) {
    const variable = recordValue(item);
    const variableKeys = [
      stringValue(variable.id),
      stringValue(variable.variableId),
      stringValue(variable.name),
      stringValue(variable.label)
    ].map((candidate) => candidate ? normalizeLogicInputKey(candidate) : undefined);
    if (!variableKeys.some((candidate) => candidate && parameterKeys.includes(candidate))) continue;
    if (Object.prototype.hasOwnProperty.call(variable, "value")) return variable.value;
    if (Object.prototype.hasOwnProperty.call(variable, "currentValue")) return variable.currentValue;
    if (Object.prototype.hasOwnProperty.call(variable, "defaultValue")) return variable.defaultValue;
  }
  return undefined;
}

function logicEvidenceMatchKey(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "");
}

function bindingPatternValues(value: unknown): string[] {
  const direct = stringValue(value);
  if (direct) return [direct];
  if (Array.isArray(value)) return value.flatMap(bindingPatternValues);
  const record = recordValue(value);
  return [
    stringValue(record.fileName),
    stringValue(record.fileId),
    stringValue(record.resourceFileName),
    stringValue(record.name),
    stringValue(record.id),
    localizedTextValue(record.label)
  ].filter((candidate): candidate is string => Boolean(candidate));
}

function logicInputBindingPatterns(
  record: Record<string, unknown>,
  parameter: LogicFunctionDefinition["inputs"][number]
): string[] {
  const parameterKeys = [parameter.id, localizedTextValue(parameter.label)]
    .filter((candidate): candidate is string => Boolean(candidate));
  const toolConfig = recordValue(record.toolConfig);
  const bindingRecords = [
    recordValue(record.inputBindings),
    recordValue(record.logicInputBindings),
    recordValue(toolConfig.inputBindings),
    recordValue(toolConfig.logicInputBindings)
  ].filter((candidate) => Object.keys(candidate).length > 0);
  const patterns: string[] = [];
  for (const bindings of bindingRecords) {
    for (const key of parameterKeys) {
      const value = valueForKey(bindings, key);
      if (value !== undefined) patterns.push(...bindingPatternValues(value));
    }
  }
  patterns.push(...parameterKeys);
  return Array.from(new Set(patterns.map((pattern) => pattern.trim()).filter(Boolean)));
}

function previousReadFileCallMatchesInput(
  call: Record<string, unknown>,
  parameter: LogicFunctionDefinition["inputs"][number],
  patterns: string[]
): boolean {
  if (stringValue(call.name) !== "agent.read_resource_file") return false;
  if (call.ok === false) return false;
  const preview = recordValue(call.resultPreview);
  const file = recordValue(preview.file);
  const identifiers = [
    stringValue(file.fileName),
    stringValue(file.name),
    stringValue(file.fileId),
    stringValue(file.id),
    stringValue(preview.fileName),
    stringValue(preview.fileId),
    stringValue(call.resultSummary)
  ].filter((candidate): candidate is string => Boolean(candidate));
  const normalizedIdentifiers = identifiers
    .map(logicEvidenceMatchKey)
    .filter(Boolean);
  const normalizedPatterns = patterns
    .map(logicEvidenceMatchKey)
    .filter((pattern) => pattern.length > 2);
  if (!normalizedIdentifiers.length || !normalizedPatterns.length) return false;
  return normalizedPatterns.some((pattern) =>
    normalizedIdentifiers.some((identifier) => identifier === pattern || identifier.includes(pattern) || pattern.includes(identifier))
  );
}

function boundedLogicEvidence(value: string, maxChars = 24_000): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n[truncated]`;
}

function previousReadFileEvidenceValue(
  record: Record<string, unknown>,
  parameter: LogicFunctionDefinition["inputs"][number]
): unknown {
  const patterns = logicInputBindingPatterns(record, parameter);
  for (const call of recordArray(record.previousToolCalls)) {
    if (!previousReadFileCallMatchesInput(call, parameter, patterns)) continue;
    const preview = recordValue(call.resultPreview);
    const file = recordValue(preview.file);
    const extraction = recordValue(preview.extraction);
    const fileName = stringValue(file.fileName) ?? stringValue(preview.fileName);
    const mimeType = stringValue(file.mimeType);
    const extractionFormat = stringValue(extraction.format);
    const resultSummary = stringValue(call.resultSummary);
    const textPreview = stringValue(preview.textPreview)
      ?? stringValue(preview.contentPreview)
      ?? stringValue(preview.text);
    const parts = [
      fileName ? `fileName: ${fileName}` : undefined,
      mimeType ? `mimeType: ${mimeType}` : undefined,
      extractionFormat ? `extractionFormat: ${extractionFormat}` : undefined,
      resultSummary ? `summary: ${resultSummary}` : undefined,
      textPreview ? `textPreview:\n${textPreview}` : undefined
    ].filter((part): part is string => Boolean(part));
    if (parts.length) return boundedLogicEvidence(parts.join("\n"));
  }
  return undefined;
}

function logicFunctionPreviewInput(
  definition: LogicFunctionDefinition,
  record: Record<string, unknown>,
  query: string
): Record<string, unknown> {
  const variables = recordValue(record.variables);
  const inputBindings = recordValue(record.inputBindings);
  const logicInputBindings = recordValue(record.logicInputBindings);
  const input: Record<string, unknown> = {
    query,
    agentId: record.agentId,
    agentName: record.agentName,
    variables,
    applicationVariables: record.applicationVariables ?? []
  };
  for (const parameter of definition.inputs) {
    const value = valueForLogicParameter(inputBindings, parameter)
      ?? valueForLogicParameter(logicInputBindings, parameter)
      ?? valueForLogicParameter(record, parameter)
      ?? valueForLogicParameter(variables, parameter)
      ?? applicationVariableValueForLogicInput(record.applicationVariables, parameter)
      ?? previousReadFileEvidenceValue(record, parameter);
    if (value !== undefined) input[parameter.id] = normalizeExplicitLogicInput(value, parameter.type);
  }
  return input;
}

function normalizeExplicitLogicInput(value: unknown, type: string): unknown {
  if (type !== "string" || typeof value === "string") return value;
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function dataConnectionScopeFromAgentInput(input: unknown, projectId?: string, includeResource = true) {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  return {
    ...projectAccessFromAgentInput(input),
    ...(projectId ?? projectIdFromAgentInput(input) ? { projectId: projectId ?? projectIdFromAgentInput(input) } : {}),
    ...(includeResource && firstStringValue(record.resourceId, binding.resourceId) ? { resourceId: firstStringValue(record.resourceId, binding.resourceId) } : {}),
    ...(includeResource && resourceTypeFromAgentInput(input) ? { resourceType: resourceTypeFromAgentInput(input) } : {})
  };
}

function uniqueById<T>(items: T[], id: (item: T) => string | undefined): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const key = id(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function dataConnectionRegistrySummary(
  registries: Array<Awaited<ReturnType<PlatformCoreDataConnectionOperations["registry"]>>>,
  projectIds: string[],
  maxItems: number
) {
  const sources = uniqueById(registries.flatMap((registry) => registry.sources ?? []), (source) => source.id);
  const sourceInstances = uniqueById(registries.flatMap((registry) => registry.sourceInstances ?? []), (source) => source.instanceId);
  const syncs = uniqueById(registries.flatMap((registry) => registry.syncs ?? []), (sync) => sync.id);
  const agents = uniqueById(registries.flatMap((registry) => registry.agents ?? []), (agent) => agent.id);
  const webhooks = uniqueById(registries.flatMap((registry) => registry.webhooks ?? []), (webhook) => webhook.id);
  const sourceTypes = uniqueById(registries.flatMap((registry) => registry.sourceTypes ?? []), (sourceType) => sourceType.id);
  const gapSet = new Set(registries.flatMap((registry) => registry.gaps ?? []));
  const nextActionSet = new Set(registries.flatMap((registry) => registry.nextActions ?? []));
  return {
    ok: registries.every((registry) => registry.ok !== false),
    kind: "data_connection_catalog",
    generatedAt: registries[0]?.generatedAt ?? new Date().toISOString(),
    version: registries.map((registry) => registry.version).filter(Boolean).join(", ") || "unknown",
    registryCount: registries.length,
    projectIds,
    summary: {
      sources: sources.length,
      sourceInstances: sourceInstances.length,
      sourceTypes: sourceTypes.length,
      syncs: syncs.length,
      agents: agents.length,
      webhooks: webhooks.length,
      ready: registries.reduce((total, registry) => total + registry.summary.ready, 0),
      partial: registries.reduce((total, registry) => total + registry.summary.partial, 0),
      blocked: registries.reduce((total, registry) => total + registry.summary.blocked, 0),
      planned: registries.reduce((total, registry) => total + registry.summary.planned, 0)
    },
    configuration: {
      configured: registries.some((registry) => registry.configuration.configured),
      modes: Array.from(new Set(registries.map((registry) => registry.configuration.mode))),
      validationOk: registries.every((registry) => registry.configuration.validation.ok),
      errors: registries.flatMap((registry) => registry.configuration.validation.errors).slice(0, maxItems),
      warnings: registries.flatMap((registry) => registry.configuration.validation.warnings).slice(0, maxItems)
    },
    governance: {
      credentialStorage: Array.from(new Set(registries.map((registry) => registry.governance.credentialStorage))).join("; "),
      writebackPolicy: Array.from(new Set(registries.map((registry) => registry.governance.writebackPolicy))).join("; "),
      audit: Array.from(new Set(registries.flatMap((registry) => registry.governance.audit))).slice(0, maxItems)
    },
    sources: sources.slice(0, maxItems).map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.kind,
      status: source.status,
      runtime: source.runtime,
      system: source.system,
      owner: source.owner,
      authMode: source.authMode,
      ontologyDataSources: source.ontologyDataSources.slice(0, 8),
      capabilities: source.capabilities.slice(0, 8),
      syncIds: source.syncIds.slice(0, 8),
      agentIds: source.agentIds.slice(0, 8),
      webhookIds: source.webhookIds.slice(0, 8),
      health: source.health
    })),
    sourceInstances: sourceInstances.slice(0, maxItems).map((source) => ({
      instanceId: source.instanceId,
      sourceId: source.sourceId,
      sourceName: source.sourceName,
      kind: source.kind,
      status: source.status,
      runtime: source.runtime,
      system: source.system,
      owner: source.owner,
      authMode: source.authMode,
      ontologyDataSources: source.ontologyDataSources.slice(0, 8),
      syncIds: source.syncIds.slice(0, 8),
      agentIds: source.agentIds.slice(0, 8),
      webhookIds: source.webhookIds.slice(0, 8),
      credentialBoundary: {
        mode: source.credentialBoundary.mode,
        configured: source.credentialBoundary.configured,
        ...(source.credentialBoundary.status ? { status: source.credentialBoundary.status } : {}),
        ...(source.credentialBoundary.reference ? { reference: source.credentialBoundary.reference } : {}),
        ...(source.credentialBoundary.nextRotationAt ? { nextRotationAt: source.credentialBoundary.nextRotationAt } : {})
      },
      projectBindings: (source.projectBindings ?? []).slice(0, 5),
      health: source.health,
      updatedAt: source.updatedAt
    })),
    syncs: syncs.slice(0, maxItems).map((sync) => ({
      id: sync.id,
      sourceId: sync.sourceId,
      name: sync.name,
      mode: sync.mode,
      status: sync.status,
      target: sync.target,
      schedule: sync.schedule,
      rows: sync.rows,
      tools: sync.tools.slice(0, 8),
      blockers: sync.blockers.slice(0, 8),
      objectRefs: sync.objectRefs?.slice(0, 8)
    })),
    agents: agents.slice(0, maxItems).map((agent) => ({
      id: agent.id,
      sourceId: agent.sourceId,
      name: agent.name,
      runtime: agent.runtime,
      status: agent.status,
      host: agent.host,
      capabilities: agent.capabilities.slice(0, 8),
      diagnostics: agent.diagnostics.slice(0, 8)
    })),
    webhooks: webhooks.slice(0, maxItems).map((webhook) => ({
      id: webhook.id,
      sourceId: webhook.sourceId,
      name: webhook.name,
      direction: webhook.direction,
      status: webhook.status,
      endpointPolicy: webhook.endpointPolicy,
      actionTypes: webhook.actionTypes.slice(0, 8),
      guardrails: webhook.guardrails.slice(0, 8),
      execution: webhook.execution
        ? {
            dispatchMode: webhook.execution.dispatchMode,
            method: webhook.execution.method,
            timeoutMs: webhook.execution.timeoutMs,
            authMode: webhook.execution.auth?.mode
          }
        : undefined
    })),
    sourceTypes: sourceTypes.slice(0, maxItems).map((sourceType) => ({
      id: sourceType.id,
      name: sourceType.name,
      family: sourceType.family,
      status: sourceType.status,
      recommended: sourceType.recommended,
      capabilities: sourceType.capabilities.slice(0, 8),
      workerSupport: sourceType.workerSupport.slice(0, 8)
    })),
    gaps: [...gapSet].slice(0, maxItems),
    nextActions: [...nextActionSet].slice(0, maxItems)
  };
}

function workflowLineageScopeFromAgentInput(input: unknown) {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  return {
    ...tenantScopeFromAgentInput(input),
    ...(projectIdFromAgentInput(input) ? { projectId: projectIdFromAgentInput(input) } : {}),
    ...(firstStringValue(record.resourceId, binding.resourceId) ? { resourceId: firstStringValue(record.resourceId, binding.resourceId) } : {}),
    ...(resourceTypeFromAgentInput(input) ? { resourceType: resourceTypeFromAgentInput(input) } : {})
  };
}

function workflowLineageToolSummary(
  lineage: Awaited<ReturnType<PlatformCoreWorkflowLineageOperations["lineage"]>>,
  maxItems: number
) {
  return {
    ok: true,
    kind: "workflow_lineage_catalog",
    generatedAt: lineage.generatedAt,
    runtimeId: lineage.runtimeId,
    workflowName: lineage.workflowName,
    workspaceLabel: lineage.workspaceLabel,
    workspaceDescription: lineage.workspaceDescription,
    branchName: lineage.branchName,
    nodeCount: lineage.nodes.length,
    edgeCount: lineage.edges.length,
    branchResourceCount: lineage.branchResources.length,
    relationshipCount: lineage.relationships.relationships.length,
    removedEdgeCount: lineage.relationships.removedEdgeIds.length,
    stats: lineage.stats,
    providers: lineage.provenance.providers.slice(0, maxItems),
    diagnostics: lineage.provenance.diagnostics.slice(0, maxItems),
    nodes: lineage.nodes.slice(0, maxItems).map((node) => ({
      id: node.id,
      kind: node.kind,
      label: node.label,
      subtitle: node.subtitle,
      status: node.status,
      branchState: node.branchState,
      ...(node.resourceId ? { resourceId: node.resourceId } : {}),
      confidence: node.provenance.confidence,
      sourceContract: node.provenance.sourceContract
    })),
    edges: lineage.edges.slice(0, maxItems).map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      relationType: edge.relationType,
      ...(edge.label ? { label: edge.label } : {}),
      ...(edge.branchState ? { branchState: edge.branchState } : {}),
      confidence: edge.provenance.confidence,
      sourceContract: edge.provenance.sourceContract
    })),
    branchResources: lineage.branchResources.slice(0, maxItems).map((resource) => ({
      id: resource.id,
      ...(resource.nodeId ? { nodeId: resource.nodeId } : {}),
      name: resource.name,
      kind: resource.kind,
      status: resource.status,
      change: resource.change,
      owner: resource.owner,
      updatedAt: resource.updatedAt,
      summary: resource.summary
    })),
    relationships: lineage.relationships.relationships.slice(0, maxItems).map((relationship) => ({
      id: relationship.id,
      from: relationship.from,
      to: relationship.to,
      relationType: relationship.relationType,
      ...(relationship.label ? { label: relationship.label } : {}),
      ...(relationship.branchState ? { branchState: relationship.branchState } : {}),
      updatedAt: relationship.updatedAt,
      ...(relationship.updatedBy ? { updatedBy: relationship.updatedBy } : {})
    })),
    history: lineage.history.slice(0, maxItems).map((item) => ({
      id: item.id,
      title: item.title,
      detail: item.detail,
      status: item.status,
      createdAt: item.createdAt
    }))
  };
}

function assetGraphScopeValue(value: unknown): PlatformAssetGraphQueryScope | undefined {
  const scope = stringValue(value);
  return scope === "live" || scope === "latest_persisted" ? scope : undefined;
}

function assetGraphVisibilityModeValue(value: unknown): PlatformAssetGraphVisibilityMode | undefined {
  const mode = stringValue(value);
  return mode === "full" || mode === "internal" || mode === "public" ? mode : undefined;
}

function singleOrArrayStrings(record: Record<string, unknown>, singular: string, plural: string): string[] {
  return Array.from(new Set([
    ...stringArrayValue(record[plural]),
    ...stringArrayValue(record[singular]),
    stringValue(record[singular])
  ].filter((value): value is string => Boolean(value))));
}

function assetGraphSourcesFromAgentInput(record: Record<string, unknown>): PlatformAssetGraphSource[] {
  return Array.from(new Set([
    ...singleOrArrayStrings(record, "assetSource", "assetSources"),
    ...singleOrArrayStrings(record, "graphSource", "graphSources"),
    ...singleOrArrayStrings(record, "source", "sources")
  ])).filter((source): source is PlatformAssetGraphSource => PLATFORM_ASSET_GRAPH_SOURCE_IDS.has(source));
}

function assetGraphProjectScopeFromAgentInput(input: unknown, accountScope: boolean) {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  const projectId = projectIdFromAgentInput(input);
  return {
    ...projectAccessFromAgentInput(input),
    ...(!accountScope && projectId ? { projectId } : {}),
    ...(!accountScope && firstStringValue(record.resourceId, binding.resourceId) ? { resourceId: firstStringValue(record.resourceId, binding.resourceId) } : {}),
    ...(!accountScope && resourceTypeFromAgentInput(input) ? { resourceType: resourceTypeFromAgentInput(input) } : {})
  };
}

function assetGraphVisibilityFromAgentInput(input: unknown) {
  const record = recordValue(input);
  const access = projectAccessFromAgentInput(input);
  const verified = verifiedAgentObjectAccess(input);
  const principal = verified?.principal;
  const requestedMode = assetGraphVisibilityModeValue(record.visibility)
    ?? assetGraphVisibilityModeValue(record.visibilityMode)
    ?? "internal";
  const canReadRestricted = principalHasAnyRoleOrPermission(principal, {
    permissions: ["platform.admin", "asset-graph:*", "asset-graph:read:restricted"]
  });
  const mode: PlatformAssetGraphVisibilityMode = requestedMode === "public"
    ? "public"
    : requestedMode === "full" && canReadRestricted
      ? "full"
      : "internal";
  return {
    mode,
    principal: {
      ...(access.actor ? { id: access.actor, displayName: access.actor } : {}),
      ...(principal?.roles?.length ? { roles: principal.roles } : {}),
      ...(access.actorGroups?.length ? { groups: access.actorGroups } : {}),
      ...(principal?.permissions?.length ? { permissions: principal.permissions } : {}),
      source: principal?.source ?? ("verified_session" as const)
    }
  };
}

function assetGraphQueryFromAgentInput(
  input: unknown,
  assetGraph: PlatformCoreAssetGraphOperations,
  accountScope: boolean,
  limit: number
) {
  const record = recordValue(input);
  const nodeKinds = Array.from(new Set([
    ...singleOrArrayStrings(record, "nodeKind", "nodeKinds"),
    ...singleOrArrayStrings(record, "kind", "kinds")
  ])) as PlatformAssetKind[];
  const edgeKinds = singleOrArrayStrings(record, "edgeKind", "edgeKinds") as PlatformAssetEdgeKind[];
  const sources = assetGraphSourcesFromAgentInput(record);
  const nodeIds = singleOrArrayStrings(record, "nodeId", "nodeIds");
  const sourceIds = singleOrArrayStrings(record, "sourceId", "sourceIds");
  const q = firstStringValue(record.q, record.query, record.message);
  const graphScope = assetGraphScopeValue(record.graphScope)
    ?? assetGraphScopeValue(record.assetGraphScope)
    ?? assetGraphScopeValue(record.snapshotScope)
    ?? assetGraphScopeValue(record.scope)
    ?? (assetGraph.hasPersistedAssetGraph() ? "latest_persisted" : "live");
  return {
    graphScope,
    hasFilters: Boolean(
      q ||
      nodeIds.length ||
      nodeKinds.length ||
      edgeKinds.length ||
      sources.length ||
      sourceIds.length ||
      stringValue(record.from) ||
      stringValue(record.to)
    ),
    request: {
      scope: graphScope,
      ...(q ? { q } : {}),
      ...(nodeIds.length ? { nodeIds } : {}),
      ...(nodeKinds.length ? { nodeKinds } : {}),
      ...(edgeKinds.length ? { edgeKinds } : {}),
      ...(sources.length ? { sources } : {}),
      ...(sourceIds.length ? { sourceIds } : {}),
      ...(stringValue(record.from) ? { from: stringValue(record.from) } : {}),
      ...(stringValue(record.to) ? { to: stringValue(record.to) } : {}),
      includeNeighbors: booleanValue(record.includeNeighbors, true),
      visibility: assetGraphVisibilityFromAgentInput(input),
      projectScope: assetGraphProjectScopeFromAgentInput(input, accountScope),
      limit
    }
  };
}

function compactMetadata(metadata: PlatformAssetGraphNode["metadata"] | PlatformAssetGraphEdge["metadata"]): Record<string, unknown> | undefined {
  if (!metadata) return undefined;
  const entries = Object.entries(metadata).slice(0, 8);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function assetGraphNodeSummary(node: PlatformAssetGraphNode) {
  return {
    id: node.id,
    kind: node.kind,
    sourceId: node.sourceId,
    label: node.label,
    ...(node.status ? { status: node.status } : {}),
    source: node.source,
    ...(node.route ? { route: node.route } : {}),
    ...(node.visibility ? { visibility: node.visibility } : {}),
    ...(compactMetadata(node.metadata) ? { metadata: compactMetadata(node.metadata) } : {})
  };
}

function assetGraphEdgeSummary(edge: PlatformAssetGraphEdge) {
  return {
    id: edge.id,
    from: edge.from,
    to: edge.to,
    kind: edge.kind,
    ...(edge.label ? { label: edge.label } : {}),
    source: edge.source,
    required: edge.required === true,
    ...(edge.visibility ? { visibility: edge.visibility } : {}),
    ...(compactMetadata(edge.metadata) ? { metadata: compactMetadata(edge.metadata) } : {})
  };
}

function nonzeroCounts<T extends string>(counts: Record<T, number>, maxItems: number): Array<{ kind: T; count: number }> {
  return Object.entries(counts)
    .filter((entry): entry is [T, number] => typeof entry[1] === "number" && entry[1] > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, maxItems)
    .map(([kind, count]) => ({ kind, count }));
}

function assetGraphToolSummary(
  graph: PlatformAssetGraphResponse | PlatformAssetGraphQueryResponse,
  maxItems: number,
  scopeLabel: "account" | "current_project",
  projectId: string | undefined,
  graphScope: PlatformAssetGraphQueryScope
) {
  const visibility = graph.provenance.visibility;
  const persistence = "persistence" in graph.provenance ? graph.provenance.persistence : undefined;
  return {
    ok: true,
    kind: "platform_asset_graph_catalog",
    generatedAt: graph.generatedAt,
    runtimeId: graph.provenance.runtimeId,
    sourceKind: graph.kind,
    scope: scopeLabel,
    ...(projectId ? { projectId } : {}),
    graphScope,
    nodeCount: graph.summary.nodes,
    edgeCount: graph.summary.edges,
    nodeKindCounts: nonzeroCounts(graph.summary.byKind, maxItems),
    edgeKindCounts: nonzeroCounts(graph.summary.byEdgeKind, maxItems),
    validationOk: graph.validation?.ok ?? true,
    validationErrors: graph.validation?.summary.errors ?? 0,
    validationWarnings: graph.validation?.summary.warnings ?? 0,
    visibility: visibility
      ? {
          mode: visibility.mode,
          nodes: visibility.nodes,
          edges: visibility.edges,
          hiddenNodes: visibility.hiddenNodes,
          hiddenEdges: visibility.hiddenEdges
        }
      : undefined,
    persistence,
    diagnostics: graph.provenance.diagnostics.slice(0, maxItems),
    nodes: graph.nodes.slice(0, maxItems).map(assetGraphNodeSummary),
    edges: graph.edges.slice(0, maxItems).map(assetGraphEdgeSummary)
  };
}

function pipelineResourceSummary(resource: PlatformProjectResourceRecord) {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    name: resource.name,
    status: resource.status,
    updatedAt: resource.updatedAt,
    ...(resource.section ? { section: resource.section } : {}),
    ...(resource.tags.length ? { tags: resource.tags.slice(0, 8) } : {})
  };
}

function pipelineGraphNodeSummary(node: PipelineGraphNode) {
  return {
    id: node.id,
    kind: node.kind,
    label: node.label,
    subtitle: node.subtitle,
    status: node.status,
    ...(node.sourceId ? { sourceId: node.sourceId } : {}),
    ...(node.syncId ? { syncId: node.syncId } : {}),
    ...(node.target ? { target: node.target } : {}),
    confidence: node.provenance.confidence,
    sourceContract: node.provenance.sourceContract
  };
}

function pipelineGraphEdgeSummary(edge: PipelineGraphEdge) {
  return {
    id: edge.id,
    from: edge.from,
    to: edge.to,
    status: edge.status,
    relationType: edge.relationType,
    confidence: edge.provenance.confidence,
    sourceContract: edge.provenance.sourceContract
  };
}

function pipelineGraphSummary(graph: PipelineGraphResponse, maxItems: number) {
  return {
    generatedAt: graph.generatedAt,
    ...(graph.query ? { query: graph.query } : {}),
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    summary: graph.summary,
    providers: graph.provenance.providers.slice(0, maxItems),
    diagnostics: graph.provenance.diagnostics.slice(0, maxItems),
    nodes: graph.nodes.slice(0, maxItems).map(pipelineGraphNodeSummary),
    edges: graph.edges.slice(0, maxItems).map(pipelineGraphEdgeSummary),
    outputs: graph.outputs.slice(0, maxItems).map((output) => ({
      target: output.target,
      syncCount: output.syncs.length,
      syncIds: output.syncs.map((sync) => sync.id).slice(0, maxItems)
    }))
  };
}

function pipelineWorkspaceSummary(workspace: PipelineWorkspaceResponse, maxItems: number) {
  return {
    generatedAt: workspace.generatedAt,
    persisted: workspace.persisted,
    projectBinding: workspace.projectBinding,
    resource: workspace.resource,
    layout: {
      pipelineStarted: workspace.workspace.layout.pipelineStarted === true,
      pipelineStartMode: workspace.workspace.layout.pipelineStartMode,
      activeNodeId: workspace.workspace.layout.activeNodeId,
      localDeploymentStatus: workspace.workspace.layout.localDeploymentStatus
    },
    localUploadCount: workspace.workspace.localUploads.length,
    localTransformCount: workspace.workspace.localTransforms.length,
    localJoinCount: workspace.workspace.localJoins.length,
    localOutputCount: workspace.workspace.localOutputs.length,
    deployment: workspace.workspace.deployment,
    uploads: workspace.workspace.localUploads.slice(0, maxItems).map((upload) => ({
      resourceId: upload.resourceId,
      resourceName: upload.resourceName,
      uploadedAt: upload.uploadedAt,
      fileCount: upload.files.length,
      datasetIds: upload.files.map((file) => file.datasetReference?.datasetId).filter(Boolean).slice(0, maxItems)
    })),
    transforms: workspace.workspace.localTransforms.slice(0, maxItems).map((transform) => ({
      id: transform.id,
      sourceNodeId: transform.sourceNodeId,
      label: transform.label,
      createdAt: transform.createdAt,
      stepCount: transform.steps.length,
      stepKinds: transform.steps.map((step) => step.kind).slice(0, maxItems)
    })),
    joins: workspace.workspace.localJoins.slice(0, maxItems).map((join) => ({
      id: join.id,
      label: join.label,
      leftNodeId: join.leftNodeId,
      rightNodeId: join.rightNodeId,
      joinType: join.joinType
    })),
    outputs: workspace.workspace.localOutputs.slice(0, maxItems).map((output) => ({
      id: output.id,
      sourceNodeId: output.sourceNodeId,
      targetName: output.targetName,
      createdAt: output.createdAt,
      rowCount: output.preview.rowCount
    }))
  };
}

function pipelineFiltersFromAgentInput(input: unknown, projectId?: string, resource?: PlatformProjectResourceRecord) {
  const record = recordValue(input);
  const binding = recordValue(record.projectBinding);
  const resourceId = resource?.resourceId ?? firstStringValue(record.resourceId, binding.resourceId);
  const resourceType = resource?.resourceType ?? resourceTypeFromAgentInput(input);
  return {
    ...projectAccessFromAgentInput(input),
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function pipelineGraphFiltersFromAgentInput(input: unknown, projectId?: string) {
  return {
    ...projectAccessFromAgentInput(input),
    ...(projectId ? { projectId } : {})
  };
}

async function visiblePipelineResources(
  projects: PlatformProjectService | undefined,
  projectIds: string[],
  access: PlatformProjectAccessOptions,
  resourceLimit: number
): Promise<PlatformProjectResourceRecord[]> {
  if (!projects || !projectIds.length) return [];
  if (projects.searchResources) {
    const response = await projects.searchResources({
      limit: Math.min(500, Math.max(resourceLimit, projectIds.length * resourceLimit)),
      projectIds,
      resourceType: "data-pipeline",
      status: null,
      ...access
    });
    return response.items.filter((resource) => resource.resourceType === "data-pipeline");
  }
  return [];
}

export async function createListDataConnectionsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const dataConnection = dependencies.dataConnection?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const limit = numberLimit(record.limit, 20, 80);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!dataConnection) {
    return {
      tool: PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL, input, "Data Connection catalog is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.dataConnection unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...projectAccessFromAgentInput(input)
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    const registries = projectIds.length
      ? await mapPlatformCoreCatalogFanout(
          projectIds,
          (projectId) => dataConnection.registry(dataConnectionScopeFromAgentInput(input, projectId, !accountScope))
        )
      : [await dataConnection.registry(dataConnectionScopeFromAgentInput(input))];
    throwIfAborted(runOptions.signal);
    const summary = dataConnectionRegistrySummary(registries, projectIds, limit);
    return {
      tool: PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
        input,
        `Listed ${summary.summary.sourceInstances} visible Data Connection source instance(s), ${summary.summary.syncs} sync(s), and ${summary.summary.webhooks} webhook(s).`
      ),
      result: {
        ...summary,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL, input, `Data Connection catalog failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

export async function createListLogicFunctionsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const logic = dependencies.logic?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const resourceId = logicResourceIdFromAgentInput(input) ?? firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const limit = numberLimit(record.limit, 20, 100);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const status = statusFilterValue(record.status, "all");
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!logic) {
    return {
      tool: PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL, input, "AIP Logic function catalog is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.logic unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...projectAccessFromAgentInput(input)
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    const registry = await logic.registry(projectAccessFromAgentInput(input));
    throwIfAborted(runOptions.signal);
    const functions = registry.functions
      .filter((definition) => accountScope
        ? logicFunctionVisibleForProjectIds(definition, projectIds)
        : logicFunctionVisibleForAgent(definition, requestedProjectId, resourceId))
      .filter((definition) => !status || status === "all" || definition.status === status)
      .sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        (localizedTextValue(left.title) ?? left.id).localeCompare(localizedTextValue(right.title) ?? right.id) ||
        left.id.localeCompare(right.id)
      )
      .slice(0, limit);
    const summaries = functions.map(logicFunctionSummary);
    return {
      tool: PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
        input,
        `Listed ${summaries.length} visible Logic function(s).`
      ),
      result: {
        ok: true,
        kind: "logic_function_catalog",
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(resourceId && !accountScope ? { resourceId } : {}),
        ...(status && status !== "all" ? { status } : {}),
        total: registry.functions.length,
        functionCount: summaries.length,
        functions: summaries
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL, input, `Logic function catalog failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

function modelResourceAssetVisible(
  asset: PlatformModelAsset,
  options: { kind?: string; capability?: string; status?: string | null }
): boolean {
  if (options.kind && options.kind !== "all" && asset.kind !== options.kind) return false;
  if (options.status && options.status !== "all" && asset.status !== options.status) return false;
  if (options.capability && options.capability !== "all" && !asset.capabilities.includes(options.capability as PlatformModelAsset["capabilities"][number])) {
    return false;
  }
  return true;
}

function modelResourceRegistrySummary(
  registry: PlatformModelResourceRegistryResponse,
  options: {
    limit: number;
    kind?: string;
    capability?: string;
    status?: string | null;
    includeEndpoints: boolean;
    includeVectorIndexes: boolean;
  }
) {
  const visibleAssets = registry.assets
    .filter((asset) => modelResourceAssetVisible(asset, options))
    .sort((left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.displayName.localeCompare(right.displayName) ||
      left.assetId.localeCompare(right.assetId)
    )
    .slice(0, options.limit);
  const visibleAssetIds = new Set(visibleAssets.map((asset) => asset.assetId));
  const endpoints = options.includeEndpoints
    ? registry.endpoints.filter((endpoint) => visibleAssetIds.has(endpoint.assetId)).slice(0, options.limit)
    : [];
  const bindings = registry.bindings.filter((binding) => visibleAssetIds.has(binding.assetId)).slice(0, options.limit);
  const vectorIndexes = options.includeVectorIndexes
    ? registry.vectorIndexes.filter((index) => visibleAssetIds.has(index.embeddingAssetId)).slice(0, options.limit)
    : [];
  return {
    ok: true,
    kind: "model_resource_catalog",
    generatedAt: registry.generatedAt,
    summary: {
      assets: visibleAssets.length,
      totalAssets: registry.assets.length,
      endpoints: endpoints.length,
      totalEndpoints: registry.endpoints.length,
      bindings: bindings.length,
      totalBindings: registry.bindings.length,
      vectorIndexes: vectorIndexes.length,
      totalVectorIndexes: registry.vectorIndexes.length,
      objectProjectionRecords: registry.objectProjection.records.length,
      chatModels: visibleAssets.filter((asset) => asset.kind === "chat").length,
      embeddingModels: visibleAssets.filter((asset) => asset.kind === "embedding").length,
      enabledModels: visibleAssets.filter((asset) => asset.status === "enabled").length,
      defaultBindings: bindings.filter((binding) => binding.default).length
    },
    filters: {
      ...(options.kind && options.kind !== "all" ? { kind: options.kind } : {}),
      ...(options.capability && options.capability !== "all" ? { capability: options.capability } : {}),
      ...(options.status && options.status !== "all" ? { status: options.status } : {})
    },
    assets: visibleAssets.map((asset) => ({
      assetId: asset.assetId,
      displayName: asset.displayName,
      kind: asset.kind,
      provider: asset.provider,
      providerModel: asset.providerModel,
      capabilities: asset.capabilities,
      status: asset.status,
      scope: asset.scope,
      source: asset.source,
      experimental: asset.experimental === true,
      ...(asset.notes ? { notes: asset.notes } : {}),
      endpointIds: registry.endpoints.filter((endpoint) => endpoint.assetId === asset.assetId).map((endpoint) => endpoint.endpointId),
      bindingIds: registry.bindings.filter((binding) => binding.assetId === asset.assetId).map((binding) => binding.bindingId),
      vectorIndexIds: registry.vectorIndexes.filter((index) => index.embeddingAssetId === asset.assetId).map((index) => index.indexId),
      updatedAt: asset.updatedAt,
      ...(asset.updatedBy ? { updatedBy: asset.updatedBy } : {})
    })),
    endpoints: endpoints.map((endpoint) => ({
      endpointId: endpoint.endpointId,
      assetId: endpoint.assetId,
      displayName: endpoint.displayName,
      protocol: endpoint.protocol,
      provider: endpoint.provider,
      ...(endpoint.apiBase ? { apiBase: endpoint.apiBase } : {}),
      ...(endpoint.apiPath ? { apiPath: endpoint.apiPath } : {}),
      ...(endpoint.requestFormat ? { requestFormat: endpoint.requestFormat } : {}),
      authMode: endpoint.authMode,
      credentialRefCount: endpoint.credentialRefs?.length ?? 0,
      status: endpoint.status,
      source: endpoint.source,
      updatedAt: endpoint.updatedAt
    })),
    bindings: bindings.map((binding) => ({
      bindingId: binding.bindingId,
      capability: binding.capability,
      scope: binding.scope,
      assetId: binding.assetId,
      endpointId: binding.endpointId,
      default: binding.default,
      source: binding.source,
      updatedAt: binding.updatedAt
    })),
    vectorIndexes: vectorIndexes.map((index) => ({
      indexId: index.indexId,
      displayName: index.displayName,
      embeddingAssetId: index.embeddingAssetId,
      embeddingEndpointId: index.embeddingEndpointId,
      vectorStore: index.vectorStore,
      collectionName: index.collectionName,
      ...(typeof index.dimension === "number" ? { dimension: index.dimension } : {}),
      ...(index.distanceMetric ? { distanceMetric: index.distanceMetric } : {}),
      scope: index.scope,
      source: index.source,
      updatedAt: index.updatedAt
    }))
  };
}

export async function createListModelResourcesToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const modelResources = dependencies.modelResources?.();
  const limit = numberLimit(record.limit, 20, 100);
  const kind = stringValue(record.kind);
  const capability = stringValue(record.capability);
  const status = statusFilterValue(record.status, "all");
  const includeEndpoints = booleanValue(record.includeEndpoints, true);
  const includeVectorIndexes = booleanValue(record.includeVectorIndexes, true);

  if (!modelResources) {
    return {
      tool: PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL, input, "Model resource catalog is unavailable for this runtime."),
      result: {
        ok: false,
        scope: "platform",
        error: "core.modelResources unavailable"
      }
    };
  }

  try {
    const registry = await modelResources.registry(projectAccessFromAgentInput(input));
    throwIfAborted(runOptions.signal);
    const summary = modelResourceRegistrySummary(registry, {
      limit,
      kind,
      capability,
      status,
      includeEndpoints,
      includeVectorIndexes
    });
    return {
      tool: PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
        input,
        `Listed ${summary.summary.assets} visible model resource(s), ${summary.summary.endpoints} endpoint(s), and ${summary.summary.vectorIndexes} vector index(es).`
      ),
      result: {
        ...summary,
        scope: "platform"
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL, input, `Model resource catalog failed: ${message}`),
      result: {
        ok: false,
        scope: "platform",
        error: message
      }
    };
  }
}

export async function createListWorkflowLineageToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const workflowLineage = dependencies.workflowLineage?.();
  const locale = stringValue(record.locale) ?? "en-US";
  const limit = numberLimit(record.limit, 20, 80);
  const scope = workflowLineageScopeFromAgentInput(input);

  if (!workflowLineage) {
    return {
      tool: PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL, input, "Workflow lineage is unavailable for this runtime."),
      result: {
        ok: false,
        scope: "current_project",
        projectId: scope.projectId,
        error: "core.workflowLineage unavailable"
      }
    };
  }

  try {
    const lineage = await workflowLineage.lineage(locale, scope);
    throwIfAborted(runOptions.signal);
    const summary = workflowLineageToolSummary(lineage, limit);
    return {
      tool: PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL,
        input,
        `Listed workflow lineage ${summary.workflowName} with ${summary.nodeCount} node(s), ${summary.edgeCount} edge(s), and ${summary.relationshipCount} declared relationship(s).`
      ),
      result: {
        ...summary,
        scope: "current_project",
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL, input, `Workflow lineage failed: ${message}`),
      result: {
        ok: false,
        scope: "current_project",
        projectId: scope.projectId,
        error: message
      }
    };
  }
}

export async function createListAssetGraphToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const assetGraph = dependencies.assetGraph?.();
  const requestedProjectId = projectIdFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const limit = numberLimit(record.limit, 24, 120);
  const locale = stringValue(record.locale) ?? "en-US";

  if (!assetGraph) {
    return {
      tool: PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL, input, "Platform asset graph is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "platform_asset_graph_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.assetGraph unavailable"
      }
    };
  }

  try {
    const query = assetGraphQueryFromAgentInput(input, assetGraph, accountScope, limit);
    const graph = query.hasFilters || query.graphScope === "latest_persisted"
      ? await assetGraph.query(query.request, locale)
      : await assetGraph.materialize({
          locale,
          limit,
          projectScope: query.request.projectScope,
          visibility: query.request.visibility
        });
    throwIfAborted(runOptions.signal);
    const summary = assetGraphToolSummary(graph, limit, scopeLabel, requestedProjectId, query.graphScope);
    return {
      tool: PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
        input,
        `Listed ${summary.nodeCount} asset graph node(s) and ${summary.edgeCount} edge(s) from ${scopeLabel} scope.`
      ),
      result: summary
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL, input, `Platform asset graph failed: ${message}`),
      result: {
        ok: false,
        kind: "platform_asset_graph_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

export async function createListPipelinesToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const pipeline = dependencies.pipeline?.();
  const projects = dependencies.projects?.();
  const requestedProjectId = projectIdFromAgentInput(input);
  const requestedProjectIds = projectIdsFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const access = projectAccessFromAgentInput(input);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const resourceLimit = numberLimit(record.resourceLimit, 100, 300);
  const limit = numberLimit(record.limit, 12, 50);
  const graphLimit = numberLimit(record.graphLimit ?? record.limit, 8, 50);
  const query = firstStringValue(record.q, record.query);
  const includeGraph = booleanValue(record.includeGraph, true);
  const includeWorkspace = booleanValue(
    record.includeWorkspace ?? record.includeWorkspaces,
    resourceTypeFromAgentInput(input) === "data-pipeline"
  );

  if (!pipeline) {
    return {
      tool: PLATFORM_AGENT_LIST_PIPELINES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_PIPELINES_TOOL, input, "Pipeline service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "pipeline_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.pipeline unavailable"
      }
    };
  }

  try {
    let projectIds = requestedProjectIds;
    if (accountScope && !projectIds.length && projects) {
      const listed = await projects.listProjects({ limit: projectLimit, status: "active", ...access });
      projectIds = listed.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    if (!accountScope && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    if (!projectIds.length && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    const resources = await visiblePipelineResources(projects, projectIds, access, resourceLimit);
    const explicitResource = requestedProjectId && resourceTypeFromAgentInput(input) === "data-pipeline"
      ? resources.find((resource) => resource.projectId === requestedProjectId && resource.resourceId === firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId))
      : undefined;

    const graphScopes = projectIds.length ? projectIds : [requestedProjectId].filter((projectId): projectId is string => Boolean(projectId));
    const graphResults = includeGraph
      ? await settlePlatformCoreCatalogFanout(
          graphScopes,
          (projectId) => pipeline.graph(
            { ...(query ? { query } : {}), limit: graphLimit },
            pipelineGraphFiltersFromAgentInput(input, projectId)
          )
        )
      : [];
    throwIfAborted(runOptions.signal);

    const workspace = pipeline.workspace?.bind(pipeline);
    const workspaceResources = includeWorkspace && workspace
      ? (explicitResource ? [explicitResource] : resources.slice(0, limit))
      : [];
    const workspaceResults = workspace
      ? await settlePlatformCoreCatalogFanout(
          workspaceResources,
          (resource) => workspace(pipelineFiltersFromAgentInput(input, resource.projectId, resource))
        )
      : [];
    throwIfAborted(runOptions.signal);

    const graphs: PipelineGraphResponse[] = [];
    const workspaces: PipelineWorkspaceResponse[] = [];
    const errors: string[] = includeWorkspace && !workspace
      ? ["workspace: Pipeline workspace service is unavailable for this runtime."]
      : [];
    for (const result of graphResults) {
      if (result.status === "fulfilled") graphs.push(result.value);
      else errors.push(`graph: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    }
    for (const result of workspaceResults) {
      if (result.status === "fulfilled") workspaces.push(result.value);
      else errors.push(`workspace: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
    }
    const totalGraphSummary = graphs.reduce((summary, graph) => ({
      sources: summary.sources + graph.summary.sources,
      syncs: summary.syncs + graph.summary.syncs,
      outputs: summary.outputs + graph.summary.outputs,
      joins: summary.joins + graph.summary.joins,
      trainedModels: summary.trainedModels + graph.summary.trainedModels,
      nodes: summary.nodes + graph.nodes.length,
      edges: summary.edges + graph.edges.length
    }), {
      sources: 0,
      syncs: 0,
      outputs: 0,
      joins: 0,
      trainedModels: 0,
      nodes: 0,
      edges: 0
    });

    return {
      tool: PLATFORM_AGENT_LIST_PIPELINES_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_PIPELINES_TOOL,
        input,
        `Listed ${resources.length} data-pipeline resource(s), ${graphs.length} graph(s), and ${workspaces.length} workspace(s).`
      ),
      result: {
        ok: errors.length === 0,
        kind: "pipeline_catalog",
        scope: scopeLabel,
        ...(requestedProjectId && !accountScope ? { projectId: requestedProjectId } : {}),
        ...(projectIds.length ? { projectIds } : {}),
        includeGraph,
        includeWorkspace,
        query,
        pipelineResourceCount: resources.length,
        graphCount: graphs.length,
        workspaceCount: workspaces.length,
        summary: totalGraphSummary,
        pipelineResources: resources.slice(0, limit).map(pipelineResourceSummary),
        graphs: graphs.slice(0, limit).map((graph) => pipelineGraphSummary(graph, limit)),
        workspaces: workspaces.slice(0, limit).map((workspace) => pipelineWorkspaceSummary(workspace, limit)),
        ...(errors.length ? { errors } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_PIPELINES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_PIPELINES_TOOL, input, `Pipeline catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "pipeline_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

export async function createCallFunctionToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const logic = dependencies.logic?.();
  const query = queryFromAgentInput(input);
  const record = recordValue(input);
  const agentProjectId = projectIdFromAgentInput(input);
  if (!logic) {
    return {
      tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
      call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, "Logic service is unavailable for this runtime."),
      result: {
        ok: false,
        query,
        error: "core.logic unavailable"
      }
    };
  }

  try {
    const access = projectAccessFromAgentInput(input);
    const registry = await logic.registry(access);
    throwIfAborted(runOptions.signal);
    const functionId = stringValue(record.functionId);
    const agentLogicResourceId = logicResourceIdFromAgentInput(input);
    const availableFunctions = registry.functions.filter((definition) =>
      logicFunctionVisibleForAgent(definition, agentProjectId, agentLogicResourceId)
    );
    if (!functionId) {
      return {
        tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
        call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, "Agent Logic tool requires an explicit functionId binding."),
        result: {
          ok: false,
          query,
          functions: availableFunctions.map((definition) => ({
            id: definition.id,
            title: localizedTextValue(definition.title) ?? definition.id,
            status: definition.status,
            projectBinding: definition.projectBinding
          })),
          error: "logic functionId required"
        }
      };
    }
    const selectedFunction = registry.functions.find((definition) => definition.id === functionId) ?? null;
    if (!selectedFunction) {
      return {
        tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
        call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, `Configured Logic function ${functionId} is not registered.`),
        result: {
          ok: false,
          query,
          functionId,
          functions: availableFunctions.map((definition) => ({
            id: definition.id,
            title: localizedTextValue(definition.title) ?? definition.id,
            status: definition.status
          })),
          error: "logic function not registered"
        }
      };
    }
    if (!logicFunctionVisibleForAgent(selectedFunction, agentProjectId, agentLogicResourceId)) {
      return {
        tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
        call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, `Configured Logic function ${functionId} is outside the agent project scope.`),
        result: {
          ok: false,
          query,
          functionId,
          projectId: agentProjectId,
          resourceId: agentLogicResourceId,
          functionProjectId: selectedFunction.projectBinding?.projectId,
          functionResourceId: selectedFunction.projectBinding?.resourceId,
          error: "logic function outside project scope"
        }
      };
    }
    const actor = stringValue(record.actor);
    if (!actor) {
      return {
        tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
        call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, "Logic function preview requires a verified agent actor."),
        result: {
          ok: false,
          query,
          functionId,
          error: "verified agent actor required"
        }
      };
    }
    const credentialActor = recordValue(record.credentialActor);
    const verifiedAccess = verifiedAgentObjectAccess(input);
    const preview = await logic.previewFunction({
      functionId,
      actor,
      ...access,
      ...(Object.keys(credentialActor).length ? { credentialActor } : {}),
      dryRun: true,
      input: logicFunctionPreviewInput(selectedFunction, record, query)
    }, {
      signal: runOptions.signal,
      principal: verifiedAccess?.principal,
      objectAccess: objectAccessFromAgentInput(
        input,
        selectedFunction.projectBinding?.projectId,
        selectedFunction.projectBinding?.resourceId,
        selectedFunction.projectBinding?.resourceType
      )
    });
    throwIfAborted(runOptions.signal);
    return {
      tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
      call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, `Previewed Logic function ${functionId}.`),
      result: {
        ok: true,
        functionId,
        preview,
        function: {
          id: selectedFunction.id,
          title: localizedTextValue(selectedFunction.title) ?? selectedFunction.id,
          description: localizedTextValue(selectedFunction.description),
          status: selectedFunction.status,
          version: selectedFunction.version,
          projectBinding: selectedFunction.projectBinding,
          inputCount: selectedFunction.inputs.length,
          outputCount: selectedFunction.outputs.length,
          objectTypeIds: selectedFunction.publication?.objectTypeIds ?? selectedFunction.ontologyBinding.objectTypeIds ?? []
        }
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_CALL_FUNCTION_TOOL,
      call: toolCall(PLATFORM_AGENT_CALL_FUNCTION_TOOL, input, `Logic function preview failed: ${message}`),
      result: {
        ok: false,
        query,
        error: message
      }
    };
  }
}
