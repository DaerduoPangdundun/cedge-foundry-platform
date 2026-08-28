import { nodeHeightPct } from "../core/pipelineConstants";
import {
  curvedEdgePath,
  edgePoint
} from "../graph/pipelineGraphUtils";
import type {
  NodeBounds,
  PipelineNode
} from "../core/pipelineTypes";
import type { PipelineCanvasVisibleEdge } from "../graph/pipelineCanvasGraphViewModel";

export function PipelineCanvasEdges({
  graphEdges,
  nodeBounds,
  nodeById
}: {
  graphEdges: PipelineCanvasVisibleEdge[];
  nodeBounds: Record<string, NodeBounds>;
  nodeById: Map<string, PipelineNode>;
}) {
  return (
    <svg className="pipeline-edges" aria-hidden>
      <defs>
        <marker
          id="pipeline-edge-arrow"
          markerHeight="6"
          markerUnits="strokeWidth"
          markerWidth="7"
          orient="auto"
          refX="6"
          refY="3"
          viewBox="0 0 7 6"
        >
          <path d="M 0 0 L 7 3 L 0 6 Z" fill="#8298ad" />
        </marker>
      </defs>
      {graphEdges.map((edge) => {
        const measuredFrom = nodeBounds[edge.from];
        const measuredTo = nodeBounds[edge.to];
        const fromNode = nodeById.get(edge.from);
        const toNode = nodeById.get(edge.to);
        const fallbackFrom = edgePoint(fromNode, "right");
        const fallbackTo = edgePoint(toNode, "left");
        const toJoinPortRatio = toNode?.kind === "join"
          ? edge.id.endsWith(":left")
            ? 0.63
            : edge.id.endsWith(":right")
              ? 0.79
              : null
          : null;
        const measuredToY = measuredTo
          ? toJoinPortRatio
            ? measuredTo.top + (measuredTo.bottom - measuredTo.top) * toJoinPortRatio
            : measuredTo.centerY
          : 0;
        const fallbackToY = toJoinPortRatio && toNode
          ? toNode.y + nodeHeightPct * toJoinPortRatio
          : fallbackTo.y;
        const dataProps = {
          "data-edge-id": edge.id,
          "data-from": edge.from,
          "data-hidden-node-count": edge.hiddenNodeCount,
          "data-to": edge.to
        };
        const hiddenBridgeStyle = edge.hiddenBridge
          ? {
              opacity: 0.78,
              stroke: "#6f8398",
              strokeDasharray: "2 5"
            }
          : undefined;
        return measuredFrom && measuredTo ? (
          <path
            className={`pipeline-edge ${edge.status}`}
            d={curvedEdgePath(measuredFrom.right, measuredFrom.centerY, measuredTo.left, measuredToY)}
            fill="none"
            key={edge.id}
            markerEnd="url(#pipeline-edge-arrow)"
            style={hiddenBridgeStyle}
            {...dataProps}
          />
        ) : (
          <line
            className={`pipeline-edge ${edge.status}`}
            key={edge.id}
            markerEnd="url(#pipeline-edge-arrow)"
            style={hiddenBridgeStyle}
            x1={`${fallbackFrom.x}%`}
            x2={`${fallbackTo.x}%`}
            y1={`${fallbackFrom.y}%`}
            y2={`${fallbackToY}%`}
            {...dataProps}
          />
        );
      })}
    </svg>
  );
}
