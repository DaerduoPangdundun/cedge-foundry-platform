import type { PipelinePreviewResponse } from "#shared/pipeline";
import { nodeMaxYPct, nodeMinYPct, nodeWidthPct } from "../core/pipelineConstants";
import { pipelineTransformFileName } from "./pipelineLocalFileNames";
import type { PipelineEdge, PipelineNode, UnionTransform } from "../core/pipelineTypes";

function tabularPreview(node: PipelineNode | undefined) {
  return node?.localPreview?.kind === "tabular" ? node.localPreview : null;
}

function localUnionSchemaMismatchDiagnostics(
  expected: NonNullable<ReturnType<typeof tabularPreview>>,
  candidate: NonNullable<ReturnType<typeof tabularPreview>>,
  candidateIndex: number
): string[] {
  const expectedByKey = new Map(expected.columns.map((column) => [column.key, column]));
  const candidateByKey = new Map(candidate.columns.map((column) => [column.key, column]));
  const missing = expected.columns.filter((column) => !candidateByKey.has(column.key)).map((column) => column.key);
  const extra = candidate.columns.filter((column) => !expectedByKey.has(column.key)).map((column) => column.key);
  const incompatible = expected.columns.flatMap((column) => {
    const other = candidateByKey.get(column.key);
    return other && column.type !== other.type
      ? [`${column.key} (${column.type} vs ${other.type})`]
      : [];
  });
  const orderMismatch = !missing.length && !extra.length
    && expected.columns.some((column, index) => column.key !== candidate.columns[index]?.key);
  return [
    `Union input ${candidateIndex + 1} schema differs from input 1.`,
    ...(missing.length ? [`Union input ${candidateIndex + 1} is missing columns: ${missing.join(", ")}.`] : []),
    ...(extra.length ? [`Union input ${candidateIndex + 1} has extra columns: ${extra.join(", ")}.`] : []),
    ...(incompatible.length ? [`Union input ${candidateIndex + 1} has incompatible column types: ${incompatible.join(", ")}.`] : []),
    ...(orderMismatch ? [`Union input ${candidateIndex + 1} columns are in a different order.`] : []),
    "Union requires the same ordered columns and types for every input."
  ];
}

function positionForInputs(nodes: PipelineNode[]): Pick<UnionTransform, "x" | "y"> {
  return {
    x: Math.min(100 - nodeWidthPct, Math.max(4, Math.max(...nodes.map((node) => node.x), 39.5) + nodeWidthPct + 6)),
    y: Math.min(nodeMaxYPct, Math.max(nodeMinYPct, nodes.reduce((sum, node) => sum + node.y, 0) / Math.max(1, nodes.length)))
  };
}

export function buildLocalUnionPreviewFile(
  label: string,
  nodes: PipelineNode[]
): NonNullable<PipelineNode["localPreview"]> | null {
  const previews = nodes.map(tabularPreview);
  if (previews.length < 2 || previews.some((preview) => !preview)) return null;
  const first = previews[0]!;
  const matching = previews.every((preview) => preview!.columns.length === first.columns.length
    && preview!.columns.every((column, index) => column.key === first.columns[index]?.key && column.type === first.columns[index]?.type));
  if (!matching) return null;
  const allRows = previews.flatMap((preview) => preview!.rows);
  return {
    kind: "tabular",
    fileName: pipelineTransformFileName(label),
    sizeBytes: allRows.reduce((total, row) => total + row.join(",").length + 1, 0),
    columns: first.columns,
    rows: allRows.slice(0, 50),
    rowCount: previews.reduce((total, preview) => total + preview!.rowCount, 0),
    datasetName: label
  };
}

