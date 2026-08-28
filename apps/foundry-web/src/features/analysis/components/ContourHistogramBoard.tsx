import { Button, Icon, Spinner } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  datasetPreviewTableToCsv,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCellText,
  contourFilteredRows,
  contourHistogramDataColumns,
  contourHistogramRows,
  contourVisibleTableColumns,
  type ContourHistogramPhase
} from "../AnalysisViewModel";
import { ContourAddToDashboardButton, ContourBoardFullscreenButton, ContourBoardMenuButton } from "./ContourWorkspaceShell";

export function ContourHistogramBoard({
  addToDashboardLabel,
  boardMenuLabel,
  canEdit,
  columnId,
  columnMenuOpen,
  dataLoading,
  dataOpen,
  filterValue,
  phase,
  showDataLabel,
  table,
  title,
  updatingTransform,
  onApplyFilter,
  onCloseConfig,
  onColumnMenuToggle,
  onColumnSelect,
  onHideData,
  onRemoveFilter,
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
  filterValue: string | null;
  phase: ContourHistogramPhase;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  updatingTransform: boolean;
  onApplyFilter: (value: string) => void;
  onCloseConfig: () => void;
  onColumnMenuToggle: () => void;
  onColumnSelect: (columnId: string) => void;
  onHideData: () => void;
  onRemoveFilter: () => void;
  onShowData: () => void;
  onUpdateConfig: () => void;
}) {
  const i18n = useI18n();
  const [hoveredBucketValue, setHoveredBucketValue] = useState<string | null>(null);
  const [copiedBucketValue, setCopiedBucketValue] = useState<string | null>(null);
  const [columnQuery, setColumnQuery] = useState("");
  const [summaryComputed, setSummaryComputed] = useState(false);
  const selectedColumn = table.columns.find((column) => column.id === columnId);
  const selectedColumnLabel = selectedColumn?.label ?? columnId ?? i18n.t("contourAnalysis.selectColumn");
  const histogramRows = useMemo(() => contourHistogramRows(table, columnId), [columnId, table]);
  const filteredRows = useMemo(() => contourFilteredRows(table, columnId, filterValue), [columnId, filterValue, table]);
  const menuColumns = useMemo(() => contourVisibleTableColumns(table, columnQuery, 10), [columnQuery, table]);
  const topRows = histogramRows.slice(0, 10);
  const strongestBucket = topRows.reduce((strongest, bucket) => (
    !strongest || bucket.count > strongest.count ? bucket : strongest
  ), topRows[0] ?? null);
  const tooltipBucketValue = hoveredBucketValue ?? topRows[0]?.value ?? null;
  const recordEnd = Math.min(10, filteredRows.length || table.rows.length);
  const summaryRowCount = filterValue ? filteredRows.length : table.totalRows || table.rows.length;
  const isConfiguring = phase === "configuring" || phase === "configUpdating";
  const isChartReady = phase === "ready";

  async function copyBucketValue(value: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        copyTextFallback(value);
      }
      setCopiedBucketValue(value);
      window.setTimeout(() => setCopiedBucketValue(null), 1400);
    } catch {
      copyTextFallback(value);
      setCopiedBucketValue(value);
      window.setTimeout(() => setCopiedBucketValue(null), 1400);
    }
  }

  function downloadBucketRows(value: string) {
    const rows = contourFilteredRows(table, columnId, value);
    const csv = datasetPreviewTableToCsv({
      ...table,
      rows,
      totalRows: rows.length
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${downloadName(selectedColumnLabel)}-${downloadName(value)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className={`contour-histogram-board${dataOpen ? " has-data-panel" : ""}`} aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="horizontal-bar-chart" size={15} />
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
                <strong>{i18n.t("contourAnalysis.visualization")}</strong>
                <Button aria-label={boardMenuLabel} icon="cross" minimal onClick={onCloseConfig} small />
              </header>
              <div className="contour-histogram-config-section">
                <label className="contour-histogram-config-field">
                  <span>{i18n.t("contourAnalysis.chartType")}</span>
                  <button className="contour-histogram-column-trigger" disabled type="button">
                    <span>{i18n.t("contourAnalysis.histogram")}</span>
                    <Icon icon="caret-down" size={12} />
                  </button>
                </label>
              </div>
              <div className="contour-histogram-config-section">
                <div className="contour-histogram-axis-title">
                  <Icon icon="caret-down" size={12} />
                  <strong>{i18n.t("contourAnalysis.column")}</strong>
                </div>
                <label className="contour-histogram-config-field">
                  <span>{i18n.t("contourAnalysis.groupBy")}</span>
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
                      {menuColumns.length ? null : <span className="contour-histogram-column-empty">{i18n.t("contourAnalysis.noMatchingColumns")}</span>}
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="contour-histogram-config-section">
                <div className="contour-histogram-axis-title">
                  <Icon icon="caret-down" size={12} />
                  <strong>{i18n.t("contourAnalysis.aggregation")}</strong>
                </div>
                <div className="contour-histogram-config-inline">
                  <button disabled type="button">{i18n.t("contourAnalysis.count")}</button>
                  <span>{i18n.t("contourAnalysis.of")}</span>
                  <button disabled type="button">{i18n.t("contourAnalysis.selectColumn")}</button>
                </div>
              </div>
              <div className="contour-histogram-config-section">
                <div className="contour-histogram-axis-title">
                  <Icon icon="caret-down" size={12} />
                  <strong>{i18n.t("contourAnalysis.display")}</strong>
                </div>
                <div className="contour-histogram-config-inline contour-histogram-display-options">
                  <button disabled type="button">{i18n.t("contourAnalysis.bars")}</button>
                  <span>{i18n.t("contourAnalysis.showAs")}</span>
                  <button disabled type="button">{i18n.t("contourAnalysis.value")}</button>
                </div>
              </div>
              <footer>
                <Button disabled={phase === "configUpdating"} minimal onClick={onCloseConfig}>{i18n.t("common.close")}</Button>
                <Button className="contour-histogram-update-button" disabled={!selectedColumn} loading={phase === "configUpdating"} onClick={onUpdateConfig}>
                  {i18n.t("contourAnalysis.update")}
                </Button>
              </footer>
            </section>
          </div>
        ) : null}
        {phase === "loading" ? <ContourHistogramSkeleton /> : null}
        {isChartReady ? (
          <div className={`contour-histogram-chart${updatingTransform || filterValue ? " is-muted" : ""}`}>
            <div className="contour-histogram-chart-toolbar">
              <span>{i18n.t("contourAnalysis.orderBy")}: <button type="button">{i18n.t("contourAnalysis.aggregateXAxis")} <Icon icon="caret-down" size={10} /></button></span>
              <span>{i18n.t("contourAnalysis.sortBy")}: <button type="button">{i18n.t("contourAnalysis.descending")} <Icon icon="caret-down" size={10} /></button></span>
              <span>{i18n.t("contourAnalysis.selectionMode")}: <button type="button">{i18n.t("contourAnalysis.bars")} <Icon icon="caret-down" size={10} /></button></span>
              <span>{i18n.t("contourAnalysis.showAs")}: <button type="button">{i18n.t("contourAnalysis.value")} <Icon icon="caret-down" size={10} /></button></span>
            </div>
            {filterValue ? (
              <div className="contour-histogram-filter-row">
                <Button icon="filter" minimal small>{i18n.t("contourAnalysis.keepRows")}</Button>
                <span>{i18n.t("contourAnalysis.where")} <strong>{selectedColumnLabel}</strong> {i18n.t("contourAnalysis.is")} <strong>{filterValue}</strong></span>
                <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onRemoveFilter} small />
                <span />
                <label>
                  <input checked readOnly type="checkbox" />
                  {i18n.t("contourAnalysis.enabled")}
                </label>
              </div>
            ) : null}
            <div className="contour-histogram-plot" aria-label={i18n.t("contourAnalysis.countBy", { column: selectedColumnLabel })}>
              <h2>{i18n.t("contourAnalysis.countBy", { column: selectedColumnLabel })}</h2>
              <div className="contour-histogram-bars">
                {topRows.map((bucket, index) => (
                  <div
                    className="contour-histogram-bar-row"
                    data-bar-index={index}
                    key={bucket.value}
                    onBlur={() => setHoveredBucketValue(null)}
                    onFocus={() => setHoveredBucketValue(bucket.value)}
                    onMouseEnter={() => setHoveredBucketValue(bucket.value)}
                    onMouseLeave={() => setHoveredBucketValue(null)}
                  >
                    <span className="contour-histogram-bar-label" title={bucket.value}>{bucket.value}</span>
                    <div className="contour-histogram-bar-track">
                      <button
                        className="contour-histogram-bar"
                        onClick={() => onApplyFilter(bucket.value)}
                        style={{ width: `${bucket.percentage}%` }}
                        title={`${bucket.value}: ${bucket.count}`}
                        type="button"
                      />
                      <span>{i18n.number(bucket.count)}</span>
                      {!filterValue && !updatingTransform ? (
                        <div className="contour-histogram-row-actions" aria-label={boardMenuLabel}>
                          <button className="contour-histogram-row-action keep" onClick={() => onApplyFilter(bucket.value)} type="button">&gt;&gt;</button>
                          <button className="contour-histogram-row-action" type="button"><Icon icon="cog" size={12} /></button>
                          <button className="contour-histogram-row-action" onClick={() => downloadBucketRows(bucket.value)} type="button"><Icon icon="download" size={12} /></button>
                          <button className="contour-histogram-row-action" onClick={() => copyBucketValue(bucket.value)} type="button">
                            <Icon icon={copiedBucketValue === bucket.value ? "tick" : "clipboard"} size={12} />
                          </button>
                          <button className="contour-histogram-row-action" type="button"><Icon icon="zoom-in" size={12} /></button>
                        </div>
                      ) : null}
                      {bucket.value === tooltipBucketValue && !filterValue && !updatingTransform ? (
                        <div className="contour-histogram-tooltip">
                          <strong>{bucket.value}</strong>
                          <span>{i18n.t("contourAnalysis.count")}: {i18n.number(bucket.count)}</span>
                        </div>
                      ) : null}
                    </div>
                  </div>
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
          <span>{i18n.t("contourAnalysis.showingRecords", { start: i18n.number(recordEnd ? 1 : 0), end: i18n.number(recordEnd) })}</span>
          <button className="contour-histogram-board-show-data" onClick={dataOpen ? onHideData : onShowData} type="button">
            <Icon icon="panel-table" size={13} />
            <span>{dataOpen ? i18n.t("contourAnalysis.hideData") : showDataLabel}</span>
          </button>
          <button type="button">{i18n.t("contourAnalysis.switchToPivotedData")}</button>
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
          <span>{i18n.t("contourAnalysis.summaryBucketCount", { count: i18n.number(histogramRows.length) })}</span>
          <span>{i18n.t("contourAnalysis.summaryRowsCovered", { count: i18n.number(summaryRowCount) })}</span>
          {strongestBucket ? (
            <span>{i18n.t("contourAnalysis.summaryTopBucket", {
              bucket: strongestBucket.value,
              count: i18n.number(strongestBucket.count)
            })}</span>
          ) : null}
        </div>
      ) : null}
      {dataOpen ? (
        <ContourHistogramDataPanel
          columnId={columnId}
          filterValue={filterValue}
          loading={dataLoading}
          table={table}
          title={title}
        />
      ) : null}
    </section>
  );
}

function copyTextFallback(value: string) {
  const textArea = document.createElement("textarea");
  textArea.value = value;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  document.body.appendChild(textArea);
  textArea.select();
  document.execCommand("copy");
  textArea.remove();
}

function downloadName(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "contour-bucket";
}

function ContourHistogramSkeleton() {
  return (
    <div className="contour-histogram-skeleton" role="status">
      {Array.from({ length: 9 }, (_, index) => (
        <div className="contour-histogram-skeleton-row" key={index}>
          <span />
          <span style={{ width: `${82 - index * 6}%` }} />
        </div>
      ))}
    </div>
  );
}

function ContourHistogramDataPanel({
  columnId,
  filterValue,
  loading,
  table,
  title
}: {
  columnId: string | null;
  filterValue: string | null;
  loading: boolean;
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const dataColumns = contourHistogramDataColumns(table);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = useState(() => dataColumns.map((column) => column.id));
  const availableColumnIds = new Set(dataColumns.map((column) => column.id));
  const activeSelectedColumnIds = selectedColumnIds.filter((columnId) => availableColumnIds.has(columnId));
  const selectedColumnIdSet = new Set(activeSelectedColumnIds.length ? activeSelectedColumnIds : dataColumns.map((column) => column.id));
  const visibleColumns = dataColumns.filter((column) => selectedColumnIdSet.has(column.id));
  const filteredRows = contourFilteredRows(table, columnId, filterValue);
  const visibleRows = filteredRows.slice(0, 14);

  function toggleDataColumn(columnId: string) {
    setSelectedColumnIds((current) => {
      const currentSet = new Set(current.filter((id) => availableColumnIds.has(id)));
      if (currentSet.has(columnId)) {
        if (currentSet.size <= 1) return current;
        currentSet.delete(columnId);
      } else {
        currentSet.add(columnId);
      }
      return dataColumns.filter((column) => currentSet.has(column.id)).map((column) => column.id);
    });
  }

  function exportHistogramData() {
    const csv = datasetPreviewTableToCsv({
      ...table,
      columns: visibleColumns,
      rows: filteredRows,
      totalRows: filteredRows.length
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
    <section className={`contour-histogram-data-panel ${loading ? "loading" : "ready"}`} aria-label={`${i18n.t("contourAnalysis.dataFor")} ${title}`}>
      <header>
        <strong>{i18n.t("contourAnalysis.dataFor")} {title}</strong>
        <span />
        <Button disabled={loading} icon="export" minimal onClick={exportHistogramData} small>{i18n.t("contourAnalysis.export")}</Button>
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
          {dataColumns.map((column) => {
            const selected = selectedColumnIdSet.has(column.id);
            return (
              <button
                aria-checked={selected}
                disabled={selected && visibleColumns.length <= 1}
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
                {visibleColumns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td className="contour-table-board-row-number">{rowIndex + 1}</td>
                  {visibleColumns.map((column) => (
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
