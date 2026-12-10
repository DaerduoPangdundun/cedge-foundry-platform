import { AnchorButton, Button, Icon, Tag } from "@blueprintjs/core";
import { workflowLineageArtifactHref } from "../domain/WorkflowLineageArtifactRelations";
import { useEffect, useState } from "react";
import type { WorkflowLineageBranchResource, WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { sqlStudioStarterQueryForTable } from "../../sql-studio/model/sqlStudioRoute";
import { statusLabels } from "../domain/WorkflowLineageModel";
import { useWorkflowLineageObjectPreview } from "../integrations/object-preview/useWorkflowLineageObjectPreview";
import { WorkflowLineageWorkshopPanel } from "../integrations/workshop/WorkflowLineageWorkshopPanel";
import { WorkflowLineageImpactPanel } from "./WorkflowLineageImpactPanel";

type WorkflowLineageSqlTableContext = {
  datasetRid: string;
  tableId: string;
};

type WorkflowLineagePreviewTab = "preview" | "related" | "sql" | "impact";

function workflowLineageSqlTableContext(node: WorkflowLineageNode | undefined): WorkflowLineageSqlTableContext | null {
  if (!node || node.kind !== "output" || !node.payload || typeof node.payload !== "object") return null;
  const payload = node.payload as { datasetRid?: unknown; tableId?: unknown };
  if (typeof payload.tableId !== "string" || !payload.tableId.trim()) return null;
  const datasetRid = typeof payload.datasetRid === "string" && payload.datasetRid.trim()
    ? payload.datasetRid
    : `ri.foundry.main.dataset.${payload.tableId}`;
  return {
    datasetRid,
    tableId: payload.tableId
  };
}

function WorkflowLineageDatasetPreview({
  error,
  i18n,
  loading,
  previewTable,
  sqlTableContext
}: {
  error?: boolean;
  i18n: I18nApi;
  loading?: boolean;
  previewTable: DatasetPreviewTable | null | undefined;
  sqlTableContext: WorkflowLineageSqlTableContext | null;
}) {
  const columns = previewTable?.columns.slice(0, 10) ?? [];
  const rows = previewTable?.rows.slice(0, 12) ?? [];
  const totalRows = previewTable?.totalRows ?? rows.length;

  if (loading || error || !previewTable || !columns.length) {
    return (
      <div className={`workflow-lineage-dataset-preview empty${loading ? " loading" : ""}${error ? " error" : ""}`}>
        <Icon icon={loading ? "refresh" : error ? "warning-sign" : "panel-table"} />
        <strong>{i18n.t("workflowLineage.previewRows")}</strong>
        <span>{i18n.t(loading
          ? "workflowLineage.objectPreview.loading"
          : error
            ? "workflowLineage.objectPreview.loadFailed"
            : "workflowLineage.noPreviewRows")}</span>
        {sqlTableContext ? (
          <code>{sqlTableContext.tableId}</code>
        ) : null}
      </div>
    );
  }

  return (
    <div className="workflow-lineage-dataset-preview" data-testid="workflow-lineage-dataset-preview">
      <header>
        <strong>{i18n.t("workflowLineage.previewRows")}</strong>
        <Tag minimal>
          {i18n.t("workflowLineage.previewRowsCount", {
            rows: i18n.number(rows.length),
            total: i18n.number(totalRows)
          })}
        </Tag>
      </header>
      {sqlTableContext ? (
        <div className="workflow-lineage-preview-table-source">
          <span>{i18n.t("workflowLineage.previewSourceTable")}</span>
          <code>{sqlTableContext.tableId}</code>
        </div>
      ) : null}
      <div className="workflow-lineage-preview-table-scroll">
        <table>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.id} scope="col">{column.label || column.id}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {columns.map((column) => {
                  const value = String(row[column.id] ?? "");
                  return <td key={column.id} title={value}>{value || "-"}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function WorkflowLineageRelatedEdges({
  graphNodes,
  i18n,
  onGraphNodesSelect,
  relatedEdges,
  selectedNode
}: {
  graphNodes: readonly WorkflowLineageNode[];
  i18n: I18nApi;
  onGraphNodesSelect: (nodeIds: string[]) => void;
  relatedEdges: WorkflowLineageEdge[];
  selectedNode: WorkflowLineageNode | undefined;
}) {
  return (
    <div className="workflow-lineage-preview-relations">
      <header>
        <strong>{i18n.t("workflowLineage.related")}</strong>
        <Tag minimal>{i18n.number(relatedEdges.length)}</Tag>
      </header>
      <div className="workflow-lineage-relation-list">
        {relatedEdges.map((edge) => {
          const upstream = edge.to === selectedNode?.id;
          const other = graphNodes.find((candidate) => candidate.id === (upstream ? edge.from : edge.to));
          const artifactRelation = Boolean(other && (other.artifact || selectedNode?.artifact));
          const href = other && workflowLineageArtifactHref(other);
          return (
            <div className="workflow-lineage-relation-row" key={edge.id}>
              <Icon icon={upstream ? "arrow-left" : "arrow-right"} />
              <span>{artifactRelation
                ? <Button minimal onClick={() => onGraphNodesSelect([other!.id])} small text={other!.label} />
                : edge.label ?? edge.relationType}</span>
              <small>{artifactRelation ? i18n.t(upstream ? "workflowLineage.upstream" : "workflowLineage.downstream") : edge.relationType}</small>
              {href
                ? <AnchorButton href={href} icon="share" minimal role="link" small text={i18n.t("catalog.health.openResource")} />
                : <Tag minimal>{edge.provenance.confidence}</Tag>}
            </div>
          );
        })}
        {!relatedEdges.length ? <span className="workflow-lineage-muted">{i18n.t("workflowLineage.noRelatedEdges")}</span> : null}
      </div>
    </div>
  );
}

export function WorkflowLineagePreviewDock({
  branchLabel,
  collapsed,
  graphNodes,
  impactNodes = graphNodes,
  impactEdges = [],
  impactPanelRequest = 0,
  onImpactSelect,
  i18n,
  projectId,
  relatedEdges,
  previewTable,
  resources,
  selectedNode,
  selectedNodeIds = [],
  workshopPreviewNode,
  onCollapsedChange,
  onGraphNodesSelect,
  onOpenSqlStudioTable,
  onResourceSelect
}: {
  branchLabel: string;
  collapsed: boolean;
  graphNodes: readonly WorkflowLineageNode[];
  impactNodes?: readonly WorkflowLineageNode[];
  impactEdges?: readonly WorkflowLineageEdge[];
  impactPanelRequest?: number;
  onImpactSelect?: (ids: string[]) => void;
  i18n: I18nApi;
  projectId: string | null;
  relatedEdges: WorkflowLineageEdge[];
  previewTable?: DatasetPreviewTable | null;
  resources: WorkflowLineageBranchResource[];
  selectedNode: WorkflowLineageNode | undefined;
  selectedNodeIds?: readonly string[];
  workshopPreviewNode?: WorkflowLineageNode;
  onCollapsedChange: (collapsed: boolean) => void;
  onGraphNodesSelect: (nodeIds: string[]) => void;
  onOpenSqlStudioTable: (tableId: string) => void;
  onResourceSelect: (resource: WorkflowLineageBranchResource) => void;
}) {
  const diagnostics = selectedNode?.provenance.diagnostics ?? [];
  const upstreamCount = relatedEdges.filter((edge) => edge.to === selectedNode?.id).length;
  const downstreamCount = relatedEdges.filter((edge) => edge.from === selectedNode?.id).length;
  const sqlTableContext = workflowLineageSqlTableContext(selectedNode);
  const [activePreviewTab, setActivePreviewTab] = useState<WorkflowLineagePreviewTab>("preview");
  const activeSqlTableContext = !collapsed && activePreviewTab === "sql" ? sqlTableContext : null;
  const showSqlConsole = Boolean(activeSqlTableContext);
  const sqlConsoleQuery = sqlTableContext
    ? sqlStudioStarterQueryForTable({ rid: sqlTableContext.datasetRid })
    : "";
  const sqlTableId = sqlTableContext?.tableId ?? null;
  const workshopNodes = graphNodes.filter((node) => node.kind === "workshop");
  const workshopPanelActive = Boolean(workshopPreviewNode);
  const objectPreview = useWorkflowLineageObjectPreview({ locale: i18n.locale, node: selectedNode, projectId });
  const activePreviewTable = objectPreview.active ? objectPreview.table : previewTable;

  useEffect(() => {
    setActivePreviewTab(current => current === "impact" ? current : "preview");
  }, [selectedNode?.id]);

  useEffect(() => {
    if (impactPanelRequest > 0) setActivePreviewTab("impact");
  }, [impactPanelRequest]);

  useEffect(() => {
    if (!sqlTableId && activePreviewTab === "sql") setActivePreviewTab("preview");
  }, [activePreviewTab, sqlTableId]);

  // The official graph leaves the canvas edge-to-edge while preview is closed.
  // Graph settings and the selection details panel remain the explicit reopen paths.
  if (collapsed) return null;
  const artifact = selectedNode?.artifact;
  const artifactHref = selectedNode && workflowLineageArtifactHref(selectedNode);

  return (
    <section className={`workflow-lineage-preview-dock${showSqlConsole ? " has-sql-console" : ""}`}>
      <div className="workflow-lineage-preview-tabs">
        <button className={activePreviewTab === "impact" ? "active" : ""} type="button" onClick={() => setActivePreviewTab("impact")}>
          <Icon icon="diagram-tree" />{i18n.t("workflowLineage.workspace.impact")}
        </button>
        <button
          className={activePreviewTab === "preview" ? "active" : ""}
          type="button"
          onClick={() => {
            onCollapsedChange(false);
            setActivePreviewTab("preview");
          }}
        >
          <Icon icon="properties" />
          {i18n.t(workshopPanelActive ? "workshop.title" as MessageKey : "workflowLineage.preview")}
        </button>
        {!workshopPanelActive ? <button
          className={activePreviewTab === "related" ? "active" : ""}
          type="button"
          onClick={() => {
            onCollapsedChange(false);
            setActivePreviewTab("related");
          }}
        >
          <Icon icon="git-branch" />
          {i18n.t("workflowLineage.related")}
        </button> : null}
        {!workshopPanelActive && sqlTableContext ? (
          <button
            className={`workflow-lineage-sql-console-tab${activePreviewTab === "sql" ? " active" : ""}`}
            type="button"
            onClick={() => {
              onCollapsedChange(false);
              setActivePreviewTab((current) => current === "sql" ? "preview" : "sql");
            }}
          >
            <Icon icon="database" />
            {i18n.t("datasetPreview.sqlConsole")}
          </button>
        ) : null}
        <button
          aria-label={i18n.t("workflowLineage.hidePreview")}
          className="workflow-lineage-preview-collapse"
          onClick={() => onCollapsedChange(true)}
          title={i18n.t("workflowLineage.hidePreview")}
          type="button"
        >
          <Icon icon="chevron-down" />
          <span>{i18n.t("workflowLineage.hidePreview")}</span>
        </button>
      </div>
      {activePreviewTab === "impact" ? (
        <WorkflowLineageImpactPanel nodes={impactNodes} edges={impactEdges} selectedNodeIds={selectedNodeIds} i18n={i18n} onSelect={onImpactSelect ?? onGraphNodesSelect} />
      ) : workshopPanelActive && workshopPreviewNode ? (
          <WorkflowLineageWorkshopPanel
            graphNodes={graphNodes}
            i18n={i18n}
            selectedNode={workshopPreviewNode}
            selectedNodeIds={selectedNodeIds}
            workshopNodes={workshopNodes}
            onApplicationSelect={(node) => onGraphNodesSelect([node.id])}
            onGraphNodesSelect={onGraphNodesSelect}
          />
        ) : (
          <div className="workflow-lineage-preview-body">
          <aside className="workflow-lineage-preview-about">
            <strong>{selectedNode?.label ?? i18n.t("workflowLineage.noSelection")}</strong>
            <dl>
              <dt>{i18n.t("workflowLineage.detail.kind")}</dt>
              <dd>{selectedNode ? i18n.t(`workflowLineage.kind.${selectedNode.kind}` as MessageKey) : "-"}</dd>
              <dt>{i18n.t("workflowLineage.detail.branch")}</dt>
              <dd>{selectedNode?.branchState === "live" ? i18n.t("common.mainBranch") : branchLabel}</dd>
              <dt>{i18n.t("workflowLineage.upstream")}</dt>
              <dd>{i18n.number(upstreamCount)}</dd>
              <dt>{i18n.t("workflowLineage.downstream")}</dt>
              <dd>{i18n.number(downstreamCount)}</dd>
            </dl>
          </aside>
          {activePreviewTab === "related" ? (
            <WorkflowLineageRelatedEdges
              graphNodes={graphNodes}
              i18n={i18n}
              onGraphNodesSelect={onGraphNodesSelect}
              relatedEdges={relatedEdges}
              selectedNode={selectedNode}
            />
          ) : artifact && artifactHref ? (
            <section className="workflow-lineage-artifact-evidence">
              <strong>{selectedNode?.label}</strong>
              {artifact.publication ? (
                <>
                  <span>{i18n.t("pipeline.deployPanel.rows", { count: i18n.number(artifact.publication.rowCount) })}</span>
                  <code>{artifact.publication.transactionId}</code>
                </>
              ) : null}
              {artifact.inputFile ? <code title={artifact.inputFile.sha256}>{artifact.inputFile.fileId}</code> : null}
              <AnchorButton href={artifactHref} icon="share" minimal role="link" small text={i18n.t("catalog.health.openResource")} />
            </section>
          ) : (
            <WorkflowLineageDatasetPreview
              error={objectPreview.active && objectPreview.error}
              i18n={i18n}
              loading={objectPreview.active && objectPreview.loading}
              previewTable={activePreviewTable}
              sqlTableContext={sqlTableContext}
            />
          )}
          <aside className="workflow-lineage-preview-provenance">
            <strong>{i18n.t("workflowLineage.provenance")}</strong>
            <dl>
              <dt>{i18n.t("workflowLineage.sourceContract")}</dt>
              <dd>{selectedNode?.provenance.sourceContract ?? "-"}</dd>
              <dt>{i18n.t("workflowLineage.confidence")}</dt>
              <dd>{selectedNode?.provenance.confidence ?? "-"}</dd>
            </dl>
            <div className="workflow-lineage-preview-resources">
              <strong>{i18n.t("workflowLineage.resourcesOnBranch")}</strong>
              {resources.map((resource) => (
                <button key={resource.id} type="button" onClick={() => onResourceSelect(resource)}>
                  <Icon icon="document" />
                  <span>{resource.name}</span>
                  <Tag minimal intent={statusIntent(resource.status)}>{i18n.t(statusLabels[resource.status])}</Tag>
                </button>
              ))}
              {!resources.length ? <span className="workflow-lineage-muted">{i18n.t("workflowLineage.noNodeResources")}</span> : null}
            </div>
            {diagnostics.length ? (
              <ul>
                {diagnostics.slice(0, 2).map((diagnostic) => <li key={diagnostic}>{diagnostic}</li>)}
              </ul>
            ) : <span className="workflow-lineage-muted">{i18n.t("workflowLineage.noDiagnostics")}</span>}
          </aside>
          </div>
      )}
      {activeSqlTableContext ? (
        <div className="workflow-lineage-sql-console" aria-label={i18n.t("datasetPreview.sqlConsole")}>
          <div className="workflow-lineage-sql-console-header">
            <strong>{i18n.t("datasetPreview.sqlConsole")}</strong>
            <div className="workflow-lineage-sql-console-actions">
              <button onClick={() => onOpenSqlStudioTable(activeSqlTableContext.tableId)} type="button">
                <Icon icon="share" />
                <span>{i18n.t("datasetPreview.openSqlStudio")}</span>
              </button>
              <button aria-label={i18n.t("common.close" as MessageKey)} onClick={() => setActivePreviewTab("preview")} type="button">
                <Icon icon="cross" />
              </button>
            </div>
          </div>
          <pre className="workflow-lineage-sql-query"><code>{sqlConsoleQuery}</code></pre>
        </div>
      ) : null}
    </section>
  );
}