export function buildLocalUnionPreviewResponse(
  label: string,
  nodes: PipelineNode[]
): PipelinePreviewResponse | null {
  const previews = nodes.map(tabularPreview);
  if (previews.length < 2 || previews.some((preview) => !preview)) return null;
  const first = previews[0]!;
  const mismatchIndex = previews.findIndex((preview) => !preview || (
    preview.columns.length !== first.columns.length
    || preview.columns.some((column, index) => {
      const expected = first.columns[index];
      return column.key !== expected?.key || column.type !== expected?.type;
    })
  ));
  if (mismatchIndex >= 0) {
    return {
      ok: false,
      kind: "pipeline_preview",
      generatedAt: new Date().toISOString(),
      nodeKind: "union",
      title: `${label} unavailable`,
      datasetName: "pipeline_preview_unavailable",
      columns: [],
      rows: [],
      rowCount: 0,
      masked: true,
      inputs: {
        union: previews.flatMap((candidate, index) => candidate
          ? [{ sourceId: nodes[index]?.sourceId ?? nodes[index]?.id ?? "", columns: candidate.columns }]
          : [])
      },
      provenance: {
        provider: "derived_union_preview",
        actionable: false,
        actionability: "non_actionable_registry_projection",
        sourceIds: nodes.map((node) => node.sourceId ?? node.id),
        syncIds: nodes.map((node) => node.syncId).filter((value): value is string => Boolean(value)),
        security: { markings: [] },
        diagnostics: localUnionSchemaMismatchDiagnostics(first, previews[mismatchIndex]!, mismatchIndex)
      }
    };
  }
  const preview = buildLocalUnionPreviewFile(label, nodes);
  if (!preview || preview.kind !== "tabular") return null;
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: new Date().toISOString(),
    nodeKind: "union",
    title: label,
    datasetName: preview.datasetName,
    columns: preview.columns,
    rows: preview.rows,
    rowCount: preview.rowCount,
    masked: false,
    inputs: {
      union: nodes.flatMap((node) => {
        const input = tabularPreview(node);
        return input ? [{ sourceId: node.sourceId ?? node.id, columns: input.columns }] : [];
      })
    },
    provenance: {
      provider: "derived_union_preview",
      actionable: true,
      actionability: "actionable_snapshot",
      sourceIds: nodes.map((node) => node.sourceId ?? node.id),
      syncIds: nodes.map((node) => node.syncId).filter((value): value is string => Boolean(value)),
      security: { markings: [] },
      diagnostics: [`Local union concatenated ${nodes.length} inputs with a matching schema.`]
    }
  };
}

export function localUnionTransformFromNodes(
  label: string,
  nodes: PipelineNode[],
  existing?: UnionTransform
): UnionTransform {
  const position = positionForInputs(nodes);
  return {
    id: existing?.id ?? `local-union:${nodes.map((node) => node.id).join(":")}`,
    label,
    inputNodeIds: nodes.map((node) => node.id),
    x: existing?.x ?? position.x,
    y: existing?.y ?? position.y
  };
}

export function localUnionNodesFromTransforms(
  transforms: UnionTransform[],
  baseNodes: PipelineNode[]
): PipelineNode[] {
  const nodeById = new Map(baseNodes.map((node) => [node.id, node]));
  const unionNodes: PipelineNode[] = [];
  for (const union of transforms) {
    const inputs = union.inputNodeIds.map((id) => nodeById.get(id)).filter((node): node is PipelineNode => Boolean(node));
    if (inputs.length !== union.inputNodeIds.length) continue;
    const preview = buildLocalUnionPreviewFile(union.label, inputs);
    if (!preview) continue;
    const node: PipelineNode = {
      id: union.id,
      kind: "union",
      label: union.label,
      subtitle: "unioned dataset",
      status: "ready",
      x: union.x,
      y: union.y,
      payload: { union },
      localPreview: preview,
      localUploadedAt: new Date().toISOString(),
      provenance: {
        sourceContract: "local_pipeline_union",
        confidence: "derived"
      }
    };
    unionNodes.push(node);
    nodeById.set(node.id, node);
  }
  return unionNodes;
}

export function localUnionEdgesFromTransforms(
  transforms: UnionTransform[],
  nodes: PipelineNode[]
): PipelineEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));
  return transforms.flatMap((union) => union.inputNodeIds.flatMap((from, index) =>
    nodeIds.has(from) && nodeIds.has(union.id)
      ? [{
          id: `edge:${union.id}:input:${index}`,
          from,
          to: union.id,
          status: "ready" as const,
          relationType: "transform_reads_input" as const,
          provenance: {
            sourceContract: "local_pipeline_union.input",
            confidence: "derived" as const
          }
        }]
      : []
  ));
}
