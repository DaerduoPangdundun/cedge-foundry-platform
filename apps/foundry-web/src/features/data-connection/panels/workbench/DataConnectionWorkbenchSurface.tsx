import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { tabLabel, type Source, type Sync } from "../../domain/dataConnectionModel";
import { ConnectionBrowser, DetailPane } from "..";
import { DataConnectionGraphSurface } from "./DataConnectionGraphSurface";
import { DataConnectionPreviewPanel } from "./DataConnectionPreviewPanel";
import type { DataConnectionGraphController } from "../../shared/controllers/useDataConnectionGraphController";
import type { DataConnectionOperationsController } from "../../shared/controllers/useDataConnectionOperationsController";
import type { DataConnectionPreviewController } from "../../shared/controllers/useDataConnectionPreviewController";
import type { DataConnectionSourceDetailController } from "../../shared/controllers/useDataConnectionSourceDetailController";
import type { DataConnectionWorkbenchController } from "../../shared/controllers/useDataConnectionWorkbenchController";

export function DataConnectionWorkbenchSurface({
  dataConnection,
  dataConnectionTitle,
  graph,
  i18n,
  operations,
  preview,
  sourceDetail,
  workbench
}: {
  dataConnection: DataConnectionRegistryResponse;
  dataConnectionTitle: string;
  graph: DataConnectionGraphController;
  i18n: I18nApi;
  operations: DataConnectionOperationsController;
  preview: DataConnectionPreviewController;
  sourceDetail: DataConnectionSourceDetailController;
  workbench: DataConnectionWorkbenchController;
}) {
  function selectGraphNode(node: { kind: "source" | "sync"; payload: Source | Sync }) {
    if (graph.consumeSuppressedNodeClick()) {
      return;
    }
    if (node.kind === "source") {
      workbench.selectRelated("source", node.payload.id);
      return;
    }
    workbench.selectRelated("sync", node.payload.id);
  }

  return (
    <>
      <div className="dc-breadcrumb">
        <button onClick={() => workbench.activateTab("sources")} type="button">{i18n.t("dataConnection.allSources")}</button>
        <Icon icon="chevron-right" />
        <span>{workbench.contextSourceName}</span>
        <Icon icon="chevron-right" />
        <strong>{tabLabel(workbench.activeTab, i18n)}</strong>
      </div>

      <div className="dc-workbench">
        <ConnectionBrowser
          activeItem={workbench.activeItem}
          activeTab={workbench.activeTab}
          items={workbench.items}
          localQuery={workbench.localQuery}
          navigationLabel={dataConnectionTitle}
          registry={dataConnection}
          onLocalQueryChange={workbench.setLocalQuery}
          onSelect={workbench.selectBrowserItem}
          onTabChange={workbench.activateTab}
        />

        <DataConnectionGraphSurface
          activeItem={workbench.activeItem}
          activeSource={workbench.activeSource}
          activeSyncs={sourceDetail.activeSyncs}
          columnLimit={preview.columnLimit}
          dataConnection={dataConnection}
          draggingNodeId={graph.draggingNodeId}
          focusLineage={graph.focusLineage}
          graphLayout={graph.graphLayout}
          graphNodeCenter={graph.graphNodeCenter}
          graphQuery={graph.graphQuery}
          graphStatusCounts={graph.graphStatusCounts}
          graphWorldRef={graph.graphWorldRef}
          i18n={i18n}
          isPanning={graph.isPanning}
          pan={graph.pan}
          positionedNodes={graph.positionedNodes}
          redoDisabled={workbench.redoDisabled}
          showGraphDetails={graph.showGraphDetails}
          showGraphSearch={graph.showGraphSearch}
          statusFilter={graph.statusFilter}
          undoDisabled={workbench.undoDisabled}
          visibleNodeIds={graph.visibleNodeIds}
          visibleNodes={graph.visibleNodes}
          zoom={graph.zoom}
          onColumnLimitChange={preview.setColumnLimit}
          onRedo={workbench.redoSelection}
          onResetGraphView={graph.resetGraphView}
          onSelectGraphNode={selectGraphNode}
          onSetFocusLineage={graph.setFocusLineage}
          onSetGraphQuery={graph.setGraphQuery}
          onSetShowGraphDetails={graph.setShowGraphDetails}
          onSetShowGraphSearch={graph.setShowGraphSearch}
          onSetStatusFilter={graph.setStatusFilter}
          onSetZoom={graph.setZoom}
          onStartGraphPan={graph.startGraphPan}
          onStartNodeDrag={graph.startNodeDrag}
          onToggleGraphLayout={graph.toggleGraphLayout}
          onUndo={workbench.undoSelection}
        />

        <DetailPane
          activeItem={workbench.active?.kind === "config" ? null : workbench.activeItem}
          activeTab={workbench.activeTab}
          activeSourceDetail={sourceDetail.activeSourceDetail}
          detailTab={workbench.detailTab}
          fieldQuery={preview.fieldQuery}
          fields={preview.fields}
          registry={dataConnection}
          showConfiguration={workbench.active?.kind === "config"}
          onActivateConfig={() => workbench.activateTab("external")}
          onCheckAgent={operations.checkAgent}
          onDetailTab={workbench.setDetailTab}
          onFieldQueryChange={preview.setFieldQuery}
          onOpenPlanner={() => operations.openSyncPlanner(workbench.activeSource?.id ?? null)}
          onRunSync={operations.runSync}
          onSelectRelated={workbench.selectRelated}
          onTestSource={operations.testSource}
          onTestWebhook={operations.testWebhook}
          onValidateConfig={operations.validateConfig}
        />
      </div>

      <DataConnectionPreviewPanel
        activeSource={workbench.activeSource}
        i18n={i18n}
        operationLog={operations.operationLog}
        previewPanel={preview.previewPanel}
        showOperationLog={operations.showOperationLog}
        writeBackProposalLoading={operations.writeBackProposalLoading}
        writeBackProposalPendingIds={operations.writeBackProposalPendingIds}
        writeBackProposalSummary={operations.writeBackProposalSummary}
        writeBackProposals={operations.writeBackProposals}
        onApproveWriteBackProposal={operations.approveWriteBackProposal}
        onClearOperationLog={operations.clearOperationLog}
        onDrainWriteBackProjectionWorker={operations.drainWriteBackProjectionWorker}
        onDrainWriteBackProposals={operations.drainWriteBackProposals}
        onExecuteWriteBackProposal={operations.executeWriteBackProposal}
        onReconcileWriteBackProposal={operations.reconcileWriteBackProposal}
        onRefreshWriteBackProposals={operations.refreshWriteBackProposals}
        onRejectWriteBackProposal={operations.rejectWriteBackProposal}
        onToggleOperationLog={operations.toggleOperationLog}
      />
    </>
  );
}
