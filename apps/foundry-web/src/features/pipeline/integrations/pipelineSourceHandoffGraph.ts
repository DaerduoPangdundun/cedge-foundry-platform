import type { DataConnectionRegistryResponse, DataConnectionStatus } from "#shared/data-connection";
import type {
  PipelineGraphEdge,
  PipelineGraphNode,
  PipelineGraphOutputPayload,
  PipelineGraphResponse
} from "#shared/pipeline";
import { PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT } from "#shared/pipeline";
import { pipelineSourceSyncsForHandoff } from "./pipelineSourceHandoffModel";

const sourceColumnX = 7;
const syncColumnX = 39.5;
const outputColumnX = 72;

function spreadLaneY(index: number, count: number, start: number, end: number): number {
  if (count <= 1) return (start + end) / 2;
  return start + ((end - start) / (count - 1)) * index;
}

function worstStatus(statuses: DataConnectionStatus[]): DataConnectionStatus {
  if (statuses.includes("blocked")) return "blocked";
  if (statuses.includes("partial")) return "partial";
  if (statuses.includes("planned")) return "planned";
  return "ready";
}

function outputTarget(sync: DataConnectionRegistryResponse["syncs"][number]): string {
  return sync.target || "ontology_mapping";
}

export function pipelineSourceHandoffGraph(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  limit = PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT
): PipelineGraphResponse | null {
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  if (!source) return null;
  const syncs = pipelineSourceSyncsForHandoff(registry, source.id);
  const targetNames = [...new Set(syncs.map(outputTarget))];
  const outputs: PipelineGraphOutputPayload[] = targetNames.map((target) => ({
    target,
    syncs: syncs.filter((sync) => outputTarget(sync) === target)
  }));

  const sourceNode: PipelineGraphNode = {
    id: `source:${source.id}`,
    kind: "source",
    label: source.name,
    subtitle: source.kind,
    status: source.status,
    x: sourceColumnX,
    y: spreadLaneY(0, 1, 8, 88),
    sourceId: source.id,
    payload: source,
    previewRequest: { nodeKind: "source", sourceId: source.id, limit },
    provenance: { sourceContract: "data_connection.source", confidence: "declared" }
  };
  const syncNodes: PipelineGraphNode[] = syncs.map((sync, index) => ({
    id: `sync:${sync.id}`,
    kind: "sync",
    label: sync.name,
    subtitle: sync.mode,
    status: sync.status,
    x: syncColumnX,
    y: spreadLaneY(index, syncs.length, 4, 104),
    sourceId: sync.sourceId,
    syncId: sync.id,
    payload: sync,
    previewRequest: { nodeKind: "sync", syncId: sync.id, limit },
    provenance: { sourceContract: "data_connection.sync", confidence: "declared" }
  }));
  const outputNodes: PipelineGraphNode[] = outputs.map((output, index) => ({
    id: `output:${output.target}`,
    kind: "output",
    label: output.target,
    subtitle: `${output.syncs.length} sync contract${output.syncs.length === 1 ? "" : "s"}`,
    status: worstStatus(output.syncs.map((sync) => sync.status)),
    x: outputColumnX,
    y: spreadLaneY(index, outputs.length, 5, 110),
    target: output.target,
    payload: output,
    previewRequest: { nodeKind: "output", target: output.target, limit },
    provenance: { sourceContract: "data_connection.sync.target", confidence: "derived" }
  }));
  const edges: PipelineGraphEdge[] = syncs.flatMap((sync) => [
    {
      id: `edge:source:${sync.sourceId}:sync:${sync.id}`,
      from: `source:${sync.sourceId}`,
      to: `sync:${sync.id}`,
      status: sync.status,
      relationType: "source_syncs_to_output",
      provenance: { sourceContract: "data_connection.sync.sourceId", confidence: "declared" }
    },
    {
      id: `edge:sync:${sync.id}:output:${outputTarget(sync)}`,
      from: `sync:${sync.id}`,
      to: `output:${outputTarget(sync)}`,
      status: sync.status,
      relationType: "sync_materializes_output",
      provenance: { sourceContract: "data_connection.sync.target", confidence: "declared" }
    }
  ]);

  return {
    ok: true,
    kind: "pipeline_graph",
    generatedAt: new Date().toISOString(),
    query: "",
    nodes: [sourceNode, ...syncNodes, ...outputNodes],
    edges,
    outputs,
    summary: {
      sources: 1,
      syncs: syncs.length,
      outputs: outputs.length,
      joins: 0,
      trainedModels: 0
    },
    provenance: {
      providers: ["dataConnection"],
      diagnostics: [`Data Connection source handoff graph built from registry source ${source.id}.`]
    }
  };
}
