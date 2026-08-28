import type {
  MutableRefObject,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  Ref
} from "react";
import type { I18nApi } from "../../../i18n";
import type { PipelineNodeDisplayLabels } from "../graph/pipelineNodeDisplayModel";
import type { PipelineToolActionOrigin } from "../domain/pipelineToolActions";
import { defaultPipelineSyncReadMode } from "../core/pipelineTypes";
import type {
  ActiveNodeOverlayStyles,
  CanvasViewport,
  JoinConfig,
  JoinDraft,
  NodeBounds,
  PipelineActionId,
  PipelineEdge,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineNode,
  PipelineNodeViewColor,
  PipelineNodeViewState,
  PipelineSyncReadMode,
  PreviewTab
} from "../core/pipelineTypes";
import { PipelineActiveNodeOverlay } from "./PipelineActiveNodeOverlay";
import { PipelineCanvasEdges } from "./PipelineCanvasEdges";
import { PipelineCanvasNode } from "./PipelineCanvasNode";
import type { PipelineTransformBoardSelectionDirection } from "../domain/pipelineTransformBoardSelection";

type NodePointerHandler = (event: ReactPointerEvent<HTMLDivElement>, node: PipelineNode) => void;

export function PipelineCanvasWorld({
  actionMenuOpen,
  activeNode,
  activeNodeId,
  activeNodePreviewUnavailable,
  activeOverlayStyles,
  analyzeLocalOutputInContour,
  centerNode,
  consumeSuppressedNodeClick,
  displayNodes,
  draggingNodeId,
  finishNodeDrag,
  extendTransformBoardSelection,
  graphEdges,
  handleNodeClick,
  handleNodePointerDown,
  handleNodePointerMove,
  handleToolAction,
  i18n,
  joinConfig,
  joinDraft,
  localDeploymentStatus,
  localOutputs,
  nodeBounds,
  nodeById,
  nodeDisplayLabels,
  nodeRefs,
  nodeViewStates,
  onPreviewCollapsedChange,
  onExpandColorGroup,
  onPreviewTabChange,
  openExistingJoinConfig,
  openNodeContextMenuFromButton,
  openNodeContextMenuFromNode,
  pipelineCoachVisible,
  searchQuery,
  selectedTransformNodeIds,
  setActionMenuOpen,
  syncReadModes,
  viewport,
  worldRef
}: {
  actionMenuOpen: boolean;
  activeNode: PipelineNode | null;
  activeNodeId: string | null;
  activeNodePreviewUnavailable: boolean;
  activeOverlayStyles: ActiveNodeOverlayStyles | null;
  analyzeLocalOutputInContour: (node: PipelineNode) => void;
  centerNode: (node: PipelineNode) => void;
  consumeSuppressedNodeClick: (nodeId: string) => boolean;
  displayNodes: PipelineNode[];
  draggingNodeId: string | null;
  finishNodeDrag: NodePointerHandler;
  extendTransformBoardSelection: (
    nodeId: string,
    direction: PipelineTransformBoardSelectionDirection
  ) => string | null;
  graphEdges: PipelineEdge[];
  handleNodeClick: (node: PipelineNode, consumeSuppressedClick: (nodeId: string) => boolean) => void;
  handleNodePointerDown: NodePointerHandler;
  handleNodePointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  handleToolAction: (actionId: PipelineActionId, targetLabel?: string, origin?: PipelineToolActionOrigin) => void;
  i18n: I18nApi;
  joinConfig: JoinConfig | null;
  joinDraft: JoinDraft | null;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputs: PipelineLocalOutputRecord[];
  nodeBounds: Record<string, NodeBounds>;
  nodeById: Map<string, PipelineNode>;
  nodeDisplayLabels: PipelineNodeDisplayLabels;
  nodeRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
  nodeViewStates: Record<string, PipelineNodeViewState>;
  onPreviewCollapsedChange: (collapsed: boolean) => void;
  onExpandColorGroup: (color: PipelineNodeViewColor) => void;
  onPreviewTabChange: (tab: PreviewTab) => void;
  openExistingJoinConfig: (node: PipelineNode) => boolean;
  openNodeContextMenuFromButton: (event: ReactMouseEvent<HTMLButtonElement>, node: PipelineNode) => void;
  openNodeContextMenuFromNode: (event: ReactMouseEvent<HTMLDivElement>, node: PipelineNode) => void;
  pipelineCoachVisible: boolean;
  searchQuery?: string;
  selectedTransformNodeIds: string[];
  setActionMenuOpen: (open: boolean) => void;
  syncReadModes: Record<string, PipelineSyncReadMode>;
  viewport: CanvasViewport;
  worldRef: Ref<HTMLDivElement>;
}) {
  const effectiveNodeViewStates = nodeViewStates ?? {};
  const effectiveSyncReadModes = syncReadModes ?? {};

  return (
    <div
      className="pipeline-canvas-world"
      ref={worldRef}
      style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}
    >
      <PipelineCanvasEdges
        graphEdges={graphEdges}
        nodeBounds={nodeBounds}
        nodeById={nodeById}
      />
      {displayNodes.map((node) => (
        <PipelineCanvasNode
          activeNodeId={activeNodeId}
          centerNode={centerNode}
          consumeSuppressedNodeClick={consumeSuppressedNodeClick}
          draggingNodeId={draggingNodeId}
          extendTransformBoardSelection={extendTransformBoardSelection}
          finishNodeDrag={finishNodeDrag}
          handleNodeClick={handleNodeClick}
          handleNodePointerDown={handleNodePointerDown}
          handleNodePointerMove={handleNodePointerMove}
          i18n={i18n}
          joinConfig={joinConfig}
          joinDraft={joinDraft}
          key={node.id}
          node={node}
          nodeDisplayLabels={nodeDisplayLabels}
          nodeRefs={nodeRefs}
          nodeViewState={effectiveNodeViewStates[node.id]}
          onExpandColorGroup={onExpandColorGroup}
          openNodeContextMenuFromButton={openNodeContextMenuFromButton}
          openNodeContextMenuFromNode={openNodeContextMenuFromNode}
          searchQuery={searchQuery}
          selectedAsTransformBoard={selectedTransformNodeIds.includes(node.id)}
          syncReadMode={node.kind === "sync" ? effectiveSyncReadModes[node.syncId ?? node.id] ?? defaultPipelineSyncReadMode : undefined}
        />
      ))}
      {activeNode && activeOverlayStyles ? (
        <PipelineActiveNodeOverlay
          actionMenuOpen={actionMenuOpen}
          activeNode={activeNode}
          activeNodePreviewUnavailable={activeNodePreviewUnavailable}
          activeOverlayStyles={activeOverlayStyles}
          analyzeLocalOutputInContour={analyzeLocalOutputInContour}
          handleToolAction={handleToolAction}
          i18n={i18n}
          localDeploymentStatus={localDeploymentStatus}
          localOutputs={localOutputs}
          pipelineCoachVisible={pipelineCoachVisible}
          onPreviewCollapsedChange={onPreviewCollapsedChange}
          onPreviewTabChange={onPreviewTabChange}
          openExistingJoinConfig={openExistingJoinConfig}
          setActionMenuOpen={setActionMenuOpen}
        />
      ) : null}
    </div>
  );
}
