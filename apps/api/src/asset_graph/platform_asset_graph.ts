import type {
  PlatformAssetGraphStorageKernelMetadata,
  PlatformAssetGraphMaterializedResponse,
  PlatformAssetGraphPersistenceProvenance,
  PlatformAssetGraphQueryScope,
  PlatformAssetGraphResponse,
  PlatformAssetKind
} from "#shared/asset-graph";
import type { PlatformApplicationReferenceKind, PlatformApplicationSummary } from "#shared/applications";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import {
  platformDatasetKernelMetadataFromObjectProvider,
  platformDatasetKernelDatasetRefFromAssetGraph,
  platformDatasetKernelAssetGraphStorageMetadata as assetGraphStorageMetadata,
  platformDatasetKernelAssetGraphWithActiveView,
  platformDatasetKernelAssetGraphWithKernelRead,
  type PlatformDatasetKernelActiveView,
  type PlatformDatasetKernelSourceRef,
  type PlatformDatasetKernelTransactionProjectionReadModel,
  platformDatasetKernelWriteProjectionFromAssetGraphSnapshot
} from "#shared/platform-dataset-kernel";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../core/persistence/platform_dataset_kernel_read_planner.js";
import { mapWithConcurrency } from "../core/limits/platform_concurrency.js";
import {
  type PlatformDatasetKernelProjectionPublishResult
} from "../core/persistence/platform_dataset_kernel_projection_writer.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { dataConnectionSourceInstanceId } from "../data_connection/sync/lineage.js";
import { persistenceNamespace } from "../core/persistence/platform_persistence_helpers.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import { DEFAULT_PROJECT_RESOURCE_TYPES } from "../platform/projects/resources/platform_project_resource_types.js";
import { platformTenantScope, type PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { resolveOntologyObjectTypeEndpointId } from "../ontology/registry/platform_ontology_endpoints.js";
import { parseOntologyProjectDatasetDataSourceId } from "../ontology/registry/platform_ontology_dataset_sources.js";
import {
  boundedAssetGraphLimit,
  PlatformAssetGraphBuilder
} from "./platform_asset_graph_builder.js";
import {
  platformAssetGraphPersistedSnapshot,
  platformAssetGraphSnapshotWriteOperation
} from "./platform_asset_graph_persistence.js";
import { addRuntimeAssetGraphNodes } from "./platform_asset_graph_runtime_projection.js";

export interface PlatformAssetGraphOptions {
  locale?: string;
  limit?: number;
  projectScope?: PlatformProjectContextFilters & PlatformTenantScope;
  objectSetAccess?: PlatformObjectSetAccessRequest & PlatformTenantScope;
  scope?: PlatformAssetGraphQueryScope;
  persist?: boolean;
}

export const PLATFORM_ASSET_GRAPH_RESOURCE_SCOPE_CONCURRENCY = 8;

function applicationReferenceKindToAssetKind(kind: PlatformApplicationReferenceKind): PlatformAssetKind {
  switch (kind) {
    case "ontology_object_type":
      return "ontology_object_type";
    case "saved_object_set":
      return "saved_object_set";
    case "action_type":
      return "action_type";
    case "tool":
      return "tool";
  }
}

type AssetRouteScope = {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
};

function assetRoute(section: string, scope: AssetRouteScope = {}, values: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams({ section });
  for (const [key, value] of Object.entries({ ...scope, ...values })) {
    if (value?.trim()) params.set(key, value.trim());
  }
  return `/foundry/?${params.toString()}`;
}

function ontologyScope(value: AssetRouteScope & { projectBinding?: AssetRouteScope }): AssetRouteScope {
  return {
    projectId: value.projectId ?? value.projectBinding?.projectId,
    resourceId: value.resourceId ?? value.projectBinding?.resourceId,
    resourceType: value.resourceType ?? value.projectBinding?.resourceType,
    resourceName: value.resourceName ?? value.projectBinding?.resourceName
  };
}

function projectResourceRoute(scope: AssetRouteScope): string | undefined {
  if (!scope.projectId || !scope.resourceId || !scope.resourceType) return undefined;
  const resourceType = DEFAULT_PROJECT_RESOURCE_TYPES.find((candidate) => candidate.id === scope.resourceType);
  return assetRoute(resourceType?.section ?? "files", scope);
}

function dataConnectionRoute(
  sourceId: string | undefined,
  projectId: string | undefined,
  syncId?: string,
  sourceTab: "overview" | "editSyncs" | "logs" = syncId ? "editSyncs" : "overview"
): string | undefined {
  if (!sourceId) return undefined;
  return assetRoute("dataConnection", { projectId }, { sourceId, sourceTab, syncId });
}

function dataConnectionProjectId(
  bindings: Array<{ projectId: string }> | undefined,
  requestedProjectId: string | undefined
): string | undefined {
  return bindings?.find((binding) => binding.projectId === requestedProjectId)?.projectId
    ?? bindings?.[0]?.projectId
    ?? requestedProjectId;
}

function platformApplicationRoute(application: PlatformApplicationSummary): string {
  const scope: AssetRouteScope = {
    projectId: application.projectBinding?.projectId ?? application.projectId,
    resourceId: application.projectBinding?.resourceId ?? application.resourceId,
    resourceType: application.projectBinding?.resourceType ?? application.resourceType
  };
  if (application.producer === "workshop") {
    return assetRoute("workshop", scope, {
      workshopAppId: application.producerAppId,
      workshopView: "published"
    });
  }
  if (application.producer === "agent") {
    return assetRoute("agentStudio", scope, {
      agentId: application.producerAppId,
      agentView: "run"
    });
  }
  return application.source.route.startsWith("/foundry/")
    ? application.source.route
    : assetRoute("files", scope);
}

function diagnosticMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function withAssetGraphPersistence(
  graph: PlatformAssetGraphResponse,
  persistence: PlatformAssetGraphPersistenceProvenance
): PlatformAssetGraphResponse {
  return {
    ...graph,
    storage: graph.storage ?? assetGraphStorageMetadata({
      source: "asset_graph_materialized_graph",
      generatedAt: graph.generatedAt,
      ...(persistence.snapshotId ? { snapshotId: persistence.snapshotId } : {})
    }),
    provenance: {
      ...graph.provenance,
      persistence
    }
  };
}

export function withAssetGraphActiveView(
  graph: PlatformAssetGraphResponse,
  activeView: PlatformDatasetKernelActiveView | undefined
): PlatformAssetGraphResponse {
  return platformDatasetKernelAssetGraphWithActiveView(graph, activeView);
}

export function withAssetGraphKernelRead(
  graph: PlatformAssetGraphResponse,
  kernelRead: PlatformAssetGraphStorageKernelMetadata["kernelRead"] | undefined
): PlatformAssetGraphResponse {
  return platformDatasetKernelAssetGraphWithKernelRead(graph, kernelRead);
}

export function platformAssetGraphCommitGatewayWriteProjection(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel
): PlatformDatasetKernelTransactionProjectionReadModel {
  const transaction = writeProjection.transactions[0];
  if (!transaction || writeProjection.projectionPlan.provider !== "asset_graph") {
    return writeProjection;
  }
  const transactionSource = transaction.source;
  const normalizeSource = <T extends PlatformDatasetKernelSourceRef>(source: T): T => ({
    ...source,
    sourceSystem: transactionSource.sourceSystem,
    runId: transactionSource.runId
  } as T);
  const normalizeLineage = <T extends { upstream: typeof writeProjection.lineage.upstream }>(lineage: T): T => ({
    ...lineage,
    upstream: uniqueAssetGraphSources(lineage.upstream.map((source) =>
      source.provider === transactionSource.provider ? normalizeSource(source) : source
    ))
  });
  return {
    ...writeProjection,
    rowEvents: writeProjection.rowEvents.map((rowEvent) => ({
      ...rowEvent,
      source: normalizeSource(rowEvent.source),
      lineage: rowEvent.lineage ? normalizeLineage(rowEvent.lineage) : rowEvent.lineage
    })),
    lineage: normalizeLineage(writeProjection.lineage)
  };
}

function platformAssetGraphMaterializedResponse(
  graph: PlatformAssetGraphResponse,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  publishReceipt: NonNullable<PlatformDatasetKernelProjectionPublishResult["receipt"]>
): PlatformAssetGraphMaterializedResponse {
  if (!graph.storage?.activeView) {
    throw new Error("Materialized Asset Graph responses require a DatasetKernel active view");
  }
  if (!publishReceipt.activeView) {
    throw new Error("Materialized Asset Graph responses require a DatasetKernel publish receipt");
  }
  return {
    ...graph,
    storage: {
      ...graph.storage,
      activeView: graph.storage.activeView
    },
    writeProjection,
    publishReceipt,
    activeView: graph.storage.activeView
  };
}

function uniqueAssetGraphSources<T extends PlatformDatasetKernelSourceRef>(
  sources: T[]
): T[] {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key = [
      source.provider,
      source.sourceId,
      source.sourceSystem ?? "",
      source.runId ?? ""
    ].join("\0");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function assetGraphPrimitiveActiveView(
  runtime: PlatformRuntime,
  tenant: PlatformTenantScope = {}
): Promise<PlatformDatasetKernelActiveView | undefined> {
  return (await assetGraphPrimitiveRead(runtime, tenant)).activeView;
}

export interface AssetGraphPrimitiveRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformAssetGraphStorageKernelMetadata["kernelRead"];
}

interface AssetGraphPrimitiveReadOptions extends PlatformTenantScope {
  transactionId?: string;
}

export async function assetGraphPrimitiveRead(
  runtime: PlatformRuntime,
  options: AssetGraphPrimitiveReadOptions = {}
): Promise<AssetGraphPrimitiveRead> {
  const persistence = runtime.services.persistence;
  if (!persistence) return {};
  const dataset = platformDatasetKernelDatasetRefFromAssetGraph(runtime.id);
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    dataset,
    {
      namespace: persistenceNamespace(runtime.id),
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
      ...(options.spaceId ? { spaceId: options.spaceId } : {}),
      ...(options.transactionId ? { transactionId: options.transactionId } : {}),
      limit: 1
    },
    { proofMode: "projection_head" }
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  return {
    ...(readResult.read.status === "ready" && readResult.read.activeView ? { activeView: readResult.read.activeView } : {}),
    kernelRead: assetGraphDatasetKernelReadDiagnostic(readResult)
  };
}

function assetGraphDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): NonNullable<PlatformAssetGraphStorageKernelMetadata["kernelRead"]> {
  return {
    kind: "platform_asset_graph_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep ? { failedProofStep: result.failedProofStep } : {}),
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {})
  };
}

