import type { PipelineGraphOutputPayload, PipelinePreviewRequest } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  nodeHeightPct,
  nodeWidthPct
} from "../core/pipelineConstants";
import type {
  ActiveNodeOverlayStyles,
  JoinConfig,
  JoinTransform,
  NodeBounds,
  PipelineNode,
  Source,
  Sync
} from "../core/pipelineTypes";

export type PipelineLocationLabels = {
  defaultRoot: string;
  modelTraining: string;
  outputs: string;
  projectFiles: string;
  transforms: string;
};

export const defaultPipelineLocationLabels: PipelineLocationLabels = {
  defaultRoot: "Pipeline workspace",
  modelTraining: "Model training",
  outputs: "Pipeline outputs",
  projectFiles: "Project files",
  transforms: "Pipeline transforms"
};

export function pipelineLocationLabels(i18n: Pick<I18nApi, "t">): PipelineLocationLabels {
  return {
    defaultRoot: i18n.t("pipeline.location.defaultRoot"),
    modelTraining: i18n.t("pipeline.location.modelTraining"),
    outputs: i18n.t("pipeline.location.outputs"),
    projectFiles: i18n.t("pipeline.location.projectFiles"),
    transforms: i18n.t("pipeline.location.transforms")
  };
}

export function nodeIcon(kind: PipelineNode["kind"]): string {
  if (kind === "source") return "panel-table";
  if (kind === "sync") return "flow-linear";
  if (kind === "join") return "git-merge";
  if (kind === "trainedModel") return "cube";
  if (kind === "output") return "panel-table";
  return "cube";
}

export function isPipelineMaterializedOutputNode(node: PipelineNode | null): boolean {
  return node?.kind === "output";
}

export function pipelineOutputSyncIds(node: PipelineNode | null): string[] {
  if (!node || node.kind !== "output") return [];
  const syncs = (node.payload as { syncs?: Sync[] }).syncs ?? [];
  return syncs.map((sync) => sync.id).filter(Boolean);
}

export function sourceForSync(sync: Sync, sources: Source[]): Source | undefined {
  return sources.find((source) => source.id === sync.sourceId);
}

export function edgePoint(node: PipelineNode | undefined, side: "left" | "right") {
  if (!node) return { x: 0, y: 0 };
  return {
    x: side === "left" ? node.x : node.x + nodeWidthPct,
    y: node.y + nodeHeightPct / 2
  };
}

export function curvedEdgePath(x1: number, y1: number, x2: number, y2: number): string {
  const direction = x2 >= x1 ? 1 : -1;
  const horizontalDistance = Math.abs(x2 - x1);
  const verticalDistance = Math.abs(y2 - y1);
  const control = clamp(horizontalDistance * 0.52 + Math.min(verticalDistance * 0.12, 72), 56, 260);
  return `M ${x1} ${y1} C ${x1 + control * direction} ${y1}, ${x2 - control * direction} ${y2}, ${x2} ${y2}`;
}

