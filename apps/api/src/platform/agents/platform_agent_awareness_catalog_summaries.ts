import {
actionAuthorizationUsesPrincipalConstraints,
actionAuthorizationUsesSecurityConstraints,
type ActionTypeDefinition,
type ActionTypeRegistryResponse
} from "#shared/actions";
import type {
PlatformApplicationSummary,
PlatformApplicationsResponse
} from "#shared/applications";
import type {
PlatformAssetGraphEdge,
PlatformAssetGraphNode,
PlatformAssetGraphResponse,
PlatformAssetGraphVisibilityRequest
} from "#shared/asset-graph";
import type {
McpToolSurfaceRecord,
McpToolSurfaceResponse
} from "#shared/mcp";
import type {
PlatformModelResourceRegistryResponse
} from "#shared/model-resources";
import type {
WorkshopDraftRecord,
WorkshopWidgetInstance,
WorkshopPublishedAppRecord
} from "#shared/workshop";
import {
workshopActionTypeIds,
workshopLayoutSectionCount,
workshopObjectSetVariables,
workshopObjectTypeIds,
workshopSavedObjectSetIds
} from "#shared/workshop";

import {
PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME,
PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME,
PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME,
PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME,
PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME,
PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME,
PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";

import type {
PlatformAgentAwarenessActionTypeCatalogSummary,
PlatformAgentAwarenessActionTypeSummary,
PlatformAgentAwarenessApplicationCatalogSummary,
PlatformAgentAwarenessApplicationSummary,
PlatformAgentAwarenessAssetGraphEdgeSummary,
PlatformAgentAwarenessAssetGraphKindCount,
PlatformAgentAwarenessAssetGraphNodeSummary,
PlatformAgentAwarenessAssetGraphSummary,
PlatformAgentAwarenessIdentity,
PlatformAgentAwarenessLongTurnMemorySummary,
PlatformAgentAwarenessMcpToolCatalogSummary,
PlatformAgentAwarenessMcpToolSummary,
PlatformAgentAwarenessModelResourceCatalogSummary,
PlatformAgentAwarenessWorkshopCatalogSummary,
PlatformAgentAwarenessWorkshopDraftSummary,
PlatformAgentAwarenessWorkshopPublishedSummary
} from "./platform_agent_awareness_types.js";

import {
cleanString,
localizedTextValue,
uniqueRecordsById,
uniqueStrings
} from "./platform_agent_awareness_common.js";


export function longTurnMemorySummary(
  datasets: Array<{
    datasetId: string;
    title: string;
    documents: number;
    chunks: number;
    embedded: number;
    updatedAt: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    indexId?: string;
  }>,
  projectIds: string[],
  maxDatasets: number
): PlatformAgentAwarenessLongTurnMemorySummary {
  const sorted = [...datasets].sort((left, right) =>
    String(right.updatedAt).localeCompare(String(left.updatedAt)) ||
    left.title.localeCompare(right.title) ||
    left.datasetId.localeCompare(right.datasetId)
  );
  return {
    source: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    datasetCount: datasets.length,
    chunkCount: datasets.reduce((total, dataset) => total + dataset.chunks, 0),
    datasets: sorted.slice(0, maxDatasets).map((dataset) => ({
      datasetId: dataset.datasetId,
      title: dataset.title,
      documents: dataset.documents,
      chunks: dataset.chunks,
      embedded: dataset.embedded,
      updatedAt: dataset.updatedAt,
      ...(dataset.projectId ? { projectId: dataset.projectId } : {}),
      ...(dataset.resourceId ? { resourceId: dataset.resourceId } : {}),
      ...(dataset.resourceType ? { resourceType: dataset.resourceType } : {}),
      ...(dataset.indexId ? { indexId: dataset.indexId } : {})
    }))
  };
}

export function applicationSummary(app: PlatformApplicationSummary): PlatformAgentAwarenessApplicationSummary {
  return {
    applicationId: app.applicationId,
    title: app.title,
    description: app.description,
    producer: app.producer,
    producerAppId: app.producerAppId,
    projectId: app.projectId,
    ...(app.resourceId ? { resourceId: app.resourceId } : {}),
    ...(app.resourceType ? { resourceType: app.resourceType } : {}),
    status: app.status,
    version: app.version,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    ...(app.updatedAt ? { updatedAt: app.updatedAt } : {}),
    sourceKind: app.source.kind,
    sourceRoute: app.source.route,
    capabilityId: app.source.capabilityId,
    objectTypeIds: app.references.ontologyObjectTypes.slice(0, 12),
    savedObjectSetIds: app.references.savedObjectSets.slice(0, 12),
    actionTypeIds: app.references.actionTypes.slice(0, 12),
    toolNames: app.references.tools.slice(0, 12),
    counts: app.counts,
    assetReferenceCount: app.assetReferences.length,
    ...(app.access ? { accessMode: app.access.mode } : {})
  };
}

export function applicationCatalogSummary(
  responses: PlatformApplicationsResponse[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessApplicationCatalogSummary {
  const apps = uniqueRecordsById(responses.flatMap((response) => response.apps ?? []), (app) => app.applicationId)
    .sort((left, right) =>
      String(right.publishedAt).localeCompare(String(left.publishedAt)) ||
      left.title.localeCompare(right.title) ||
      left.applicationId.localeCompare(right.applicationId)
    );
  const uniqueReferenceCount = (selector: (app: PlatformApplicationSummary) => string[]) =>
    new Set(apps.flatMap(selector)).size;
  return {
    source: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    totalApplications: responses.reduce((total, response) => total + response.total, 0),
    applicationCount: apps.length,
    workshopCount: apps.filter((app) => app.producer === "workshop").length,
    agentCount: apps.filter((app) => app.producer === "agent").length,
    workbenchCount: apps.filter((app) => app.producer === "workbench").length,
    objectTypeCount: uniqueReferenceCount((app) => app.references.ontologyObjectTypes),
    savedObjectSetCount: uniqueReferenceCount((app) => app.references.savedObjectSets),
    actionTypeCount: uniqueReferenceCount((app) => app.references.actionTypes),
    toolCount: uniqueReferenceCount((app) => app.references.tools),
    variableCount: apps.reduce((total, app) => total + app.counts.variables, 0),
    widgetCount: apps.reduce((total, app) => total + app.counts.widgets, 0),
    assetReferenceCount: apps.reduce((total, app) => total + app.assetReferences.length, 0),
    producers: Array.from(new Set([
      ...responses.flatMap((response) => response.provenance.producers),
      ...apps.map((app) => app.producer)
    ])),
    diagnostics: Array.from(new Set(responses.flatMap((response) => response.provenance.diagnostics))).slice(0, maxItems),
    applications: apps.slice(0, maxItems).map(applicationSummary)
  };
}

export function workshopWidgetKindCounts(widgets: WorkshopWidgetInstance[]): Record<string, number> {
  return widgets.reduce<Record<string, number>>((counts, widget) => {
    counts[widget.kind] = (counts[widget.kind] ?? 0) + 1;
    return counts;
  }, {});
}

export function workshopDraftSummary(draft: WorkshopDraftRecord): PlatformAgentAwarenessWorkshopDraftSummary {
  return {
    draftId: draft.draftId,
    appId: draft.appId,
    projectId: draft.projectId,
    ...(draft.resourceId ? { resourceId: draft.resourceId } : {}),
    ...(draft.resourceType ? { resourceType: draft.resourceType } : {}),
    title: draft.title,
    purpose: draft.purpose,
    version: draft.version,
    updatedAt: draft.updatedAt,
    savedBy: draft.savedBy,
    canvasSectionCount: workshopLayoutSectionCount(draft.payload),
    objectVariableCount: workshopObjectSetVariables(draft.payload).length,
    dataSourceCount: 0,
    widgetCount: draft.payload.widgets.length,
    widgetKinds: workshopWidgetKindCounts(draft.payload.widgets),
    objectTypeIds: workshopObjectTypeIds(draft.payload).slice(0, 12),
    savedObjectSetIds: workshopSavedObjectSetIds(draft.payload).slice(0, 12),
    actionIds: workshopActionTypeIds(draft.payload).slice(0, 12)
  };
}

export function workshopPublishedSummary(app: WorkshopPublishedAppRecord): PlatformAgentAwarenessWorkshopPublishedSummary {
  const validationErrors = app.validation?.issues.filter((issue) => issue.severity === "error").length ?? 0;
  const validationWarnings = app.validation?.issues.filter((issue) => issue.severity === "warning").length ?? 0;
  return {
    draftId: app.draftId,
    appId: app.appId,
    projectId: app.projectId,
    ...(app.resourceId ? { resourceId: app.resourceId } : {}),
    ...(app.resourceType ? { resourceType: app.resourceType } : {}),
    title: app.title,
    purpose: app.purpose,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    draftVersion: app.draftVersion,
    version: app.version,
    notes: app.notes,
    ...(app.approvalId ? { approvalId: app.approvalId } : {}),
    ...(app.sharePolicy ? {
      shareMode: app.sharePolicy.mode,
      shareMemberCount: app.sharePolicy.members.length
    } : {}),
    auditEventCount: app.auditTrail?.length ?? 0,
    versionHistoryCount: app.versionHistory?.length ?? 0,
    validationOk: app.validation?.ok,
    validationErrorCount: validationErrors,
    validationWarningCount: validationWarnings,
    canvasSectionCount: workshopLayoutSectionCount(app.payload),
    objectVariableCount: workshopObjectSetVariables(app.payload).length,
    dataSourceCount: 0,
    widgetCount: app.payload.widgets.length,
    widgetKinds: workshopWidgetKindCounts(app.payload.widgets),
    objectTypeIds: workshopObjectTypeIds(app.payload).slice(0, 12),
    savedObjectSetIds: workshopSavedObjectSetIds(app.payload).slice(0, 12),
    actionIds: workshopActionTypeIds(app.payload).slice(0, 12)
  };
}

export function workshopCatalogSummary(
  draftRows: WorkshopDraftRecord[],
  publishedRows: WorkshopPublishedAppRecord[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessWorkshopCatalogSummary {
  const drafts = uniqueRecordsById(draftRows, (draft) => draft.draftId)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.title.localeCompare(right.title))
    .slice(0, maxItems)
    .map(workshopDraftSummary);
  const published = uniqueRecordsById(publishedRows, (app) => app.draftId)
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || left.title.localeCompare(right.title))
    .slice(0, maxItems)
    .map(workshopPublishedSummary);
  const allApps = [...drafts, ...published];
  const widgetKinds = allApps.reduce<Record<string, number>>((counts, app) => {
    for (const [kind, count] of Object.entries(app.widgetKinds)) {
      counts[kind] = (counts[kind] ?? 0) + count;
    }
    return counts;
  }, {});
  return {
    source: PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    draftCount: drafts.length,
    publishedCount: published.length,
    appCount: allApps.length,
    validationErrorCount: published.reduce((total, app) => total + app.validationErrorCount, 0),
    validationWarningCount: published.reduce((total, app) => total + app.validationWarningCount, 0),
    widgetCount: allApps.reduce((total, app) => total + app.widgetCount, 0),
    objectVariableCount: allApps.reduce((total, app) => total + app.objectVariableCount, 0),
    dataSourceCount: allApps.reduce((total, app) => total + app.dataSourceCount, 0),
    actionCount: new Set(allApps.flatMap((app) => app.actionIds)).size,
    savedObjectSetCount: new Set(allApps.flatMap((app) => app.savedObjectSetIds)).size,
    widgetKinds,
    drafts,
    published
  };
}

export function modelResourceCatalogSummary(
  registry: PlatformModelResourceRegistryResponse,
  maxItems: number
): PlatformAgentAwarenessModelResourceCatalogSummary {
  const assets = registry.assets
    .sort((left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.displayName.localeCompare(right.displayName) ||
      left.assetId.localeCompare(right.assetId)
    );
  const visibleAssets = assets.slice(0, maxItems);
  const visibleAssetIds = new Set(visibleAssets.map((asset) => asset.assetId));
  const endpoints = registry.endpoints.filter((endpoint) => visibleAssetIds.has(endpoint.assetId)).slice(0, maxItems);
  const bindings = registry.bindings.filter((binding) => visibleAssetIds.has(binding.assetId)).slice(0, maxItems);
  const vectorIndexes = registry.vectorIndexes.filter((index) => visibleAssetIds.has(index.embeddingAssetId)).slice(0, maxItems);
  return {
    source: PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME,
    scope: "platform",
    assetCount: registry.assets.length,
    endpointCount: registry.endpoints.length,
    bindingCount: registry.bindings.length,
    vectorIndexCount: registry.vectorIndexes.length,
    objectProjectionRecordCount: registry.objectProjection.records.length,
    chatModelCount: registry.assets.filter((asset) => asset.kind === "chat").length,
    embeddingModelCount: registry.assets.filter((asset) => asset.kind === "embedding").length,
    enabledModelCount: registry.assets.filter((asset) => asset.status === "enabled").length,
    defaultBindingCount: registry.bindings.filter((binding) => binding.default).length,
    providers: uniqueStrings(registry.assets.map((asset) => asset.provider)),
    assets: visibleAssets.map((asset) => ({
      assetId: asset.assetId,
      displayName: asset.displayName,
      kind: asset.kind,
      provider: asset.provider,
      providerModel: asset.providerModel,
      capabilities: asset.capabilities,
      status: asset.status,
      scope: asset.scope,
      experimental: asset.experimental === true,
      endpointIds: registry.endpoints.filter((endpoint) => endpoint.assetId === asset.assetId).map((endpoint) => endpoint.endpointId),
      bindingIds: registry.bindings.filter((binding) => binding.assetId === asset.assetId).map((binding) => binding.bindingId),
      vectorIndexIds: registry.vectorIndexes.filter((index) => index.embeddingAssetId === asset.assetId).map((index) => index.indexId),
      updatedAt: asset.updatedAt
    })),
    endpoints: endpoints.map((endpoint) => ({
      endpointId: endpoint.endpointId,
      assetId: endpoint.assetId,
      protocol: endpoint.protocol,
      provider: endpoint.provider,
      authMode: endpoint.authMode,
      ...(endpoint.apiBase ? { apiBase: endpoint.apiBase } : {}),
      ...(endpoint.apiPath ? { apiPath: endpoint.apiPath } : {}),
      ...(endpoint.requestFormat ? { requestFormat: endpoint.requestFormat } : {}),
      credentialRefCount: endpoint.credentialRefs?.length ?? 0,
      status: endpoint.status
    })),
    bindings: bindings.map((binding) => ({
      bindingId: binding.bindingId,
      capability: binding.capability,
      assetId: binding.assetId,
      endpointId: binding.endpointId,
      default: binding.default,
      scope: binding.scope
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
      scope: index.scope
    }))
  };
}

export function actionTypeProjectId(action: ActionTypeDefinition): string | undefined {
  return cleanString(action.projectId) ?? cleanString(action.projectBinding?.projectId);
}

export function actionTypeResourceId(action: ActionTypeDefinition): string | undefined {
  return cleanString(action.resourceId) ?? cleanString(action.projectBinding?.resourceId);
}

export function actionTypeResourceType(action: ActionTypeDefinition): string | undefined {
  return cleanString(action.resourceType) ?? cleanString(action.projectBinding?.resourceType);
}

export function actionTypeIdentityKey(action: ActionTypeDefinition): string {
  return [
    action.id,
    actionTypeProjectId(action) ?? "",
    actionTypeResourceId(action) ?? "",
    actionTypeResourceType(action) ?? ""
  ].join("\n");
}

export function combineActionTypeRegistries(registries: ActionTypeRegistryResponse[]): ActionTypeDefinition[] {
  const byKey = new Map<string, ActionTypeDefinition>();
  for (const registry of registries) {
    for (const action of registry.actionTypes) {
      byKey.set(actionTypeIdentityKey(action), action);
    }
  }
  return Array.from(byKey.values()).sort((left, right) =>
    (actionTypeProjectId(left) ?? "").localeCompare(actionTypeProjectId(right) ?? "") ||
    (localizedTextValue(left.title) ?? left.id).localeCompare(localizedTextValue(right.title) ?? right.id) ||
    left.id.localeCompare(right.id)
  );
}

export function actionTypeSummary(action: ActionTypeDefinition): PlatformAgentAwarenessActionTypeSummary {
  const authorization = action.authorization;
  return {
    actionTypeId: action.id,
    title: localizedTextValue(action.title) ?? action.id,
    ...(localizedTextValue(action.description) ? { description: localizedTextValue(action.description) } : {}),
    operation: action.operation,
    objectTypeIds: Array.from(new Set([
      ...action.objectTypes,
      action.ontology.primaryObjectType,
      ...action.ontology.affectedObjectTypes,
      ...action.ontology.effectObjectTypes
    ].filter(Boolean))).slice(0, 12),
    ...(actionTypeProjectId(action) ? { projectId: actionTypeProjectId(action) } : {}),
    ...(actionTypeResourceId(action) ? { resourceId: actionTypeResourceId(action) } : {}),
    ...(actionTypeResourceType(action) ? { resourceType: actionTypeResourceType(action) } : {}),
    parameterCount: action.parameters.length,
    requiredParameters: action.parameters.filter((parameter) => parameter.required).map((parameter) => parameter.id).slice(0, 8),
    effectKinds: Array.from(new Set(action.effects.map((effect) => effect.kind))).slice(0, 8),
    executionMode: action.executionMode,
    executorSupported: Boolean(action.executor?.supported),
    approvalRequired: action.approvalRequired,
    roleProtected: actionAuthorizationUsesPrincipalConstraints(authorization),
    markingProtected: actionAuthorizationUsesSecurityConstraints(authorization),
    riskLevel: action.riskLevel
  };
}

export function actionTypeCatalogSummary(
  registries: ActionTypeRegistryResponse[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessActionTypeCatalogSummary {
  const actions = combineActionTypeRegistries(registries);
  return {
    source: PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    totalActionTypes: registries.reduce((total, registry) => total + registry.summary.actionTypes, 0),
    actionTypeCount: actions.length,
    approvalRequiredCount: actions.filter((action) => action.approvalRequired).length,
    executorV0SupportedCount: actions.filter((action) => action.executionMode === "executor_v0" && action.executor?.supported).length,
    blockedCount: actions.filter((action) => action.executionMode === "blocked").length,
    roleProtectedCount: actions.filter((action) =>
      actionAuthorizationUsesPrincipalConstraints(action.authorization)
    ).length,
    markingProtectedCount: actions.filter((action) =>
      actionAuthorizationUsesSecurityConstraints(action.authorization)
    ).length,
    actionTypes: actions.slice(0, maxItems).map(actionTypeSummary)
  };
}

export function mcpToolIdentityKey(tool: McpToolSurfaceRecord): string {
  return [
    tool.id,
    tool.projectBinding?.projectId ?? "",
    tool.projectBinding?.resourceId ?? "",
    tool.projectBinding?.resourceType ?? ""
  ].join("\n");
}

export function combineMcpToolSurfaces(surfaces: McpToolSurfaceResponse[]): McpToolSurfaceRecord[] {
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

export function mcpToolSummary(tool: McpToolSurfaceRecord): PlatformAgentAwarenessMcpToolSummary {
  return {
    toolId: tool.id,
    name: tool.name,
    title: localizedTextValue(tool.title) ?? tool.name,
    kind: tool.kind,
    sourceKind: tool.source.kind,
    sourceId: tool.source.id,
    ...(tool.projectBinding?.projectId ? { projectId: tool.projectBinding.projectId } : {}),
    ...(tool.projectBinding?.resourceId ? { resourceId: tool.projectBinding.resourceId } : {}),
    ...(tool.projectBinding?.resourceType ? { resourceType: tool.projectBinding.resourceType } : {}),
    permission: tool.governance.permission,
    approvalRequired: tool.governance.approvalRequired,
    destructive: tool.governance.destructive,
    inputCount: tool.schema.inputs.length,
    outputCount: tool.schema.outputs.length,
    objectTypeIds: tool.ontology?.objectTypeIds.slice(0, 12) ?? [],
    endpointPaths: tool.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`).slice(0, 4)
  };
}

export function mcpToolCatalogSummary(
  surfaces: McpToolSurfaceResponse[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessMcpToolCatalogSummary {
  const tools = combineMcpToolSurfaces(surfaces);
  const countKind = (kind: McpToolSurfaceRecord["kind"]) => tools.filter((tool) => tool.kind === kind).length;
  return {
    source: PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    totalTools: surfaces.reduce((total, surface) => total + surface.summary.total, 0),
    toolCount: tools.length,
    ontologyObjectQueryCount: countKind("ontology_object_query"),
    ontologyActionCount: countKind("ontology_action"),
    logicFunctionCount: countKind("logic_function"),
    agentFunctionCount: countKind("agent_function"),
    runtimeToolCount: countKind("runtime_tool"),
    readOnlyCount: tools.filter((tool) => tool.governance.permission === "read").length,
    writeCapableCount: tools.filter((tool) => tool.governance.permission === "write").length,
    tools: tools.slice(0, maxItems).map(mcpToolSummary)
  };
}

export function assetGraphVisibilityRequest(identity: PlatformAgentAwarenessIdentity | undefined): PlatformAssetGraphVisibilityRequest {
  return {
    mode: "internal",
    ...(identity?.userId
      ? {
          principal: {
            id: identity.userId,
            displayName: identity.displayName ?? identity.username ?? identity.userId,
            roles: [],
            groups: identity.teamIds ?? (identity.teamId ? [identity.teamId] : []),
            permissions: [],
            source: "verified_session" as const
          }
        }
      : {})
  };
}

export function assetGraphKindCounts(
  counts: Record<string, number>,
  maxItems: number
): PlatformAgentAwarenessAssetGraphKindCount[] {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, maxItems)
    .map(([kind, count]) => ({ kind, count }));
}

export function assetGraphNodeSummary(node: PlatformAssetGraphNode): PlatformAgentAwarenessAssetGraphNodeSummary {
  return {
    id: node.id,
    kind: node.kind,
    sourceId: node.sourceId,
    label: node.label,
    source: node.source,
    ...(node.status ? { status: node.status } : {}),
    ...(node.route ? { route: node.route } : {}),
    ...(node.visibility ? { visibility: node.visibility } : {})
  };
}

export function assetGraphEdgeSummary(edge: PlatformAssetGraphEdge): PlatformAgentAwarenessAssetGraphEdgeSummary {
  return {
    id: edge.id,
    from: edge.from,
    to: edge.to,
    kind: edge.kind,
    source: edge.source,
    ...(edge.label ? { label: edge.label } : {}),
    ...(edge.required ? { required: edge.required } : {})
  };
}

export function assetGraphCatalogSummary(
  graph: PlatformAssetGraphResponse,
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessAssetGraphSummary {
  return {
    source: PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    runtimeId: graph.provenance.runtimeId,
    nodeCount: graph.summary.nodes,
    edgeCount: graph.summary.edges,
    validationOk: graph.validation?.ok ?? true,
    validationErrorCount: graph.validation?.summary.errors ?? 0,
    validationWarningCount: graph.validation?.summary.warnings ?? 0,
    ...(graph.provenance.visibility
      ? {
          visibilityMode: graph.provenance.visibility.mode,
          hiddenNodeCount: graph.provenance.visibility.hiddenNodes,
          hiddenEdgeCount: graph.provenance.visibility.hiddenEdges
        }
      : {}),
    topNodeKinds: assetGraphKindCounts(graph.summary.byKind, maxItems),
    topEdgeKinds: assetGraphKindCounts(graph.summary.byEdgeKind, maxItems),
    nodes: graph.nodes.slice(0, maxItems).map(assetGraphNodeSummary),
    edges: graph.edges.slice(0, maxItems).map(assetGraphEdgeSummary),
    diagnostics: graph.provenance.diagnostics.slice(0, maxItems)
  };
}

export * from "./platform_agent_awareness_platform_catalog_summaries.js";
