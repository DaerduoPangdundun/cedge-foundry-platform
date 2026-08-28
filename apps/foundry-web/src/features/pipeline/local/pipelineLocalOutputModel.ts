import { nodeWidthPct } from "../core/pipelineConstants";
import type {
  NodePosition,
  PipelineLocalOutputRecord,
  PipelineNode
} from "../core/pipelineTypes";

function finiteCoordinate(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function offsetCoordinate(value: number, offset: number, fallback = 0): number {
  const base = finiteCoordinate(value, fallback);
  const next = base + offset;
  return Number.isFinite(next) ? next : base;
}

export function localOutputNodeId(sourceNodeId: string): string {
  return `local-output:${sourceNodeId}`;
}

export function localOutputDefaultTargetName(node: PipelineNode, defaultNewDatasetName: string): string {
  if (!node.localTransform) return node.label;
  const upstreamLabel = node.label.trim();
  return upstreamLabel ? `${upstreamLabel} output` : defaultNewDatasetName;
}

export function localOutputRecordFromNode(input: {
  node: PipelineNode | null;
  defaultTargetName: string;
  existingRecord?: PipelineLocalOutputRecord;
  resetName?: boolean;
  outputType?: "dataset" | "objectType" | "mediaSet" | "virtualTable";
  virtualTableSourceId?: string;
  createdAt?: string;
}): PipelineLocalOutputRecord | null {
  const preview = input.node?.localPreview;
  if (!input.node || !preview) return null;
  const targetName = input.resetName ? input.defaultTargetName : input.existingRecord?.targetName ?? input.defaultTargetName;
  const outputType = input.outputType ?? (input.existingRecord?.virtualTableOutput ? "virtualTable" : input.existingRecord?.mediaSetOutput ? "mediaSet" : input.existingRecord?.ontologyOutput ? "objectType" : "dataset");
  if (outputType === "mediaSet" ? preview.kind !== "unstructured" : preview.kind !== "tabular") return null;
  return {
    id: localOutputNodeId(input.node.id),
    sourceNodeId: input.node.id,
    targetName,
    createdAt: input.existingRecord?.createdAt ?? input.createdAt ?? new Date().toISOString(),
    ...(input.node.localTransform?.parameterDigest
      ? { parameterDigest: input.node.localTransform.parameterDigest }
      : {}),
    ...(input.node.localTransform?.customFunctionDigest
      ? { customFunctionDigest: input.node.localTransform.customFunctionDigest }
      : {}),
    preview: {
      ...preview,
      datasetName: targetName,
      fileName: outputType === "mediaSet" ? preview.fileName : `${targetName || "output"}.csv`
    },
    ...(outputType === "objectType"
      ? {
          ontologyOutput: input.existingRecord?.ontologyOutput ?? {
            objectTypeName: targetName
          }
        }
      : {}),
    ...(outputType === "mediaSet"
      ? {
          mediaSetOutput: input.existingRecord?.mediaSetOutput ?? {
            mediaSetId: `media-set-${input.node.id.replace(/[^A-Za-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "")}`,
            title: targetName,
            mediaType: mediaTypeFromMimeType(preview.mimeType),
            format: preview.mimeType?.split(";", 1)[0]?.trim().toLowerCase() ?? "",
            transactionMode: "transactional" as const
          }
        }
      : {}),
    ...(outputType === "virtualTable"
      ? {
          virtualTableOutput: input.existingRecord?.virtualTableOutput ?? {
            virtualTableId: `virtual-table-${input.node.id.replace(/[^A-Za-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "")}`,
            title: targetName,
            sourceId: input.virtualTableSourceId ?? "",
            locator: {
              kind: "object_storage" as const,
              path: `virtual-tables/${input.node.id.replace(/[^A-Za-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "")}`,
              format: "parquet" as const
            }
          }
        }
      : {})
  };
}

function mediaTypeFromMimeType(mimeType?: string): "document" | "image" | "audio" | "video" | "multimodal" {
  const normalized = mimeType?.toLowerCase() ?? "";
  if (normalized.startsWith("image/")) return "image";
  if (normalized.startsWith("audio/")) return "audio";
  if (normalized.startsWith("video/")) return "video";
  if (normalized === "application/pdf" || normalized.startsWith("text/")) return "document";
  return "multimodal";
}

export type LocalOutputLayoutPlan = {
  outputId: string;
  outputPosition: NodePosition;
};

export function localOutputLayoutPlanForNode(node: PipelineNode | null, allowUnstructured = false): LocalOutputLayoutPlan | null {
  if (!node?.localPreview || (!allowUnstructured && node.localPreview.kind !== "tabular")) return null;
  const outputId = localOutputNodeId(node.id);
  const outputGapPct = 3;
  return {
    outputId,
    outputPosition: {
      x: offsetCoordinate(node.x, nodeWidthPct + outputGapPct),
      y: finiteCoordinate(node.y)
    }
  };
}

export function nodePositionsWithLocalOutput(
  current: Record<string, NodePosition>,
  displayNodes: PipelineNode[],
  plan: LocalOutputLayoutPlan
): Record<string, NodePosition> {
  void displayNodes;
  return {
    ...current,
    [plan.outputId]: plan.outputPosition
  };
}

export function renamedLocalOutputRecord(record: PipelineLocalOutputRecord, targetName: string): PipelineLocalOutputRecord {
  return {
    ...record,
    targetName,
    preview: {
      ...record.preview,
      datasetName: targetName,
      fileName: record.mediaSetOutput ? record.preview.fileName : `${targetName || "output"}.csv`
    },
    ...(record.mediaSetOutput ? { mediaSetOutput: { ...record.mediaSetOutput, title: targetName } } : {}),
    ...(record.virtualTableOutput ? { virtualTableOutput: { ...record.virtualTableOutput, title: targetName } } : {})
  };
}
