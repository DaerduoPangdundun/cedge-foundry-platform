import type {
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineParameterDefinition
} from "#shared/pipeline";
import {
  normalizePipelineParameters,
  pipelineParameterReferencesInTransform,
  pipelineParametersFingerprint
} from "#shared/pipeline_parameters";
import { applyPipelineTransformSteps } from "./pipelineTransforms";
import type { PipelineNode } from "../core/pipelineTypes";

export interface PipelineParameterRecomputeResult {
  localOutputs: PipelineLocalOutputRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  recomputedOutputIds: string[];
  recomputedTransformIds: string[];
  staleOutputIds: string[];
  staleTransformIds: string[];
}

function tabularPreview(preview: PipelineLocalFilePreview | undefined): PipelineLocalFilePreview | null {
  return preview?.kind === "tabular" ? preview : null;
}

function withoutParameterDigest<T extends { parameterDigest?: string }>(record: T): T {
  if (!record.parameterDigest) return record;
  const next = { ...record };
  delete next.parameterDigest;
  return next;
}

export function recomputePipelineParameterizedRecords({
  graphNodes,
  localOutputs,
  localTransforms,
  parameters
}: {
  graphNodes: PipelineNode[];
  localOutputs: PipelineLocalOutputRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  parameters: PipelineParameterDefinition[];
}): PipelineParameterRecomputeResult {
  const normalizedParameters = normalizePipelineParameters(parameters);
  const digest = pipelineParametersFingerprint(normalizedParameters);
  const localNodeIds = new Set([
    ...localTransforms.map((transform) => transform.id),
    ...localOutputs.map((output) => output.id)
  ]);
  const previewByNodeId = new Map<string, PipelineLocalFilePreview>();
  for (const node of graphNodes) {
    const preview = tabularPreview(node.localPreview);
    if (preview && !localNodeIds.has(node.id)) previewByNodeId.set(node.id, preview);
  }

  const dependentNodeIds = new Set<string>();
  const recomputedTransformIds: string[] = [];
  const staleTransformIds: string[] = [];
  const nextTransformById = new Map<string, PipelineLocalTransformRecord>();
  let pending = [...localTransforms];
  let progressed = true;
  while (pending.length && progressed) {
    progressed = false;
    const deferred: PipelineLocalTransformRecord[] = [];
    for (const transform of pending) {
      const directlyParameterized = pipelineParameterReferencesInTransform(transform).length > 0;
      const upstreamParameterized = dependentNodeIds.has(transform.sourceNodeId);
      if (!directlyParameterized && !upstreamParameterized) {
        const clean = withoutParameterDigest(transform);
        nextTransformById.set(transform.id, clean);
        previewByNodeId.set(transform.id, clean.preview);
        progressed = true;
        continue;
      }
      const sourcePreview = tabularPreview(previewByNodeId.get(transform.sourceNodeId));
      if (!sourcePreview) {
        deferred.push(transform);
        continue;
      }
      const transformed = applyPipelineTransformSteps(
        sourcePreview.columns,
        sourcePreview.rows,
        transform.steps,
        { parameters: normalizedParameters }
      );
      const recomputed: PipelineLocalTransformRecord = {
        ...transform,
        parameterDigest: digest,
        preview: {
          ...transform.preview,
          columns: transformed.columns,
          rows: transformed.rows,
          rowCount: transformed.rows.length
        }
      };
      nextTransformById.set(transform.id, recomputed);
      previewByNodeId.set(transform.id, recomputed.preview);
      dependentNodeIds.add(transform.id);
      recomputedTransformIds.push(transform.id);
      progressed = true;
    }
    pending = deferred;
  }

  for (const transform of pending) {
    nextTransformById.set(transform.id, withoutParameterDigest(transform));
    if (
      pipelineParameterReferencesInTransform(transform).length
      || dependentNodeIds.has(transform.sourceNodeId)
    ) {
      dependentNodeIds.add(transform.id);
      staleTransformIds.push(transform.id);
    }
  }

  const recomputedOutputIds: string[] = [];
  const staleOutputIds: string[] = [];
  const nextOutputs = localOutputs.map((output) => {
    if (!dependentNodeIds.has(output.sourceNodeId)) return withoutParameterDigest(output);
    const sourcePreview = tabularPreview(previewByNodeId.get(output.sourceNodeId));
    if (!sourcePreview) {
      staleOutputIds.push(output.id);
      return withoutParameterDigest(output);
    }
    recomputedOutputIds.push(output.id);
    return {
      ...output,
      parameterDigest: digest,
      preview: {
        ...sourcePreview,
        datasetName: output.targetName,
        fileName: `${output.targetName || "output"}.csv`
      }
    };
  });

  return {
    localOutputs: nextOutputs,
    localTransforms: localTransforms.map((transform) =>
      nextTransformById.get(transform.id) ?? withoutParameterDigest(transform)),
    recomputedOutputIds,
    recomputedTransformIds,
    staleOutputIds,
    staleTransformIds
  };
}