export function compactLabel(value: string, max = 24): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 3)}...`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clearBrowserSelection() {
  if (typeof window === "undefined") return;
  window.getSelection()?.removeAllRanges();
}

export function formatTime(value: string | undefined, i18n: I18nApi): string {
  if (!value) return i18n.t("pipeline.notRun");
  return new Date(value).toLocaleString(i18n.locale);
}

export function previewRequestForNode(node: PipelineNode | null): PipelinePreviewRequest | null {
  return node?.previewRequest ?? null;
}

export function joinPayload(node: PipelineNode | undefined): JoinTransform | null {
  if (!node || node.kind !== "join") return null;
  return (node.payload as { join: JoinTransform }).join;
}

export function joinMatchesConfig(join: JoinTransform, config: JoinConfig): boolean {
  return join.leftNodeId === config.leftNodeId
    && join.rightNodeId === config.rightNodeId
    && join.joinType === config.joinType
    && join.leftKey === config.leftKey
    && join.rightKey === config.rightKey
    && (join.neighborCount ?? 1) === (config.neighborCount ?? 1)
    && (join.distanceOutputColumnKey ?? "similarity_score") === (config.distanceOutputColumnKey ?? "similarity_score");
}

export function activeNodeRowCount(activeNode: PipelineNode | null): number {
  if (!activeNode) return 0;
  if (activeNode.localPreview) return activeNode.localPreview.rowCount;
  if (activeNode.kind === "source") {
    return 300;
  }
  if (activeNode.kind === "sync") {
    const sync = activeNode.payload as Sync;
    return sync.rows ?? 300;
  }
  if (activeNode.kind === "join") return 300;
  if (activeNode.kind === "trainedModel") {
    return 300;
  }
  const output = activeNode.payload as PipelineGraphOutputPayload;
  if (typeof output.activeRowCount === "number" && Number.isFinite(output.activeRowCount)) {
    return output.activeRowCount;
  }
  return output.syncs.reduce((total, sync) => total + (sync.rows ?? 0), 0);
}

export function activeNodeLocation(
  activeNode: PipelineNode | null,
  sources: Source[],
  labels: PipelineLocationLabels = defaultPipelineLocationLabels
): string {
  if (!activeNode) return `/${labels.defaultRoot}`;
  if (activeNode.kind === "output") return `/${labels.outputs}/${activeNode.target ?? activeNode.label}`;
  if (activeNode.localPreview) return (activeNode.payload as Source).endpoint ?? `/${labels.projectFiles}/${activeNode.localPreview.fileName}`;
  if (activeNode.kind === "source") return (activeNode.payload as Source).endpoint ?? (activeNode.payload as Source).runtime;
  if (activeNode.kind === "sync") {
    const sync = activeNode.payload as Sync;
    const source = sourceForSync(sync, sources);
    return `${source?.name ?? sync.sourceId} / ${sync.target}`;
  }
  if (activeNode.kind === "join") return `/${labels.transforms}/${activeNode.label}`;
  if (activeNode.kind === "trainedModel") return `/${labels.modelTraining}/${activeNode.label}`;
  return `/${labels.outputs}/${activeNode.target ?? activeNode.label}`;
}

export function activeNodeOverlayStyles(node: PipelineNode, bounds?: NodeBounds, worldWidth?: number): ActiveNodeOverlayStyles {
  if (bounds) {
    const centerX = (bounds.left + bounds.right) / 2;
    const labelMaxWidth = Math.max(120, bounds.right - bounds.left - 16);
    const collapsedMenuWidth = 40;
    const menuGap = 8;
    const boundedWorldWidth = Number.isFinite(worldWidth) && worldWidth && worldWidth > 0 ? worldWidth : null;
    const menuLeft = boundedWorldWidth && bounds.right + menuGap + collapsedMenuWidth > boundedWorldWidth
      ? Math.max(4, bounds.left - menuGap - collapsedMenuWidth)
      : bounds.right + menuGap;
    return {
      label: {
        left: `${centerX}px`,
        maxWidth: `${labelMaxWidth}px`,
        top: `${bounds.top - 6}px`
      },
      edit: {
        left: `${centerX}px`,
        top: `${bounds.bottom + 10}px`
      },
      menu: {
        left: `${menuLeft}px`,
        top: `${bounds.centerY}px`
      }
    };
  }

  const centerX = node.x + nodeWidthPct / 2;
  return {
    label: {
      left: `${centerX}%`,
      maxWidth: `${nodeWidthPct}%`,
      top: `${node.y - 0.8}%`
    },
    edit: {
      left: `${centerX}%`,
      top: `${node.y + nodeHeightPct + 1.2}%`
    },
    menu: {
      left: `${Math.min(node.x + nodeWidthPct + 0.9, 86)}%`,
      top: `${node.y + nodeHeightPct / 2}%`
    }
  };
}
