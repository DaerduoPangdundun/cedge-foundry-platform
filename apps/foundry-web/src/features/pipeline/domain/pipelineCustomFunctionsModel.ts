import type {
  PipelineCustomFunctionDefinition,
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineParameterDefinition
} from "#shared/pipeline";
import {
  normalizePipelineCustomFunctions,
  pipelineCustomFunctionsFingerprint
} from "#shared/pipeline_custom_functions";
import { applyPipelineTransformSteps } from "./pipelineTransforms";
import type { PipelineNode } from "../core/pipelineTypes";

function tabular(preview: PipelineLocalFilePreview | undefined): PipelineLocalFilePreview | null {
  return preview?.kind === "tabular" ? preview : null;
}

export function recomputePipelineCustomFunctionRecords({
  customFunctions,
  graphNodes,
  localOutputs,
  localTransforms,
  parameters
}: {
  customFunctions: PipelineCustomFunctionDefinition[];
  graphNodes: PipelineNode[];
  localOutputs: PipelineLocalOutputRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  parameters: PipelineParameterDefinition[];
}): {
  localOutputs: PipelineLocalOutputRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  staleIds: string[];
} {
  const normalized = normalizePipelineCustomFunctions(customFunctions);
  const digest = pipelineCustomFunctionsFingerprint(normalized);
  const localIds = new Set([
    ...localTransforms.map((transform) => transform.id),
    ...localOutputs.map((output) => output.id)
  ]);
  const previewById = new Map<string, PipelineLocalFilePreview>();
  graphNodes.forEach((node) => {
    const preview = tabular(node.localPreview);
    if (preview && !localIds.has(node.id)) previewById.set(node.id, preview);
  });
  const dependentIds = new Set<string>();
  const nextById = new Map<string, PipelineLocalTransformRecord>();
  const staleIds: string[] = [];
  let pending = [...localTransforms];
  let progressed = true;
  while (pending.length && progressed) {
    progressed = false;
    const deferred: PipelineLocalTransformRecord[] = [];
    for (const transform of pending) {
      const dependent = transform.steps.some((step) => step.kind === "customFunction")
        || dependentIds.has(transform.sourceNodeId);
      if (!dependent) {
        nextById.set(transform.id, transform);
        previewById.set(transform.id, transform.preview);
        progressed = true;
        continue;
      }
      const source = tabular(previewById.get(transform.sourceNodeId));
      if (!source) {
        deferred.push(transform);
        continue;
      }
      const result = applyPipelineTransformSteps(source.columns, source.rows, transform.steps, {
        customFunctions: normalized,
        parameters
      });
      const next = {
        ...transform,
        customFunctionDigest: digest,
        preview: {
          ...transform.preview,
          columns: result.columns,
          rows: result.rows,
          rowCount: result.rows.length
        }
      };
      nextById.set(transform.id, next);
      previewById.set(transform.id, next.preview);
      dependentIds.add(transform.id);
      progressed = true;
    }
    pending = deferred;
  }
  pending.forEach((transform) => {
    nextById.set(transform.id, transform);
    if (transform.steps.some((step) => step.kind === "customFunction") || dependentIds.has(transform.sourceNodeId)) {
      dependentIds.add(transform.id);
      staleIds.push(transform.id);
    }
  });
  const nextOutputs = localOutputs.map((output) => {
    if (!dependentIds.has(output.sourceNodeId)) return output;
    const preview = tabular(previewById.get(output.sourceNodeId));
    if (!preview) {
      staleIds.push(output.id);
      return output;
    }
    return {
      ...output,
      customFunctionDigest: digest,
      preview: {
        ...preview,
        datasetName: output.targetName,
        fileName: `${output.targetName || "output"}.csv`
      }
    };
  });
  return {
    localOutputs: nextOutputs,
    localTransforms: localTransforms.map((transform) => nextById.get(transform.id) ?? transform),
    staleIds
  };
}
