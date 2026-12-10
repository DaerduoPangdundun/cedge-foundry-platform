import { Button, Icon } from "@blueprintjs/core";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { contourSegmentedChartRows, type ContourChartConfig } from "../models/ContourChartConfigModel";
import { contourExportCsv } from "../models/ContourExportModel";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourChartColumnOptions,
  contourDashboardDeliveryFlow,
  contourDashboardDraftFromChart,
  contourDashboardExportPreview,
  contourDashboardPublishedLayout,
  contourDashboardPublishedTileInteraction,
  contourDashboardTileDetails,
  contourDashboardWorkshopHandoff,
  contourChartRows,
  contourDefaultChartXAxisColumnId,
  contourDefaultChartYColumnId,
  contourHistogramRows,
  type ContourChartColumnOption
} from "../AnalysisViewModel";
import {
  ContourAddToDashboardButton,
  ContourBoardFullscreenButton,
  ContourBoardMenuButton
} from "./ContourWorkspaceShell";

export function ContourChartBoard({
  addToDashboardLabel,
  boardMenuLabel,
  computeLabel,
  initialConfig,
  onSaveConfig,
  table
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  computeLabel: string;
  initialConfig?: ContourChartConfig;
  onSaveConfig?: (config: ContourChartConfig) => void;
  table: DatasetPreviewTable;
}) {
  const i18n = useI18n();
  const options = contourChartColumnOptions(table);
  const defaultXAxis = contourDefaultChartXAxisColumnId(table);
  const [activeTab, setActiveTab] = useState<"data" | "format">("data");
  const [chartType, setChartType] = useState<"bar" | "line" | "scatter">(initialConfig?.chartType ?? "scatter");
  const [xColumnId, setXColumnId] = useState(initialConfig?.xColumnId ?? defaultXAxis);
  const [yColumnId, setYColumnId] = useState<"row-count" | string>(initialConfig?.yColumnId ?? contourDefaultChartYColumnId(table));
  const defaultOverlayYColumnId = options.find((option) => option.id !== yColumnId && option.role === "measure")?.id
    ?? options.find((option) => option.id !== yColumnId)?.id
    ?? "row-count";
  const [overlayOpen, setOverlayOpen] = useState(initialConfig?.overlayOpen ?? false);
  const [overlayYColumnId, setOverlayYColumnId] = useState<"row-count" | string>(initialConfig?.overlayYColumnId ?? defaultOverlayYColumnId);
  const [segmentColumnId, setSegmentColumnId] = useState<string | null>(initialConfig?.segmentColumnId ?? null);
  const [menuOpen, setMenuOpen] = useState<"x" | "y" | "overlayY" | "segment" | null>(null);
  const [sortOrder, setSortOrder] = useState<ContourChartConfig["sortOrder"]>(initialConfig?.sortOrder ?? "x-ascending");
  const [computed, setComputed] = useState(Boolean(initialConfig));
  const [dashboardAdded, setDashboardAdded] = useState(false);
  const chartRows = contourSegmentedChartRows(table, xColumnId, yColumnId, segmentColumnId);
  const selectedXAxis = options.find((option) => option.id === xColumnId);
  const rowCountLabel = i18n.t("contourAnalysis.rowCount");
  const selectedYAxis = yColumnId === "row-count"
    ? rowCountLabel
    : options.find((option) => option.id === yColumnId)?.label ?? yColumnId;
  const yAxisLabel = yColumnId === "row-count" ? rowCountLabel : i18n.t("contourAnalysis.uniqueCountOf", { column: selectedYAxis });
  const selectedOverlayYAxis = overlayYColumnId === "row-count"
    ? rowCountLabel
    : options.find((option) => option.id === overlayYColumnId)?.label ?? overlayYColumnId;
  const overlayYAxisLabel = overlayYColumnId === "row-count"
    ? rowCountLabel
    : i18n.t("contourAnalysis.uniqueCountOf", { column: selectedOverlayYAxis });
  const displayedRows = sortChartRows(chartRows, sortOrder);
  const overlayRows = overlayOpen
    ? sortChartRows(contourSegmentedChartRows(table, xColumnId, overlayYColumnId, segmentColumnId), sortOrder)
    : [];
  const chartSeries = [
    { id: "main", label: yAxisLabel, rows: displayedRows },
    ...(overlayOpen ? [{ id: "overlay", label: overlayYAxisLabel, rows: overlayRows }] : [])
  ];
  const globalMaxValue = Math.max(1, ...chartSeries.flatMap((series) => series.rows.map((row) => row.count)));
  const dashboardDraft = contourDashboardDraftFromChart({
    table,
    xAxisLabel: selectedXAxis?.label ?? "avg_purity",
    yAxisLabel
  });
  const chartTitle = i18n.t("contourAnalysis.untitledChartBoard");
  const segmentLabel = options.find(option => option.id === segmentColumnId)?.label ?? segmentColumnId;
  const summaryTable: DatasetPreviewTable = {
    columns: [
      { id: "x", label: selectedXAxis?.label ?? "x", type: "string" },
      ...(segmentColumnId ? [{ id: "segment", label: segmentLabel ?? "segment", type: "string" as const }] : []),
      { id: "count", label: yAxisLabel, type: "integer" }
    ],
    rows: chartRows.map(row => ({ x: row.xValue, segment: row.segmentValue ?? "", count: String(row.count) })),
    totalRows: chartRows.length
  };
  function downloadSummary() {
    const url = URL.createObjectURL(new Blob(["\uFEFF", contourExportCsv(summaryTable, true)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "chart-summary.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <section className="contour-chart-board" aria-label={chartTitle}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="timeline-area-chart" size={15} />
        <strong>{chartTitle}</strong>
        <span />
        <ContourAddToDashboardButton
          added={dashboardAdded}
          label={addToDashboardLabel}
          onAdd={() => setDashboardAdded(true)}
        />
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-chart-body">
        <div className="contour-chart-canvas">
          {!computed ? (
            <div className="contour-chart-stale">
              <Icon icon="info-sign" size={13} />
              {i18n.t("contourAnalysis.chartStaleConfiguration")}
            </div>
          ) : null}
          {displayedRows.length ? (
            <div
              className={`contour-chart-preview contour-chart-preview--${chartType}`}
              aria-label={i18n.t("contourAnalysis.chartAxisLabel", {
                x: selectedXAxis?.label ?? i18n.t("contourAnalysis.selectedColumn"),
                y: yAxisLabel
              })}
            >
              <div className="contour-chart-y-label">{yAxisLabel}</div>
              <div className="contour-chart-plot">
                <div className="contour-chart-grid" />
                {chartSeries.map((series, seriesIndex) => (
                  <div className={`contour-chart-series contour-chart-series--${series.id}`} key={series.id}>
                    {series.rows.map((row, index) => (
                      <span
                        aria-label={`${series.label} ${row.value}: ${row.count}`}
                        className="contour-chart-point"
                        key={`${series.id}-${row.value}`}
                        style={{
                          left: `${series.rows.length === 1 ? 50 : 9 + (index / Math.max(1, series.rows.length - 1)) * 82}%`,
                          bottom: `${8 + (row.count / globalMaxValue) * 84 + seriesIndex * 1.5}%`
                        }}
                      />
                    ))}
                  </div>
                ))}
                <div className="contour-chart-x-ticks">
                  {displayedRows.map((row) => (
                    <span key={row.value}>{row.value}</span>
                  ))}
                </div>
                <div className="contour-chart-legend">
                  {chartSeries.map((series) => (
                    <span className={`contour-chart-legend-item contour-chart-legend-item--${series.id}`} key={series.id}>
                      <i />
                      <span>{series.label}</span>
                    </span>
                  ))}
                </div>
              </div>
              <div className="contour-chart-x-label">{selectedXAxis?.label ?? i18n.t("contourAnalysis.selectColumn")}</div>
            </div>
          ) : (
            <div className="contour-chart-empty">
              <Icon icon="timeline-area-chart" size={30} />
              <strong>{i18n.t("contourAnalysis.configureChart")}</strong>
            </div>
          )}
        </div>
        <aside className="contour-chart-config" aria-label={i18n.t("contourAnalysis.chartConfiguration")}>
          <div className="contour-chart-tabs" role="tablist" aria-label={i18n.t("contourAnalysis.chartSettings")}>
            <button className={activeTab === "data" ? "active" : ""} onClick={() => setActiveTab("data")} type="button">{i18n.t("contourAnalysis.dataTab")}</button>
            <button className={activeTab === "format" ? "active" : ""} onClick={() => setActiveTab("format")} type="button">{i18n.t("contourAnalysis.formatTab")}</button>
          </div>
          <div className="contour-chart-overlay-tabs">
            <button className="active" type="button">{i18n.t("contourAnalysis.mainChart")}</button>
            <button
              aria-pressed={overlayOpen}
              className={overlayOpen ? "active" : ""}
              onClick={() => {
                setOverlayOpen((open) => !open);
                setComputed(false);
              }}
              type="button"
            >
              {overlayOpen ? i18n.t("contourAnalysis.overlaySeries") : i18n.t("contourAnalysis.addOverlay")}
            </button>
          </div>
          <strong>{i18n.t("contourAnalysis.chartType")}</strong>
          <div className="contour-chart-type-grid" aria-label={i18n.t("contourAnalysis.chartType")}>
            {[
              { id: "bar", icon: "horizontal-bar-chart" },
              { id: "line", icon: "timeline-line-chart" },
              { id: "scatter", icon: "scatter-plot" }
            ].map((item) => (
              <button
                aria-pressed={chartType === item.id}
                className={chartType === item.id ? "active" : ""}
                key={item.id}
                onClick={() => setChartType(item.id as typeof chartType)}
                type="button"
              >
                <Icon icon={item.icon as never} size={15} />
              </button>
            ))}
          </div>
          <ContourChartSelect
            label={i18n.t("contourAnalysis.xAxis")}
            menuOpen={menuOpen === "x"}
            options={options}
            selectedId={xColumnId}
            selectedLabel={selectedXAxis?.label ?? i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setXColumnId(columnId);
              setComputed(false);
              setMenuOpen(null);
            }}
            onToggle={() => setMenuOpen((open) => open === "x" ? null : "x")}
          />
          <ContourChartSelect
            includeRowCount
            label={i18n.t("contourAnalysis.yAxis")}
            menuOpen={menuOpen === "y"}
            options={options}
            selectedId={yColumnId}
            selectedLabel={i18n.t("contourAnalysis.seriesValue", { series: i18n.number(1), value: selectedYAxis })}
            onSelect={(columnId) => {
              setYColumnId(columnId);
              setComputed(false);
              setMenuOpen(null);
            }}
            onToggle={() => setMenuOpen((open) => open === "y" ? null : "y")}
          />
          {overlayOpen ? (
            <ContourChartSelect
              includeRowCount
              label={i18n.t("contourAnalysis.overlayYAxis")}
              menuOpen={menuOpen === "overlayY"}
              options={options}
              selectedId={overlayYColumnId}
              selectedLabel={i18n.t("contourAnalysis.seriesValue", { series: i18n.number(2), value: selectedOverlayYAxis })}
              onSelect={(columnId) => {
                setOverlayYColumnId(columnId);
                setComputed(false);
                setMenuOpen(null);
              }}
              onToggle={() => setMenuOpen((open) => open === "overlayY" ? null : "overlayY")}
            />
          ) : null}
          <ContourChartSelect
            label={i18n.t("contourAnalysis.segmentBy")}
            menuOpen={menuOpen === "segment"}
            options={options}
            selectedId={segmentColumnId}
            selectedLabel={segmentColumnId ? options.find((option) => option.id === segmentColumnId)?.label ?? segmentColumnId : i18n.t("contourAnalysis.segmentByOptional")}
            onSelect={(columnId) => {
              setSegmentColumnId(columnId);
              setComputed(false);
              setMenuOpen(null);
            }}
            onToggle={() => setMenuOpen((open) => open === "segment" ? null : "segment")}
          />
          <button className="contour-chart-secondary-select" type="button">{i18n.t("contourAnalysis.errorBars")}</button>
          <strong>{i18n.t("contourAnalysis.options")}</strong>
          <span className="contour-chart-option-label">{i18n.t("contourAnalysis.sortOrder")}</span>
          <div className="contour-chart-sort-order" aria-label={i18n.t("contourAnalysis.sortOrder")}>
            {[
              { id: "x-ascending", icon: "sort-asc" },
              { id: "x-descending", icon: "sort-desc" },
              { id: "count-ascending", icon: "timeline-bar-chart" },
              { id: "count-descending", icon: "horizontal-bar-chart" },
              { id: "custom", label: i18n.t("contourAnalysis.custom") }
            ].map((item) => (
              <button
                className={sortOrder === item.id ? "active" : ""}
                key={item.id}
                onClick={() => setSortOrder(item.id as typeof sortOrder)}
                type="button"
              >
                {item.icon ? <Icon icon={item.icon as never} size={13} /> : item.label}
              </button>
            ))}
          </div>
          <button className="contour-chart-add-series" type="button">
            <Icon icon="plus" size={12} />
            {overlayOpen ? i18n.t("contourAnalysis.overlaySeriesAdded") : i18n.t("contourAnalysis.addSeries")}
          </button>
          <Button className="contour-chart-compute" intent="primary" onClick={() => setComputed(true)}>
            {i18n.t("common.done")}
          </Button>
          <Button className="contour-chart-compute" minimal disabled={!onSaveConfig} onClick={() => {
            onSaveConfig?.({ xColumnId, yColumnId, segmentColumnId, chartType, sortOrder, overlayOpen, overlayYColumnId });
            setComputed(true);
          }}>
            {i18n.t("contourAnalysis.computeAndSave", { action: computeLabel })}
          </Button>
        </aside>
      </div>
      <div className="contour-chart-group-results">
        <Button icon="download" onClick={downloadSummary} small>{i18n.t("contourAnalysis.export")}</Button>
        <table className="bp6-html-table bp6-html-table-condensed bp6-html-table-striped">
          <thead><tr>{summaryTable.columns.map(column => <th key={column.id}>{column.label}</th>)}</tr></thead>
          <tbody>{summaryTable.rows.map((row, index) => <tr key={index}>
            {summaryTable.columns.map(column => <td key={column.id}>{String(row[column.id] ?? "") || "(blank)"}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <ContourChartAnalysisSummary
        dashboardAdded={dashboardAdded}
        dashboardDraft={dashboardDraft}
        rows={displayedRows}
        table={table}
        xAxisLabel={selectedXAxis?.label ?? "avg_purity"}
        yAxisLabel={yAxisLabel}
      />
    </section>
  );
}

function sortChartRows(rows: ReturnType<typeof contourChartRows>, sortOrder: "x-ascending" | "x-descending" | "count-ascending" | "count-descending" | "custom") {
  const sorted = [...rows];
  if (sortOrder === "x-descending") return sorted.reverse();
  if (sortOrder === "count-ascending") return sorted.sort((left, right) => left.count - right.count || left.value.localeCompare(right.value));
  if (sortOrder === "count-descending") return sorted.sort((left, right) => right.count - left.count || left.value.localeCompare(right.value));
  return sorted;
}

function ContourChartAnalysisSummary({
  dashboardAdded,
  dashboardDraft,
  rows,
  table,
  xAxisLabel,
  yAxisLabel
}: {
  dashboardAdded: boolean;
  dashboardDraft: ReturnType<typeof contourDashboardDraftFromChart>;
  rows: ReturnType<typeof contourChartRows>;
  table: DatasetPreviewTable;
  xAxisLabel: string;
  yAxisLabel: string;
}) {
  const i18n = useI18n();
  const [summaryComputed, setSummaryComputed] = useState(false);
  const totalRows = table.totalRows || table.rows.length;
  const uniqueEquipment = uniqueColumnCount(table, "equipment_id") ?? uniqueColumnCount(table, "eq_id") ?? 5;
  const alertRows = contourHistogramRows(table, table.columns.some((column) => column.id === "inspection_alert") ? "inspection_alert" : null).slice(0, 3);
  const summaryRows = rows.length ? rows.slice(0, 4) : alertRows.map((row) => ({ value: row.value, count: row.count, percentage: row.percentage }));
  const maxCount = Math.max(1, ...summaryRows.map((row) => row.count));
  const strongestRow = summaryRows.reduce((strongest, row) => (
    !strongest || row.count > strongest.count ? row : strongest
  ), summaryRows[0] ?? null);

  return (
    <section className="contour-chart-analysis-summary" aria-label={i18n.t("contourAnalysis.chartAnalysisSummary")}>
      <header>
        <strong>{i18n.t("contourAnalysis.partsDataset")}</strong>
        <span>{i18n.t("contourAnalysis.rowsCount", { count: i18n.number(totalRows) })}</span>
        <span>{i18n.t("contourAnalysis.columnsCount", { count: i18n.number(table.columns.length) })}</span>
        <Button icon="more" minimal small />
      </header>
      <div className="contour-chart-metric-row">
        <article>
          <strong>{i18n.number(totalRows)}</strong>
          <span>{i18n.t("contourAnalysis.uniqueCountOf", { column: "part_id" })}</span>
        </article>
        <article>
          <strong>{i18n.number(uniqueEquipment)}</strong>
          <span>{i18n.t("contourAnalysis.uniqueCountOf", { column: "equipment_id" })}</span>
        </article>
        <Button intent="primary" small>{i18n.t("contourAnalysis.compute")}</Button>
      </div>
      <div className="contour-chart-summary-stack">
        {[
          { icon: "join-table", title: i18n.t("contourAnalysis.summary.partsEquipmentJoin"), meta: "eq_id = equipment_id", status: i18n.t("contourAnalysis.status.saved") },
          { icon: "function", title: i18n.t("contourAnalysis.summary.averagePurityExpression"), meta: "part_purity + equipment_capacity", status: i18n.t("contourAnalysis.status.saved") },
          { icon: "filter", title: i18n.t("contourAnalysis.summary.keepInspectionLow"), meta: i18n.t("contourAnalysis.summary.parameterBackedFilter"), status: i18n.t("contourAnalysis.status.saved") },
          { icon: "timeline-bar-chart", title: i18n.t("contourAnalysis.summary.inspectionAlertDistribution"), meta: i18n.t("contourAnalysis.summary.histogramResult"), status: i18n.t("contourAnalysis.status.saved") },
          { icon: "pivot-table", title: i18n.t("contourAnalysis.summary.equipmentPivot"), meta: i18n.t("contourAnalysis.uniqueCountOf", { column: "part_id" }), status: i18n.t("contourAnalysis.status.saved") },
          {
            icon: "timeline-area-chart",
            title: i18n.t("contourAnalysis.summary.avgPurityChart"),
            meta: i18n.t("contourAnalysis.chartAxisLabel", { x: xAxisLabel, y: yAxisLabel }),
            status: i18n.t("contourAnalysis.status.updated")
          }
        ].map((item) => (
          <article className="contour-chart-summary-card" key={item.title}>
            <Icon icon={item.icon as never} size={14} />
            <div>
              <strong>{item.title}</strong>
              <span>{item.meta}</span>
            </div>
            <small>{item.status}</small>
            <Button icon="more" minimal small />
          </article>
        ))}
      </div>
      <div className="contour-chart-bottom-data">
        <header>
          <strong>{i18n.t("contourAnalysis.dataForNamed", { name: i18n.t("contourAnalysis.untitledChartBoard") })}</strong>
          <button
            className={summaryComputed ? "active" : ""}
            onClick={() => setSummaryComputed(true)}
            type="button"
          >
            {i18n.t("contourAnalysis.calculateSummary")}
          </button>
        </header>
        {summaryComputed ? (
          <div className="contour-chart-data-summary" role="status">
            <strong>{i18n.t("contourAnalysis.chartSummaryCurrent")}</strong>
            <span>{i18n.t("contourAnalysis.chartSummaryAxis", { x: xAxisLabel, y: yAxisLabel })}</span>
            <span>{i18n.t("contourAnalysis.chartSummaryGroups", { count: i18n.number(summaryRows.length) })}</span>
            <span>{i18n.t("contourAnalysis.summaryRowsCovered", { count: i18n.number(totalRows) })}</span>
            {strongestRow ? (
              <span>{i18n.t("contourAnalysis.summaryTopBucket", {
                bucket: strongestRow.value,
                count: i18n.number(strongestRow.count)
              })}</span>
            ) : null}
          </div>
        ) : null}
        <div className="contour-chart-summary-bars">
          {summaryRows.map((row) => (
            <div className="contour-chart-summary-bar" key={row.value}>
              <span>{row.value}</span>
              <i style={{ width: `${Math.max(10, (row.count / maxCount) * 100)}%` }} />
              <strong>{row.count}</strong>
            </div>
          ))}
        </div>
      </div>
      <ContourChartDashboardDraft dashboardAdded={dashboardAdded} draft={dashboardDraft} table={table} />
    </section>
  );
}

function ContourChartDashboardDraft({
  dashboardAdded,
  draft,
  table
}: {
  dashboardAdded: boolean;
  draft: ReturnType<typeof contourDashboardDraftFromChart>;
  table: DatasetPreviewTable;
}) {
  const i18n = useI18n();
  const [selectedTileId, setSelectedTileId] = useState(draft.tiles[0]?.id ?? null);
  const [publishedPreview, setPublishedPreview] = useState(false);
  const [exportPreviewOpen, setExportPreviewOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [workshopDialogOpen, setWorkshopDialogOpen] = useState(false);
  const [workshopEditorOpen, setWorkshopEditorOpen] = useState(false);
  const selectedTile = contourDashboardTileDetails(draft, selectedTileId);
  const publishedLayout = contourDashboardPublishedLayout(draft, selectedTileId);
  const exportPreview = contourDashboardExportPreview(publishedLayout);
  const workshopHandoff = contourDashboardWorkshopHandoff(publishedLayout);
  const deliveryFlow = contourDashboardDeliveryFlow(publishedLayout);
  const draftPageTitle = contourDashboardPageTitle(i18n, draft.pageTitle);
  const sourceAnalysisTitle = contourDashboardSourceAnalysisTitle(i18n, draft.sourceAnalysis);
  const chartDashboardTileId = draft.tiles.find((tile) => tile.kind === "chart")?.id ?? draft.tiles[0]?.id ?? null;

  useEffect(() => {
    if (!dashboardAdded) return;
    setPublishedPreview(false);
    setSelectedTileId(chartDashboardTileId);
  }, [chartDashboardTileId, dashboardAdded]);

  return (
    <section className={`contour-chart-dashboard-draft${publishedPreview ? " is-published-preview" : ""}`} aria-label={i18n.t("contourAnalysis.dashboard.draft")}>
      <aside className="contour-chart-dashboard-outline" aria-label={i18n.t("contourAnalysis.dashboard.pageOutline")}>
        <header>
          <Icon icon="dashboard" size={14} />
          <strong>{publishedPreview ? publishedLayout.title : draft.title}</strong>
        </header>
        <button className="active" type="button">
          <Icon icon="document" size={13} />
          {draftPageTitle}
        </button>
        {draft.tiles.map((tile) => (
          <button
            aria-pressed={selectedTile.id === tile.id}
            className={selectedTile.id === tile.id ? "selected" : ""}
            key={tile.id}
            onClick={() => setSelectedTileId(tile.id)}
            type="button"
          >
            <Icon icon={tile.kind === "chart" ? "timeline-area-chart" : tile.kind === "table" ? "th" : "numerical"} size={13} />
            {tile.title}
          </button>
        ))}
      </aside>
      <div className="contour-chart-dashboard-canvas">
        <header>
          <div>
            <strong>{publishedPreview ? publishedLayout.title : draftPageTitle}</strong>
            <span>{publishedPreview
              ? i18n.t("contourAnalysis.dashboard.publishedPreviewDescription")
              : i18n.t("contourAnalysis.dashboard.syncedFrom", { source: sourceAnalysisTitle })}</span>
          </div>
          <span className="contour-chart-dashboard-status">
            {publishedPreview
              ? i18n.t("contourAnalysis.dashboard.publishedPreview")
              : draft.status === "ready"
                ? i18n.t("contourAnalysis.dashboard.readyToPublish")
                : i18n.t("status.draft")}
          </span>
          {dashboardAdded && !publishedPreview ? (
            <span className="contour-chart-dashboard-status" role="status">
              {i18n.t("contourAnalysis.addToDashboard")} - {i18n.t("contourAnalysis.dashboard.draft")}
            </span>
          ) : null}
          {publishedPreview ? (
            <>
              <Button icon="search" onClick={() => setCommandPaletteOpen(true)} small>{i18n.t("contourAnalysis.dashboard.commands")}</Button>
              <Button icon="print" onClick={() => setExportPreviewOpen(true)} small>{i18n.t("contourAnalysis.dashboard.exportPreview")}</Button>
            </>
          ) : null}
          <Button icon={publishedPreview ? "edit" : "cloud-upload"} intent="primary" onClick={() => setPublishedPreview((current) => !current)} small>
            {publishedPreview ? i18n.t("contourAnalysis.dashboard.editDraft") : i18n.t("common.publish")}
          </Button>
        </header>
        {publishedPreview ? (
          <>
            <ContourChartPublishedDashboardLayout
              layout={publishedLayout}
              selectedTileId={selectedTileId}
              table={table}
              onSelectTile={setSelectedTileId}
            />
            <ContourChartDashboardDeliveryFlow flow={deliveryFlow} />
          </>
        ) : (
          <div className="contour-chart-dashboard-grid">
          {draft.tiles.map((tile) => (
            <article
              aria-selected={selectedTile.id === tile.id}
              className={`contour-chart-dashboard-tile contour-chart-dashboard-tile--${tile.kind}${selectedTile.id === tile.id ? " selected" : ""}`}
              key={tile.id}
              onClick={() => setSelectedTileId(tile.id)}
            >
              <header>
                <Icon icon={tile.kind === "chart" ? "timeline-area-chart" : tile.kind === "table" ? "th" : "numerical"} size={14} />
                <strong>{tile.title}</strong>
              </header>
              <span>{contourDashboardTileKindLabel(i18n, tile.kind)}</span>
              <small>{i18n.t("contourAnalysis.source", { source: tile.sourceBoardId })}</small>
            </article>
          ))}
          </div>
        )}
        {!publishedPreview ? (
          <aside className="contour-chart-dashboard-properties" aria-label={i18n.t("contourAnalysis.dashboard.tileProperties")}>
          <header>
            <Icon icon={selectedTile.kind === "chart" ? "timeline-area-chart" : selectedTile.kind === "table" ? "th" : "numerical"} size={14} />
            <strong>{selectedTile.title}</strong>
            <small>{contourDashboardTileKindLabel(i18n, selectedTile.kind)}</small>
          </header>
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.dashboard.binding")}</dt>
              <dd>{selectedTile.binding}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.layout")}</dt>
              <dd>{selectedTile.layout}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourDelivery.field.source")}</dt>
              <dd>{selectedTile.sourceBoardId}</dd>
            </div>
          </dl>
          <div className="contour-chart-dashboard-property-sections">
            {selectedTile.propertySections.map((section) => (
              <button key={section} type="button">
                {contourDashboardPropertySectionLabel(i18n, section)}
                <Icon icon="chevron-right" size={12} />
              </button>
            ))}
          </div>
          <Button icon="style" small>{i18n.t("contourAnalysis.dashboard.configureTile")}</Button>
        </aside>
        ) : null}
      </div>
      {exportPreviewOpen ? (
        <ContourChartDashboardExportPreview
          layout={publishedLayout}
          preview={exportPreview}
          onClose={() => setExportPreviewOpen(false)}
        />
      ) : null}
      {commandPaletteOpen ? (
        <ContourChartDashboardCommandPalette
          handoff={workshopHandoff}
          onClose={() => setCommandPaletteOpen(false)}
          onCreateWorkshop={() => {
            setCommandPaletteOpen(false);
            setWorkshopDialogOpen(true);
          }}
        />
      ) : null}
      {workshopDialogOpen ? (
        <ContourChartWorkshopCreateDialog
          handoff={workshopHandoff}
          onCancel={() => setWorkshopDialogOpen(false)}
          onCreate={() => {
            setWorkshopDialogOpen(false);
            setWorkshopEditorOpen(true);
          }}
        />
      ) : null}
      {workshopEditorOpen ? (
        <ContourChartWorkshopEditorShell handoff={workshopHandoff} onClose={() => setWorkshopEditorOpen(false)} />
      ) : null}
    </section>
  );
}

function ContourChartPublishedDashboardLayout({
  layout,
  selectedTileId,
  table,
  onSelectTile
}: {
  layout: ReturnType<typeof contourDashboardPublishedLayout>;
  selectedTileId: string | null;
  table: DatasetPreviewTable;
  onSelectTile: (tileId: string) => void;
}) {
  const i18n = useI18n();
  const interaction = contourDashboardPublishedTileInteraction(layout, selectedTileId);
  const previewRows = table.rows.slice(0, 4);
  const previewColumns = table.columns.slice(0, 4);

  return (
    <div className="contour-chart-published-layout" aria-label={i18n.t("contourAnalysis.dashboard.publishedLayout")}>
      {layout.tiles.map((tile) => (
        <article
          aria-selected={selectedTileId === tile.id || tile.selected}
          className={`contour-chart-published-tile contour-chart-published-tile--${tile.region}${selectedTileId === tile.id || tile.selected ? " selected" : ""}`}
          key={tile.id}
          onClick={() => onSelectTile(tile.id)}
          style={{
            "--tile-width": tile.width,
            "--tile-height": tile.height
          } as CSSProperties}
        >
          {tile.region === "empty" ? (
            <div className="contour-chart-published-empty">
              <Icon icon="add" size={16} />
              <span>{tile.title}</span>
            </div>
          ) : (
            <>
              <header>
                <strong>{tile.title}</strong>
                <span>
                  {tile.region === "hero"
                    ? i18n.t("contourAnalysis.dashboard.mainVisualization")
                    : tile.region === "side"
                      ? i18n.t("contourAnalysis.dashboard.resultTable")
                      : i18n.t("contourDelivery.surface.supportingChart")}
                </span>
              </header>
              {tile.region === "side" ? (
                <div className="contour-chart-published-table" aria-label={i18n.t("contourAnalysis.dashboard.resultTablePreview")}>
                  <div>
                    {previewColumns.map((column) => (
                      <strong key={column.id}>{column.label || column.id}</strong>
                    ))}
                  </div>
                  {previewRows.map((row, rowIndex) => (
                    <div key={rowIndex}>
                      {previewColumns.map((column) => (
                        <span key={column.id}>{String(row[column.id] ?? "")}</span>
                      ))}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="contour-chart-published-bars" aria-hidden>
                  <i />
                  <i />
                  <i />
                </div>
              )}
              <small>{i18n.t("contourAnalysis.dashboard.gridUnits", { width: i18n.number(tile.width), height: i18n.number(tile.height) })}</small>
            </>
          )}
          {selectedTileId === tile.id || tile.selected ? (
            <>
              <span className="contour-chart-published-toolbar" aria-label={i18n.t("contourAnalysis.dashboard.tileActions", { title: interaction.selectedTileTitle })}>
                {interaction.toolbarActions.map((action) => (
                  <button key={action} type="button">
                    <Icon icon={action === "inspect" ? "search" : action === "edit" ? "edit" : "more"} size={11} />
                    {contourDashboardToolbarActionLabel(i18n, action)}
                  </button>
                ))}
              </span>
              <span className="contour-chart-published-sync">{i18n.t("contourWorkshop.status.synced")}</span>
              <span className="contour-chart-resize-handle contour-chart-resize-handle--right" />
              <span className="contour-chart-resize-handle contour-chart-resize-handle--bottom" />
            </>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function ContourChartDashboardDeliveryFlow({ flow }: { flow: ReturnType<typeof contourDashboardDeliveryFlow> }) {
  const i18n = useI18n();
  return (
    <section className="contour-chart-delivery-flow" aria-label={i18n.t("contourDelivery.aria")}>
      <header>
        <Icon icon="send-to" size={14} />
        <strong>{flow.sourceDashboard}</strong>
        <span>{i18n.t("contourDelivery.title")}</span>
      </header>
      <div className="contour-chart-delivery-columns">
        <article>
          <strong>{i18n.t("contourDelivery.publishActions")}</strong>
          {flow.publishActions.map((action) => (
            <button className={action.status === "selected" ? "selected" : ""} key={action.id} type="button">
              <Icon icon={action.status === "selected" ? "tick-circle" : "circle"} size={12} />
              {i18n.t(action.labelKey)}
            </button>
          ))}
        </article>
        <article>
          <strong>{i18n.t("contourDelivery.applicationConfiguration")}</strong>
          {flow.applicationConfiguration.map((field) => (
            <label key={field.id}>
              <span>{i18n.t(field.labelKey)}</span>
              <input readOnly value={field.valueKey ? i18n.t(field.valueKey) : field.value} />
            </label>
          ))}
        </article>
        <article>
          <strong>{i18n.t("contourDelivery.publishedViewer")}</strong>
          {flow.viewerSections.map((section) => (
            <div className="contour-chart-delivery-viewer-row" key={section.id}>
              <Icon icon={section.surface === "table" ? "th" : "timeline-area-chart"} size={12} />
              <span>{section.title}</span>
              <small>{i18n.t(section.surfaceKey)}</small>
            </div>
          ))}
        </article>
        <article>
          <strong>{i18n.t("contourDelivery.documentation")}</strong>
          {flow.documentationTopicKeys.slice(0, 3).map((topicKey) => (
            <span className="contour-chart-delivery-doc" key={topicKey}>{i18n.t(topicKey)}</span>
          ))}
          <div className="contour-chart-delivery-feedback">
            <Icon icon="endorsed" size={13} />
            <span>{i18n.t(flow.feedbackTitleKey)}</span>
          </div>
          <div className="contour-chart-delivery-brand">{flow.closeoutBrand}</div>
        </article>
      </div>
    </section>
  );
}

function ContourChartDashboardExportPreview({
  layout,
  preview,
  onClose
}: {
  layout: ReturnType<typeof contourDashboardPublishedLayout>;
  preview: ReturnType<typeof contourDashboardExportPreview>;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const tilesById = new Map(layout.tiles.map((tile) => [tile.id, tile]));

  return (
    <div className="contour-chart-export-preview" role="dialog" aria-label={i18n.t("contourAnalysis.dashboard.exportPreview")}>
      <header>
        <strong>{preview.title}</strong>
        <span>{i18n.t("contourAnalysis.dashboard.formatPreview", { format: preview.format })}</span>
        <Button icon="cross" minimal onClick={onClose} small>{i18n.t("common.close")}</Button>
      </header>
      <aside className="contour-chart-export-thumbnails" aria-label={i18n.t("contourAnalysis.dashboard.exportPages")}>
        {preview.pages.map((page, index) => (
          <button className={index === 0 ? "active" : ""} key={page.id} type="button">
            <span>{index + 1}</span>
            <small>{page.title}</small>
          </button>
        ))}
      </aside>
      <main className="contour-chart-export-pages">
        {preview.pages.map((page) => (
          <section className="contour-chart-export-page" key={page.id}>
            <h3>{preview.title}</h3>
            <span>{page.title}</span>
            <div className="contour-chart-export-page-grid">
              {page.tileIds.map((tileId) => {
                const tile = tilesById.get(tileId);
                if (!tile) return null;
                return (
                  <article className={`contour-chart-export-tile contour-chart-export-tile--${tile.kind}`} key={tile.id}>
                    <strong>{tile.title}</strong>
                    <div>
                      <i />
                      <i />
                      <i />
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}

function ContourChartDashboardCommandPalette({
  handoff,
  onClose,
  onCreateWorkshop
}: {
  handoff: ReturnType<typeof contourDashboardWorkshopHandoff>;
  onClose: () => void;
  onCreateWorkshop: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="contour-chart-command-palette" role="dialog" aria-label={i18n.t("contourWorkshop.commandPalette")}>
      <header>
        <Icon icon="search" size={14} />
        <input aria-label={i18n.t("contourWorkshop.commandSearch")} readOnly value={handoff.commandQuery} />
        <Button icon="cross" minimal onClick={onClose} small />
      </header>
      <div className="contour-chart-command-results">
        {handoff.commandResults.map((result, index) => (
          <button className={index === 1 ? "active" : ""} key={result.id} onClick={result.id === "create-workshop-app" ? onCreateWorkshop : undefined} type="button">
            <Icon icon={result.id === "open-workshop" ? "applications" : result.id === "create-workshop-app" ? "new-object" : "folder-open"} size={14} />
            <span>
              <strong>{i18n.t(result.titleKey)}</strong>
              <small>{i18n.t(result.descriptionKey)}</small>
            </span>
            <kbd>Enter</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}

function ContourChartWorkshopCreateDialog({
  handoff,
  onCancel,
  onCreate
}: {
  handoff: ReturnType<typeof contourDashboardWorkshopHandoff>;
  onCancel: () => void;
  onCreate: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="contour-chart-workshop-dialog-backdrop" role="dialog" aria-label={i18n.t("contourWorkshop.createApplication")}>
      <section className="contour-chart-workshop-dialog">
        <header>
          <strong>{i18n.t("contourWorkshop.createApplication")}</strong>
          <Button icon="cross" minimal onClick={onCancel} small />
        </header>
        <div className="contour-chart-workshop-fields">
          {handoff.creationFields.map((field) => (
            <label key={field.id}>
              <span>{i18n.t(field.labelKey)}</span>
              <input readOnly value={field.valueKey ? i18n.t(field.valueKey) : field.value} />
            </label>
          ))}
        </div>
        <footer>
          <span>{i18n.t("contourWorkshop.source", { source: handoff.sourceDashboard })}</span>
          <Button minimal onClick={onCancel}>{i18n.t("common.cancel")}</Button>
          <Button intent="success" onClick={onCreate}>{i18n.t("contourWorkshop.create")}</Button>
        </footer>
      </section>
    </div>
  );
}

function ContourChartWorkshopEditorShell({
  handoff,
  onClose
}: {
  handoff: ReturnType<typeof contourDashboardWorkshopHandoff>;
  onClose: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="contour-chart-workshop-editor" role="dialog" aria-label={i18n.t("contourWorkshop.editor")}>
      <header>
        <strong>{handoff.appName}</strong>
        <span>{i18n.t("contourWorkshop.editor")}</span>
        <Button icon="cross" minimal onClick={onClose} small>{i18n.t("common.close")}</Button>
      </header>
      <aside>
        <button className="active" type="button"><Icon icon="layout" size={13} /> {i18n.t("contourWorkshop.pages")}</button>
        <button type="button"><Icon icon="timeline-area-chart" size={13} /> {i18n.t("contourWorkshop.dashboardCharts")}</button>
        <button type="button"><Icon icon="th" size={13} /> {i18n.t("contourWorkshop.dataTable")}</button>
        <button type="button"><Icon icon="cog" size={13} /> {i18n.t("contourWorkshop.settings")}</button>
      </aside>
      <main>
        <section className="contour-chart-workshop-canvas">
          <header>
            <span>{i18n.t("contourWorkshop.operationalReviewPage")}</span>
            <small>{i18n.t("contourWorkshop.generatedFrom", { source: handoff.sourceDashboard })}</small>
          </header>
          <div className="contour-chart-workshop-component-stack">
            {handoff.seededComponents.map((component) => (
              <article className={`contour-chart-workshop-component contour-chart-workshop-component--${component.kind}`} key={component.id}>
                <header>
                  <Icon icon={component.kind === "chart" ? "timeline-area-chart" : component.kind === "table" ? "th" : "layout"} size={14} />
                  <strong>{i18n.t(component.titleKey)}</strong>
                  <small>{i18n.t(component.statusKey)}</small>
                </header>
                {component.kind === "placeholder" ? (
                  <div className="contour-chart-workshop-loading-card">
                    <Icon icon="refresh" size={18} />
                    <strong>{i18n.t("contourWorkshop.loadingDashboardInteraction")}</strong>
                    <span>{i18n.t("contourWorkshop.waitingTargetComponent")}</span>
                  </div>
                ) : (
                  <div className="contour-chart-workshop-mini-bars" aria-hidden>
                    <i />
                    <i />
                    <i />
                  </div>
                )}
                <footer>
                  <span>{i18n.t("contourWorkshop.sourceTile", { id: component.sourceTileId })}</span>
                  <Button icon="edit" minimal small>{i18n.t("common.edit")}</Button>
                </footer>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function uniqueColumnCount(table: DatasetPreviewTable, columnId: string): number | null {
  if (!table.columns.some((column) => column.id === columnId)) return null;
  return new Set(table.rows.map((row) => String(row[columnId] ?? "").trim()).filter(Boolean)).size;
}

function contourColumnRoleLabel(i18n: I18nApi, role: ContourChartColumnOption["role"]) {
  if (role === "measure") return i18n.t("contourAnalysis.role.measure");
  if (role === "time") return i18n.t("contourAnalysis.role.time");
  return i18n.t("contourAnalysis.role.dimension");
}

function contourDashboardTileKindLabel(i18n: I18nApi, kind: "chart" | "table" | "metric") {
  if (kind === "chart") return i18n.t("contourAnalysis.dashboard.tile.chart");
  if (kind === "table") return i18n.t("contourAnalysis.dashboard.tile.table");
  return i18n.t("contourAnalysis.dashboard.tile.kpi");
}

function contourDashboardPropertySectionLabel(i18n: I18nApi, section: string) {
  const labels: Record<string, string> = {
    Data: i18n.t("contourAnalysis.dashboard.property.data"),
    Axes: i18n.t("contourAnalysis.dashboard.property.axes"),
    Legend: i18n.t("contourAnalysis.dashboard.property.legend"),
    Interactions: i18n.t("contourAnalysis.dashboard.property.interactions"),
    Columns: i18n.t("contourAnalysis.dashboard.property.columns"),
    Sorting: i18n.t("contourAnalysis.dashboard.property.sorting"),
    Pagination: i18n.t("contourAnalysis.dashboard.property.pagination"),
    Export: i18n.t("contourAnalysis.dashboard.property.export"),
    Value: i18n.t("contourAnalysis.dashboard.property.value"),
    Formatting: i18n.t("contourAnalysis.dashboard.property.formatting"),
    Thresholds: i18n.t("contourAnalysis.dashboard.property.thresholds"),
    Refresh: i18n.t("contourAnalysis.dashboard.property.refresh")
  };
  return labels[section] ?? section;
}

function contourDashboardToolbarActionLabel(i18n: I18nApi, action: "inspect" | "edit" | "more") {
  if (action === "inspect") return i18n.t("contourAnalysis.dashboard.action.inspect");
  if (action === "edit") return i18n.t("common.edit");
  return i18n.t("contourAnalysis.dashboard.action.more");
}

function contourDashboardPageTitle(i18n: I18nApi, title: string) {
  return title === "Overview" ? i18n.t("contourAnalysis.dashboard.overview") : title;
}

function contourDashboardSourceAnalysisTitle(i18n: I18nApi, title: string) {
  return title === "Untitled chart board" ? i18n.t("contourAnalysis.untitledChartBoard") : title;
}

function ContourChartSelect({
  includeRowCount = false,
  label,
  menuOpen,
  options,
  selectedId,
  selectedLabel,
  onSelect,
  onToggle
}: {
  includeRowCount?: boolean;
  label: string;
  menuOpen: boolean;
  options: ReturnType<typeof contourChartColumnOptions>;
  selectedId: string | null;
  selectedLabel: string;
  onSelect: (columnId: string) => void;
  onToggle: () => void;
}) {
  const i18n = useI18n();

  return (
    <div className="contour-chart-select">
      <span>{label}</span>
      <button aria-expanded={menuOpen} onClick={onToggle} type="button">
        {selectedLabel}
        <Icon icon="chevron-down" size={12} />
      </button>
      {menuOpen ? (
        <div className="contour-chart-menu" role="listbox">
          {includeRowCount ? (
            <button
              aria-selected={selectedId === "row-count"}
              className={selectedId === "row-count" ? "active" : ""}
              onClick={() => onSelect("row-count")}
              role="option"
              type="button"
            >
              <Icon icon={selectedId === "row-count" ? "tick" : "blank"} size={12} />
              {i18n.t("contourAnalysis.rowCount")}
            </button>
          ) : null}
          {options.map((option) => (
            <button
              aria-selected={selectedId === option.id}
              className={selectedId === option.id ? "active" : ""}
              key={option.id}
              onClick={() => onSelect(option.id)}
              role="option"
              type="button"
            >
              <Icon icon={selectedId === option.id ? "tick" : "blank"} size={12} />
              <span>{option.label}</span>
              <small>{contourColumnRoleLabel(i18n, option.role)}</small>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