export async function buildPlatformAssetGraph(
  runtime: PlatformRuntime,
  options: PlatformAssetGraphOptions = {}
): Promise<PlatformAssetGraphResponse> {
  const locale = options.locale ?? "en-US";
  const limit = boundedAssetGraphLimit(options.limit);
  const graph = new PlatformAssetGraphBuilder(locale);
  const diagnostics: string[] = [];
  const services = runtime.services;
  const metadata = await runtime.metadata().catch((error) => {
    diagnostics.push(`runtime metadata unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });

  addRuntimeAssetGraphNodes(graph, runtime, metadata);

  const ontology = services.ontology?.registry(options.projectScope);
  if (!ontology) diagnostics.push("ontology registry unavailable; ontology graph nodes are sparse");
  const ontologyDataSourceById = new Map((ontology?.dataSources ?? []).map((source) => [source.id, source]));
  const resolvedOntologyDataSourceScopes = new Map<string, AssetRouteScope>();
  await mapWithConcurrency(
    ontology?.dataSources ?? [],
    PLATFORM_ASSET_GRAPH_RESOURCE_SCOPE_CONCURRENCY,
    async (source) => {
      const declaredScope = ontologyScope(source);
      if (declaredScope.projectId && declaredScope.resourceId && declaredScope.resourceType) {
        resolvedOntologyDataSourceScopes.set(source.id, declaredScope);
        return;
      }
      const datasetBinding = parseOntologyProjectDatasetDataSourceId(source.id);
      if (!datasetBinding) {
        resolvedOntologyDataSourceScopes.set(source.id, declaredScope);
        return;
      }
      const fallbackScope: AssetRouteScope = {
        ...declaredScope,
        projectId: declaredScope.projectId ?? datasetBinding.projectId,
        resourceId: declaredScope.resourceId ?? datasetBinding.resourceId
      };
      if (!services.projects?.getResource) {
        resolvedOntologyDataSourceScopes.set(source.id, fallbackScope);
        return;
      }
      try {
        const resource = (await services.projects.getResource(datasetBinding.projectId, datasetBinding.resourceId, {
          ...(options.objectSetAccess?.principal?.id ? { actor: options.objectSetAccess.principal.id } : {}),
          ...(options.objectSetAccess?.principal?.groups ? { actorGroups: options.objectSetAccess.principal.groups } : {}),
          ...(options.projectScope?.organizationId ? { organizationId: options.projectScope.organizationId } : {}),
          ...(options.projectScope?.spaceId ? { spaceId: options.projectScope.spaceId } : {})
        })).resource;
        resolvedOntologyDataSourceScopes.set(source.id, {
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          resourceType: resource.resourceType,
          resourceName: resource.name
        });
      } catch (error) {
        diagnostics.push(`project resource scope unavailable for ontology data source ${source.id}: ${error instanceof Error ? error.message : String(error)}`);
        resolvedOntologyDataSourceScopes.set(source.id, fallbackScope);
      }
    }
  );
  const ontologyObjectTypeEndpointId = (endpoint: string) =>
    resolveOntologyObjectTypeEndpointId(ontology?.objectTypes ?? [], endpoint) ?? endpoint;
  for (const source of ontology?.dataSources ?? []) {
    const sourceScope = resolvedOntologyDataSourceScopes.get(source.id) ?? ontologyScope(source);
    graph.addNode({
      kind: "ontology_data_source",
      sourceId: source.id,
      label: graph.text(source.label) ?? source.id,
      description: graph.text(source.description),
      status: source.status,
      icon: "database",
      route: projectResourceRoute(sourceScope) ?? assetRoute("ontology", sourceScope, { ontologyResourceCategory: "sourceMappings" }),
      source: "ontology.registry",
      metadata: {
        kind: source.kind,
        evidence: source.evidence,
        ...(sourceScope.projectId ? { projectId: sourceScope.projectId } : {}),
        ...(sourceScope.resourceId ? { resourceId: sourceScope.resourceId } : {}),
        ...(sourceScope.resourceType ? { resourceType: sourceScope.resourceType } : {})
      }
    });
  }
  for (const objectType of ontology?.objectTypes ?? []) {
    const objectTypeScope = ontologyScope(objectType);
    const objectNode = graph.addNode({
      kind: "ontology_object_type",
      sourceId: objectType.id,
      label: graph.text(objectType.label) ?? objectType.id,
      description: graph.text(objectType.description),
      status: "ready",
      icon: "cube",
      route: assetRoute("ontology", objectTypeScope, { objectTypeId: objectType.id }),
      source: "ontology.registry",
      metadata: {
        category: objectType.category,
        properties: objectType.properties.length,
        tools: objectType.tools.length,
        dataSources: objectType.dataSources.length,
        ...(objectTypeScope.projectId ? { projectId: objectTypeScope.projectId } : {}),
        ...(objectTypeScope.resourceId ? { resourceId: objectTypeScope.resourceId } : {}),
        ...(objectTypeScope.resourceType ? { resourceType: objectTypeScope.resourceType } : {}),
        ...(typeof objectType.sampleCount === "number" ? { sampleCount: objectType.sampleCount } : {})
      }
    });
    for (const id of objectType.dataSources) graph.connect(objectNode, "ontology_data_source", id, "backs", "ontology.registry", "backing data source");
    for (const id of objectType.tools) graph.connect(objectNode, "tool", id, "uses", "ontology.registry", "object tool");
  }
  for (const link of ontology?.links ?? []) {
    const linkNode = graph.addNode({
      kind: "ontology_link_type",
      sourceId: link.id,
      label: graph.text(link.label) ?? link.id,
      description: graph.text(link.description),
      status: link.implemented ? "ready" : "planned",
      icon: "git-merge",
      source: "ontology.registry",
      metadata: {
        cardinality: link.cardinality,
        implemented: link.implemented,
        dataSources: link.dataSources.length,
        resolverTools: link.resolverTools.length,
        ...(typeof link.sampleCount === "number" ? { sampleCount: link.sampleCount } : {})
      }
    });
    graph.connect(linkNode, "ontology_object_type", ontologyObjectTypeEndpointId(link.from), "connects", "ontology.registry", "from");
    graph.connect(linkNode, "ontology_object_type", ontologyObjectTypeEndpointId(link.to), "connects", "ontology.registry", "to");
    for (const id of link.dataSources) graph.connect(linkNode, "ontology_data_source", id, "backs", "ontology.registry", "backing data source");
    for (const id of link.resolverTools) graph.connect(linkNode, "tool", id, "uses", "ontology.registry", "resolver tool");
  }
  for (const pattern of ontology?.queryPatterns ?? []) {
    const patternNode = graph.addNode({
      kind: "ontology_query_pattern",
      sourceId: pattern.id,
      label: graph.text(pattern.label) ?? pattern.id,
      description: graph.text(pattern.description),
      status: pattern.status,
      icon: "search-template",
      source: "ontology.registry",
      metadata: {
        startTypes: pattern.startTypes.length,
        traverses: pattern.traverses.length,
        tools: pattern.tools.length,
        scenarios: pattern.scenarioIds.length
      }
    });
    for (const id of pattern.startTypes) graph.connect(patternNode, "ontology_object_type", ontologyObjectTypeEndpointId(id), "binds", "ontology.registry", "start type");
    for (const id of pattern.traverses) graph.connect(patternNode, "ontology_link_type", id, "traverses", "ontology.registry", "traverses");
    for (const id of pattern.tools) graph.connect(patternNode, "tool", id, "uses", "ontology.registry", "query tool");
    for (const id of pattern.scenarioIds) graph.connect(patternNode, "scenario", id, "surfaces", "ontology.registry", "scenario");
  }

  const actionRegistry = services.actions?.registryForScope
    ? services.actions.registryForScope(options.projectScope)
    : services.actions?.registry();
  if (!actionRegistry) diagnostics.push("action registry unavailable; action graph nodes are sparse");
  for (const action of actionRegistry?.actionTypes ?? []) {
    const actionNode = graph.addNode({
      kind: "action_type",
      sourceId: action.id,
      label: action.title,
      description: action.description,
      status: action.executionMode,
      icon: "endorsed",
      source: "actions.registry",
      metadata: {
        version: action.version,
        riskLevel: action.riskLevel,
        approvalRequired: action.approvalRequired,
        parameters: action.parameters.length,
        effects: action.effects.length,
        requiredToolboxes: action.requiredToolboxes.length
      }
    });
    graph.connect(actionNode, "ontology_object_type", action.ontology.primaryObjectType, "binds", "actions.registry", "primary object");
    for (const id of action.ontology.affectedObjectTypes) graph.connect(actionNode, "ontology_object_type", id, "references", "actions.registry", "affected object");
    for (const id of action.ontology.effectObjectTypes) graph.connect(actionNode, "ontology_object_type", id, "produces", "actions.registry", "effect object");
    for (const effect of action.effects) graph.connect(actionNode, "ontology_object_type", effect.target, "produces", "actions.registry", effect.kind);
    for (const id of action.requiredToolboxes) graph.connect(actionNode, "toolbox", id, "uses", "actions.registry", "required toolbox");
  }

  if (!services.tools) diagnostics.push("tool registry unavailable; tool graph nodes are sparse");
  for (const toolbox of services.tools?.listToolboxes() ?? []) {
    const toolboxNode = graph.addNode({
      kind: "toolbox",
      sourceId: toolbox.id,
      label: toolbox.title,
      description: toolbox.summary,
      status: toolbox.permission,
      icon: "box",
      source: "tools.registry",
      metadata: {
        permission: toolbox.permission,
        toolCount: toolbox.toolCount,
        categories: toolbox.categories
      }
    });
    const toolboxTools = services.tools?.listByToolbox(toolbox.id)?.tools ?? [];
    for (const tool of toolboxTools) {
      const toolNode = graph.addNode({
        kind: "tool",
        sourceId: tool.name,
        label: tool.name,
        description: tool.description,
        status: tool.permission,
        icon: "wrench",
        source: "tools.registry",
        metadata: {
          permission: tool.permission,
          category: tool.category
        }
      });
      graph.addEdge({
        from: toolboxNode,
        to: toolNode,
        kind: "contains",
        source: "tools.registry",
        label: "tool",
        required: true
      });
    }
  }

  const dataConnection = await services.dataConnection?.registry(options.projectScope).catch((error) => {
    diagnostics.push(`data connection registry unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  const sourceInstancesBySourceId = new Map(
    (dataConnection?.sourceInstances ?? []).map((instance) => [instance.sourceId, instance])
  );
  const sourceHealthRecords = await services.dataConnection?.listSourceHealthRecords?.(limit, options.projectScope).catch((error) => {
    diagnostics.push(`data connection source health records unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  const latestHealthRecordBySourceId = new Map<string, string>();
  for (const record of sourceHealthRecords?.healthRecords ?? []) {
    if (!latestHealthRecordBySourceId.has(record.sourceId)) {
      latestHealthRecordBySourceId.set(record.sourceId, record.healthRecordId);
    }
  }
  for (const source of dataConnection?.sources ?? []) {
    const sourceProjectId = dataConnectionProjectId(source.projectBindings, options.projectScope?.projectId);
    const sourceNode = graph.addNode({
      kind: "data_connection_source",
      sourceId: source.id,
      label: source.name,
      description: source.description,
      status: source.status,
      icon: "database",
      route: dataConnectionRoute(source.id, sourceProjectId),
      source: "data-connection.registry",
      metadata: {
        kind: source.kind,
        runtime: source.runtime,
        system: source.system,
        owner: source.owner,
        authMode: source.authMode
      }
    });
    for (const id of source.ontologyDataSources) graph.connect(sourceNode, "ontology_data_source", id, "backs", "data-connection.registry", "ontology data source");
    graph.connect(
      sourceNode,
      "data_connection_source_instance",
      sourceInstancesBySourceId.get(source.id)?.instanceId ?? dataConnectionSourceInstanceId(source.id),
      "contains",
      "data-connection.registry",
      "source instance"
    );
    graph.connect(
      sourceNode,
      "data_connection_source_health_record",
      latestHealthRecordBySourceId.get(source.id),
      "contains",
      "data-connection.registry",
      "latest health"
    );
    for (const id of source.capabilities) graph.connect(sourceNode, "business_capability", id, "surfaces", "data-connection.registry", "capability");
    for (const id of source.syncIds) graph.connect(sourceNode, "data_connection_sync", id, "contains", "data-connection.registry", "sync");
    for (const id of source.agentIds) graph.connect(sourceNode, "data_connection_agent", id, "contains", "data-connection.registry", "agent");
    for (const id of source.webhookIds) graph.connect(sourceNode, "data_connection_webhook", id, "contains", "data-connection.registry", "webhook");
  }
  for (const instance of dataConnection?.sourceInstances ?? []) {
    const instanceProjectId = dataConnectionProjectId(instance.projectBindings, options.projectScope?.projectId);
    const instanceNode = graph.addNode({
      kind: "data_connection_source_instance",
      sourceId: instance.instanceId,
      label: instance.sourceName,
      description: `${instance.system} source instance for ${instance.sourceId}`,
      status: instance.status,
      icon: "key",
      route: dataConnectionRoute(instance.sourceId, instanceProjectId),
      source: "data-connection.registry",
      visibility: "restricted",
      metadata: {
        sourceId: instance.sourceId,
        runtime: instance.runtime,
        system: instance.system,
        owner: instance.owner,
        authMode: instance.authMode,
        credentialMode: instance.credentialBoundary.mode,
        credentialConfigured: instance.credentialBoundary.configured,
        configurationMode: instance.provenance.configurationMode,
        updatedAt: instance.updatedAt
      }
    });
    graph.connect(instanceNode, "data_connection_source", instance.sourceId, "depends_on", "data-connection.registry", "source");
    for (const id of instance.ontologyDataSources) graph.connect(instanceNode, "ontology_data_source", id, "backs", "data-connection.registry", "ontology data source");
    for (const id of instance.syncIds) graph.connect(instanceNode, "data_connection_sync", id, "contains", "data-connection.registry", "sync");
  }
  for (const record of sourceHealthRecords?.healthRecords ?? []) {
    const healthNode = graph.addNode({
      kind: "data_connection_source_health_record",
      sourceId: record.healthRecordId,
      label: `${record.sourceName} health`,
      description: record.summary ?? `Health record for ${record.sourceId}`,
      status: record.status,
      icon: "pulse",
      route: dataConnectionRoute(record.sourceId, options.projectScope?.projectId, undefined, "logs"),
      source: "data-connection.registry",
      visibility: "restricted",
      metadata: {
        sourceId: record.sourceId,
        sourceInstanceId: record.sourceInstanceId,
        runtime: record.runtime,
        system: record.system,
        configured: record.configured,
        checkedAt: record.checkedAt,
        evidence: record.provenance.evidence,
        diagnostics: record.diagnostics.slice(0, 5)
      }
    });
    graph.connect(healthNode, "data_connection_source", record.sourceId, "depends_on", "data-connection.registry", "source");
    graph.connect(healthNode, "data_connection_source_instance", record.sourceInstanceId, "depends_on", "data-connection.registry", "source instance");
    for (const id of record.ontologyDataSources) graph.connect(healthNode, "ontology_data_source", id, "backs", "data-connection.registry", "ontology data source");
    for (const id of record.syncIds) graph.connect(healthNode, "data_connection_sync", id, "references", "data-connection.registry", "sync");
  }
  for (const sync of dataConnection?.syncs ?? []) {
    const syncNode = graph.addNode({
      kind: "data_connection_sync",
      sourceId: sync.id,
      label: sync.name,
      description: sync.description,
      status: sync.status,
      icon: "refresh",
      route: dataConnectionRoute(sync.sourceId, options.projectScope?.projectId, sync.id),
      source: "data-connection.registry",
      metadata: {
        mode: sync.mode,
        target: sync.target,
        schedule: sync.schedule,
        ...(typeof sync.rows === "number" ? { rows: sync.rows } : {})
      }
    });
    graph.connect(syncNode, "data_connection_source", sync.sourceId, "depends_on", "data-connection.registry", "source");
    graph.connect(syncNode, "data_connection_source_instance", dataConnectionSourceInstanceId(sync.sourceId), "depends_on", "data-connection.registry", "source instance");
    for (const id of sync.tools) graph.connect(syncNode, "tool", id, "uses", "data-connection.registry", "sync tool");
  }
  const syncSnapshots = await services.dataConnection?.listSyncSnapshots?.(limit).catch((error) => {
    diagnostics.push(`data connection sync snapshots unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  const latestSyncSnapshotBySyncId = new Map<string, string>();
  for (const snapshot of syncSnapshots?.items ?? []) {
    if (!latestSyncSnapshotBySyncId.has(snapshot.syncId)) {
      latestSyncSnapshotBySyncId.set(snapshot.syncId, snapshot.snapshotId);
    }
    const snapshotNode = graph.addNode({
      kind: "data_connection_sync_snapshot",
      sourceId: snapshot.snapshotId,
      label: `${snapshot.syncName} snapshot`,
      description: `Materialized ${snapshot.mode} sync snapshot for ${snapshot.target}`,
      status: snapshot.status,
      icon: "camera",
      route: dataConnectionRoute(snapshot.sourceId, options.projectScope?.projectId, snapshot.syncId),
      source: "data-connection.registry",
      visibility: "restricted",
      metadata: {
        runId: snapshot.runId,
        syncId: snapshot.syncId,
        sourceId: snapshot.sourceId,
        sourceInstanceId: snapshot.sourceInstanceId,
        mode: snapshot.mode,
        target: snapshot.target,
        dryRun: snapshot.dryRun,
        ...(typeof snapshot.rows === "number" ? { rows: snapshot.rows } : {}),
        schemaDigest: snapshot.schemaDigest,
        contentDigest: snapshot.contentDigest,
        providerVersion: snapshot.providerVersion,
        finishedAt: snapshot.finishedAt
      }
    });
    graph.connect(snapshotNode, "data_connection_sync", snapshot.syncId, "depends_on", "data-connection.registry", "sync");
    graph.connect(snapshotNode, "data_connection_source_instance", snapshot.sourceInstanceId, "depends_on", "data-connection.registry", "source instance");
    for (const id of snapshot.ontologyDataSources) graph.connect(snapshotNode, "ontology_data_source", id, "backs", "data-connection.registry", "ontology data source");
  }
  for (const agent of dataConnection?.agents ?? []) {
    const agentNode = graph.addNode({
      kind: "data_connection_agent",
      sourceId: agent.id,
      label: agent.name,
      status: agent.status,
      icon: "cloud-server",
      source: "data-connection.registry",
      metadata: {
        runtime: agent.runtime,
        host: agent.host,
        capabilities: agent.capabilities
      }
    });
    graph.connect(agentNode, "data_connection_source", agent.sourceId, "depends_on", "data-connection.registry", "source");
  }
  for (const webhook of dataConnection?.webhooks ?? []) {
    const webhookNode = graph.addNode({
      kind: "data_connection_webhook",
      sourceId: webhook.id,
      label: webhook.name,
      description: webhook.description,
      status: webhook.status,
      icon: "send-message",
      source: "data-connection.registry",
      metadata: {
        direction: webhook.direction,
        endpointPolicy: webhook.endpointPolicy
      }
    });
    graph.connect(webhookNode, "data_connection_source", webhook.sourceId, "depends_on", "data-connection.registry", "source");
    for (const id of webhook.actionTypes) graph.connect(webhookNode, "action_type", id, "triggers", "data-connection.registry", "triggered action");
  }

  const objectProviders = await services.objects?.providers?.(options.projectScope).catch((error) => {
    diagnostics.push(`object provider registry unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  for (const provider of objectProviders?.providers ?? []) {
    const lineage = provider.lineage;
    const kernel = platformDatasetKernelMetadataFromObjectProvider(provider);
    const providerDataSourceScope = ontologyDataSourceById.has(provider.dataSourceId)
      ? resolvedOntologyDataSourceScopes.get(provider.dataSourceId) ?? ontologyScope(ontologyDataSourceById.get(provider.dataSourceId)!)
      : {};
    const providerNode = graph.addNode({
      kind: "object_provider",
      sourceId: provider.id,
      label: provider.id,
      description: `Materializes ${provider.objectTypeId} from ${provider.dataSourceId}`,
      status: provider.mode,
      icon: "database",
      route: projectResourceRoute(providerDataSourceScope)
        ?? dataConnectionRoute(lineage?.dataConnectionSourceId, options.projectScope?.projectId),
      source: "objects.providers",
      visibility: "restricted",
      metadata: {
        objectTypeId: provider.objectTypeId,
        dataSourceId: provider.dataSourceId,
        mode: provider.mode,
        primaryKey: provider.primaryKey,
        displayField: provider.displayField,
        links: provider.links.map((link) => link.linkTypeId),
        ...(providerDataSourceScope.projectId ? { projectId: providerDataSourceScope.projectId } : {}),
        ...(providerDataSourceScope.resourceId ? { resourceId: providerDataSourceScope.resourceId } : {}),
        ...(providerDataSourceScope.resourceType ? { resourceType: providerDataSourceScope.resourceType } : {}),
        ...(lineage?.dataConnectionSourceId ? { dataConnectionSourceId: lineage.dataConnectionSourceId } : {}),
        ...(lineage?.sourceInstanceId ? { sourceInstanceId: lineage.sourceInstanceId } : {}),
        ...(lineage?.syncIds?.length ? { syncIds: lineage.syncIds } : {}),
        ...(lineage?.latestSyncSnapshotId ? { latestSyncSnapshotId: lineage.latestSyncSnapshotId } : {}),
        ...(lineage?.providerVersion ? { providerVersion: lineage.providerVersion } : {}),
        ...(lineage?.pluginId ? { pluginId: lineage.pluginId } : {})
      },
      ...(kernel ? { kernel } : {})
    });
    const sourceInstanceRoute = projectResourceRoute(providerDataSourceScope)
      ?? dataConnectionRoute(lineage?.dataConnectionSourceId, options.projectScope?.projectId);
    if (lineage?.sourceInstanceId && sourceInstanceRoute) {
      graph.addNode({
        kind: "data_connection_source_instance",
        sourceId: lineage.sourceInstanceId,
        label: lineage.sourceInstanceId,
        icon: "key",
        route: sourceInstanceRoute,
        source: "objects.providers",
        visibility: "restricted",
        metadata: {
          ...(lineage.dataConnectionSourceId ? { sourceId: lineage.dataConnectionSourceId } : {}),
          ...(providerDataSourceScope.projectId ? { projectId: providerDataSourceScope.projectId } : {}),
          ...(providerDataSourceScope.resourceId ? { resourceId: providerDataSourceScope.resourceId } : {}),
          ...(providerDataSourceScope.resourceType ? { resourceType: providerDataSourceScope.resourceType } : {})
        }
      });
    }
    graph.connect(providerNode, "ontology_object_type", provider.objectTypeId, "depends_on", "objects.providers", "object type");
    graph.connect(providerNode, "ontology_data_source", provider.dataSourceId, "backs", "objects.providers", "ontology data source");
    graph.connect(providerNode, "data_connection_source", lineage?.dataConnectionSourceId, "depends_on", "objects.providers", "data connection source");
    graph.connect(providerNode, "data_connection_source_instance", lineage?.sourceInstanceId, "depends_on", "objects.providers", "source instance");
    for (const syncId of lineage?.syncIds ?? []) {
      graph.connect(providerNode, "data_connection_sync", syncId, "depends_on", "objects.providers", "sync");
      graph.connect(providerNode, "data_connection_sync_snapshot", latestSyncSnapshotBySyncId.get(syncId), "depends_on", "objects.providers", "latest sync snapshot", false);
    }
    graph.connect(providerNode, "data_connection_sync_snapshot", lineage?.latestSyncSnapshotId, "depends_on", "objects.providers", "declared sync snapshot", false);
  }

  const applications = await services.applications?.list({ limit, ...options.projectScope }).catch((error) => {
    diagnostics.push(`application registry unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  for (const app of applications?.apps ?? []) {
    const appNode = graph.addNode({
      kind: "platform_application",
      sourceId: app.applicationId,
      label: app.title,
      description: app.description,
      status: app.status,
      icon: app.producer === "agent" ? "chat" : "layout",
      route: platformApplicationRoute(app),
      source: "applications.registry",
      metadata: {
        producer: app.producer,
        producerAppId: app.producerAppId,
        projectId: app.projectId,
        ...(app.resourceId ? { resourceId: app.resourceId } : {}),
        ...(app.resourceType ? { resourceType: app.resourceType } : {}),
        version: app.version,
        publishedAt: app.publishedAt,
        assetReferences: app.assetReferences.length
      }
    });
    graph.connect(appNode, "business_capability", app.source.capabilityId, "depends_on", "applications.registry", "producer capability");
    for (const reference of app.assetReferences) {
      graph.connect(
        appNode,
        applicationReferenceKindToAssetKind(reference.kind),
        reference.id,
        "references",
        "applications.registry",
        reference.kind
      );
    }
  }

  const objectSets = await services.objects?.listSavedObjectSets?.(limit, options.objectSetAccess ?? {
    mode: "read",
    ...options.projectScope
  }).catch((error) => {
    diagnostics.push(`saved ObjectSet list unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  for (const objectSet of objectSets?.objectSets ?? []) {
    const objectSetNode = graph.addNode({
      kind: "saved_object_set",
      sourceId: objectSet.objectSetId,
      label: objectSet.name,
      description: objectSet.description,
      status: "saved",
      icon: "database",
      source: "objects.saved-object-sets",
      metadata: {
        total: objectSet.total,
        membershipVersion: objectSet.membershipVersion,
        ...(objectSet.lineageVersion ? { lineageVersion: objectSet.lineageVersion } : {}),
        ...(objectSet.lineage?.providerIds.length ? { providerIds: objectSet.lineage.providerIds } : {}),
        ...(objectSet.lineage?.dataConnectionSourceIds.length ? { dataConnectionSourceIds: objectSet.lineage.dataConnectionSourceIds } : {}),
        ...(objectSet.lineage?.sourceInstanceIds.length ? { sourceInstanceIds: objectSet.lineage.sourceInstanceIds } : {}),
        ...(objectSet.lineage?.syncIds.length ? { syncIds: objectSet.lineage.syncIds } : {}),
        ...(objectSet.lineage?.syncSnapshotIds.length ? { syncSnapshotIds: objectSet.lineage.syncSnapshotIds } : {}),
        ...(objectSet.lineage?.providerVersions.length ? { providerVersions: objectSet.lineage.providerVersions } : {}),
        savedAt: objectSet.savedAt,
        ...(objectSet.owner ? { owner: objectSet.owner } : {})
      }
    });
    graph.connect(objectSetNode, "ontology_object_type", objectSet.objectTypeId, "binds", "objects.saved-object-sets", "object type");
    for (const id of objectSet.lineage?.providerIds ?? []) graph.connect(objectSetNode, "object_provider", id, "depends_on", "objects.saved-object-sets", "object provider");
    for (const id of objectSet.lineage?.dataSourceIds ?? []) graph.connect(objectSetNode, "ontology_data_source", id, "backs", "objects.saved-object-sets", "ontology data source");
    for (const id of objectSet.lineage?.dataConnectionSourceIds ?? []) graph.connect(objectSetNode, "data_connection_source", id, "depends_on", "objects.saved-object-sets", "data connection source");
    for (const id of objectSet.lineage?.sourceInstanceIds ?? []) graph.connect(objectSetNode, "data_connection_source_instance", id, "depends_on", "objects.saved-object-sets", "source instance");
    for (const id of objectSet.lineage?.syncIds ?? []) graph.connect(objectSetNode, "data_connection_sync", id, "depends_on", "objects.saved-object-sets", "sync");
    for (const id of objectSet.lineage?.syncSnapshotIds ?? []) graph.connect(objectSetNode, "data_connection_sync_snapshot", id, "depends_on", "objects.saved-object-sets", "sync snapshot", false);
  }

  return graph.response(runtime.id, diagnostics);
}

export async function materializePlatformAssetGraph(
  runtime: PlatformRuntime,
  options: PlatformAssetGraphOptions = {}
): Promise<PlatformAssetGraphResponse> {
  const graph = await buildPlatformAssetGraph(runtime, options);
  const persistence = runtime.services.persistence;
  if (!options.persist || !persistence?.assetGraph) {
    return withAssetGraphPersistence(graph, { state: options.persist ? "disabled" : "skipped" });
  }

  try {
    await persistence.ready();
    const namespace = persistenceNamespace(runtime.id);
    const tenant = {
      ...(options.projectScope?.organizationId ? { organizationId: options.projectScope.organizationId } : {}),
      ...(options.projectScope?.spaceId ? { spaceId: options.projectScope.spaceId } : {})
    };
    const persisted = await (
      persistence.assetGraph.prepareSnapshot?.(namespace, graph) ?? platformAssetGraphPersistedSnapshot(graph)
    );
    const persistedGraph = withAssetGraphPersistence(graph, {
      state: "persisted",
      backend: persistence.status().backend,
      snapshotId: persisted.snapshotId,
      persistedAt: persisted.persistedAt,
      nodes: persisted.nodes,
      edges: persisted.edges
    });
    const writeProjection = platformAssetGraphCommitGatewayWriteProjection(
      platformDatasetKernelWriteProjectionFromAssetGraphSnapshot({
        snapshotId: persisted.snapshotId,
        persistedAt: persisted.persistedAt,
        runtimeId: persisted.runtimeId
      }, persistedGraph, {
        generatedAt: graph.generatedAt
      })
    );
    const existingPrimitiveRead = await assetGraphPrimitiveRead(runtime, {
      ...tenant,
      transactionId: writeProjection.activeView.transactionId
    });
    if (existingPrimitiveRead.activeView) {
      const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
        persistence,
        [],
        writeProjection,
        {
          namespace,
          ...tenant,
          alreadyPublishedActiveView: existingPrimitiveRead.activeView
        }
      );
      const confirmedProjectionPublish = confirmedAssetGraphProjectionPublish(
        projectionLedger,
        existingPrimitiveRead.activeView
      );
      const confirmedGraph = withAssetGraphKernelRead(
        withAssetGraphActiveView(persistedGraph, confirmedProjectionPublish.activeView),
        existingPrimitiveRead.kernelRead
      );
      return platformAssetGraphMaterializedResponse(
        confirmedGraph,
        writeProjection,
        confirmedProjectionPublish.publishReceipt
      );
    }
    const operations = [platformAssetGraphSnapshotWriteOperation(namespace, persisted, tenant)];
    const projectionLedger: PlatformDatasetKernelProjectionPublishResult =
      await commitPlatformDatasetKernelProjectionWriteBatch(persistence, operations, writeProjection, {
          namespace,
          ...tenant
        });
    const primitiveRead = await assetGraphPrimitiveRead(runtime, {
      ...tenant,
      transactionId: writeProjection.activeView.transactionId
    });
    const confirmedProjectionPublish = confirmedAssetGraphProjectionPublish(
      projectionLedger,
      primitiveRead.activeView
    );
    const confirmedGraph = withAssetGraphKernelRead(
      withAssetGraphActiveView(persistedGraph, confirmedProjectionPublish.activeView),
      primitiveRead.kernelRead
    );
    return platformAssetGraphMaterializedResponse(
      confirmedGraph,
      writeProjection,
      confirmedProjectionPublish.publishReceipt
    );
  } catch (error) {
    return withAssetGraphPersistence(
      {
        ...graph,
        provenance: {
          ...graph.provenance,
          diagnostics: [...graph.provenance.diagnostics, `asset graph persistence unavailable: ${diagnosticMessage(error)}`]
        }
      },
      {
        state: "error",
        backend: persistence.status().backend,
        error: diagnosticMessage(error)
      }
    );
  }
}

interface ConfirmedAssetGraphProjectionPublish {
  publishReceipt: NonNullable<PlatformDatasetKernelProjectionPublishResult["receipt"]>;
  activeView: PlatformDatasetKernelActiveView;
}

function confirmedAssetGraphProjectionPublish(
  result: PlatformDatasetKernelProjectionPublishResult,
  activeView: PlatformDatasetKernelActiveView | undefined
): ConfirmedAssetGraphProjectionPublish {
  const confirmedActiveView = activeView ?? result.activeView;
  if (!confirmedActiveView) {
    throw new Error("DatasetKernel Asset Graph materialization did not publish an active view");
  }
  if (!result.receipt?.activeView) {
    throw new Error("DatasetKernel Asset Graph materialization did not publish a receipt");
  }
  return {
    publishReceipt: result.receipt,
    activeView: confirmedActiveView
  };
}

export async function loadPlatformAssetGraphForQuery(
  runtime: PlatformRuntime,
  options: PlatformAssetGraphOptions = {}
): Promise<PlatformAssetGraphResponse> {
  const persistence = runtime.services.persistence;
  if (options.scope === "latest_persisted" && !options.projectScope?.projectId && persistence?.assetGraph) {
    try {
      await persistence.ready();
      const persisted = await persistence.assetGraph.readLatestSnapshot(
        persistenceNamespace(runtime.id),
        platformTenantScope(options.projectScope)
      );
      if (persisted) {
        const primitiveRead = await assetGraphPrimitiveRead(runtime, options.projectScope);
        const graph = withAssetGraphPersistence(persisted.graph, {
          state: "persisted",
          backend: persistence.status().backend,
          snapshotId: persisted.snapshotId,
          persistedAt: persisted.persistedAt,
          nodes: persisted.nodes,
          edges: persisted.edges
        });
        return withAssetGraphKernelRead(
          withAssetGraphActiveView(graph, primitiveRead.activeView),
          primitiveRead.kernelRead
        );
      }
    } catch (error) {
      const graph = await buildPlatformAssetGraph(runtime, options);
      return {
        ...graph,
        provenance: {
          ...graph.provenance,
          diagnostics: [
            ...graph.provenance.diagnostics,
            `latest persisted asset graph unavailable: ${diagnosticMessage(error)}`
          ],
          persistence: {
            state: "error",
            backend: persistence.status().backend,
            error: diagnosticMessage(error)
          }
        }
      };
    }
  }

  return buildPlatformAssetGraph(runtime, options);
}
