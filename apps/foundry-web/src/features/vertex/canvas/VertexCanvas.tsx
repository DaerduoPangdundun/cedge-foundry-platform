import type { VertexGraphState } from "#shared/vertex";
import { Button, Icon, NonIdealState, Tag } from "@blueprintjs/core";
import type { VertexRuntimeEdge, VertexRuntimeNode } from "../domain/vertexGraphModel";
import { vertexGraphRenderSummary, vertexPropertyColor, vertexRecordValueAtTime } from "../domain/vertexGraphModel";
import type { RegistryObjectType } from "../../../shared/types";
import { vertexRecordMatchesTimeFilter } from "../domain/vertexTimelineModel";
import { useI18n } from "../../../i18n/context";

export function VertexCanvas({
  graph,
  nodes,
  edges,
  objectTypes,
  selectedNodeId,
  showAddObjects = true,
  showLegend = true,
  onAddObjects,
  onSelectNode
}: {
  graph: VertexGraphState;
  nodes: VertexRuntimeNode[];
  edges: VertexRuntimeEdge[];
  objectTypes: RegistryObjectType[];
  selectedNodeId: string | null;
  showAddObjects?: boolean;
  showLegend?: boolean;
  onAddObjects: () => void;
  onSelectNode: (node: VertexRuntimeNode) => void;
}) {
  const i18n = useI18n();
  if (!graph.layers.length) {
    return (
      <div className="vertex-canvas vertex-canvas--empty">
        <NonIdealState
          icon="graph"
          title={i18n.t("vertex.buildGraph")}
          description={i18n.t("vertex.buildGraphDescription")}
          action={showAddObjects ? <Button intent="primary" icon="add" onClick={onAddObjects}>{i18n.t("vertex.addObjects")}</Button> : undefined}
        />
      </div>
    );
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const layerById = new Map(graph.layers.map((layer) => [layer.id, layer]));
  const relationById = new Map(graph.relationships.map((relationship) => [relationship.id, relationship]));
  const renderSummary = vertexGraphRenderSummary(nodes);
  return (
    <div className="vertex-canvas" role="region" aria-label={i18n.t("vertex.graphAria")}>
      <svg viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid meet">
        <defs>
          <marker id="vertex-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" />
          </marker>
        </defs>
        <g className="vertex-edges">
          {edges.map((edge) => {
            const source = nodeById.get(edge.sourceNodeId);
            const target = nodeById.get(edge.targetNodeId);
            const relationship = relationById.get(edge.relationshipId);
            if (!source || !target || !relationship) return null;
            const curved = relationship.lineShape === "curved";
            const d = curved
              ? `M ${source.x} ${source.y} Q ${(source.x + target.x) / 2} ${Math.min(source.y, target.y) - 70} ${target.x} ${target.y}`
              : `M ${source.x} ${source.y} L ${target.x} ${target.y}`;
            return (
              <g key={edge.id}>
                <path d={d} stroke={relationship.color} markerEnd="url(#vertex-arrow)" />
                {graph.showEdgeLabels && relationship.labelVisible ? (
                  <text x={(source.x + target.x) / 2} y={(source.y + target.y) / 2 - 8}>{relationship.linkTypeId}</text>
                ) : null}
              </g>
            );
          })}
        </g>
        <g className="vertex-nodes">
          {nodes.map((node) => {
            const layer = layerById.get(node.layerId)!;
            const selectedAt = graph.timeSelection.enabled ? graph.timeSelection.cursor : undefined;
            const subtitle = layer.subtitlePropertyId ? vertexRecordValueAtTime(node.record, layer.subtitlePropertyId, selectedAt) : undefined;
            const fill = layer.colorMode === "property" && layer.colorPropertyId
              ? vertexPropertyColor(vertexRecordValueAtTime(node.record, layer.colorPropertyId, selectedAt), layer.color)
              : layer.color;
            const label = node.aggregate
              ? i18n.t("vertex.moreObjects", { count: node.aggregate.hiddenCount })
              : node.record?.displayName ?? node.record?.objectId ?? `${layer.name} (${i18n.t("vertex.restricted")})`;
            const outsideTimeFilter = Boolean(node.record && !vertexRecordMatchesTimeFilter(
              node.record,
              objectTypes,
              graph.timeSelection.filterFrom,
              graph.timeSelection.filterTo
            ));
            return (
              <g
                className={`vertex-node${selectedNodeId === node.id ? " is-selected" : ""}${node.record ? "" : " is-restricted"}${node.aggregate ? " is-aggregate" : ""}${outsideTimeFilter ? " is-time-filtered" : ""}`}
                key={node.id}
                onClick={() => { if (!node.aggregate) onSelectNode(node); }}
                role="button"
                tabIndex={0}
                transform={`translate(${node.x}, ${node.y})`}
              >
                <rect x="-75" y="-31" width="150" height="62" rx={layer.display === "object-card" ? 5 : 30} fill={fill} />
                <text className="vertex-node__title" textAnchor="middle" y={subtitle === undefined ? 5 : -2}>{String(label).slice(0, 24)}</text>
                {node.aggregate ? <text className="vertex-node__subtitle" textAnchor="middle" y="17">{i18n.t("vertex.visibleObjects", { count: node.aggregate.totalCount })}</text> : null}
                {subtitle !== undefined ? <text className="vertex-node__subtitle" textAnchor="middle" y="16">{String(subtitle).slice(0, 28)}</text> : null}
                {node.record?.security?.redactedPropertyIds.length ? <circle className="vertex-node__security" cx="65" cy="-23" r="6" /> : null}
              </g>
            );
          })}
        </g>
      </svg>
      {showLegend ? <div className="vertex-canvas__legend">
        {graph.layers.map((layer) => <Tag key={layer.id} minimal><span className="vertex-swatch" style={{ background: layer.color }} />{layer.name}</Tag>)}
      </div> : null}
      {showAddObjects ? <Button className="vertex-canvas__add" minimal icon="add" onClick={onAddObjects}>{i18n.t("vertex.addObjects")}</Button> : null}
      {renderSummary.hiddenObjects ? (
        <Tag className="vertex-canvas__capacity" intent="warning" icon="layers">
          {i18n.t("vertex.renderCapacity", { rendered: renderSummary.renderedObjects, grouped: renderSummary.hiddenObjects })}
        </Tag>
      ) : null}
    </div>
  );
}
