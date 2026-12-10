import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionStatus,
  DataConnectionSync
} from "#shared/data-connection";
import type {
  PipelineGraphEdge,
  PipelineGraphJoinDraft,
  PipelineGraphJoinTransform,
  PipelineGraphUnionDraft,
  PipelineGraphUnionTransform,
  PipelineGraphNode,
  PipelineGraphOutputPayload,
  PipelineJoinPreviewInputRequest,
  PipelineGraphRequest,
  PipelineGraphResponse,
  PipelineGraphTrainedModelDraft,
  PipelineGraphTrainedModelTransform
} from "#shared/pipeline";
import type {
  PlatformDataConnectionService,
  PlatformModelStudioService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { dataConnectionScopeDiagnostics } from "../../data_connection/scope/scope.js";
import { resolvePipelineModelReference } from "./model_reference.js";
import {
  pipelineOutputOperationalState,
  pipelineSourceOperationalState,
  pipelineSyncOperationalState
} from "./graph_operational_state.js";
import {
  pipelineConnectorSyncAliasCandidates,
  pipelineConnectorSyncAliases,
  pipelineConnectorSyncMaterializationSourceIds,
  preferredPipelineConnectorSyncMirrorCandidate
} from "../sync/connector_sync_aliases.js";
import { pipelinePreviewRowLimit } from "../preview/preview_limit.js";

type PipelineGraphScope = PlatformProjectContextFilters & DataConnectionProjectScope;

interface PipelineMirrorGraphOptions {
  mirrorDataset?: DataConnectionMirrorDatasetPersistence;
  namespace: string;
}

interface PipelineMirrorOutputSummary {
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  resourceId?: string;
  resourceType?: string;
  mirrorIds: string[];
  activeRowCount: number;
  latestUpdatedAt?: string;
  preferredSyncId?: string;
}

const sourceColumnX = 7;
const syncColumnX = 39.5;
const outputColumnX = 72;
const trainedModelColumnX = 45;
const nodeWidthPct = 18.5;
const nodeMinYPct = -60;
const nodeMaxYPct = 160;
const PIPELINE_MIRROR_GRAPH_ROW_SCAN_LIMIT = 1000;
const DEFAULT_PIPELINE_MIRROR_GRAPH_OPTIONS: PipelineMirrorGraphOptions = {
  namespace: "default"
};

function nowIso(): string {
  return new Date().toISOString();
}

function spreadLaneY(index: number, count: number, start: number, end: number): number {
  if (count <= 1) return (start + end) / 2;
  return start + ((end - start) / (count - 1)) * index;
}

function matchesQuery(query: string | undefined, ...values: unknown[]): boolean {
  const normalized = query?.trim().toLowerCase();
  if (!normalized) return true;
  return values.some((value) => {
    if (value === undefined || value === null) return false;
    return JSON.stringify(value).toLowerCase().includes(normalized);
  });
}

function worstStatus(statuses: DataConnectionStatus[]): DataConnectionStatus {
  if (statuses.includes("blocked")) return "blocked";
  if (statuses.includes("partial")) return "partial";
  if (statuses.includes("planned")) return "planned";
  return "ready";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function compactLabel(value: string, max = 24): string {
  return value.length > max ? `${value.slice(0, max - 1)}...` : value;
}

function stableHash(value: string): string {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(31, hash) + value.charCodeAt(index) | 0;
  }
  return Math.abs(hash).toString(36);
}

function normalizeTarget(sync: DataConnectionSync): string {
  return sync.target || "ontology_mapping";
}

function dataConnectionGraphScope(scope: PipelineGraphScope): PipelineGraphScope {
  if (scope.resourceType !== "data-pipeline") return scope;
  const { resourceId: _resourceId, resourceType: _resourceType, ...projectScope } = scope;
  return projectScope;
}

function latestTimestamp(values: Array<string | undefined>): string | undefined {
  const timestamps = values
    .map((value) => value ? Date.parse(value) : NaN)
    .filter(Number.isFinite);
  if (!timestamps.length) return undefined;
  return new Date(Math.max(...timestamps)).toISOString();
}

function mirrorRowMatchesSync(row: DataConnectionMirroredDatasetRowRecord, sync: DataConnectionSync): boolean {
  if (!pipelineConnectorSyncMaterializationSourceIds(sync).includes(row.sourceId)) return false;
  if (row.mirrorId.includes(sync.id)) return true;
  if (row.sourcePrimaryKey.includes(sync.id)) return true;
  const refs = new Set((sync.objectRefs ?? []).filter((ref) => ref && ref !== sync.sourceId));
  return Boolean(
    (row.targetObjectTypeId && refs.has(row.targetObjectTypeId))
    || (row.targetDatasetId && refs.has(row.targetDatasetId))
    || row.targetDatasetId === sync.target
    || row.targetObjectTypeId === sync.target
  );
}

async function mirrorRowsForSync(
  sync: DataConnectionSync,
  scope: PipelineGraphScope,
  options: PipelineMirrorGraphOptions,
  aliases: DataConnectionSync[] = []
): Promise<{ sync: DataConnectionSync; rows: DataConnectionMirroredDatasetRowRecord[] } | undefined> {
  if (!options.mirrorDataset || !scope.projectId) return undefined;
  const graphScope = dataConnectionGraphScope(scope);
  const candidates = [sync, ...aliases.filter((alias) => alias.id !== sync.id)];
  const materializedCandidates: Array<{
    sync: DataConnectionSync;
    rows: DataConnectionMirroredDatasetRowRecord[];
  }> = [];
  const scannedSourceIds = new Set<string>();
  for (const candidate of candidates) {
    const candidateRows: DataConnectionMirroredDatasetRowRecord[] = [];
    for (const sourceId of pipelineConnectorSyncMaterializationSourceIds(candidate)) {
      if (scannedSourceIds.has(sourceId)) continue;
      scannedSourceIds.add(sourceId);
      const page = await options.mirrorDataset.listRowsPage(options.namespace, {
        activeOnly: true,
        limit: PIPELINE_MIRROR_GRAPH_ROW_SCAN_LIMIT,
        filters: {
          projectId: graphScope.projectId,
          sourceId,
          ...(graphScope.organizationId ? { organizationId: graphScope.organizationId } : {}),
          ...(graphScope.spaceId ? { spaceId: graphScope.spaceId } : {})
        }
      });
      candidateRows.push(...page.rows.filter((row) => mirrorRowMatchesSync(row, candidate)));
    }
    materializedCandidates.push({
      sync: candidate,
      rows: candidateRows
    });
  }
  return preferredPipelineConnectorSyncMirrorCandidate(materializedCandidates);
}

async function mirrorOutputSummaries(
  syncs: DataConnectionSync[],
  scope: PipelineGraphScope,
  options: PipelineMirrorGraphOptions,
  aliasCandidates: DataConnectionSync[] = syncs
): Promise<Map<string, PipelineMirrorOutputSummary>> {
  const summaries = new Map<string, PipelineMirrorOutputSummary & {
    rowIds: Set<string>;
    mirrorIdSet: Set<string>;
    updatedAt: Array<string | undefined>;
    preferredSyncId?: string;
  }>();

  for (const sync of syncs) {
    const target = normalizeTarget(sync);
    const aliases = pipelineConnectorSyncAliasCandidates(sync, aliasCandidates);
    const selected = await mirrorRowsForSync(sync, scope, options, aliases);
    if (!selected?.rows.length) continue;
    const rows = selected.rows;
    const summary = summaries.get(target) ?? {
      mirrorIds: [],
      activeRowCount: 0,
      rowIds: new Set<string>(),
      mirrorIdSet: new Set<string>(),
      updatedAt: [],
      preferredSyncId: selected.sync.id
    };
    for (const row of rows) {
      summary.rowIds.add(row.rowId);
      summary.mirrorIdSet.add(row.mirrorId);
      summary.updatedAt.push(row.updatedAt);
      summary.targetDatasetId ??= row.targetDatasetId;
      summary.targetObjectTypeId ??= row.targetObjectTypeId;
      summary.resourceId ??= row.resourceId;
      summary.resourceType ??= row.resourceType;
    }
    summaries.set(target, summary);
  }

  return new Map([...summaries].map(([target, summary]) => [target, {
    ...(summary.targetDatasetId ? { targetDatasetId: summary.targetDatasetId } : {}),
    ...(summary.targetObjectTypeId ? { targetObjectTypeId: summary.targetObjectTypeId } : {}),
    ...(summary.resourceId ? { resourceId: summary.resourceId } : {}),
    ...(summary.resourceType ? { resourceType: summary.resourceType } : {}),
    ...(summary.preferredSyncId ? { preferredSyncId: summary.preferredSyncId } : {}),
    mirrorIds: [...summary.mirrorIdSet],
    activeRowCount: summary.rowIds.size,
    ...(latestTimestamp(summary.updatedAt) ? { latestUpdatedAt: latestTimestamp(summary.updatedAt) } : {})
  }]));
}

function mirrorOutputLabel(target: string, summary: PipelineMirrorOutputSummary | undefined): string {
  return summary?.targetObjectTypeId ?? summary?.targetDatasetId ?? target;
}

function mirrorOutputSubtitle(syncCount: number, summary: PipelineMirrorOutputSummary | undefined): string {
  const syncLabel = `${syncCount} sync contract${syncCount === 1 ? "" : "s"}`;
  if (!summary?.activeRowCount) return syncLabel;
  const rowLabel = `${summary.activeRowCount} active mirror row${summary.activeRowCount === 1 ? "" : "s"}`;
  return `${rowLabel} | ${syncLabel}`;
}

function preferMaterializedConnectorSyncs(
  syncs: DataConnectionSync[],
  mirrorSummaries: Map<string, PipelineMirrorOutputSummary>
): { syncs: DataConnectionSync[]; collapsed: number } {
  const groups: DataConnectionSync[][] = [];
  for (const sync of syncs) {
    const group = groups.find((candidate) => candidate.some((member) => pipelineConnectorSyncAliases(member, sync)));
    if (group) group.push(sync);
    else groups.push([sync]);
  }
  const selected = groups.flatMap((group) => {
    if (group.length === 1) return group;
    const materialized = group.filter((sync) => mirrorSummaries.has(normalizeTarget(sync)));
    if (!materialized.length) return group;
    return [materialized.sort((left, right) => {
      const leftSummary = mirrorSummaries.get(normalizeTarget(left));
      const rightSummary = mirrorSummaries.get(normalizeTarget(right));
      return Number(rightSummary?.preferredSyncId === right.id) - Number(leftSummary?.preferredSyncId === left.id)
        || (rightSummary?.latestUpdatedAt ?? "").localeCompare(leftSummary?.latestUpdatedAt ?? "")
        || (rightSummary?.activeRowCount ?? 0) - (leftSummary?.activeRowCount ?? 0)
        || left.id.localeCompare(right.id);
    })[0]!];
  });
  return { syncs: selected, collapsed: syncs.length - selected.length };
}

function graphNode(options: Omit<PipelineGraphNode, "provenance"> & {
  sourceContract: string;
  confidence: PipelineGraphNode["provenance"]["confidence"];
}): PipelineGraphNode {
  const { sourceContract, confidence, ...rest } = options;
  return {
    ...rest,
    provenance: {
      sourceContract,
      confidence
    }
  };
}

function graphEdge(options: Omit<PipelineGraphEdge, "provenance"> & {
  sourceContract: string;
  confidence: PipelineGraphEdge["provenance"]["confidence"];
}): PipelineGraphEdge {
  const { sourceContract, confidence, ...rest } = options;
  return {
    ...rest,
    provenance: {
      sourceContract,
      confidence
    }
  };
}

function sourceNodes(sources: DataConnectionSource[], limit: number): PipelineGraphNode[] {
  return sources.map((source, index) => {
    const operationalState = pipelineSourceOperationalState(source);
    return graphNode({
      id: `source:${source.id}`,
      kind: "source",
      label: source.name,
      subtitle: source.kind,
      status: !operationalState.runnable && source.status === "ready"
        ? "partial"
        : source.status,
      x: sourceColumnX,
      y: spreadLaneY(index, sources.length, 8, 88),
      sourceId: source.id,
      payload: source,
      operationalState,
      previewRequest: { nodeKind: "source", sourceId: source.id, limit },
      sourceContract: "data_connection.source",
      confidence: "declared"
    });
  });
}

function syncNodes(
  syncs: DataConnectionSync[],
  sources: DataConnectionSource[],
  limit: number,
  mirrorSummaries: Map<string, PipelineMirrorOutputSummary> = new Map()
): PipelineGraphNode[] {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  return syncs.map((sync, index) => {
    const operationalState = pipelineSyncOperationalState(
      sync,
      sourceById.get(sync.sourceId),
      mirrorSummaries.get(normalizeTarget(sync))
    );
    return graphNode({
      id: `sync:${sync.id}`,
      kind: "sync",
      label: sync.name,
      subtitle: sync.mode,
      status: operationalState.runnable ? "ready" : sync.status === "ready" ? "partial" : sync.status,
      x: syncColumnX,
      y: spreadLaneY(index, syncs.length, 4, 104),
      sourceId: sync.sourceId,
      syncId: sync.id,
      payload: sync,
      operationalState,
      previewRequest: { nodeKind: "sync", syncId: sync.id, limit },
      sourceContract: "data_connection.sync",
      confidence: "declared"
    });
  });
}

function outputNodes(
  syncs: DataConnectionSync[],
  limit: number,
  mirrorSummaries: Map<string, PipelineMirrorOutputSummary> = new Map()
): {
  nodes: PipelineGraphNode[];
  outputs: PipelineGraphOutputPayload[];
} {
  const targetNames = [...new Set(syncs.map(normalizeTarget))];
  const outputs = targetNames.map((target) => {
    const summary = mirrorSummaries.get(target);
    return {
      target,
      syncs: syncs.filter((sync) => normalizeTarget(sync) === target),
      ...(summary?.targetDatasetId ? { targetDatasetId: summary.targetDatasetId } : {}),
      ...(summary?.targetObjectTypeId ? { targetObjectTypeId: summary.targetObjectTypeId } : {}),
      ...(summary?.resourceId ? { resourceId: summary.resourceId } : {}),
      ...(summary?.resourceType ? { resourceType: summary.resourceType } : {}),
      ...(summary?.mirrorIds.length ? { mirrorIds: summary.mirrorIds } : {}),
      ...(summary?.activeRowCount ? { activeRowCount: summary.activeRowCount } : {}),
      ...(summary?.latestUpdatedAt ? { latestUpdatedAt: summary.latestUpdatedAt } : {})
    };
  });
  return {
    outputs,
    nodes: outputs.map((output, index) => {
      const summary = mirrorSummaries.get(output.target);
      const activeRowCount = summary?.activeRowCount;
      const materialized = Boolean(summary);
      return graphNode({
        id: `output:${output.target}`,
        kind: "output",
        label: mirrorOutputLabel(output.target, summary),
        subtitle: mirrorOutputSubtitle(output.syncs.length, summary),
        status: materialized ? "ready" : worstStatus(output.syncs.map((sync) => sync.status)),
        x: outputColumnX,
        y: spreadLaneY(index, outputs.length, 5, 110),
        target: output.target,
        payload: output,
        operationalState: pipelineOutputOperationalState(
          output.syncs,
          summary
            ? {
                activeRowCount: activeRowCount ?? 0,
                ...(summary.latestUpdatedAt ? { latestUpdatedAt: summary.latestUpdatedAt } : {})
              }
            : undefined
        ),
        previewRequest: {
          nodeKind: "output",
          target: output.target,
          ...(output.syncs[0]?.id ? { syncId: output.syncs[0].id } : {}),
          limit
        },
        sourceContract: summary ? "data_connection.mirror.active_view" : "data_connection.sync.target",
        confidence: "derived"
      });
    })
  };
}

function baseEdges(syncs: DataConnectionSync[]): PipelineGraphEdge[] {
  return syncs.flatMap((sync) => [
    graphEdge({
      id: `edge:source:${sync.sourceId}:sync:${sync.id}`,
      from: `source:${sync.sourceId}`,
      to: `sync:${sync.id}`,
      status: sync.status,
      relationType: "source_syncs_to_output",
      sourceContract: "data_connection.sync.sourceId",
      confidence: "declared"
    }),
    graphEdge({
      id: `edge:sync:${sync.id}:output:${normalizeTarget(sync)}`,
      from: `sync:${sync.id}`,
      to: `output:${normalizeTarget(sync)}`,
      status: sync.status,
      relationType: "sync_materializes_output",
      sourceContract: "data_connection.sync.target",
      confidence: "declared"
    })
  ]);
}

function sourceIdForNode(node: PipelineGraphNode | undefined, nodeById: Map<string, PipelineGraphNode>, seen = new Set<string>()): string | undefined {
  if (!node || seen.has(node.id)) return undefined;
  seen.add(node.id);
  if (node.kind === "source" || node.kind === "sync") return node.sourceId;
  if (node.kind === "output") {
    const output = node.payload as PipelineGraphOutputPayload;
    return output.syncs[0]?.sourceId;
  }
  if (node.kind === "trainedModel") {
    const trainedModel = (node.payload as { trainedModel: PipelineGraphTrainedModelTransform }).trainedModel;
    return trainedModel.sourceId ?? sourceIdForNode(nodeById.get(trainedModel.sourceNodeId), nodeById, seen);
  }
  if (node.kind === "union") {
    const union = (node.payload as { union: PipelineGraphUnionTransform }).union;
    return union.inputNodeIds.map((nodeId) => sourceIdForNode(nodeById.get(nodeId), nodeById, new Set(seen))).find(Boolean);
  }
  const join = (node.payload as { join: PipelineGraphJoinTransform }).join;
  return sourceIdForNode(nodeById.get(join.leftNodeId), nodeById, seen);
}

function joinPreviewInputForNode(
  node: PipelineGraphNode | undefined
): PipelineJoinPreviewInputRequest | undefined {
  const request = node?.previewRequest;
  if (!request || request.nodeKind === "pythonFunction") return undefined;
  return {
    nodeKind: request.nodeKind,
    ...(request.sourceId ? { sourceId: request.sourceId } : {}),
    ...(request.syncId ? { syncId: request.syncId } : {}),
    ...(request.target ? { target: request.target } : {}),
    ...(request.join ? { join: request.join } : {}),
    ...(request.union ? { union: request.union } : {}),
    ...(request.trainedModel ? { trainedModel: request.trainedModel } : {})
  };
}

function normalizeJoinDraft(
  draft: PipelineGraphJoinDraft,
  nodeById: Map<string, PipelineGraphNode>
): PipelineGraphJoinTransform {
  const left = nodeById.get(draft.leftNodeId);
  const right = nodeById.get(draft.rightNodeId);
  const id = draft.id ?? `join:${stableHash([
    draft.leftNodeId,
    draft.rightNodeId,
    draft.joinType,
    draft.leftKey,
    draft.rightKey,
    draft.rightPrefix ?? "",
    (draft.rightSelectedColumnKeys ?? []).join(","),
    draft.neighborCount ?? "",
    draft.distanceOutputColumnKey ?? ""
  ].join("|"))}`;
  const labelBase = (left?.label ?? draft.leftNodeId).replace(/^Clean\s+/i, "");
  const x = Number.isFinite(draft.x)
    ? draft.x as number
    : clamp(Math.max(left?.x ?? syncColumnX, right?.x ?? syncColumnX) + nodeWidthPct + 6, 4, 100 - nodeWidthPct);
  const y = Number.isFinite(draft.y)
    ? draft.y as number
    : clamp(((left?.y ?? 50) + (right?.y ?? 50)) / 2, nodeMinYPct, nodeMaxYPct);
  return {
    id,
    label: draft.label ?? `Join ${compactLabel(labelBase, 18)}`,
    leftNodeId: draft.leftNodeId,
    rightNodeId: draft.rightNodeId,
    joinType: draft.joinType,
    leftKey: draft.leftKey,
    rightKey: draft.rightKey,
    ...(draft.rightPrefix ? { rightPrefix: draft.rightPrefix } : {}),
    ...(draft.rightSelectedColumnKeys?.length ? { rightSelectedColumnKeys: draft.rightSelectedColumnKeys } : {}),
    ...(draft.neighborCount ? { neighborCount: draft.neighborCount } : {}),
    ...(draft.distanceOutputColumnKey ? { distanceOutputColumnKey: draft.distanceOutputColumnKey } : {}),
    x,
    y
  };
}

function joinNodesAndEdges(
  drafts: PipelineGraphJoinDraft[] | undefined,
  nodes: PipelineGraphNode[],
  limit: number
): {
  nodes: PipelineGraphNode[];
  edges: PipelineGraphEdge[];
} {
  const joinNodes: PipelineGraphNode[] = [];
  const joinEdges: PipelineGraphEdge[] = [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  for (const draft of drafts ?? []) {
    const join = normalizeJoinDraft(draft, nodeById);
    const leftNode = nodeById.get(join.leftNodeId);
    const rightNode = nodeById.get(join.rightNodeId);
    const leftSourceId = sourceIdForNode(leftNode, nodeById);
    const rightSourceId = sourceIdForNode(rightNode, nodeById);
    const leftInput = joinPreviewInputForNode(leftNode);
    const rightInput = joinPreviewInputForNode(rightNode);
    const previewRequest = leftSourceId && rightSourceId
      ? {
          nodeKind: "join" as const,
          limit,
          join: {
            leftSourceId,
            rightSourceId,
            ...(leftInput ? { leftInput } : {}),
            ...(rightInput ? { rightInput } : {}),
            joinType: join.joinType,
            leftKey: join.leftKey,
            rightKey: join.rightKey,
            ...(join.neighborCount ? { neighborCount: join.neighborCount } : {}),
            ...(join.distanceOutputColumnKey ? { distanceOutputColumnKey: join.distanceOutputColumnKey } : {})
          }
        }
      : undefined;
    const node = graphNode({
      id: join.id,
      kind: "join",
      label: join.label,
      subtitle: "joined dataset",
      status: previewRequest ? "ready" : "partial",
      x: join.x,
      y: join.y,
      payload: { join },
      previewRequest,
      sourceContract: "pipeline.join_transform",
      confidence: draft.id ? "declared" : "derived"
    });
    joinNodes.push(node);
    nodeById.set(node.id, node);
    for (const [side, from] of [["left", join.leftNodeId], ["right", join.rightNodeId]] as const) {
      if (!nodeById.has(from)) continue;
      joinEdges.push(graphEdge({
        id: `edge:${join.id}:${side}`,
        from,
        to: join.id,
        status: previewRequest ? "ready" : "partial",
        relationType: "transform_reads_input",
        sourceContract: "pipeline.join_transform.input",
        confidence: draft.id ? "declared" : "derived"
      }));
    }
  }

  return { nodes: joinNodes, edges: joinEdges };
}

function normalizeUnionDraft(
  draft: PipelineGraphUnionDraft,
  nodeById: Map<string, PipelineGraphNode>
): PipelineGraphUnionTransform {
  const inputNodeIds = [...new Set(draft.inputNodeIds.filter((nodeId) => nodeById.has(nodeId)))];
  const first = nodeById.get(inputNodeIds[0] ?? "");
  const id = draft.id ?? `union:${stableHash([
    ...inputNodeIds,
    draft.label ?? ""
  ].join("|"))}`;
  const x = Number.isFinite(draft.x)
    ? draft.x as number
    : clamp(Math.max(...inputNodeIds.map((nodeId) => nodeById.get(nodeId)?.x ?? syncColumnX), syncColumnX) + nodeWidthPct + 6, 4, 100 - nodeWidthPct);
  const y = Number.isFinite(draft.y)
    ? draft.y as number
    : clamp(inputNodeIds.length
      ? inputNodeIds.reduce((sum, nodeId) => sum + (nodeById.get(nodeId)?.y ?? 50), 0) / inputNodeIds.length
      : 50, nodeMinYPct, nodeMaxYPct);
  return {
    id,
    label: draft.label?.trim() || `Union ${compactLabel((first?.label ?? "inputs").replace(/^Clean\s+/i, ""), 18)}`,
    inputNodeIds,
    x,
    y
  };
}

function unionNodesAndEdges(
  drafts: PipelineGraphUnionDraft[] | undefined,
  nodes: PipelineGraphNode[],
  limit: number
): {
  nodes: PipelineGraphNode[];
  edges: PipelineGraphEdge[];
} {
  const unionNodes: PipelineGraphNode[] = [];
  const unionEdges: PipelineGraphEdge[] = [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  for (const draft of drafts ?? []) {
    const union = normalizeUnionDraft(draft, nodeById);
    const inputs = union.inputNodeIds
      .map((nodeId) => nodeById.get(nodeId))
      .filter((node): node is PipelineGraphNode => Boolean(node));
    const inputRequests = inputs.map((node) => {
      const sourceId = sourceIdForNode(node, nodeById);
      const input = joinPreviewInputForNode(node);
      const nodeKind = input?.nodeKind ?? (node.kind === "pythonFunction" ? undefined : node.kind);
      return sourceId && nodeKind
        ? {
            nodeKind,
            sourceId,
            ...(input?.syncId ? { syncId: input.syncId } : {}),
            ...(input?.target ? { target: input.target } : {}),
            ...(input?.join ? { join: input.join } : {}),
            ...(input?.union ? { union: input.union } : {}),
            ...(input?.trainedModel ? { trainedModel: input.trainedModel } : {})
          }
        : null;
    }).filter((input): input is NonNullable<typeof input> => Boolean(input));
    const previewRequest = inputRequests.length === union.inputNodeIds.length && inputRequests.length >= 2
      ? {
          nodeKind: "union" as const,
          limit,
          union: { inputs: inputRequests }
        }
      : undefined;
    const node = graphNode({
      id: union.id,
      kind: "union",
      label: union.label,
      subtitle: "unioned dataset",
      status: previewRequest ? "ready" : "partial",
      x: union.x,
      y: union.y,
      sourceId: inputRequests[0]?.sourceId,
      payload: { union },
      previewRequest,
      sourceContract: "pipeline.union_transform",
      confidence: draft.id ? "declared" : "derived"
    });
    unionNodes.push(node);
    nodeById.set(node.id, node);
    for (const [index, from] of union.inputNodeIds.entries()) {
      if (!nodeById.has(from)) continue;
      unionEdges.push(graphEdge({
        id: `edge:${union.id}:input:${index}`,
        from,
        to: union.id,
        status: previewRequest ? "ready" : "partial",
        relationType: "transform_reads_input",
        sourceContract: "pipeline.union_transform.input",
        confidence: draft.id ? "declared" : "derived"
      }));
    }
  }

  return { nodes: unionNodes, edges: unionEdges };
}

function trainedModelDraftId(draft: PipelineGraphTrainedModelDraft): string {
  return draft.id ?? `trained-model:${stableHash([
    draft.sourceNodeId,
    draft.model.modelId,
    draft.model.modelVersionId,
    draft.inputDatasetName ?? "",
    draft.outputDatasetName ?? ""
  ].join("|"))}`;
}

function trainedModelLabel(
  draft: PipelineGraphTrainedModelDraft,
  model: PipelineGraphTrainedModelTransform["model"],
  sourceNode: PipelineGraphNode | undefined
): string {
  if (draft.label?.trim()) return draft.label.trim();
  const sourceLabel = sourceNode?.label ? compactLabel(sourceNode.label, 18) : "input";
  return `${compactLabel(model.modelName, 18)} on ${sourceLabel}`;
}

function trainedModelIsUnresolved(diagnostics: string[], model: PipelineGraphTrainedModelTransform["model"]): boolean {
  if (!model.artifactUri) return true;
  return diagnostics.some((item) =>
    /not found|no published versions|not configured/i.test(item)
  );
}

async function trainedModelNodesAndEdges(
  drafts: PipelineGraphTrainedModelDraft[] | undefined,
  nodes: PipelineGraphNode[],
  limit: number,
  modelStudio: PlatformModelStudioService | undefined,
  scope: PlatformProjectContextFilters
): Promise<{
  nodes: PipelineGraphNode[];
  edges: PipelineGraphEdge[];
  diagnostics: string[];
}> {
  const trainedModelNodes: PipelineGraphNode[] = [];
  const trainedModelEdges: PipelineGraphEdge[] = [];
  const diagnostics: string[] = [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  for (const draft of drafts ?? []) {
    const sourceNode = nodeById.get(draft.sourceNodeId);
    const sourceId = sourceIdForNode(sourceNode, nodeById);
    const resolved = await resolvePipelineModelReference(draft.model, modelStudio, scope);
    diagnostics.push(...resolved.diagnostics);
    const id = trainedModelDraftId(draft);
    const x = Number.isFinite(draft.x)
      ? draft.x as number
      : clamp(Math.max(sourceNode?.x ?? trainedModelColumnX, trainedModelColumnX) + nodeWidthPct + 6, 4, 100 - nodeWidthPct);
    const y = Number.isFinite(draft.y)
      ? draft.y as number
      : clamp(sourceNode?.y ?? spreadLaneY(trainedModelNodes.length, Math.max(1, drafts?.length ?? 1), 12, 92), nodeMinYPct, nodeMaxYPct);
    const trainedModel: PipelineGraphTrainedModelTransform = {
      id,
      label: trainedModelLabel(draft, resolved.model, sourceNode),
      sourceNodeId: draft.sourceNodeId,
      ...(sourceId ? { sourceId } : {}),
      model: resolved.model,
      ...(draft.inputDatasetName ? { inputDatasetName: draft.inputDatasetName } : {}),
      ...(draft.outputDatasetName ? { outputDatasetName: draft.outputDatasetName } : {}),
      x,
      y
    };
    const unresolved = trainedModelIsUnresolved(resolved.diagnostics, resolved.model);
    const status: DataConnectionStatus = sourceId && !unresolved ? "ready" : "partial";
    const previewRequest = sourceId
      ? {
          nodeKind: "trainedModel" as const,
          limit,
          trainedModel: {
            sourceId,
            model: resolved.model,
            ...(draft.inputDatasetName ? { inputDatasetName: draft.inputDatasetName } : {}),
            ...(draft.outputDatasetName ? { outputDatasetName: draft.outputDatasetName } : {})
          }
        }
      : undefined;
    const node = graphNode({
      id,
      kind: "trainedModel",
      label: trainedModel.label,
      subtitle: resolved.model.modelVersionId,
      status,
      x,
      y,
      sourceId,
      payload: { trainedModel },
      previewRequest,
      sourceContract: "model_studio.model_version",
      confidence: draft.id ? "declared" : "derived"
    });
    trainedModelNodes.push(node);
    nodeById.set(node.id, node);
    if (sourceNode) {
      trainedModelEdges.push(graphEdge({
        id: `edge:${draft.sourceNodeId}:${id}`,
        from: draft.sourceNodeId,
        to: id,
        status,
        relationType: "model_scores_input",
        sourceContract: "pipeline.trained_model.input",
        confidence: draft.id ? "declared" : "derived"
      }));
    } else {
      diagnostics.push(`Trained model source node not found: ${draft.sourceNodeId}.`);
    }
  }

  return { nodes: trainedModelNodes, edges: trainedModelEdges, diagnostics };
}

export async function graphFromRegistry(
  registry: DataConnectionRegistryResponse,
  request: PipelineGraphRequest,
  scope: PipelineGraphScope = {},
  modelStudio?: PlatformModelStudioService,
  mirrorOptions: PipelineMirrorGraphOptions = DEFAULT_PIPELINE_MIRROR_GRAPH_OPTIONS
): Promise<PipelineGraphResponse> {
  const limit = pipelinePreviewRowLimit(request.limit);
  const inputBindings = request.dataConnectionInputs ?? [];
  const boundSourceIds = new Set(inputBindings.map((binding) => binding.sourceId));
  const boundSyncIds = new Set(inputBindings.flatMap((binding) => binding.syncIds));
  const registrySources = inputBindings.length
    ? registry.sources.filter((source) => boundSourceIds.has(source.id))
    : registry.sources;
  const registrySyncs = inputBindings.length
    ? registry.syncs.filter((sync) =>
      boundSourceIds.has(sync.sourceId) && boundSyncIds.has(sync.id)
    )
    : registry.syncs;
  const sources = registrySources.filter((source) =>
    matchesQuery(request.query, source.name, source.description, source.kind, source.ontologyDataSources)
  );
  const visibleSourceIds = new Set(sources.map((source) => source.id));
  const candidateSyncs = registrySyncs.filter((sync) =>
    visibleSourceIds.has(sync.sourceId)
      || matchesQuery(request.query, sync.name, sync.description, sync.target, sync.tools, sync.blockers)
  );
  const candidateMirrorSummaries = await mirrorOutputSummaries(
    candidateSyncs,
    scope,
    mirrorOptions,
    registry.syncs
  );
  const preferredSyncs = preferMaterializedConnectorSyncs(candidateSyncs, candidateMirrorSummaries);
  const syncs = preferredSyncs.syncs;
  const sourceIds = new Set([...sources.map((source) => source.id), ...syncs.map((sync) => sync.sourceId)]);
  const allSources = registrySources.filter((source) => sourceIds.has(source.id));
  const mirrorSummaries = candidateMirrorSummaries;
  const { nodes: outputGraphNodes, outputs } = outputNodes(syncs, limit, mirrorSummaries);
  const baseNodes = [
    ...sourceNodes(allSources, limit),
    ...syncNodes(syncs, allSources, limit, mirrorSummaries),
    ...outputGraphNodes
  ];
  const joins = joinNodesAndEdges(request.joins, baseNodes, limit);
  const unions = unionNodesAndEdges(request.unions, [...baseNodes, ...joins.nodes], limit);
  const trainedModels = await trainedModelNodesAndEdges(request.trainedModels, [...baseNodes, ...joins.nodes, ...unions.nodes], limit, modelStudio, scope);
  const allNodes = [...baseNodes, ...joins.nodes, ...unions.nodes, ...trainedModels.nodes];
  const nodeIds = new Set(allNodes.map((node) => node.id));
  const edges = [...baseEdges(syncs), ...joins.edges, ...unions.edges, ...trainedModels.edges].filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));

  return {
    ok: true,
    kind: "pipeline_graph",
    generatedAt: nowIso(),
    query: request.query,
    nodes: allNodes,
    edges,
    outputs,
    summary: {
      sources: allSources.length,
      syncs: syncs.length,
      outputs: outputs.length,
      joins: joins.nodes.length,
      ...(request.unions?.length || unions.nodes.length ? { unions: unions.nodes.length } : {}),
      trainedModels: trainedModels.nodes.length
    },
    provenance: {
      providers: ["dataConnection", ...(request.trainedModels?.length ? ["modelStudio"] : [])],
      diagnostics: [
        ...dataConnectionScopeDiagnostics(scope),
        ...(inputBindings.length
          ? [`Graph scoped to ${inputBindings.length} declared Data Connection input binding(s).`]
          : []),
        ...(request.query?.trim() ? [`Graph filtered by query: ${request.query.trim()}`] : []),
        ...(request.joins?.length ? [`Graph includes ${request.joins.length} draft join transform(s).`] : []),
        ...(request.unions?.length ? [`Graph includes ${request.unions.length} draft union transform(s).`] : []),
        ...(request.trainedModels?.length ? [`Graph includes ${request.trainedModels.length} trained model transform(s).`] : []),
        ...(preferredSyncs.collapsed ? [`Graph collapsed ${preferredSyncs.collapsed} unmaterialized connector sync alias(es) in favor of the active mirror output.`] : []),
        ...(mirrorSummaries.size ? [`Graph resolved ${mirrorSummaries.size} output node(s) from Data Connection mirror active view.`] : []),
        ...trainedModels.diagnostics
      ]
    }
  };
}

export async function buildPipelineGraph(
  dataConnection: PlatformDataConnectionService,
  request: PipelineGraphRequest = {},
  scope: PipelineGraphScope = {},
  modelStudio?: PlatformModelStudioService,
  mirrorOptions: PipelineMirrorGraphOptions = DEFAULT_PIPELINE_MIRROR_GRAPH_OPTIONS
): Promise<PipelineGraphResponse> {
  const registry = await dataConnection.registry(scope);
  return graphFromRegistry(registry, request, scope, modelStudio, mirrorOptions);
}
