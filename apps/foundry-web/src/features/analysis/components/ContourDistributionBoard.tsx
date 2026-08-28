import { Button, Icon, Spinner } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import {
  datasetPreviewTableToCsv,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCellText,
  contourDistributionFilteredRows,
  contourDistributionRows,
  contourNumericColumns,
  contourVisibleTableColumns,
  type ContourDistributionAggregate,
  type ContourDistributionBin,
  type ContourHistogramPhase
} from "../AnalysisViewModel";
import { ContourAddToDashboardButton, ContourBoardFullscreenButton, ContourBoardMenuButton } from "./ContourWorkspaceShell";

export function ContourDistributionBoard({
  addToDashboardLabel,
  boardMenuLabel,
  canEdit,
  columnId,
  columnMenuOpen,
  dataLoading,
  dataOpen,
  metricColumnId,
  selectedBin,
  phase,
  showDataLabel,
  table,
  title,
  updatingTransform,
  onApplyBin,
  onCloseConfig,
  onColumnMenuToggle,
  onColumnSelect,
  onHideData,
  onMetricColumnSelect,
  onRemoveBin,
  onShowData,
  onUpdateConfig
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  canEdit: boolean;
  columnId: string | null;
  columnMenuOpen: boolean;
  dataLoading: boolean;
  dataOpen: boolean;
  metricColumnId: string | null;
  selectedBin: ContourDistributionBin | null;
  phase: ContourHistogramPhase;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  updatingTransform: boolean;
  onApplyBin: (bin: ContourDistributionBin) => void;
  onCloseConfig: () => void;
  onColumnMenuToggle: () => void;
  onColumnSelect: (columnId: string) => void;
  onHideData: () => void;
  onMetricColumnSelect: (columnId: string | null) => void;
  onRemoveBin: () => void;
  onShowData: () => void;
  onUpdateConfig: () => void;
}) {
  const i18n = useI18n();
  const [aggregate, setAggregate] = useState<ContourDistributionAggregate>("count");
  const [columnQuery, setColumnQuery] = useState("");
  const [summaryComputed, setSummaryComputed] = useState(false);
  const numericColumns = useMemo(() => contourNumericColumns(table), [table]);
  const selectedColumn = table.columns.find((column) => column.id === columnId);
  const metricColumn = table.columns.find((column) => column.id === metricColumnId);
  const selectedColumnLabel = selectedColumn?.label ?? columnId ?? i18n.t("contourAnalysis.selectColumn");
  const metricColumnLabel = aggregate === "count"
    ? i18n.t("contourAnalysis.rowCount")
    : metricColumn?.label ?? metricColumnId ?? i18n.t("contourAnalysis.selectColumn");
  const menuColumns = useMemo(() => (
    contourVisibleTableColumns({ ...table, columns: numericColumns }, columnQuery, 10)
  ), [columnQuery, numericColumns, table]);
  const rows = useMemo(
    () => contourDistributionRows(table, columnId, aggregate === "count" ? null : metricColumnId, aggregate, 8),
    [aggregate, columnId, metricColumnId, table]
  );
  const dataRows = useMemo(
    () => contourDistributionFilteredRows(table, columnId, selectedBin),
    [columnId, selectedBin, table]
  );
  const strongestBin = rows.reduce((strongest, bucket) => (
    !strongest || bucket.aggregate > strongest.aggregate ? bucket : strongest
  ), rows[0] ?? null);
  const summaryRowCount = selectedBin ? dataRows.length : table.totalRows || table.rows.length;
  const isConfiguring = phase === "configuring" || phase === "configUpdating";
  const isChartReady = phase === "ready";
  const canUpdate = Boolean(columnId) && (aggregate === "count" || Boolean(metricColumnId));

  function exportDistributionData() {
    const csv = datasetPreviewTableToCsv({
      columns: [
        { id: "bucket", label: "bucket", type: "string" },
        { id: "count", label: "count", type: "integer" },
        { id: "aggregate", label: "aggregate", type: "double" }
      ],
      rows: rows.map((row) => ({
        bucket: row.label,
        count: String(row.count),
        aggregate: String(Math.round(row.aggregate * 100) / 100)
      })),
      totalRows: rows.length
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${downloadName(title)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className={`contour-histogram-board contour-distribution-board${dataOpen ? " has-data-panel" : ""}`} aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="timeline-bar-chart" size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button aria-label={boardMenuLabel} icon="caret-down" minimal small />
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className={`contour-histogram-body${isConfiguring ? " is-configuring" : ""}${updatingTransform ? " is-updating" : ""}`}>
        {isConfiguring ? (
          <div className="contour-histogram-config-surface">
            <div className="contour-histogram-config-preview" aria-hidden="true">
              {phase === "configUpdating" ? <Spinner size={20} /> : <Icon icon="timeline-bar-chart" size={22} />}
              <span>{phase === "configUpdating" ? i18n.t("contourAnalysis.updating") : i18n.t("contourAnalysis.noPreviewImage")}</span>
            </div>
            <section className={`contour-histogram-config-modal${phase === "configUpdating" ? " contour-histogram-config-updating" : ""}`} aria-label={i18n.t("contourAnalysis.configureBoard")}>
              <header>
                <strong>{i18n.t("contourAnalysis.distributionConfiguration")}</strong>
                <Button aria-label={boardMenuLabel} icon="cross" minimal onClick={onCloseConfig} small />
              </header>
              <div className="contour-histogram-config-section">
                <label className="contour-histogram-config-field">
                  <span>{i18n.t("contourAnalysis.chartType")}</span>
                  <button className="contour-histogram-column-trigger" disabled type="button">
                    <span>{i18n.t("contourAnalysis.visualize.distribution")}</span>
                    <Icon icon="caret-down" size={12} />
                  </button>
                </label>
              </div>
              <div className="contour-histogram-config-section">
                <div className="contour-histogram-axis-title">
                  <Icon icon="caret-down" size={12} />
                  <strong>{i18n.t("contourAnalysis.xAxis")}</strong>
                </div>
                <label className="contour-histogram-config-field">
                  <span>{i18n.t("contourAnalysis.distributionNumericColumn")}</span>
                  <button
                    className="contour-histogram-column-trigger"
                    disabled={!canEdit || phase === "configUpdating"}
                    onClick={onColumnMenuToggle}
                    type="button"
                  >
                    <span>{selectedColumn ? selectedColumnLabel : i18n.t("contourAnalysis.selectColumn")}</span>
                    <Icon icon="caret-down" size={12} />
                  </button>
                </label>
                {columnMenuOpen ? (
                  <div className="contour-histogram-config-menu">
                    <input
                      aria-label={i18n.t("contourAnalysis.filterColumns")}
                      onChange={(event) => setColumnQuery(event.currentTarget.value)}
                      placeholder={i18n.t("contourAnalysis.filterColumns")}
                      value={columnQuery}
                    />
                    <div>
                      {menuColumns.map((column) => (
                        <button
                          className="contour-histogram-column-option"
                          data-column-id={column.id}
                          key={column.id}
                          onClick={() => onColumnSelect(column.id)}
                          type="button"
                        >
                          {column.label || column.id}
                        </button>
                      ))}
                      {menuColumns.length ? null : <span className="contour-histogram-column-empty">{i18n.t("contourAnalysis.distributionNeedsNumericColumns")}</span>}
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="contour-histogram-config-section">
                <div className="contour-histogram-axis-title">
                  <Icon icon="caret-down" size={12} />
                  <strong>{i18n.t("contourAnalysis.yAxis")}</strong>
                </div>
                <div className="contour-distribution-aggregate-group" role="group" aria-label={i18n.t("contourAnalysis.aggregation")}>
                  {(["count", "sum", "average"] as const).map((option) => (
                    <button
                      className={aggregate === option ? "active" : ""}
                      key={option}
                      onClick={() => setAggregate(option)}
                      type="button"
                    >
                      {distributionAggregateLabel(i18n, option)}
                    </button>
                  ))}
                </div>
                {aggregate === "count" ? null : (
                  <div className="contour-distribution-metric-list">
                    {numericColumns.map((column) => (
                      <button
                        className={metricColumnId === column.id ? "active" : ""}
                        key={column.id}
                        onClick={() => onMetricColumnSelect(column.id)}
                        type="button"
                      >
                        {column.label || column.id}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <footer>
                <Button disabled={phase === "configUpdating"} minimal onClick={onCloseConfig}>{i18n.t("common.close")}</Button>
                <Button className="contour-histogram-update-button" disabled={!canUpdate} loading={phase === "configUpdating"} onClick={onUpdateConfig}>
                  {i18n.t("contourAnalysis.update")}
                </Button>
              </footer>
            </section>
          </div>
        ) : null}
        {phase === "loading" ? <ContourDistributionSkeleton /> : null}
        {isChartReady ? (
          <div className={`contour-histogram-chart contour-distribution-chart${updatingTransform || selectedBin ? " is-muted" : ""}`}>
            <div className="contour-histogram-chart-toolbar">
              <span>{i18n.t("contourAnalysis.xAxis")}: <button type="button">{selectedColumnLabel} <Icon icon="caret-down" size={10} /></button></span>
              <span>{i18n.t("contourAnalysis.yAxis")}: <button type="button">{metricColumnLabel} <Icon icon="caret-down" size={10} /></button></span>
              <span>{i18n.t("contourAnalysis.aggregation")}: <button type="button">{distributionAggregateLabel(i18n, aggregate)} <Icon icon="caret-down" size={10} /></button></span>
              <span>{i18n.t("contourAnalysis.buckets")}: <button type="button">8 <Icon icon="caret-down" size={10} /></button></span>
            </div>
            {selectedBin ? (
              <div className="contour-histogram-filter-row">
                <Button icon="filter" minimal small>{i18n.t("contourAnalysis.keepRows")}</Button>
                <span>{i18n.t("contourAnalysis.where")} <strong>{selectedColumnLabel}</strong> {i18n.t("contourAnalysis.isInRange")} <strong>{selectedBin.label}</strong></span>
                <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onRemoveBin} small />
                <span />
                <label>
                  <input checked readOnly type="checkbox" />
                  {i18n.t("contourAnalysis.enabled")}
                </label>
              </div>
            ) : null}
            <div className="contour-histogram-plot contour-distribution-plot" aria-label={i18n.t("contourAnalysis.distributionBy", { column: selectedColumnLabel })}>
              <h2>{i18n.t("contourAnalysis.distributionBy", { column: selectedColumnLabel })}</h2>
              <div className="contour-distribution-bars">
                {rows.map((bucket) => (
                  <button
                    className={`contour-distribution-bar${selectedBin?.label === bucket.label ? " active" : ""}`}
                    key={bucket.label}
                    onClick={() => onApplyBin(bucket)}
                    style={{ height: `${bucket.percentage}%` }}
                    title={`${bucket.label}: ${Math.round(bucket.aggregate * 100) / 100}`}
                    type="button"
                  >
                    <span>{Math.round(bucket.aggregate * 100) / 100}</span>
                    <small>{bucket.label}</small>
                  </button>
                ))}
              </div>
            </div>
            {updatingTransform ? (
              <div className="contour-histogram-updating" role="status">
                <Spinner size={16} />
                <span>{i18n.t("contourAnalysis.updatingTransformations")}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {isChartReady ? (
        <div className="contour-histogram-result-strip">
          <button type="button">{i18n.t("contourAnalysis.showLess")}</button>
          <button type="button">{i18n.t("contourAnalysis.showMore")}</button>
          <span>{i18n.t("contourAnalysis.distributionBucketCount", { count: i18n.number(rows.length) })}</span>
          <button className="contour-histogram-board-show-data" onClick={dataOpen ? onHideData : onShowData} type="button">
            <Icon icon="panel-table" size={13} />
            <span>{dataOpen ? i18n.t("contourAnalysis.hideData") : showDataLabel}</span>
          </button>
          <button onClick={exportDistributionData} type="button">{i18n.t("contourAnalysis.exportCsv")}</button>
          <button
            className={summaryComputed ? "active" : ""}
            onClick={() => setSummaryComputed(true)}
            type="button"
          >
            {i18n.t("contourAnalysis.calculateSummary")}
          </button>
        </div>
      ) : null}
      {summaryComputed ? (
        <div className="contour-visual-summary-panel" role="status">
          <strong>{i18n.t("contourAnalysis.visualSummaryCurrent")}</strong>
          <span>{i18n.t("contourAnalysis.summaryAxis", { column: selectedColumnLabel })}</span>
          <span>{i18n.t("contourAnalysis.summaryAggregation", { aggregation: distributionAggregateLabel(i18n, aggregate) })}</span>
          <span>{i18n.t("contourAnalysis.summaryBinCount", { count: i18n.number(rows.length) })}</span>
          <span>{i18n.t("contourAnalysis.summaryRowsCovered", { count: i18n.number(summaryRowCount) })}</span>
          {strongestBin ? (
            <span>{i18n.t("contourAnalysis.summaryPeakBin", {
              bucket: strongestBin.label,
              value: i18n.number(Math.round(strongestBin.aggregate * 100) / 100)
            })}</span>
          ) : null}
        </div>
      ) : null}
      {dataOpen ? (
        <ContourDistributionDataPanel
          loading={dataLoading}
          rows={dataRows}
          table={table}
          title={title}
        />
      ) : null}
    </section>
  );
}

function ContourDistributionSkeleton() {
  return (
    <div className="contour-histogram-skeleton" role="status">
      {Array.from({ length: 7 }, (_, index) => (
        <div className="contour-histogram-skeleton-row" key={index}>
          <span />
          <span style={{ width: `${36 + index * 7}%` }} />
        </div>
      ))}
    </div>
  );
}

function ContourDistributionDataPanel({
  loading,
  rows,
  table,
  title
}: {
  loading: boolean;
  rows: DatasetPreviewTable["rows"];
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = useState(() => table.columns.slice(0, 10).map((column) => column.id));
  const availableColumnIds = new Set(table.columns.map((column) => column.id));
  const activeSelectedColumnIds = selectedColumnIds.filter((columnId) => availableColumnIds.has(columnId));
  const selectedColumnIdSet = new Set(activeSelectedColumnIds.length ? activeSelectedColumnIds : table.columns.slice(0, 10).map((column) => column.id));
  const columns = table.columns.filter((column) => selectedColumnIdSet.has(column.id));
  const visibleRows = rows.slice(0, 14);

  function toggleDataColumn(columnId: string) {
    setSelectedColumnIds((current) => {
      const currentSet = new Set(current.filter((id) => availableColumnIds.has(id)));
      if (currentSet.has(columnId)) {
        if (currentSet.size <= 1) return current;
        currentSet.delete(columnId);
      } else {
        currentSet.add(columnId);
      }
      return table.columns.filter((column) => currentSet.has(column.id)).map((column) => column.id);
    });
  }

  function exportDistributionRows() {
    const csv = datasetPreviewTableToCsv({
      ...table,
      columns,
      rows,
      totalRows: rows.length
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${downloadName(title)}-rows.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className={`contour-histogram-data-panel ${loading ? "loading" : "ready"}`} aria-label={`${i18n.t("contourAnalysis.dataFor")} ${title}`}>
      <header>
        <strong>{i18n.t("contourAnalysis.dataFor")} {title}</strong>
        <span />
        <Button disabled={loading} icon="export" minimal onClick={exportDistributionRows} small>{i18n.t("contourAnalysis.export")}</Button>
        <Button
          active={columnMenuOpen}
          disabled={loading}
          minimal
          onClick={() => setColumnMenuOpen((open) => !open)}
          small
        >
          {i18n.t("contourAnalysis.selectColumns")}
        </Button>
        <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
      </header>
      {columnMenuOpen ? (
        <div className="contour-histogram-data-column-menu" role="menu">
          {table.columns.map((column) => {
            const selected = selectedColumnIdSet.has(column.id);
            return (
              <button
                aria-checked={selected}
                disabled={selected && columns.length <= 1}
                key={column.id}
                onClick={() => toggleDataColumn(column.id)}
                role="menuitemcheckbox"
                type="button"
              >
                <input checked={selected} readOnly type="checkbox" />
                <span>{column.label || column.id}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {loading ? (
        <div className="contour-histogram-data-loading">
          <Spinner size={22} />
          <span>{i18n.t("contourAnalysis.loadingTable")}</span>
        </div>
      ) : (
        <div className="contour-histogram-data-grid">
          <table>
            <thead>
              <tr>
                <th className="contour-table-board-row-number" aria-label="#" />
                {columns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td className="contour-table-board-row-number">{rowIndex + 1}</td>
                  {columns.map((column) => (
                    <td key={column.id} title={contourCellText(row[column.id])}>{contourCellText(row[column.id])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function downloadName(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "contour-distribution";
}

function distributionAggregateLabel(i18n: I18nApi, aggregate: ContourDistributionAggregate) {
  if (aggregate === "sum") return i18n.t("contourAnalysis.sum");
  if (aggregate === "average") return i18n.t("contourAnalysis.average");
  return i18n.t("contourAnalysis.count");
}
