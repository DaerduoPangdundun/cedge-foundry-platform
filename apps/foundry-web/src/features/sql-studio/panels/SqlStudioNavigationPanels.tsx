import { Button, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { SqlStudioHistoryItem, SqlStudioTable, SqlStudioWorkspaceResponse as SqlStudioWorkspace } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { formatDuration, formatSqlStudioRowCount } from "../model/sqlStudioFormatters";
import { historyItemLabel, historySqlPreview } from "../model/sqlStudioHistoryDisplay";
import type { SqlStudioDatasetTab, SqlStudioWorksheetScope } from "../model/sqlStudioTypes";
import { CopyField } from "./SqlStudioCopyField";
import { StatusFilterButton, type SqlStudioStatusFilter } from "./SqlStudioStatusFilterButton";

export function EmptyWorksheets({ scope, onBrowseAll }: { scope: SqlStudioWorksheetScope; onBrowseAll?: () => void }) {
  const i18n = useI18n();
  if (scope === "project") {
    return (
      <div className="sql-studio-empty-worksheets is-project">
        <Icon icon="document" size={42} />
        <span>{i18n.t("sqlStudio.emptyWorksheets.projectDescription")}</span>
        <button className="sql-studio-browse-all-worksheets" type="button" onClick={onBrowseAll}>
          <Icon icon="folder-open" />
          <span>{i18n.t("sqlStudio.emptyWorksheets.browseAll")}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="sql-studio-empty-worksheets">
      <Icon icon="document" size={42} />
      <span>{i18n.t("sqlStudio.emptyWorksheets.privateDescription")}</span>
    </div>
  );
}
export function DatasetLoadingView({
  activeTab = "preview",
  table,
  onDatasetTabChange
}: {
  activeTab?: SqlStudioDatasetTab;
  table: SqlStudioTable;
  onDatasetTabChange: (tab: SqlStudioDatasetTab) => void;
}) {
  const i18n = useI18n();
  const tabs = [
    ["preview", i18n.t("sqlStudio.dataset.tab.preview")],
    ["history", i18n.t("sqlStudio.dataset.tab.history")],
    ["details", i18n.t("sqlStudio.dataset.tab.details")],
    ["compare", i18n.t("sqlStudio.dataset.tab.compare")]
  ] as const;
  return (
    <div className="sql-studio-dataset-view sql-studio-dataset-loading">
      <nav className="sql-studio-dataset-tabs">
        {tabs.map(([id, label]) => (
          <button className={id === activeTab ? "is-active" : ""} key={id} type="button" onClick={() => onDatasetTabChange(id)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="sql-studio-dataset-main">
        <aside className="sql-studio-dataset-about">
          <h3><Icon icon="panel-table" /> {table.name}</h3>
          <div className="sql-studio-about-tabs">
            <button className="is-active" disabled type="button">{i18n.t("sqlStudio.dataset.about")}</button>
            <button disabled type="button">{i18n.t("sqlStudio.dataset.columns")}</button>
            <button disabled type="button">{i18n.t("sqlStudio.dataset.schedules")}</button>
          </div>
          <div className="sql-studio-dataset-skeleton" aria-label={i18n.t("sqlStudio.dataset.loadingMetadata")}>
            <span />
            <span />
            <span />
          </div>
          <Spinner className="sql-studio-dataset-loading-spinner" size={38} />
        </aside>
        <main className="sql-studio-dataset-table">
          <div className="sql-studio-dataset-table-head">
            <strong><Icon icon="panel-table" /> {table.name}</strong>
          </div>
          <div className="sql-studio-dataset-table-loading">
            <Spinner size={38} />
          </div>
        </main>
      </div>
    </div>
  );
}


export function LineageLoadingView() {
  return (
    <div className="sql-studio-lineage-loading-view">
      <Spinner size={66} />
    </div>
  );
}


export function LineageView({
  workspace,
  table,
  onBack
}: {
  workspace: SqlStudioWorkspace | null;
  table: SqlStudioTable | null;
  onBack: () => void;
}) {
  const i18n = useI18n();
  const nodes = workspace?.lineage.nodes ?? [];
  const edges = workspace?.lineage.edges ?? [];
  const tables = workspace?.folders.flatMap((folder) => folder.tables) ?? [];
  const preferredNodeId = table?.id ?? nodes[0]?.id ?? "";
  const [selectedNodeId, setSelectedNodeId] = useState(preferredNodeId);
  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? nodes[0] ?? null;
  const selectedTable = tables.find((candidate) => candidate.id === selectedNode?.id) ?? null;
  const upstreamIds = new Set(edges.filter((edge) => edge.to === selectedNode?.id).map((edge) => edge.from));
  const downstreamIds = new Set(edges.filter((edge) => edge.from === selectedNode?.id).map((edge) => edge.to));

  useEffect(() => {
    if (!nodes.some((node) => node.id === selectedNodeId)) setSelectedNodeId(preferredNodeId);
  }, [nodes, preferredNodeId, selectedNodeId]);

  return (
    <div className="sql-studio-lineage-view">
      <header className="sql-studio-lineage-toolbar">
        <strong>{i18n.t("sqlStudio.exploreLineage")}</strong>
        <Button icon="panel-table" onClick={onBack}>{i18n.t("sqlStudio.lineage.resourceOverview")}</Button>
      </header>
      {nodes.length ? (
        <div className="sql-studio-lineage-canvas">
          <div className="sql-studio-lineage-parent-nodes">
            {nodes.map((node) => (
              <button aria-pressed={node.id === selectedNode?.id} className={`sql-studio-lineage-node ${node.kind === "transform" ? "is-output" : "is-input"} ${node.id === selectedNode?.id ? "is-selected" : ""}`} key={node.id} type="button" onClick={() => setSelectedNodeId(node.id)}>
                <span>{node.label}</span>
                {upstreamIds.has(node.id) ? <Icon icon="arrow-right" /> : null}
                {downstreamIds.has(node.id) ? <Icon icon="arrow-left" /> : null}
              </button>
            ))}
          </div>
          {selectedNode ? (
            <aside className="sql-studio-lineage-selection-card">
              <header><Icon icon={selectedNode.kind === "transform" ? "layout" : "database"} /><span><strong>{selectedNode.label}</strong><small>{selectedNode.kind === "transform" ? i18n.t("sqlStudio.lineage.outputDataset") : i18n.t("sqlStudio.lineage.inputDataset")}</small></span></header>
              <dl>
                {selectedTable?.path ? <div><dt>{i18n.t("sqlStudio.lineage.nodePath")}</dt><dd><CopyField value={selectedTable.path} displayValue={selectedTable.path} iconSize={12} /></dd></div> : null}
                {selectedTable ? <><div><dt>{i18n.t("sqlStudio.lineage.rowCount")}</dt><dd>{formatSqlStudioRowCount(selectedTable, i18n)}</dd></div><div><dt>{i18n.t("sqlStudio.lineage.columnCount")}</dt><dd>{i18n.number(selectedTable.columns.length)}</dd></div></> : null}
              </dl>
            </aside>
          ) : null}
        </div>
      ) : (
        <div className="sql-studio-empty-state"><Icon icon="data-lineage" /><strong>{i18n.t("sqlStudio.lineage.emptyTitle" as never)}</strong><span>{i18n.t("sqlStudio.lineage.emptyDescription" as never)}</span></div>
      )}
    </div>
  );
}

export function HistoryPanel({
  availableResultTableIds,
  history,
  onDatasetOpen,
  onSqlOpen,
  onSqlRun
}: {
  availableResultTableIds: ReadonlySet<string>;
  history: SqlStudioHistoryItem[];
  onDatasetOpen: (item: SqlStudioHistoryItem) => void;
  onSqlOpen: (item: SqlStudioHistoryItem) => void;
  onSqlRun: (item: SqlStudioHistoryItem) => void;
}) {
  const i18n = useI18n();
  const [historyQuery, setHistoryQuery] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<Set<SqlStudioStatusFilter>>(() => new Set(["succeeded", "failed", "running"]));
  const normalizedHistoryQuery = historyQuery.trim().toLowerCase();
  const statusFilteredHistory = history.filter((item) => selectedStatuses.has(item.status));
  const visibleHistory = normalizedHistoryQuery
    ? statusFilteredHistory.filter((item) => historyItemMatchesQuery(item, normalizedHistoryQuery))
    : statusFilteredHistory;
  const emptyFilteredByStatus = !visibleHistory.length && !normalizedHistoryQuery && history.length > 0;
  return (
    <div className="sql-studio-history-panel">
      <h3>{i18n.t("sqlStudio.dataset.tab.history")}</h3>
      {history.length ? (
        <div className="sql-studio-history-search">
          <InputGroup
            leftIcon="search"
            placeholder={i18n.t("sqlStudio.history.searchPlaceholder")}
            small
            value={historyQuery}
            onChange={(event) => setHistoryQuery(event.currentTarget.value)}
          />
          {historyQuery ? (
            <Button icon="cross" minimal small onClick={() => setHistoryQuery("")}>
              {i18n.t("sqlStudio.history.clearSearch")}
            </Button>
          ) : null}
          <StatusFilterButton label={i18n.t("sqlStudio.history.filter")} selected={selectedStatuses} onChange={setSelectedStatuses} />
          <span>{i18n.t("sqlStudio.history.searchCount", {
            shown: i18n.number(visibleHistory.length),
            total: i18n.number(history.length)
          })}</span>
        </div>
      ) : null}
      {visibleHistory.length ? visibleHistory.map((item) => {
        const hasResultTable = Boolean(item.resultTableId && availableResultTableIds.has(item.resultTableId));
        const hasSql = Boolean(item.sql?.trim());
        const sqlPreview = historySqlPreview(item.sql);
        return (
          <article className="sql-studio-history-item" key={item.id}>
            <div>
              <Icon icon={item.status === "succeeded" ? "tick-circle" : item.status === "failed" ? "error" : "time"} />
              <span>
                 <strong>{historyItemLabel(item.label, i18n)}</strong>
                 {sqlPreview ? <small className="sql-studio-history-sql" title={item.sql}>{sqlPreview}</small> : null}
                 {item.errorMessage ? <small className="sql-studio-history-error">{item.errorMessage}</small> : null}
                 <small>{formatDuration(item.durationMs)}</small>
              </span>
            </div>
            <div className="sql-studio-history-item-actions">
              <Button disabled={!hasSql} icon="edit" minimal small onClick={() => onSqlOpen(item)}>
                {i18n.t("sqlStudio.history.openSql")}
              </Button>
              <Button disabled={!hasSql} icon="play" minimal small onClick={() => onSqlRun(item)}>
                {i18n.t("sqlStudio.history.runAgain")}
              </Button>
              <Button
                disabled={!hasResultTable}
                icon="document-open"
                minimal
                onClick={() => onDatasetOpen(item)}
                small
                title={hasResultTable ? undefined : i18n.t("sqlStudio.history.openResultUnavailable")}
              >
                {i18n.t("sqlStudio.history.openResult")}
              </Button>
            </div>
          </article>
        );
      }) : history.length ? (
        <div className="sql-studio-empty-worksheets">
          <Icon icon={emptyFilteredByStatus ? "filter-remove" : "search"} size={42} />
          <span>{i18n.t(emptyFilteredByStatus ? "sqlStudio.history.noMatchingStatuses" : "sqlStudio.history.noSearchResults")}</span>
        </div>
      ) : (
        <div className="sql-studio-empty-worksheets">
          <Icon icon="history" size={42} />
          <span>{i18n.t("sqlStudio.history.noQueriesYet")}</span>
        </div>
      )}
    </div>
  );
}

function historyItemMatchesQuery(item: SqlStudioHistoryItem, query: string) {
  return [
    item.label,
    item.sql,
    item.errorMessage,
    item.resultTableId,
    item.worksheetId,
    item.status
  ].some((value) => value?.toLowerCase().includes(query));
}
