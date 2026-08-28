import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PointerEvent as ReactPointerEvent, Ref } from "react";
import type { I18nApi } from "../../../../i18n";
import {
  statusFilterLabel,
  statusFilters,
  type StatusFilter
} from "../../domain/dataConnectionGraphModel";
import {
  matchesConnectionQuery,
  sourceIcon,
  type BrowserItem,
  type Source,
  type Sync
} from "../../domain/dataConnectionModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";

type GraphNodeForSurface = {
  id: string;
  kind: "source" | "sync";
  label: string;
  sublabel: string;
  status: Source["status"];
  x: number;
  y: number;
  payload: Source | Sync;
};

export function DataConnectionGraphSurface({
  activeItem,
  activeSource,
  activeSyncs,
  columnLimit,
  dataConnection,
  draggingNodeId,
  focusLineage,
  graphLayout,
  graphNodeCenter,
  graphQuery,
  graphStatusCounts,
  graphWorldRef,
  i18n,
  isPanning,
  pan,
  positionedNodes,
  redoDisabled,
  showGraphDetails,
  showGraphSearch,
  statusFilter,
  undoDisabled,
  visibleNodeIds,
  visibleNodes,
  zoom,
  onColumnLimitChange,
  onRedo,
  onResetGraphView,
  onSelectGraphNode,
  onSetFocusLineage,
  onSetGraphQuery,
  onSetShowGraphDetails,
  onSetShowGraphSearch,
  onSetStatusFilter,
  onSetZoom,
  onStartGraphPan,
  onStartNodeDrag,
  onToggleGraphLayout,
  onUndo
}: {
  activeItem: BrowserItem | null;
  activeSource: Source | null;
  activeSyncs: Sync[];
  columnLimit: number;
  dataConnection: DataConnectionRegistryResponse;
  draggingNodeId: string | null;
  focusLineage: boolean;
  graphLayout: "layered" | "radial";
  graphNodeCenter: { x: number; y: number };
  graphQuery: string;
  graphStatusCounts: Record<StatusFilter, number>;
  graphWorldRef: Ref<HTMLDivElement>;
  i18n: I18nApi;
  isPanning: boolean;
  pan: { x: number; y: number };
  positionedNodes: GraphNodeForSurface[];
  redoDisabled: boolean;
  showGraphDetails: boolean;
  showGraphSearch: boolean;
  statusFilter: StatusFilter;
  undoDisabled: boolean;
  visibleNodeIds: Set<string>;
  visibleNodes: GraphNodeForSurface[];
  zoom: number;
  onColumnLimitChange: (value: number) => void;
  onRedo: () => void;
  onResetGraphView: () => void;
  onSelectGraphNode: (node: GraphNodeForSurface) => void;
  onSetFocusLineage: (updater: (value: boolean) => boolean) => void;
  onSetGraphQuery: (value: string) => void;
  onSetShowGraphDetails: (updater: (value: boolean) => boolean) => void;
  onSetShowGraphSearch: (updater: (value: boolean) => boolean) => void;
  onSetStatusFilter: (value: StatusFilter) => void;
  onSetZoom: (updater: (value: number) => number) => void;
  onStartGraphPan: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onStartNodeDrag: (event: ReactPointerEvent<HTMLButtonElement>, node: GraphNodeForSurface) => void;
  onToggleGraphLayout: () => void;
  onUndo: () => void;
}) {
  return (
    <main className="dc-canvas-pane">
      <div className="dc-canvas-toolbar">
        <div>
          <Button disabled={undoDisabled} icon="undo" onClick={onUndo} small title={i18n.t("dataConnection.undoSelection")} />
          <Button disabled={redoDisabled} icon="redo" onClick={onRedo} small title={i18n.t("dataConnection.redoSelection")} />
          <Button
            icon="layout-auto"
            onClick={onToggleGraphLayout}
            small
            text={graphLayout === "layered" ? i18n.t("dataConnection.layoutLayered") : i18n.t("dataConnection.layoutRadial")}
            title={i18n.t("dataConnection.layoutGraph")}
          />
          <Button icon="search" onClick={() => onSetShowGraphSearch((visible) => !visible)} small text={i18n.t("dataConnection.searchGraph")} />
          <Button
            active={showGraphDetails}
            icon="tag"
            onClick={() => onSetShowGraphDetails((visible) => !visible)}
            small
            title={i18n.t("dataConnection.graphDetails")}
          />
          <Button
            active={focusLineage}
            disabled={!activeSource}
            icon="resolve"
            onClick={() => onSetFocusLineage((value) => !value)}
            small
            title={focusLineage ? i18n.t("dataConnection.clearLineageFocus") : i18n.t("dataConnection.focusLineage")}
          />
        </div>
        <select aria-label={i18n.t("dataConnection.columnsShown")} value={columnLimit} onChange={(event) => onColumnLimitChange(Number(event.currentTarget.value))}>
          <option value="5">{i18n.t("dataConnection.columnsShownCount", { count: 5 })}</option>
          <option value="7">{i18n.t("dataConnection.columnsShownCount", { count: 7 })}</option>
          <option value="12">{i18n.t("dataConnection.columnsShownCount", { count: 12 })}</option>
          <option value="50">{i18n.t("dataConnection.columnsShownCount", { count: 50 })}</option>
          <option value="100">{i18n.t("dataConnection.columnsShownCount", { count: 100 })}</option>
        </select>
      </div>
      <div
        aria-label={i18n.t("dataConnection.layoutGraph")}
        className={`dc-graph ${isPanning ? "panning" : ""} ${showGraphDetails ? "show-node-details" : "hide-node-details"}`}
        onPointerDown={onStartGraphPan}
      >
        <div
          className="dc-graph-stage"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px)`
          }}
        >
          <div
            className="dc-graph-world"
            ref={graphWorldRef}
            style={{
              transform: `scale(${zoom})`
            }}
          >
            <svg className="dc-graph-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {dataConnection.syncs.map((sync) => {
                const sourceNode = positionedNodes.find((node) => node.id === sync.sourceId);
                const syncNode = positionedNodes.find((node) => node.id === sync.id);
                if (!sourceNode || !syncNode) return null;
                if (!visibleNodeIds.has(sourceNode.id) || !visibleNodeIds.has(syncNode.id)) return null;
                return (
                  <line
                    className={activeSource?.id === sync.sourceId ? "active" : ""}
                    key={sync.id}
                    x1={sourceNode.x + graphNodeCenter.x}
                    y1={sourceNode.y + graphNodeCenter.y}
                    x2={syncNode.x + graphNodeCenter.x}
                    y2={syncNode.y + graphNodeCenter.y}
                  />
                );
              })}
            </svg>
            {visibleNodes.map((node) => {
              const isActive = activeItem?.id === node.id || activeSource?.id === node.id || (node.kind === "sync" && activeSyncs.some((sync) => sync.id === node.id));
              const isGraphMatch = matchesConnectionQuery(graphQuery, node.label, node.sublabel, node.id, node.payload);
              const nodeDetail = node.kind === "source" ? i18n.t("dataConnection.mappingsCount", { count: (node.payload as Source).ontologyDataSources.length }) : dataConnectionText(i18n, (node.payload as Sync).mode);
              const nodeLabel = dataConnectionText(i18n, node.label);
              const nodeSublabel = dataConnectionText(i18n, node.sublabel);
              return (
                <button
                  className={`${node.kind === "source" ? "dc-graph-node source" : "dc-graph-node sync"} ${isActive ? "active" : ""} ${graphQuery.trim() && !isGraphMatch ? "dimmed" : ""} ${graphQuery.trim() && isGraphMatch ? "matched" : ""} ${draggingNodeId === node.id ? "dragging" : ""}`}
                  key={node.id}
                  onClick={() => onSelectGraphNode(node)}
                  onDragStart={(event) => event.preventDefault()}
                  onPointerDown={(event) => onStartNodeDrag(event, node)}
                  style={{ left: `${node.x}%`, top: `${node.y}%` }}
                  title={`${nodeLabel} - ${nodeSublabel} - ${i18n.status(node.status)} - ${nodeDetail}`}
                  type="button"
                >
                  <span className={`dc-node-band ${node.status}`} />
                  <Icon icon={node.kind === "source" ? sourceIcon((node.payload as Source).kind) as never : "flow-linear"} />
                  <strong>{nodeLabel}</strong>
                  <span className="dc-node-subline">
                    <small>{nodeSublabel}</small>
                    {showGraphDetails ? <Tag minimal>{nodeDetail}</Tag> : null}
                  </span>
                </button>
              );
            })}
            {!visibleNodes.length ? (
              <div className="dc-graph-empty">
                <Icon icon="filter-remove" />
                <strong>{i18n.t("dataConnection.noGraphNodes")}</strong>
                <span>{i18n.t("dataConnection.noGraphNodesDescription")}</span>
                <Button icon="filter-remove" onClick={() => onSetStatusFilter("all")} small text={i18n.t("dataConnection.clearStatusFilter")} />
              </div>
            ) : null}
          </div>
        </div>
        {showGraphSearch ? (
          <div className="dc-graph-search">
            <InputGroup
              autoFocus
              leftIcon="search"
              onChange={(event) => onSetGraphQuery(event.currentTarget.value)}
              placeholder={i18n.t("dataConnection.graphSearchPlaceholder")}
              rightElement={graphQuery ? <Button icon="cross" minimal onClick={() => onSetGraphQuery("")} title={i18n.t("dataConnection.clearSearch")} /> : undefined}
              value={graphQuery}
            />
          </div>
        ) : null}
        <div className="dc-graph-legend" aria-label={i18n.t("dataConnection.statusFilter")}>
          {statusFilters.map((status) => {
            const count = graphStatusCounts[status];
            const disabled = count === 0 && status !== "all";
            return (
              <button
                className={statusFilter === status ? "active" : ""}
                disabled={disabled}
                key={status}
                onClick={() => onSetStatusFilter(status)}
                title={statusFilterLabel(status, count, i18n)}
                type="button"
              >
                <span className={`dc-legend-dot ${status}`} />
                <span>{status === "all" ? i18n.t("dataConnection.statusAll") : i18n.status(status)}</span>
                <strong>{count}</strong>
              </button>
            );
          })}
        </div>
        <div className="dc-zoom">
          <Button icon="zoom-in" onClick={() => onSetZoom((value) => Math.min(1.5, Number((value + 0.15).toFixed(2))))} small title={i18n.t("dataConnection.zoomIn")} />
          <Button icon="zoom-out" onClick={() => onSetZoom((value) => Math.max(0.7, Number((value - 0.15).toFixed(2))))} small title={i18n.t("dataConnection.zoomOut")} />
          <Button icon="zoom-to-fit" onClick={onResetGraphView} small title={i18n.t("dataConnection.fitGraph")} />
          <Tag minimal>{i18n.t("dataConnection.zoomLevel", { value: Math.round(zoom * 100) })}</Tag>
        </div>
      </div>
    </main>
  );
}
