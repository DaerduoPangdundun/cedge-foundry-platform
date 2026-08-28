import { Icon } from "@blueprintjs/core";
import type {
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  PointerEvent as ReactPointerEvent
} from "react";
import type { I18nApi } from "../../../i18n";
import {
  pipelineNodeCanvasIcon,
  pipelineNodeClassName,
  pipelineNodeMatchesSearch,
  pipelineNodeMetaText,
  pipelineNodeTitle,
  type PipelineNodeDisplayLabels
} from "../graph/pipelineNodeDisplayModel";
import { pipelineColorGroupNodeColor } from "../graph/pipelineCanvasGraphViewModel";
import type {
  JoinConfig,
  JoinDraft,
  PipelineNode,
  PipelineNodeViewState,
  PipelineSyncReadMode
} from "../core/pipelineTypes";
import type { PipelineTransformBoardSelectionDirection } from "../domain/pipelineTransformBoardSelection";

type NodePointerHandler = (event: ReactPointerEvent<HTMLDivElement>, node: PipelineNode) => void;

export function PipelineCanvasNode({
  activeNodeId,
  consumeSuppressedNodeClick,
  draggingNodeId,
  i18n,
  joinConfig,
  joinDraft,
  node,
  nodeDisplayLabels,
  nodeRefs,
  nodeViewState,
  searchQuery,
  selectedAsTransformBoard,
  syncReadMode,
  centerNode,
  extendTransformBoardSelection = () => null,
  finishNodeDrag,
  handleNodeClick,
  handleNodePointerDown,
  handleNodePointerMove,
  openNodeContextMenuFromButton,
  openNodeContextMenuFromNode,
  onExpandColorGroup = () => undefined
}: {
  activeNodeId: string | null;
  consumeSuppressedNodeClick: (nodeId: string) => boolean;
  draggingNodeId: string | null;
  i18n: I18nApi;
  joinConfig: JoinConfig | null;
  joinDraft: JoinDraft | null;
  node: PipelineNode;
  nodeDisplayLabels: PipelineNodeDisplayLabels;
  nodeRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
  nodeViewState?: PipelineNodeViewState;
  searchQuery?: string;
  selectedAsTransformBoard?: boolean;
  syncReadMode?: PipelineSyncReadMode;
  centerNode: (node: PipelineNode) => void;
  extendTransformBoardSelection?: (
    nodeId: string,
    direction: PipelineTransformBoardSelectionDirection
  ) => string | null;
  finishNodeDrag: NodePointerHandler;
  handleNodeClick: (node: PipelineNode, consumeSuppressedClick: (nodeId: string) => boolean) => void;
  handleNodePointerDown: NodePointerHandler;
  handleNodePointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  openNodeContextMenuFromButton: (event: ReactMouseEvent<HTMLButtonElement>, node: PipelineNode) => void;
  openNodeContextMenuFromNode: (event: ReactMouseEvent<HTMLDivElement>, node: PipelineNode) => void;
  onExpandColorGroup?: (color: NonNullable<ReturnType<typeof pipelineColorGroupNodeColor>>) => void;
}) {
  const colorGroup = pipelineColorGroupNodeColor(node);
  const searchActive = Boolean(searchQuery?.trim());
  const searchMatch = searchActive ? pipelineNodeMatchesSearch(node, searchQuery ?? "") : false;
  const searchClassName = searchActive ? searchMatch ? " search-match" : " search-dimmed" : "";

  return (
    <div
      className={`${pipelineNodeClassName({ activeNodeId, draggingNodeId, joinConfig, joinDraft, node, nodeViewState })}${searchClassName}`}
      data-node-id={node.id}
      ref={(element) => {
        nodeRefs.current[node.id] = element;
      }}
      role="button"
      aria-pressed={selectedAsTransformBoard}
      style={{
        left: `${node.x}%`,
        top: `${node.y}%`,
        ...(selectedAsTransformBoard
          ? { boxShadow: "0 0 0 3px var(--bp6-intent-primary, #2d72d2)" }
          : {})
      }}
      tabIndex={0}
      title={pipelineNodeTitle(node)}
      onClick={() => {
        if (!colorGroup) handleNodeClick(node, consumeSuppressedNodeClick);
      }}
      onContextMenu={(event) => {
        if (colorGroup) event.preventDefault();
        else openNodeContextMenuFromNode(event, node);
      }}
      onDoubleClick={() => {
        if (colorGroup) onExpandColorGroup(colorGroup);
        else centerNode(node);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.shiftKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          event.stopPropagation();
          const nextNodeId = extendTransformBoardSelection(
            node.id,
            event.key === "ArrowDown" ? "down" : "up"
          );
          if (nextNodeId) nodeRefs.current[nextNodeId]?.focus();
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (colorGroup) onExpandColorGroup(colorGroup);
          else handleNodeClick(node, consumeSuppressedNodeClick);
        }
      }}
      onPointerCancel={(event) => finishNodeDrag(event, node)}
      onPointerDown={(event) => {
        if (!colorGroup) handleNodePointerDown(event, node);
      }}
      onPointerMove={handleNodePointerMove}
      onPointerUp={(event) => finishNodeDrag(event, node)}
    >
      {colorGroup ? (
        <>
          <span className="pipeline-node-port in" aria-hidden />
          <span className="pipeline-node-port out" aria-hidden />
        </>
      ) : node.kind === "join" ? (
        <>
          <span className="pipeline-node-port in join-left-port" aria-hidden />
          <span className="pipeline-node-port in join-right-port" aria-hidden />
        </>
      ) : node.kind !== "source" ? <span className="pipeline-node-port in" aria-hidden /> : null}
      {node.kind !== "output" ? <span className="pipeline-node-port out" aria-hidden /> : null}
      {node.kind !== "output" ? (
        <span className="pipeline-node-corner" aria-hidden>
          <Icon icon="git-branch" />
        </span>
      ) : null}
      {node.localTransform?.checkpoint ? (
        <span
          aria-label={i18n.t("pipeline.context.checkpoint.configure")}
          title={i18n.t("pipeline.context.checkpoint.configure")}
          style={{
            alignItems: "center",
            background: "#d6e8ff",
            border: "1px solid #8abbff",
            borderRadius: "999px",
            color: "#184a90",
            display: "inline-flex",
            height: "20px",
            justifyContent: "center",
            position: "absolute",
            right: "34px",
            top: "8px",
            width: "20px"
          }}
        >
          <Icon icon="saved" size={12} />
        </span>
      ) : null}
      {colorGroup ? null : (
        <button
          aria-label={i18n.t("pipeline.context.menu")}
          className="pipeline-node-more"
          title={i18n.t("pipeline.context.menu")}
          type="button"
          onClick={(event) => openNodeContextMenuFromButton(event, node)}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Icon icon="more" />
        </button>
      )}
      <span className="pipeline-node-icon">
        <Icon icon={pipelineNodeCanvasIcon(node) as never} />
      </span>
      <span className="pipeline-node-copy">
        <strong>{node.label}</strong>
      </span>
      <span className="pipeline-node-divider" aria-hidden />
      <small className="pipeline-node-meta">{pipelineNodeMetaText(node, nodeDisplayLabels, { syncReadMode })}</small>
      {node.kind === "join" ? (
        <span className="pipeline-node-join-inputs">
          <span>{i18n.t("pipeline.join.leftDataset")}</span>
          <span>{i18n.t("pipeline.join.rightDataset")}</span>
        </span>
      ) : null}
    </div>
  );
}
