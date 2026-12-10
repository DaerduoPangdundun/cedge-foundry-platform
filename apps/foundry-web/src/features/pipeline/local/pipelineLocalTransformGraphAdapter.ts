import type { DataConnectionSync as SharedDataConnectionSync } from "#shared/data-connection";
import { nodeWidthPct } from "../core/pipelineConstants";
import { modelBatchInferenceStep } from "./pipelineLocalTransformModel";
import type {
  PipelineEdge,
  PipelineLocalTransformRecord,
  PipelineNode
} from "../core/pipelineTypes";

export function localTransformNodesFromRecords(records: PipelineLocalTransformRecord[], sourceNodes: PipelineNode[]): PipelineNode[] {
  const sourceById = new Map(sourceNodes.map((node) => [node.id, node]));
  const pending = [...records];
  const nodes: PipelineNode[] = [];
  let resolvedInPass = true;

  while (pending.length && resolvedInPass) {
    resolvedInPass = false;
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const record = pending[index];
      if (!record) continue;
      const sourceNode = sourceById.get(record.sourceNodeId);
      if (!sourceNode) continue;
      pending.splice(index, 1);
      resolvedInPass = true;
    const batchStep = modelBatchInferenceStep(record.steps);
    const imageTextStep = record.steps.find((step) => step.kind === "extractTextFromImage");
    const imageEmbeddingStep = record.steps.find((step) => step.kind === "imageToEmbeddings");
    const hasSchemaError = Boolean(batchStep?.missingParameterIds?.length);
    const sync: SharedDataConnectionSync = {
      id: record.id,
      sourceId: record.sourceNodeId,
      name: record.label,
      mode: "derived",
      status: hasSchemaError ? "partial" : "ready",
      target: record.label,
      description: batchStep?.modelName
        ? `Batch inference for ${batchStep.modelName}`
        : imageTextStep
          ? `Image text extraction to ${imageTextStep.outputColumnKey ?? "extracted_content"}`
        : imageEmbeddingStep?.modelName
          ? `Image embeddings with ${imageEmbeddingStep.modelName}`
          : `Transform of ${sourceNode.label}`,
      schedule: "manual",
      rows: record.preview.rowCount,
      tools: [batchStep ? "model-batch-inference" : imageTextStep ? "extract-text-from-image" : imageEmbeddingStep ? "image-to-embeddings" : "pipeline-transform"],
      blockers: []
    };
      const node: PipelineNode = {
      id: record.id,
      kind: "sync",
      label: record.label,
      subtitle: batchStep?.modelName ?? (imageTextStep ? imageTextStep.outputColumnKey ?? "extracted_content" : undefined) ?? imageEmbeddingStep?.modelName ?? sourceNode.label,
      status: hasSchemaError ? "partial" : "ready",
      x: Math.min(sourceNode.x + 26, 100 - nodeWidthPct),
      y: sourceNode.y,
      sourceId: record.sourceNodeId,
      syncId: record.id,
      payload: sync,
      localPreview: record.preview,
      localPreviewIsSample: true,
      localResourceId: sourceNode.localResourceId,
      localResourceName: sourceNode.localResourceName,
      localUploadedAt: record.createdAt,
      localTransform: {
        sourceNodeId: record.sourceNodeId,
        steps: record.steps,
        ...(record.parameterDigest ? { parameterDigest: record.parameterDigest } : {}),
        ...(record.customFunctionDigest ? { customFunctionDigest: record.customFunctionDigest } : {}),
        ...(record.checkpoint ? { checkpoint: record.checkpoint } : {})
      },
      provenance: {
        sourceContract: batchStep ? "model_studio_batch_inference" : imageTextStep ? "image_text_extraction_transform" : imageEmbeddingStep ? "image_embedding_transform" : "local_pipeline_transform",
        confidence: "derived"
      }
      };
      nodes.push(node);
      sourceById.set(node.id, node);
    }
  }

  return nodes;
}

export function localTransformEdgesFromRecords(records: PipelineLocalTransformRecord[], sourceNodes: PipelineNode[]): PipelineEdge[] {
  const sourceIds = new Set(sourceNodes.map((node) => node.id));
  const pending = [...records];
  const edges: PipelineEdge[] = [];
  let resolvedInPass = true;

  while (pending.length && resolvedInPass) {
    resolvedInPass = false;
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const record = pending[index];
      if (!record || !sourceIds.has(record.sourceNodeId)) continue;
      pending.splice(index, 1);
      resolvedInPass = true;
      edges.push({
        id: `${record.sourceNodeId}->${record.id}`,
        from: record.sourceNodeId,
        to: record.id,
        status: "ready",
        relationType: "transform_reads_input",
        provenance: {
          sourceContract: "local_pipeline_transform",
          confidence: "derived"
        }
      });
      sourceIds.add(record.id);
    }
  }

  return edges;
}
