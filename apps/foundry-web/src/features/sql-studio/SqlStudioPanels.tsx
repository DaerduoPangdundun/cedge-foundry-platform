import { Button, Icon, InputGroup, Popover, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type {
  SqlStudioBuildRecord,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet
} from "#shared/sql-studio";
import { useI18n } from "../../i18n/context";
import {
  datasetSchemaJson,
  formatBuildTimestamp,
  formatDuration,
  formatSqlStudioRowCount,
  typeGlyph
} from "./model/sqlStudioFormatters";
import { sqlStudioProjectPathFromDatasetPath } from "./model/sqlStudioPaths";
import { historyItemLabel, historySqlPreview } from "./model/sqlStudioHistoryDisplay";
import {
  historyMetricLabel,
  historyMetricOptions,
  historyRangeOptions,
  historyRangeSelection,
  type SqlStudioHistoryMetric,
  type SqlStudioHistoryRange
} from "./model/sqlStudioHistoryMetrics";
import { filterSqlStudioTableRows } from "./model/sqlStudioResultData";
import {
  type SqlStudioDatasetDetailsTab,
  type SqlStudioDatasetTab,
  type SqlStudioHistoryMode
} from "./model/sqlStudioTypes";
import { DataGrid } from "./panels/SqlStudioDataGrid";
import { BuildLoadingView, BuildView } from "./panels/SqlStudioBuildView";
import { SqlAiPanel, type SqlAiExchange, type SqlStudioSqlContext } from "./panels/SqlStudioAiPanel";
import { CopyField } from "./panels/SqlStudioCopyField";
import { DatasetHistoryJobDetailsView } from "./panels/SqlStudioDatasetHistoryJobDetails";
import { ProjectPickerDialog } from "./panels/SqlStudioProjectPickerDialog";
import { QueryResultPane, ResultPane, RunningBuildPane, SavedTableResultPane } from "./panels/SqlStudioResultPane";
import { ResultChart } from "./panels/SqlStudioResultChart";
import { SaveWorksheetDialog } from "./panels/SqlStudioSaveWorksheetDialog";
import { StatusFilterButton, type SqlStudioStatusFilter } from "./panels/SqlStudioStatusFilterButton";
import { SqlStudioTableMetadataFields } from "./panels/SqlStudioTableMetadata";
import {
  DatasetLoadingView,
  EmptyWorksheets,
  HistoryPanel,
  LineageLoadingView,
  LineageView
} from "./panels/SqlStudioNavigationPanels";

export {
  DataGrid,
  BuildLoadingView,
  BuildView,
  DatasetHistoryJobDetailsView,
  DatasetLoadingView,
  EmptyWorksheets,
  HistoryPanel,
  LineageLoadingView,
  LineageView,
  ProjectPickerDialog,
  QueryResultPane,
  ResultChart,
  ResultPane,
  RunningBuildPane,
  SavedTableResultPane,
  SaveWorksheetDialog,
  SqlAiPanel
};
export type { SqlAiExchange, SqlStudioSqlContext };

type SqlStudioPreviewAboutTab = "about" | "columns";

export function sqlStudioDatasetStarterQuery(table: Pick<SqlStudioTable, "path">) {
  return `SELECT *\nFROM \`${table.path}\`\nLIMIT 100`;
}

function sqlStudioInputLocation(table: Pick<SqlStudioTable, "path">, input: string) {
  const projectPath = sqlStudioProjectPathFromDatasetPath(table.path);
  return projectPath ? `${projectPath}/raw_data/${input}` : input;
}

function ColumnTypeInline({ type }: { type: SqlStudioTable["columns"][number]["type"] }) {
  return (
    <span className="sql-studio-column-type-inline">
      <span className="sql-studio-column-type-glyph" aria-hidden="true">{typeGlyph(type)}</span>{" "}
      <span>{type}</span>
    </span>
  );
}


export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function worksheetDisplayVersion(worksheet: Pick<SqlStudioWorksheet, "version">): number {
  return Math.max(0, worksheet.version - 1);
}

export function DatasetView({
  build,
  consoleOpen,
  consoleFocusTick,
  datasetTab,
  history = [],
  table,
  onBuildOpen,
  onConsoleOpen,
  onConsoleOpenChange,
  onDatasetTabChange,
  onLineageOpen
}: {
  build: SqlStudioBuildRecord | null;
  consoleOpen: boolean;
  consoleFocusTick: number;
  datasetTab: SqlStudioDatasetTab;
  history?: SqlStudioHistoryItem[];
  table: SqlStudioTable;
  onBuildOpen: () => void;
  onConsoleOpen: (starterSql: string, options?: { run?: boolean; save?: boolean }) => void;
  onConsoleOpenChange: (open: boolean) => void;
  onDatasetTabChange: (tab: SqlStudioDatasetTab) => void;
  onLineageOpen: () => void;
}) {
  const i18n = useI18n();
  const tabs = [
    ["preview", i18n.t("sqlStudio.dataset.tab.preview")],
    ["history", i18n.t("sqlStudio.dataset.tab.history")],
    ["details", i18n.t("sqlStudio.dataset.tab.details")],
    ["compare", i18n.t("sqlStudio.dataset.tab.compare")]
  ] as const;
  const [historyMode, setHistoryMode] = useState<SqlStudioHistoryMode>("summary");
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [detailsTab, setDetailsTab] = useState<SqlStudioDatasetDetailsTab>("about");
  const [previewAboutTab, setPreviewAboutTab] = useState<SqlStudioPreviewAboutTab>("about");
  const [previewFilterText, setPreviewFilterText] = useState("");
  const datasetConsoleRef = useRef<HTMLDivElement | null>(null);
  const starterQuery = sqlStudioDatasetStarterQuery(table);
  const materializationSql = history.find((item) => item.resultTableId === table.id)?.sql ?? starterQuery;
  const previewRowLimit = 70;
  const previewFilteredRowCount = filterSqlStudioTableRows(table, previewFilterText).length;
  const previewRowCount = Math.min(previewFilteredRowCount, previewRowLimit);
  const selectedHistoryItem = history.find((item) => item.id === selectedHistoryId) ?? history[0] ?? null;

  useEffect(() => {
    if (!consoleFocusTick) return;
    onConsoleOpenChange(true);
    window.setTimeout(() => datasetConsoleRef.current?.scrollIntoView({ block: "nearest" }), 0);
  }, [consoleFocusTick, onConsoleOpenChange]);

  useEffect(() => {
    setHistoryMode("summary");
    setSelectedHistoryId(null);
    setDetailsTab("about");
    setPreviewAboutTab("about");
    setPreviewFilterText("");
  }, [table.id]);

  function handleDatasetTabClick(tab: SqlStudioDatasetTab) {
    onDatasetTabChange(tab);
    if (tab === "history") {
      setHistoryMode("summary");
    }
    if (tab === "details") {
      setDetailsTab("about");
    }
    if (tab === "preview") {
      setPreviewAboutTab("about");
    }
  }

  return (
    <div className="sql-studio-dataset-view">
      <nav className="sql-studio-dataset-tabs">
        <span className="sql-studio-dataset-tab-list">
          {tabs.map(([id, label]) => (
            <button className={datasetTab === id ? "is-active" : ""} key={id} type="button" onClick={() => handleDatasetTabClick(id)}>
              {label}
            </button>
          ))}
        </span>
      </nav>
      {datasetTab === "history" ? (
        historyMode === "details" && selectedHistoryItem ? (
          <DatasetHistoryJobDetailsView
            build={build}
            item={selectedHistoryItem}
            table={table}
            onBack={() => setHistoryMode("summary")}
            onBuildOpen={onBuildOpen}
          />
        ) : (
          <DatasetHistoryView
            build={build}
            history={history}
            onJobDetailsOpen={(item) => {
              setSelectedHistoryId(item.id);
              setHistoryMode("details");
            }}
          />
        )
      ) : datasetTab === "details" ? (
        <DatasetDetailsView activeTab={detailsTab} table={table} onLineageOpen={onLineageOpen} onTabChange={setDetailsTab} />
      ) : datasetTab === "compare" ? (
        <DatasetCompareView build={build} table={table} />
      ) : (
        <div className="sql-studio-dataset-main">
          <aside className="sql-studio-dataset-about">
            <h3><Icon icon="panel-table" /> {table.name}</h3>
            <div className="sql-studio-about-tabs">
              <button className={previewAboutTab === "about" ? "is-active" : ""} type="button" onClick={() => setPreviewAboutTab("about")}>{i18n.t("sqlStudio.dataset.about")}</button>
              <button className={previewAboutTab === "columns" ? "is-active" : ""} type="button" onClick={() => setPreviewAboutTab("columns")}>{i18n.t("sqlStudio.dataset.columns")}</button>
            </div>
            {previewAboutTab === "about" ? (
              <>
                <dl>
                  <dt>{i18n.t("sqlStudio.dataset.updated")}</dt><dd>{table.updatedAt}</dd>
                  <dt>{i18n.t("sqlStudio.dataset.location")}</dt>
                  <dd>
                    <span>{table.path}</span>
                    <CopyField className="sql-studio-inline-link" displayValue={i18n.t("common.copy")} value={table.path} />
                  </dd>
                  <dt>{i18n.t("sqlStudio.dataset.type")}</dt><dd>{i18n.t("sqlStudio.dataset.dataset")}</dd>
                  <SqlStudioTableMetadataFields table={table} />
                  <dt>{i18n.t("sqlStudio.dataset.rid")}</dt>
                  <dd>
                    <CopyField className="sql-studio-rid-copy" iconSize={13} value={table.rid} />
                  </dd>
                  <dt>{i18n.t("sqlStudio.dataset.size")}</dt>
                  <dd className="sql-studio-size-detail">
                    <span>{i18n.t("sqlStudio.dataset.sizeSummary", { columns: table.columns.length, size: table.sizeLabel })}</span>
                    <Icon icon="info-sign" size={13} />
                    <span>{i18n.t("sqlStudio.dataset.rowCount", { count: formatSqlStudioRowCount(table, i18n) })}</span>
                  </dd>
                  <dt>{i18n.t("sqlStudio.dataset.updatedVia")}</dt>
                  <dd>
                    <button className="sql-studio-updated-via" type="button" aria-describedby="materialization-sql-tooltip">
                      <Icon icon="panel-table" size={13} />
                      <span>{table.updatedVia ?? i18n.t("sqlStudio.dataset.sqlQuery")}</span>
                      <span className="sql-studio-updated-via-tooltip" id="materialization-sql-tooltip" role="tooltip">
                        {materializationSql}
                      </span>
                    </button>
                  </dd>
                </dl>
                <section className="sql-studio-about-section">
                  <h4>{i18n.t("sqlStudio.dataset.inputs")} <Button icon="data-lineage" minimal small onClick={onLineageOpen}>{i18n.t("sqlStudio.dataset.exploreDataLineage")}</Button></h4>
                  {(table.inputs ?? []).map((input) => (
                    <div className="sql-studio-input-row" key={input}>
                      <Icon icon="panel-table" />
                      <span>{input}</span>
                      <small>{sqlStudioInputLocation(table, input)}</small>
                    </div>
                  ))}
                </section>
              </>
            ) : (
              <div className="sql-studio-about-columns">
                {table.columns.map((column) => (
                  <section key={column.id}>
                    <Icon icon="column-layout" />
                    <span>
                      <strong>{column.label}</strong>
                      <small>{column.id}</small>
                    </span>
                    <Tag minimal><ColumnTypeInline type={column.type} /></Tag>
                  </section>
                ))}
              </div>
            )}
          </aside>
          <main className="sql-studio-dataset-table">
            <div className="sql-studio-dataset-table-head">
              <strong><Icon icon="panel-table" /> {table.name}</strong>
              <span>{i18n.t("sqlStudio.dataset.showingRows", { count: i18n.number(previewRowCount) })}</span>
              <InputGroup
                leftIcon="search"
                placeholder={i18n.t("sqlStudio.dataset.searchColumns")}
                value={previewFilterText}
                onChange={(event) => setPreviewFilterText(event.currentTarget.value)}
              />
            </div>
            <DataGrid
              filterText={previewFilterText}
              hideFilterInput
              maxRows={previewRowLimit}
              table={table}
              onFilterTextChange={setPreviewFilterText}
            />
            <section
              className={`sql-studio-dataset-console ${consoleOpen ? "is-open" : "is-collapsed"}`}
              data-testid="sql-studio-dataset-console"
              ref={datasetConsoleRef}
            >
              <header>
                <span>
                  <Icon icon="console" />
                  <strong>{i18n.t("sqlStudio.dataset.consoleTitle")}</strong>
                  <small>{i18n.t("sqlStudio.dataset.consoleSubtitle", { name: table.name })}</small>
                </span>
                <div>
                  <Button icon="data-lineage" minimal small onClick={onLineageOpen}>{i18n.t("sqlStudio.exploreLineage")}</Button>
                  <Button icon="document-open" minimal small onClick={() => onConsoleOpen(starterQuery)}>{i18n.t("sqlStudio.openInStudio")}</Button>
                  <Button
                    aria-label={consoleOpen ? i18n.t("sqlStudio.dataset.consoleCollapse") : i18n.t("sqlStudio.dataset.consoleExpand")}
                    icon={consoleOpen ? "chevron-down" : "chevron-up"}
                    minimal
                    small
                    onClick={() => onConsoleOpenChange(!consoleOpen)}
                  />
                </div>
              </header>
              {consoleOpen ? (
                <>
                  <div className="sql-studio-dataset-console-context">
                    <Tag minimal icon="panel-table">{i18n.t("sqlStudio.dataset.dataset")}</Tag>
                    <CopyField className="sql-studio-dataset-console-path" iconSize={12} value={table.path} />
                    <Tag minimal icon="code">{i18n.t("sqlStudio.dataset.consoleStarterQuery")}</Tag>
                    <Tag minimal icon="filter">{i18n.t("sqlStudio.dataset.consoleLimit", { count: 100 })}</Tag>
                  </div>
                  <pre>{starterQuery}</pre>
                  <footer>
                    <span>{i18n.t("sqlStudio.dataset.consoleFooter", { rows: formatSqlStudioRowCount(table, i18n), columns: i18n.number(table.columns.length) })}</span>
                    <div className="sql-studio-dataset-console-actions">
                      <Button icon="play" minimal small onClick={() => onConsoleOpen(starterQuery, { run: true })}>{i18n.t("sqlStudio.dataset.consoleRunInStudio")}</Button>
                      <Button icon="floppy-disk" minimal small onClick={() => onConsoleOpen(starterQuery, { save: true })}>{i18n.t("sqlStudio.dataset.consoleSaveWorksheet")}</Button>
                      <Button icon="fullscreen" intent="primary" small onClick={() => onConsoleOpen(starterQuery)}>{i18n.t("sqlStudio.dataset.consoleExpandToStudio")}</Button>
                    </div>
                  </footer>
                </>
              ) : null}
            </section>
          </main>
        </div>
      )}
    </div>
  );
}

function DatasetCompareView({ build, table }: { build: SqlStudioBuildRecord | null; table: SqlStudioTable }) {
  const i18n = useI18n();
  const comparison = build?.comparison ?? null;
  const durationDelta = comparison
    ? `${comparison.durationDeltaMs > 0 ? "+" : comparison.durationDeltaMs < 0 ? "-" : ""}${formatDuration(Math.abs(comparison.durationDeltaMs))}`
    : null;
  return (
    <div className="sql-studio-dataset-status-view">
      <header>
        <Icon icon="comparison" />
        <span>
          <strong>{i18n.t("sqlStudio.dataset.tab.compare")}</strong>
          <small>{i18n.t("sqlStudio.dataset.compareSummary")}</small>
        </span>
      </header>
      <div className="sql-studio-dataset-status-metrics">
        <span><small>{i18n.t("sqlStudio.dataset.currentRows")}</small><strong>{formatSqlStudioRowCount(table, i18n)}</strong></span>
        <span><small>{i18n.t("sqlStudio.dataset.currentColumns")}</small><strong>{i18n.number(table.columns.length)}</strong></span>
      </div>
      {comparison ? (
        <section className="sql-studio-history-compare-card sql-studio-dataset-compare-card">
          <header>
            <Icon icon="comparison" />
            <span>
              <strong>{i18n.t("sqlStudio.history.compareSummary")}</strong>
              <small>{i18n.t("sqlStudio.history.compare.previousBuildDescription")}</small>
            </span>
            <Tag minimal title={comparison.baselineBuildId}>{i18n.t("sqlStudio.history.compare.previousBuild")}</Tag>
          </header>
          <div>
            <span><small>{i18n.t("sqlStudio.history.compare.rowsChanged")}</small><strong>{i18n.number(comparison.rowsChanged)}</strong></span>
            <span><small>{i18n.t("sqlStudio.history.compare.schemaChanges")}</small><strong>{comparison.schemaChanges ? i18n.number(comparison.schemaChanges) : i18n.t("sqlStudio.history.compare.none")}</strong></span>
            <span><small>{i18n.t("sqlStudio.history.compare.durationDelta")}</small><strong>{durationDelta}</strong></span>
          </div>
        </section>
      ) : (
        <div className="sql-studio-dataset-status-empty">
          <Icon icon="changes" size={36} />
          <strong>{i18n.t("sqlStudio.dataset.noComparisonData")}</strong>
          <span>{i18n.t("sqlStudio.dataset.noComparisonDataDescription")}</span>
        </div>
      )}
    </div>
  );
}

export function DatasetDetailsView({
  activeTab,
  table,
  onLineageOpen,
  onTabChange
}: {
  activeTab: SqlStudioDatasetDetailsTab;
  table: SqlStudioTable;
  onLineageOpen: () => void;
  onTabChange: (tab: SqlStudioDatasetDetailsTab) => void;
}) {
  const i18n = useI18n();
  const navItems: Array<[SqlStudioDatasetDetailsTab, string]> = [
    ["about", i18n.t("sqlStudio.dataset.about")],
    ["schema", i18n.t("sqlStudio.dataset.schema")]
  ];

  return (
    <div className="sql-studio-details-view">
      <aside className="sql-studio-details-nav" aria-label={i18n.t("sqlStudio.dataset.detailsNavigation")}>
        {navItems.map(([id, label]) => (
          <button className={activeTab === id ? "is-active" : ""} key={id} type="button" onClick={() => onTabChange(id)}>
            {label}
          </button>
        ))}
      </aside>
      {activeTab === "schema" ? (
        <DatasetSchemaDetails table={table} />
      ) : (
        <DatasetAboutDetails table={table} onLineageOpen={onLineageOpen} />
      )}
    </div>
  );
}

export function DatasetAboutDetails({ table, onLineageOpen }: { table: SqlStudioTable; onLineageOpen: () => void }) {
  const i18n = useI18n();
  return (
    <main className="sql-studio-details-card sql-studio-details-about">
      <header><Icon icon="properties" /><strong>{i18n.t("sqlStudio.dataset.about")}</strong></header>
      <div className="sql-studio-details-columns">
        <dl>
          <dt>{i18n.t("sqlStudio.dataset.lastUpdated")}</dt><dd>{table.updatedAt}</dd>
          <dt>{i18n.t("sqlStudio.dataset.columns")}</dt><dd>{table.columns.length}</dd>
          <SqlStudioTableMetadataFields table={table} />
          <dt>{i18n.t("sqlStudio.dataset.size")}</dt><dd>{i18n.t("sqlStudio.dataset.totalValue", { value: table.sizeLabel })}<br />{i18n.t("sqlStudio.dataset.datasetValue", { value: table.sizeLabel })}</dd>
          <dt>{i18n.t("sqlStudio.dataset.datasetRid")}</dt>
          <dd>
            <CopyField displayValue={table.rid.slice(-31)} value={table.rid} />
          </dd>
        </dl>
        <section>
          <h4>{i18n.t("sqlStudio.dataset.inputs")} <button className="sql-studio-inline-link" type="button" onClick={onLineageOpen}><Icon icon="data-lineage" /> {i18n.t("sqlStudio.dataset.exploreLineage")}</button></h4>
          {(table.inputs ?? []).map((input) => (
            <p className="sql-studio-details-resource-line" key={input}><Icon icon="panel-table" /> {input}</p>
          ))}
          <h4>{i18n.t("sqlStudio.dataset.outputs")}</h4>
          <p className="sql-studio-muted">{i18n.t("sqlStudio.dataset.noOutputs")}</p>
        </section>
      </div>
    </main>
  );
}

export function DatasetSchemaDetails({ table }: { table: SqlStudioTable }) {
  const i18n = useI18n();
  return (
    <main className="sql-studio-details-card sql-studio-details-schema">
      <header>
        <span><Icon icon="th" /><strong>{i18n.t("sqlStudio.dataset.schema")}</strong></span>
      </header>
      <pre>{datasetSchemaJson(table)}</pre>
      <footer>
        <button disabled type="button">{i18n.t("sqlStudio.dataset.edit")}</button>
        <button className="is-danger" disabled type="button">{i18n.t("sqlStudio.dataset.delete")}</button>
      </footer>
    </main>
  );
}

export function DatasetHistoryLoadingView() {
  const i18n = useI18n();
  const [selectedStatuses, setSelectedStatuses] = useState<Set<SqlStudioStatusFilter>>(() => new Set(["succeeded"]));
  return (
    <div className="sql-studio-history-view sql-studio-history-loading-view">
      <aside>
        <div className="sql-studio-history-panel-head">
          <h3>{i18n.t("sqlStudio.dataset.tab.history")}</h3>
          <StatusFilterButton label={i18n.t("sqlStudio.history.filter")} selected={selectedStatuses} onChange={setSelectedStatuses} />
        </div>
        <Spinner className="sql-studio-history-side-spinner" size={42} />
      </aside>
      <main>
        <HistoryToolbar />
        <div className="sql-studio-history-main-loading">
          <Spinner size={44} />
        </div>
      </main>
    </div>
  );
}

function sqlStudioHistoryStatus(item: SqlStudioHistoryItem): SqlStudioStatusFilter {
  return item.status;
}

function sqlStudioHistoryRangeMs(range: SqlStudioHistoryRange): number {
  return range === "last24h" ? 86_400_000 : range === "last30d" ? 30 * 86_400_000 : 7 * 86_400_000;
}

function medianHistoryDuration(history: SqlStudioHistoryItem[]): number {
  if (!history.length) return 0;
  const values = history.map((item) => item.durationMs).sort((left, right) => left - right);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : Math.round(((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2);
}

function historyMetricValue(item: SqlStudioHistoryItem, metric: SqlStudioHistoryMetric): number {
  if (metric === "duration") return item.durationMs;
  if (metric === "succeeded") return item.status === "succeeded" ? 1 : 0;
  if (metric === "failed") return item.status === "failed" ? 1 : 0;
  return 1;
}

function historyMetricAxisValue(value: number, metric: SqlStudioHistoryMetric, i18n: ReturnType<typeof useI18n>): string {
  return metric === "duration" ? formatDuration(value) : i18n.number(value);
}

function historyAssociatedBuild(item: SqlStudioHistoryItem, build: SqlStudioBuildRecord | null): SqlStudioBuildRecord | null {
  if (!build || build.datasetId !== item.resultTableId) return null;
  if (item.buildId) return item.buildId === build.id ? build : null;
  return item.startedAt === build.startedAt ? build : null;
}

export function DatasetHistoryView({
  build,
  history,
  onJobDetailsOpen
}: {
  build: SqlStudioBuildRecord | null;
  history: SqlStudioHistoryItem[];
  onJobDetailsOpen: (item: SqlStudioHistoryItem) => void;
}) {
  const i18n = useI18n();
  const [metric, setMetric] = useState<SqlStudioHistoryMetric>("duration");
  const [range, setRange] = useState<SqlStudioHistoryRange>("last7d");
  const [selectedStatuses, setSelectedStatuses] = useState<Set<SqlStudioStatusFilter>>(() => new Set(["succeeded", "failed", "running"]));
  const referenceMs = history.reduce((latest, item) => Math.max(latest, new Date(item.startedAt).getTime() || 0), 0) || Date.now();
  const referenceDate = new Date(referenceMs);
  const rangeStartMs = referenceMs - sqlStudioHistoryRangeMs(range);
  const rangeHistory = history.filter((item) => {
    const startedAt = new Date(item.startedAt).getTime();
    return Number.isFinite(startedAt) && startedAt >= rangeStartMs && startedAt <= referenceMs;
  });
  const visibleHistory = rangeHistory.filter((item) => selectedStatuses.has(sqlStudioHistoryStatus(item)));
  const chartMetricLabel = historyMetricLabel(i18n, metric);
  const rangeSelection = historyRangeSelection(i18n, range, referenceDate);
  const succeededCount = rangeHistory.filter((item) => item.status === "succeeded").length;
  const failedCount = rangeHistory.filter((item) => item.status === "failed").length;
  const runningCount = rangeHistory.filter((item) => item.status === "running").length;
  const medianDuration = medianHistoryDuration(rangeHistory);
  const maxMetricValue = Math.max(...rangeHistory.map((item) => historyMetricValue(item, metric)), 1);
  const yAxisValues = [maxMetricValue, Math.round(maxMetricValue * 0.66), Math.round(maxMetricValue * 0.33)];

  return (
    <div className="sql-studio-history-view">
      <aside>
        <div className="sql-studio-history-panel-head">
          <h3>{i18n.t("sqlStudio.dataset.tab.history")}</h3>
          <StatusFilterButton label={i18n.t("sqlStudio.history.filter")} selected={selectedStatuses} onChange={setSelectedStatuses} />
        </div>
        {visibleHistory.length ? visibleHistory.map((item) => {
          const associatedBuild = historyAssociatedBuild(item, build);
          const historyBuildId = item.buildId ?? associatedBuild?.id;
          const sqlPreview = historySqlPreview(item.sql);
          const status = sqlStudioHistoryStatus(item);
          return (
            <button className="sql-studio-history-event" key={item.id} type="button" onClick={() => onJobDetailsOpen(item)}>
              <Icon icon={status === "succeeded" ? "tick-circle" : status === "failed" ? "error" : "time"} />
              <span>{formatBuildTimestamp(item.startedAt, i18n.locale)}</span>
              <small>{historyItemLabel(item.label, i18n)} &bull; {formatDuration(item.durationMs)}</small>
              {sqlPreview ? <small className="sql-studio-history-sql" title={item.sql}>{sqlPreview}</small> : null}
              {historyBuildId ? <small>{i18n.t("sqlStudio.history.partOfBuild")} &bull; {historyBuildId}</small> : null}
              <em>{i18n.t(`sqlStudio.history.${status}` as never)}</em>
            </button>
          );
        }) : (
          <div className="sql-studio-history-empty-filter">
            <Icon icon={history.length ? "filter-remove" : "history"} />
            <strong>{i18n.t(history.length ? "sqlStudio.history.noMatchingStatuses" : "sqlStudio.history.noQueriesYet")}</strong>
            {history.length ? <span>{i18n.t("sqlStudio.history.noMatchingStatusesDescription")}</span> : null}
          </div>
        )}
      </aside>
      <main>
        <HistoryToolbar metric={metric} range={range} referenceDate={referenceDate} onMetricChange={setMetric} onRangeChange={setRange} />
        <div className="sql-studio-metric-row">
          <Metric value={i18n.number(rangeHistory.length)} label={i18n.t("sqlStudio.history.totalJobs")} intent="active" />
          <Metric value={i18n.number(succeededCount)} label={i18n.t("sqlStudio.history.succeeded")} intent="success" />
          <Metric value={i18n.number(failedCount)} label={i18n.t("sqlStudio.history.failed")} intent="danger" />
          <Metric value={i18n.number(runningCount)} label={i18n.t("sqlStudio.history.running")} />
          <Metric value={formatDuration(medianDuration)} label={i18n.t("sqlStudio.history.medianDuration")} intent="success" />
        </div>
        <section className="sql-studio-duration-chart" aria-label={chartMetricLabel}>
          <header><strong>{chartMetricLabel}</strong></header>
          <div className="sql-studio-chart-plot">
            <span className="sql-studio-y-axis-label is-six">{historyMetricAxisValue(yAxisValues[0], metric, i18n)}</span>
            <span className="sql-studio-y-axis-label is-four">{historyMetricAxisValue(yAxisValues[1], metric, i18n)}</span>
            <span className="sql-studio-y-axis-label is-two">{historyMetricAxisValue(yAxisValues[2], metric, i18n)}</span>
            {rangeHistory.map((item) => {
              const startedAt = new Date(item.startedAt).getTime();
              const left = Math.max(1, Math.min(98, ((startedAt - rangeStartMs) / Math.max(referenceMs - rangeStartMs, 1)) * 100));
              const value = historyMetricValue(item, metric);
              const bottom = 45 + (value / maxMetricValue) * 180;
              return (
                <i
                  className={`sql-studio-chart-dot is-${sqlStudioHistoryStatus(item)}`}
                  key={item.id}
                  style={{ left: `${left}%`, bottom: `${bottom}px` }}
                  title={`${formatBuildTimestamp(item.startedAt, i18n.locale)} | ${historyMetricAxisValue(value, metric, i18n)}`}
                />
              );
            })}
            <div className="sql-studio-chart-x-axis" aria-hidden="true">
              {rangeSelection.ticks.map((label, index) => <span key={`${label}-${index}`}><em>{label}</em></span>)}
            </div>
          </div>
          <div className="sql-studio-chart-legend">
            {[
              [i18n.t("sqlStudio.history.running"), "is-running"],
              [i18n.t("sqlStudio.history.succeeded"), "is-succeeded"],
              [i18n.t("sqlStudio.history.failed"), "is-failed"]
            ].map(([label, className]) => <span className={className} key={label}><i /> {label}</span>)}
          </div>
        </section>
      </main>
    </div>
  );
}

export function HistoryToolbar({
  metric = "duration",
  range = "last7d",
  referenceDate = new Date(),
  onMetricChange,
  onRangeChange
}: {
  metric?: SqlStudioHistoryMetric;
  range?: SqlStudioHistoryRange;
  referenceDate?: Date;
  onMetricChange?: (metric: SqlStudioHistoryMetric) => void;
  onRangeChange?: (range: SqlStudioHistoryRange) => void;
}) {
  const i18n = useI18n();
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [metricMenuOpen, setMetricMenuOpen] = useState(false);
  const metricLabel = historyMetricLabel(i18n, metric);
  const rangeSelection = historyRangeSelection(i18n, range, referenceDate);
  return (
    <div className="sql-studio-history-toolbar">
      <strong>{i18n.t("sqlStudio.history.summary")}</strong>
      <Popover
        content={(
          <div className="sql-studio-range-menu" role="menu">
            {historyRangeOptions(i18n, referenceDate).map((item) => (
              <button
                aria-checked={range === item.id}
                key={item.id}
                role="menuitemradio"
                type="button"
                onClick={() => {
                  onRangeChange?.(item.id);
                  setRangeMenuOpen(false);
                }}
              >
                <Icon icon={range === item.id ? "tick" : "blank"} />
                <span>{item.label}</span>
                <small>{item.start === item.end ? item.start : `${item.start} - ${item.end}`}</small>
              </button>
            ))}
          </div>
        )}
        isOpen={rangeMenuOpen}
        placement="bottom-start"
        onInteraction={setRangeMenuOpen}
      >
        <button
          aria-expanded={rangeMenuOpen}
          className="sql-studio-date-range"
          type="button"
          onClick={() => setRangeMenuOpen((open) => !open)}
        >
          <Icon icon="calendar" /> {rangeSelection.start}
          <Icon icon="arrow-right" size={12} />
          {rangeSelection.end}
        </button>
      </Popover>
      <Popover
        content={(
          <div className="sql-studio-metric-menu" role="menu">
            {historyMetricOptions(i18n).map((item) => (
              <button
                aria-checked={metric === item.id}
                key={item.id}
                role="menuitemradio"
                type="button"
                onClick={() => {
                  onMetricChange?.(item.id);
                  setMetricMenuOpen(false);
                }}
              >
                <Icon icon={metric === item.id ? "tick" : "blank"} />
                <Icon icon={item.icon} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}
        isOpen={metricMenuOpen}
        placement="bottom-start"
        onInteraction={setMetricMenuOpen}
      >
        <button aria-expanded={metricMenuOpen} type="button" onClick={() => setMetricMenuOpen((open) => !open)}>
          <Icon icon="timeline-bar-chart" /> {metricLabel} <Icon icon="caret-down" />
        </button>
      </Popover>
    </div>
  );
}


export function Metric({ value, label, intent }: { value: string; label: string; intent?: "active" | "success" | "danger" }) {
  return (
    <div className={intent ? `sql-studio-metric is-${intent}` : "sql-studio-metric"}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
