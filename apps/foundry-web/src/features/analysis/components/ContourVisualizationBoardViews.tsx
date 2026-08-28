import { Button, Icon } from "@blueprintjs/core";
import type { CSSProperties } from "react";
import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  ContourAddToDashboardButton,
  ContourBoardFullscreenButton,
  ContourBoardMenuButton
} from "./ContourWorkspaceShell";
import {
  ContourHeatmapFieldSelect,
  ContourTimeSeriesFieldSelect,
  contourColumnTypeLabel,
  findPreferredColumnByAliasOrder
} from "./ContourPrimaryBoardFields";
import { contourDownloadCsv } from "./ContourPrimaryBoardDownload";

export function ContourHeatmapBoard({
  addToDashboardLabel,
  boardMenuLabel,
  showDataLabel,
  table,
  title
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const defaults = contourHeatmapDefaultColumns(table);
  const numericColumns = contourHeatmapNumericColumns(table);
  const [xColumnId, setXColumnId] = useState(defaults.xColumnId);
  const [yColumnId, setYColumnId] = useState(defaults.yColumnId);
  const [valueColumnId, setValueColumnId] = useState(defaults.valueColumnId);
  const [openMenu, setOpenMenu] = useState<"x" | "y" | "value" | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const heatmap = contourHeatmapGrid(table, xColumnId, yColumnId, valueColumnId);
  const xColumn = table.columns.find((column) => column.id === xColumnId);
  const yColumn = table.columns.find((column) => column.id === yColumnId);
  const valueColumn = table.columns.find((column) => column.id === valueColumnId);
  const hasEnoughFields = numericColumns.length >= 2 && xColumn && yColumn && valueColumn;
  const heatmapPreviewTable = contourHeatmapPreviewTable(table, [xColumnId, yColumnId, valueColumnId], heatmap.sourceRows);

  function exportHeatmapBoardData() {
    contourDownloadCsv(title, heatmapPreviewTable);
  }

  return (
    <section className="contour-heatmap-board" aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="layout-grid" size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!hasEnoughFields} icon="export" minimal onClick={exportHeatmapBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-heatmap-body">
        <aside className="contour-heatmap-config" aria-label={i18n.t("contourAnalysis.heatmapConfiguration")}>
          <ContourHeatmapFieldSelect
            label={i18n.t("contourAnalysis.heatmapXAxis")}
            menuId="x"
            menuOpen={openMenu === "x"}
            options={numericColumns}
            selectedId={xColumnId}
            selectedLabel={xColumn?.label || xColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setXColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "x" ? null : "x")}
          />
          <ContourHeatmapFieldSelect
            label={i18n.t("contourAnalysis.heatmapYAxis")}
            menuId="y"
            menuOpen={openMenu === "y"}
            options={numericColumns}
            selectedId={yColumnId}
            selectedLabel={yColumn?.label || yColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setYColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "y" ? null : "y")}
          />
          <ContourHeatmapFieldSelect
            label={i18n.t("contourAnalysis.heatmapIntensity")}
            menuId="value"
            menuOpen={openMenu === "value"}
            options={numericColumns}
            selectedId={valueColumnId}
            selectedLabel={valueColumn?.label || valueColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setValueColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "value" ? null : "value")}
          />
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.sourceRows")}</dt>
              <dd>{i18n.number(heatmap.validRows)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.heatmapCells")}</dt>
              <dd>{i18n.number(heatmap.occupiedCells)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.heatmapPeakValue")}</dt>
              <dd>{i18n.number(Math.round(heatmap.peakValue * 100) / 100)}</dd>
            </div>
          </dl>
          <Button className="contour-heatmap-compute" intent="primary">{i18n.t("contourAnalysis.compute")}</Button>
        </aside>
        <div className="contour-heatmap-canvas">
          {hasEnoughFields ? (
            <>
              <header>
                <strong>{i18n.t("contourAnalysis.heatmapByCoordinates", {
                  x: xColumn?.label || xColumnId,
                  y: yColumn?.label || yColumnId
                })}</strong>
                <span>{i18n.t("contourAnalysis.heatmapLegend", { column: valueColumn?.label || valueColumnId })}</span>
              </header>
              <div className="contour-heatmap-plot" style={{ "--heatmap-columns": heatmap.xLabels.length, "--heatmap-rows": heatmap.yLabels.length } as CSSProperties}>
                <div className="contour-heatmap-y-labels">
                  {heatmap.yLabels.map((label) => <span key={label}>{label}</span>)}
                </div>
                <div className="contour-heatmap-grid-cells">
                  {heatmap.cells.map((cell) => (
                    <button
                      className={cell.count ? "has-data" : ""}
                      key={`${cell.xIndex}-${cell.yIndex}`}
                      style={{ "--heatmap-intensity": cell.intensity } as CSSProperties}
                      title={`${cell.xLabel} / ${cell.yLabel}: ${cell.count}`}
                      type="button"
                    >
                      <span>{cell.count ? i18n.number(cell.count) : ""}</span>
                      {cell.count ? <small>{i18n.number(Math.round(cell.average * 10) / 10)}</small> : null}
                    </button>
                  ))}
                </div>
                <div className="contour-heatmap-x-labels">
                  {heatmap.xLabels.map((label) => <span key={label}>{label}</span>)}
                </div>
              </div>
              <div className="contour-heatmap-scale" aria-label={i18n.t("contourAnalysis.dashboard.property.legend")}>
                <span>{i18n.t("contourAnalysis.low")}</span>
                <i />
                <span>{i18n.t("contourAnalysis.high")}</span>
              </div>
            </>
          ) : (
            <div className="contour-heatmap-empty">
              <Icon icon="layout-grid" size={22} />
              <strong>{i18n.t("contourAnalysis.heatmapNeedsNumericColumns")}</strong>
            </div>
          )}
        </div>
      </div>
      <footer className="contour-pivot-footer">
        <button className={dataOpen ? "active" : ""} onClick={() => setDataOpen((open) => !open)} type="button">
          <Icon icon="panel-table" size={13} />
          {showDataLabel}
        </button>
      </footer>
      {dataOpen ? (
        <ContourHeatmapDataPanel
          columns={heatmapPreviewTable.columns}
          rows={heatmapPreviewTable.rows}
          title={title}
        />
      ) : null}
    </section>
  );
}

export function ContourPieBoard({
  addToDashboardLabel,
  boardMenuLabel,
  showDataLabel,
  table,
  title
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const categoryColumns = table.columns.filter((column) => column.type === "string" || column.type === "date").slice(0, 10);
  const metricColumns = table.columns.filter((column) => column.type === "integer" || column.type === "double").slice(0, 10);
  const defaultCategoryId = findPreferredColumnByAliasOrder(categoryColumns, ["vibe", "status", "category", "type", "location"]) ?? categoryColumns[0]?.id ?? "";
  const defaultMetricId = "row-count";
  const [categoryColumnId, setCategoryColumnId] = useState(defaultCategoryId);
  const [metricColumnId, setMetricColumnId] = useState(defaultMetricId);
  const [openMenu, setOpenMenu] = useState<"category" | "metric" | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const selectedCategoryColumn = table.columns.find((column) => column.id === categoryColumnId);
  const selectedMetricColumn = metricColumnId === "row-count" ? null : table.columns.find((column) => column.id === metricColumnId);
  const pie = contourPieSlices(table, categoryColumnId, metricColumnId);
  const hasCategoryColumn = Boolean(selectedCategoryColumn && pie.slices.length);
  const piePreviewTable = contourPiePreviewTable(i18n, pie.slices);

  function exportPieBoardData() {
    contourDownloadCsv(title, piePreviewTable);
  }

  return (
    <section className="contour-pie-board" aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon={"pie-chart" as never} size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!hasCategoryColumn} icon="export" minimal onClick={exportPieBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-pie-body">
        <aside className="contour-pie-config" aria-label={i18n.t("contourAnalysis.pieConfiguration")}>
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.pieCategory")}
            menuId="category"
            menuOpen={openMenu === "category"}
            options={categoryColumns.map((column) => ({ id: column.id, label: column.label || column.id }))}
            selectedId={categoryColumnId}
            selectedLabel={selectedCategoryColumn?.label || selectedCategoryColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setCategoryColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "category" ? null : "category")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.pieMetric")}
            menuId="metric"
            menuOpen={openMenu === "metric"}
            options={[
              { id: "row-count", label: i18n.t("contourAnalysis.rowCount") },
              ...metricColumns.map((column) => ({ id: column.id, label: `${i18n.t("contourAnalysis.sum")} ${column.label || column.id}` }))
            ]}
            selectedId={metricColumnId}
            selectedLabel={selectedMetricColumn ? `${i18n.t("contourAnalysis.sum")} ${selectedMetricColumn.label || selectedMetricColumn.id}` : i18n.t("contourAnalysis.rowCount")}
            onSelect={(columnId) => {
              setMetricColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "metric" ? null : "metric")}
          />
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.pieSlices")}</dt>
              <dd>{i18n.number(pie.slices.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.sourceRows")}</dt>
              <dd>{i18n.number(pie.sourceRowCount)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.pieTotal")}</dt>
              <dd>{i18n.number(Math.round(pie.total * 100) / 100)}</dd>
            </div>
          </dl>
        </aside>
        <div className="contour-pie-canvas">
          {hasCategoryColumn ? (
            <>
              <header>
                <strong>{i18n.t("contourAnalysis.pieByCategory", { category: selectedCategoryColumn?.label || categoryColumnId })}</strong>
                <span>{selectedMetricColumn ? i18n.t("contourAnalysis.pieSummedBy", { metric: selectedMetricColumn.label || selectedMetricColumn.id }) : i18n.t("contourAnalysis.pieRowCountMetric")}</span>
              </header>
              <div className="contour-pie-visual">
                <div className="contour-pie-chart" style={{ "--pie-gradient": pie.gradient } as CSSProperties}>
                  <strong>{i18n.number(Math.round(pie.total * 100) / 100)}</strong>
                  <span>{i18n.t("contourAnalysis.pieTotal")}</span>
                </div>
                <div className="contour-pie-legend">
                  {pie.slices.map((slice, index) => (
                    <article className={`contour-pie-legend-row contour-pie-legend-row--${index % 6}`} key={slice.label}>
                      <i />
                      <span>{slice.label}</span>
                      <em>{i18n.number(Math.round(slice.percentage * 1000) / 10)}%</em>
                      <strong>{i18n.number(Math.round(slice.value * 100) / 100)}</strong>
                    </article>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="contour-pie-empty">
              <Icon icon={"pie-chart" as never} size={22} />
              <strong>{i18n.t("contourAnalysis.pieNeedsCategoryColumn")}</strong>
              <span>{i18n.t("contourAnalysis.pieNeedsCategoryColumnDescription")}</span>
            </div>
          )}
        </div>
      </div>
      <footer className="contour-pivot-footer">
        <button className={dataOpen ? "active" : ""} onClick={() => setDataOpen((open) => !open)} type="button">
          <Icon icon="panel-table" size={13} />
          {showDataLabel}
        </button>
      </footer>
      {dataOpen ? (
        <ContourPieDataPanel
          table={piePreviewTable}
          slices={pie.slices}
          title={title}
        />
      ) : null}
    </section>
  );
}

export function ContourMapBoard({
  addToDashboardLabel,
  boardMenuLabel,
  showDataLabel,
  table,
  title
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const numericColumns = contourHeatmapNumericColumns(table);
  const defaults = contourMapDefaultColumns(table);
  const labelColumns = table.columns.filter((column) => column.type === "string").slice(0, 8);
  const colorColumns = table.columns.filter((column) => column.type === "string").slice(0, 8);
  const [latColumnId, setLatColumnId] = useState(defaults.latColumnId);
  const [lngColumnId, setLngColumnId] = useState(defaults.lngColumnId);
  const [labelColumnId, setLabelColumnId] = useState(defaults.labelColumnId);
  const [colorColumnId, setColorColumnId] = useState(defaults.colorColumnId);
  const [openMenu, setOpenMenu] = useState<"lat" | "lng" | "label" | "color" | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const selectedLatColumn = table.columns.find((column) => column.id === latColumnId);
  const selectedLngColumn = table.columns.find((column) => column.id === lngColumnId);
  const selectedLabelColumn = labelColumnId === "none" ? null : table.columns.find((column) => column.id === labelColumnId);
  const selectedColorColumn = colorColumnId === "none" ? null : table.columns.find((column) => column.id === colorColumnId);
  const map = contourMapPoints(table, {
    colorColumnId,
    labelColumnId,
    latColumnId,
    lngColumnId
  });
  const hasCoordinateColumns = Boolean(selectedLatColumn && selectedLngColumn && map.points.length);
  const mapPreviewColumns = contourHeatmapDataColumns(table, [latColumnId, lngColumnId, labelColumnId, colorColumnId]);
  const mapPreviewTable = contourMapPreviewTable(i18n, map.points, mapPreviewColumns);

  function exportMapBoardData() {
    contourDownloadCsv(title, mapPreviewTable);
  }

  return (
    <section className="contour-map-board" aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon={"map" as never} size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!hasCoordinateColumns} icon="export" minimal onClick={exportMapBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-map-body">
        <aside className="contour-map-config" aria-label={i18n.t("contourAnalysis.mapConfiguration")}>
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.mapLatitude")}
            menuId="lat"
            menuOpen={openMenu === "lat"}
            options={numericColumns.map((column) => ({ id: column.id, label: column.label || column.id }))}
            selectedId={latColumnId}
            selectedLabel={selectedLatColumn?.label || selectedLatColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setLatColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "lat" ? null : "lat")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.mapLongitude")}
            menuId="lng"
            menuOpen={openMenu === "lng"}
            options={numericColumns.map((column) => ({ id: column.id, label: column.label || column.id }))}
            selectedId={lngColumnId}
            selectedLabel={selectedLngColumn?.label || selectedLngColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setLngColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "lng" ? null : "lng")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.mapLabel")}
            menuId="label"
            menuOpen={openMenu === "label"}
            options={[
              { id: "none", label: i18n.t("contourAnalysis.none") },
              ...labelColumns.map((column) => ({ id: column.id, label: column.label || column.id }))
            ]}
            selectedId={labelColumnId}
            selectedLabel={selectedLabelColumn?.label || selectedLabelColumn?.id || i18n.t("contourAnalysis.none")}
            onSelect={(columnId) => {
              setLabelColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "label" ? null : "label")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.mapColorBy")}
            menuId="color"
            menuOpen={openMenu === "color"}
            options={[
              { id: "none", label: i18n.t("contourAnalysis.none") },
              ...colorColumns.map((column) => ({ id: column.id, label: column.label || column.id }))
            ]}
            selectedId={colorColumnId}
            selectedLabel={selectedColorColumn?.label || selectedColorColumn?.id || i18n.t("contourAnalysis.none")}
            onSelect={(columnId) => {
              setColorColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "color" ? null : "color")}
          />
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.mapMappedRows")}</dt>
              <dd>{i18n.number(map.points.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.mapCategories")}</dt>
              <dd>{i18n.number(map.categories.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.mapBounds")}</dt>
              <dd>{map.boundsLabel}</dd>
            </div>
          </dl>
        </aside>
        <div className="contour-map-canvas">
          {hasCoordinateColumns ? (
            <>
              <header>
                <strong>{i18n.t("contourAnalysis.mapByCoordinates", {
                  latitude: selectedLatColumn?.label || latColumnId,
                  longitude: selectedLngColumn?.label || lngColumnId
                })}</strong>
                <span>{selectedColorColumn ? i18n.t("contourAnalysis.mapColoredBy", { column: selectedColorColumn.label || selectedColorColumn.id }) : i18n.t("contourAnalysis.mapSingleLayer")}</span>
              </header>
              <div className="contour-map-plot" aria-label={i18n.t("contourAnalysis.mapPointLayer")}>
                <span className="contour-map-axis contour-map-axis--north">{i18n.t("contourAnalysis.mapNorth")}</span>
                <span className="contour-map-axis contour-map-axis--south">{i18n.t("contourAnalysis.mapSouth")}</span>
                <span className="contour-map-axis contour-map-axis--west">{i18n.t("contourAnalysis.mapWest")}</span>
                <span className="contour-map-axis contour-map-axis--east">{i18n.t("contourAnalysis.mapEast")}</span>
                {map.points.slice(0, 80).map((point) => (
                  <button
                    className={`contour-map-point contour-map-point--${point.colorIndex % 6}`}
                    key={`${point.label}-${point.lat}-${point.lng}-${point.rowIndex}`}
                    style={{ "--map-x": point.x, "--map-y": point.y } as CSSProperties}
                    title={`${point.label}: ${formatHeatmapNumber(point.lat)}, ${formatHeatmapNumber(point.lng)}`}
                    type="button"
                  >
                    <span />
                    <strong>{point.label}</strong>
                  </button>
                ))}
              </div>
              <div className="contour-map-legend">
                {map.categories.slice(0, 6).map((category, index) => (
                  <span className={`contour-map-legend-item contour-map-legend-item--${index % 6}`} key={category}>{category}</span>
                ))}
              </div>
            </>
          ) : (
            <div className="contour-map-empty">
              <Icon icon={"map" as never} size={22} />
              <strong>{i18n.t("contourAnalysis.mapNeedsCoordinateColumns")}</strong>
              <span>{i18n.t("contourAnalysis.mapNeedsCoordinateColumnsDescription")}</span>
            </div>
          )}
        </div>
      </div>
      <footer className="contour-pivot-footer">
        <button className={dataOpen ? "active" : ""} onClick={() => setDataOpen((open) => !open)} type="button">
          <Icon icon="panel-table" size={13} />
          {showDataLabel}
        </button>
      </footer>
      {dataOpen ? (
        <ContourMapDataPanel
          columns={mapPreviewColumns}
          points={map.points}
          title={title}
        />
      ) : null}
    </section>
  );
}

export function ContourTimeSeriesBoard({
  addToDashboardLabel,
  boardMenuLabel,
  showDataLabel,
  table,
  title
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const timeColumns = table.columns.filter((column) => column.type === "date");
  const metricColumns = table.columns.filter((column) => column.type === "integer" || column.type === "double");
  const seriesColumns = table.columns.filter((column) => column.type === "string").slice(0, 6);
  const [timeColumnId, setTimeColumnId] = useState(timeColumns[0]?.id ?? "");
  const [metricColumnId, setMetricColumnId] = useState<string>(metricColumns[0]?.id ?? "row-count");
  const [seriesColumnId, setSeriesColumnId] = useState<string>("none");
  const [grain, setGrain] = useState<"day" | "month">("day");
  const [openMenu, setOpenMenu] = useState<"time" | "metric" | "series" | "grain" | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const selectedTimeColumn = table.columns.find((column) => column.id === timeColumnId);
  const selectedMetricColumn = metricColumnId === "row-count" ? null : table.columns.find((column) => column.id === metricColumnId);
  const selectedSeriesColumn = seriesColumnId === "none" ? null : table.columns.find((column) => column.id === seriesColumnId);
  const series = contourTimeSeriesRows(table, {
    grain,
    metricColumnId,
    seriesColumnId,
    timeColumnId
  });
  const maxValue = Math.max(1, ...series.points.map((point) => point.value));
  const hasTimeColumn = Boolean(selectedTimeColumn);
  const timeSeriesPreviewTable = contourTimeSeriesPreviewTable(i18n, series.points);

  function exportTimeSeriesBoardData() {
    contourDownloadCsv(title, timeSeriesPreviewTable);
  }

  return (
    <section className="contour-time-series-board" aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="timeline-line-chart" size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!hasTimeColumn || !series.points.length} icon="export" minimal onClick={exportTimeSeriesBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-time-series-body">
        <aside className="contour-time-series-config" aria-label={i18n.t("contourAnalysis.timeSeriesConfiguration")}>
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.timeSeriesTimeAxis")}
            menuId="time"
            menuOpen={openMenu === "time"}
            options={timeColumns.map((column) => ({ id: column.id, label: column.label || column.id }))}
            selectedId={timeColumnId}
            selectedLabel={selectedTimeColumn?.label || selectedTimeColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setTimeColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "time" ? null : "time")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.timeSeriesMetric")}
            menuId="metric"
            menuOpen={openMenu === "metric"}
            options={[
              { id: "row-count", label: i18n.t("contourAnalysis.rowCount") },
              ...metricColumns.map((column) => ({ id: column.id, label: `${i18n.t("contourAnalysis.average")} ${column.label || column.id}` }))
            ]}
            selectedId={metricColumnId}
            selectedLabel={selectedMetricColumn ? `${i18n.t("contourAnalysis.average")} ${selectedMetricColumn.label || selectedMetricColumn.id}` : i18n.t("contourAnalysis.rowCount")}
            onSelect={(columnId) => {
              setMetricColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "metric" ? null : "metric")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.timeSeriesSeries")}
            menuId="series"
            menuOpen={openMenu === "series"}
            options={[
              { id: "none", label: i18n.t("contourAnalysis.none") },
              ...seriesColumns.map((column) => ({ id: column.id, label: column.label || column.id }))
            ]}
            selectedId={seriesColumnId}
            selectedLabel={selectedSeriesColumn?.label || selectedSeriesColumn?.id || i18n.t("contourAnalysis.none")}
            onSelect={(columnId) => {
              setSeriesColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "series" ? null : "series")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.timeSeriesGrain")}
            menuId="grain"
            menuOpen={openMenu === "grain"}
            options={[
              { id: "day", label: i18n.t("contourAnalysis.timeSeriesGrain.day") },
              { id: "month", label: i18n.t("contourAnalysis.timeSeriesGrain.month") }
            ]}
            selectedId={grain}
            selectedLabel={i18n.t(grain === "month" ? "contourAnalysis.timeSeriesGrain.month" : "contourAnalysis.timeSeriesGrain.day")}
            onSelect={(nextGrain) => {
              setGrain(nextGrain === "month" ? "month" : "day");
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "grain" ? null : "grain")}
          />
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.timeSeriesPoints")}</dt>
              <dd>{i18n.number(series.points.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.sourceRows")}</dt>
              <dd>{i18n.number(series.validRows)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.timeSeriesSeries")}</dt>
              <dd>{i18n.number(series.seriesLabels.length)}</dd>
            </div>
          </dl>
        </aside>
        <div className="contour-time-series-canvas">
          {hasTimeColumn && series.points.length ? (
            <>
              <header>
                <strong>{i18n.t("contourAnalysis.timeSeriesTitle", {
                  metric: selectedMetricColumn?.label || selectedMetricColumn?.id || i18n.t("contourAnalysis.rowCount"),
                  time: selectedTimeColumn?.label || selectedTimeColumn?.id || ""
                })}</strong>
                <span>{selectedSeriesColumn ? i18n.t("contourAnalysis.timeSeriesSplitBy", { column: selectedSeriesColumn.label || selectedSeriesColumn.id }) : i18n.t("contourAnalysis.timeSeriesSingleSeries")}</span>
              </header>
              <div className="contour-time-series-plot" style={{ "--time-series-points": Math.max(1, series.buckets.length) } as CSSProperties}>
                <div className="contour-time-series-y-axis" aria-hidden="true">
                  <span>{i18n.number(Math.round(maxValue * 100) / 100)}</span>
                  <span>{i18n.number(Math.round(maxValue / 2 * 100) / 100)}</span>
                  <span>0</span>
                </div>
                <div className="contour-time-series-lines">
                  {series.seriesLabels.map((label, seriesIndex) => {
                    const points = series.buckets.map((bucket, bucketIndex) => {
                      const point = series.points.find((candidate) => candidate.bucket === bucket && candidate.series === label);
                      const value = point?.value ?? 0;
                      return {
                        bucket,
                        x: series.buckets.length === 1 ? 50 : (bucketIndex / (series.buckets.length - 1)) * 100,
                        y: 100 - (value / maxValue) * 100,
                        value
                      };
                    });
                    return (
                      <div className={`contour-time-series-line contour-time-series-line--${seriesIndex % 4}`} key={label}>
                        <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
                          <polyline points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
                        </svg>
                        {points.map((point) => (
                          <span
                            className="contour-time-series-point"
                            key={`${label}-${point.bucket}`}
                            style={{ "--time-series-x": point.x, "--time-series-y": point.y } as CSSProperties}
                            title={`${label} ${point.bucket}: ${i18n.number(Math.round(point.value * 100) / 100)}`}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
                <div className="contour-time-series-x-axis">
                  {series.buckets.map((bucket) => <span key={bucket}>{bucket}</span>)}
                </div>
              </div>
              <div className="contour-time-series-legend">
                {series.seriesLabels.map((label, index) => (
                  <span className={`contour-time-series-legend-item contour-time-series-legend-item--${index % 4}`} key={label}>{label}</span>
                ))}
              </div>
            </>
          ) : (
            <div className="contour-time-series-empty">
              <Icon icon="timeline-line-chart" size={22} />
              <strong>{i18n.t("contourAnalysis.timeSeriesNeedsTimeColumn")}</strong>
              <span>{i18n.t("contourAnalysis.timeSeriesNeedsTimeColumnDescription")}</span>
            </div>
          )}
        </div>
      </div>
      <footer className="contour-pivot-footer">
        <button className={dataOpen ? "active" : ""} onClick={() => setDataOpen((open) => !open)} type="button">
          <Icon icon="panel-table" size={13} />
          {showDataLabel}
        </button>
      </footer>
      {dataOpen ? (
        <ContourTimeSeriesDataPanel
          points={series.points}
          table={timeSeriesPreviewTable}
          title={title}
        />
      ) : null}
    </section>
  );
}

function ContourTimeSeriesDataPanel({
  points,
  table,
  title
}: {
  points: ContourTimeSeriesPoint[];
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();

  function exportTimeSeriesData() {
    contourDownloadCsv(title, table);
  }

  return (
    <section className="contour-pivot-data-panel contour-time-series-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <span>{i18n.t("contourAnalysis.timeSeriesAggregatedPreview")}</span>
        <Button icon="export" minimal onClick={exportTimeSeriesData} small>{i18n.t("contourAnalysis.export")}</Button>
        <Button icon="more" minimal small />
      </header>
      <div className="contour-pivot-data-grid">
        <table>
          <thead>
            <tr>
              <th>{i18n.t("contourAnalysis.timeSeriesBucket")}</th>
              <th>{i18n.t("contourAnalysis.timeSeriesSeries")}</th>
              <th>{i18n.t("contourAnalysis.value")}</th>
              <th>{i18n.t("contourAnalysis.sourceRows")}</th>
            </tr>
          </thead>
          <tbody>
            {points.slice(0, 24).map((point) => (
              <tr key={`${point.bucket}-${point.series}`}>
                <td>{point.bucket}</td>
                <td>{point.series}</td>
                <td>{i18n.number(Math.round(point.value * 100) / 100)}</td>
                <td>{i18n.number(point.rowCount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function contourTimeSeriesPreviewTable(i18n: I18nApi, points: ContourTimeSeriesPoint[]): DatasetPreviewTable {
  const rows = points.slice(0, 24).map((point) => ({
    bucket: point.bucket,
    series: point.series,
    value: String(Math.round(point.value * 100) / 100),
    sourceRows: String(point.rowCount)
  }));
  return {
    columns: [
      { id: "bucket", label: i18n.t("contourAnalysis.timeSeriesBucket"), type: "date" },
      { id: "series", label: i18n.t("contourAnalysis.timeSeriesSeries"), type: "string" },
      { id: "value", label: i18n.t("contourAnalysis.value"), type: "double" },
      { id: "sourceRows", label: i18n.t("contourAnalysis.sourceRows"), type: "integer" }
    ],
    rows,
    totalRows: rows.length
  };
}

function ContourMapDataPanel({
  columns,
  points,
  title
}: {
  columns: DatasetPreviewTable["columns"];
  points: ContourMapPoint[];
  title: string;
}) {
  const i18n = useI18n();
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = useState(() => columns.map((column) => column.id));
  const availableColumnIds = new Set(columns.map((column) => column.id));
  const activeSelectedColumnIds = selectedColumnIds.filter((columnId) => availableColumnIds.has(columnId));
  const selectedColumnIdSet = new Set(activeSelectedColumnIds.length ? activeSelectedColumnIds : columns.map((column) => column.id));
  const visibleColumns = columns.filter((column) => selectedColumnIdSet.has(column.id));

  function toggleDataColumn(columnId: string) {
    setSelectedColumnIds((current) => {
      const currentSet = new Set(current.filter((id) => availableColumnIds.has(id)));
      if (currentSet.has(columnId)) {
        if (currentSet.size <= 1) return current;
        currentSet.delete(columnId);
      } else {
        currentSet.add(columnId);
      }
      return columns.filter((column) => currentSet.has(column.id)).map((column) => column.id);
    });
  }

  function exportMapData() {
    contourDownloadCsv(title, contourMapPreviewTable(i18n, points, visibleColumns));
  }

  return (
    <section className="contour-pivot-data-panel contour-map-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <span>{i18n.t("contourAnalysis.mapSourcePreview")}</span>
        <Button icon="export" minimal onClick={exportMapData} small>{i18n.t("contourAnalysis.export")}</Button>
        <Button
          active={columnMenuOpen}
          minimal
          onClick={() => setColumnMenuOpen((open) => !open)}
          small
        >
          {i18n.t("contourAnalysis.selectColumns")}
        </Button>
        <Button icon="more" minimal small />
      </header>
      {columnMenuOpen ? (
        <div className="contour-histogram-data-column-menu contour-pivot-data-column-menu" role="menu">
          {columns.map((column) => {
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
      <div className="contour-pivot-data-grid">
        <table>
          <thead>
            <tr>
              <th aria-hidden="true" />
              <th>{i18n.t("contourAnalysis.mapLatitude")}</th>
              <th>{i18n.t("contourAnalysis.mapLongitude")}</th>
              <th>{i18n.t("contourAnalysis.mapLabel")}</th>
              {visibleColumns.map((column) => (
                <th key={column.id}>
                  <span>{column.label || column.id}</span>
                  <small>{contourColumnTypeLabel(i18n, column.type)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.slice(0, 18).map((point, rowIndex) => (
              <tr key={`${point.rowIndex}-${point.label}`}>
                <td>{rowIndex + 1}</td>
                <td>{formatHeatmapNumber(point.lat)}</td>
                <td>{formatHeatmapNumber(point.lng)}</td>
                <td>{point.label}</td>
                {visibleColumns.map((column) => (
                  <td key={column.id}>{String(point.row[column.id] ?? "")}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function contourMapPreviewTable(
  i18n: I18nApi,
  points: ContourMapPoint[],
  columns: DatasetPreviewTable["columns"]
): DatasetPreviewTable {
  const rows = points.map((point) => ({
    __map_latitude: formatHeatmapNumber(point.lat),
    __map_longitude: formatHeatmapNumber(point.lng),
    __map_label: point.label,
    ...Object.fromEntries(columns.map((column) => [column.id, point.row[column.id] ?? ""]))
  }));
  return {
    columns: [
      { id: "__map_latitude", label: i18n.t("contourAnalysis.mapLatitude"), type: "double" },
      { id: "__map_longitude", label: i18n.t("contourAnalysis.mapLongitude"), type: "double" },
      { id: "__map_label", label: i18n.t("contourAnalysis.mapLabel"), type: "string" },
      ...columns
    ],
    rows,
    totalRows: rows.length
  };
}

function ContourPieDataPanel({
  slices,
  table,
  title
}: {
  slices: ContourPieSlice[];
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();

  function exportPieData() {
    contourDownloadCsv(title, table);
  }

  return (
    <section className="contour-pivot-data-panel contour-pie-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <span>{i18n.t("contourAnalysis.pieSourcePreview")}</span>
        <Button icon="export" minimal onClick={exportPieData} small>{i18n.t("contourAnalysis.export")}</Button>
        <Button icon="more" minimal small />
      </header>
      <div className="contour-pivot-data-grid">
        <table>
          <thead>
            <tr>
              <th>{i18n.t("contourAnalysis.pieCategory")}</th>
              <th>{i18n.t("contourAnalysis.value")}</th>
              <th>{i18n.t("contourAnalysis.percentage")}</th>
              <th>{i18n.t("contourAnalysis.sourceRows")}</th>
            </tr>
          </thead>
          <tbody>
            {slices.map((slice) => (
              <tr key={slice.label}>
                <td>{slice.label}</td>
                <td>{i18n.number(Math.round(slice.value * 100) / 100)}</td>
                <td>{i18n.number(Math.round(slice.percentage * 1000) / 10)}%</td>
                <td>{i18n.number(slice.rowCount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function contourPiePreviewTable(i18n: I18nApi, slices: ContourPieSlice[]): DatasetPreviewTable {
  return {
    columns: [
      { id: "category", label: i18n.t("contourAnalysis.pieCategory"), type: "string" },
      { id: "value", label: i18n.t("contourAnalysis.value"), type: "double" },
      { id: "percentage", label: i18n.t("contourAnalysis.percentage"), type: "double" },
      { id: "sourceRows", label: i18n.t("contourAnalysis.sourceRows"), type: "integer" }
    ],
    rows: slices.map((slice) => ({
      category: slice.label,
      value: String(Math.round(slice.value * 100) / 100),
      percentage: `${Math.round(slice.percentage * 1000) / 10}%`,
      sourceRows: String(slice.rowCount)
    })),
    totalRows: slices.length
  };
}

function ContourHeatmapDataPanel({
  columns,
  rows,
  title
}: {
  columns: DatasetPreviewTable["columns"];
  rows: DatasetPreviewTable["rows"];
  title: string;
}) {
  const i18n = useI18n();
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = useState(() => columns.map((column) => column.id));
  const availableColumnIds = new Set(columns.map((column) => column.id));
  const activeSelectedColumnIds = selectedColumnIds.filter((columnId) => availableColumnIds.has(columnId));
  const selectedColumnIdSet = new Set(activeSelectedColumnIds.length ? activeSelectedColumnIds : columns.map((column) => column.id));
  const visibleColumns = columns.filter((column) => selectedColumnIdSet.has(column.id));

  function toggleDataColumn(columnId: string) {
    setSelectedColumnIds((current) => {
      const currentSet = new Set(current.filter((id) => availableColumnIds.has(id)));
      if (currentSet.has(columnId)) {
        if (currentSet.size <= 1) return current;
        currentSet.delete(columnId);
      } else {
        currentSet.add(columnId);
      }
      return columns.filter((column) => currentSet.has(column.id)).map((column) => column.id);
    });
  }

  function exportHeatmapData() {
    contourDownloadCsv(
      title,
      {
        columns: visibleColumns,
        rows,
        totalRows: rows.length
      }
    );
  }

  return (
    <section className="contour-pivot-data-panel contour-heatmap-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <span>{i18n.t("contourAnalysis.heatmapSourcePreview")}</span>
        <Button icon="export" minimal onClick={exportHeatmapData} small>{i18n.t("contourAnalysis.export")}</Button>
        <Button
          active={columnMenuOpen}
          minimal
          onClick={() => setColumnMenuOpen((open) => !open)}
          small
        >
          {i18n.t("contourAnalysis.selectColumns")}
        </Button>
        <Button icon="more" minimal small />
      </header>
      {columnMenuOpen ? (
        <div className="contour-histogram-data-column-menu contour-pivot-data-column-menu" role="menu">
          {columns.map((column) => {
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
      <div className="contour-pivot-data-grid">
        <table>
          <thead>
            <tr>
              <th aria-hidden="true" />
              {visibleColumns.map((column) => (
                <th key={column.id}>
                  <span>{column.label || column.id}</span>
                  <small>{contourColumnTypeLabel(i18n, column.type)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 16).map((row, rowIndex) => (
              <tr key={rowIndex}>
                <td>{rowIndex + 1}</td>
                {visibleColumns.map((column) => (
                  <td key={column.id}>{String(row[column.id] ?? "")}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type ContourHeatmapCell = {
  average: number;
  count: number;
  intensity: number;
  value: number;
  xIndex: number;
  xLabel: string;
  yIndex: number;
  yLabel: string;
};

type ContourTimeSeriesPoint = {
  bucket: string;
  rowCount: number;
  series: string;
  value: number;
};

type ContourMapPoint = {
  category: string;
  colorIndex: number;
  label: string;
  lat: number;
  lng: number;
  row: DatasetPreviewTable["rows"][number];
  rowIndex: number;
  x: number;
  y: number;
};

type ContourPieSlice = {
  label: string;
  percentage: number;
  rowCount: number;
  value: number;
};

function contourPieSlices(
  table: DatasetPreviewTable,
  categoryColumnId: string,
  metricColumnId: string
) {
  const grouped = new Map<string, { rowCount: number; value: number }>();
  let sourceRowCount = 0;

  table.rows.forEach((row) => {
    const label = String(row[categoryColumnId] ?? "").trim() || "(blank)";
    const metric = metricColumnId === "row-count" ? 1 : Number(row[metricColumnId]);
    if (metricColumnId !== "row-count" && !Number.isFinite(metric)) return;
    sourceRowCount += 1;
    const current = grouped.get(label) ?? { rowCount: 0, value: 0 };
    current.rowCount += 1;
    current.value += metric;
    grouped.set(label, current);
  });

  const total = Array.from(grouped.values()).reduce((sum, slice) => sum + slice.value, 0);
  const slices = Array.from(grouped.entries())
    .map(([label, slice]) => ({
      label,
      percentage: total > 0 ? slice.value / total : 0,
      rowCount: slice.rowCount,
      value: slice.value
    }))
    .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label))
    .slice(0, 8);
  const visibleTotal = slices.reduce((sum, slice) => sum + slice.value, 0);

  return {
    gradient: contourPieGradient(slices, visibleTotal),
    slices,
    sourceRowCount,
    total
  };
}

function contourPieGradient(slices: ContourPieSlice[], total: number) {
  const colors = ["#2f7fc4", "#2f7d61", "#9a5cc7", "#c7791f", "#b94b55", "#2d8880", "#67788a", "#d0a11f"];
  if (!slices.length || total <= 0) return "#dbe3ec 0deg 360deg";
  let cursor = 0;
  return slices.map((slice, index) => {
    const start = cursor;
    cursor += (slice.value / total) * 360;
    return `${colors[index % colors.length]} ${start.toFixed(2)}deg ${cursor.toFixed(2)}deg`;
  }).join(", ");
}

function contourMapDefaultColumns(table: DatasetPreviewTable) {
  const numericColumns = contourHeatmapNumericColumns(table);
  const stringColumns = table.columns.filter((column) => column.type === "string");
  const latColumnId = findPreferredHeatmapColumn(numericColumns, ["lat", "latitude", "y"]) ?? numericColumns[0]?.id ?? "";
  const lngColumnId = findPreferredHeatmapColumn(numericColumns, ["lng", "lon", "longitude", "x"]) ?? numericColumns.find((column) => column.id !== latColumnId)?.id ?? latColumnId;
  const labelColumnId = findPreferredHeatmapColumn(stringColumns, ["name", "label", "title", "location"]) ?? stringColumns[0]?.id ?? "none";
  const colorColumnId = findPreferredHeatmapColumn(stringColumns, ["vibe", "status", "category", "type", "location"]) ?? "none";
  return { colorColumnId, labelColumnId, latColumnId, lngColumnId };
}

function contourMapPoints(
  table: DatasetPreviewTable,
  config: {
    colorColumnId: string;
    labelColumnId: string;
    latColumnId: string;
    lngColumnId: string;
  }
) {
  const parsedRows = table.rows
    .map((row, rowIndex) => ({
      category: config.colorColumnId === "none" ? "Points" : String(row[config.colorColumnId] ?? "").trim() || "(blank)",
      label: config.labelColumnId === "none" ? `Row ${rowIndex + 1}` : String(row[config.labelColumnId] ?? "").trim() || `Row ${rowIndex + 1}`,
      lat: Number(row[config.latColumnId]),
      lng: Number(row[config.lngColumnId]),
      row,
      rowIndex
    }))
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  const minLat = Math.min(...parsedRows.map((point) => point.lat), 0);
  const maxLat = Math.max(...parsedRows.map((point) => point.lat), 0);
  const minLng = Math.min(...parsedRows.map((point) => point.lng), 0);
  const maxLng = Math.max(...parsedRows.map((point) => point.lng), 0);
  const categories = Array.from(new Set(parsedRows.map((point) => point.category)));
  const categoryIndex = new Map(categories.map((category, index) => [category, index]));
  const points: ContourMapPoint[] = parsedRows.map((point) => ({
    ...point,
    colorIndex: categoryIndex.get(point.category) ?? 0,
    x: mapCoordinatePercent(point.lng, minLng, maxLng),
    y: 100 - mapCoordinatePercent(point.lat, minLat, maxLat)
  }));
  return {
    boundsLabel: parsedRows.length
      ? `${formatHeatmapNumber(minLat)}..${formatHeatmapNumber(maxLat)} / ${formatHeatmapNumber(minLng)}..${formatHeatmapNumber(maxLng)}`
      : "-",
    categories,
    points
  };
}

function mapCoordinatePercent(value: number, min: number, max: number) {
  if (max <= min) return 50;
  return 8 + ((value - min) / (max - min)) * 84;
}

function contourTimeSeriesRows(
  table: DatasetPreviewTable,
  config: {
    grain: "day" | "month";
    metricColumnId: string;
    seriesColumnId: string;
    timeColumnId: string;
  }
) {
  const seriesFallback = "Series";
  const grouped = new Map<string, { bucket: string; count: number; series: string; total: number }>();
  let validRows = 0;

  table.rows.forEach((row) => {
    const date = parseContourDate(row[config.timeColumnId]);
    if (!date) return;
    const bucket = config.grain === "month"
      ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
      : `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
    const series = config.seriesColumnId === "none"
      ? seriesFallback
      : String(row[config.seriesColumnId] ?? "").trim() || "(blank)";
    const metric = config.metricColumnId === "row-count" ? 1 : Number(row[config.metricColumnId]);
    if (config.metricColumnId !== "row-count" && !Number.isFinite(metric)) return;
    validRows += 1;
    const key = `${bucket}::${series}`;
    const current = grouped.get(key) ?? { bucket, count: 0, series, total: 0 };
    current.count += 1;
    current.total += metric;
    grouped.set(key, current);
  });

  const points = Array.from(grouped.values())
    .map((point) => ({
      bucket: point.bucket,
      rowCount: point.count,
      series: point.series,
      value: config.metricColumnId === "row-count" ? point.count : point.total / Math.max(1, point.count)
    }))
    .sort((left, right) => left.bucket.localeCompare(right.bucket) || left.series.localeCompare(right.series));
  return {
    buckets: Array.from(new Set(points.map((point) => point.bucket))).slice(0, 10),
    points,
    seriesLabels: Array.from(new Set(points.map((point) => point.series))).slice(0, 4),
    validRows
  };
}

function parseContourDate(value: unknown): Date | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function contourHeatmapNumericColumns(table: DatasetPreviewTable) {
  return table.columns.filter((column) => column.type === "integer" || column.type === "double");
}

function contourHeatmapDefaultColumns(table: DatasetPreviewTable) {
  const numericColumns = contourHeatmapNumericColumns(table);
  const xColumnId = findPreferredHeatmapColumn(numericColumns, ["lng", "lon", "longitude", "x"]) ?? numericColumns[0]?.id ?? "";
  const yColumnId = findPreferredHeatmapColumn(numericColumns, ["lat", "latitude", "y"]) ?? numericColumns.find((column) => column.id !== xColumnId)?.id ?? xColumnId;
  const valueColumnId = findPreferredHeatmapColumn(numericColumns, ["aura", "score", "value", "count"])
    ?? numericColumns.find((column) => column.id !== xColumnId && column.id !== yColumnId)?.id
    ?? numericColumns[0]?.id
    ?? "";
  return { valueColumnId, xColumnId, yColumnId };
}

function findPreferredHeatmapColumn(columns: DatasetPreviewTable["columns"], aliases: string[]) {
  return columns.find((column) => {
    const id = column.id.toLowerCase();
    const label = column.label.toLowerCase();
    return aliases.some((alias) => (
      alias.length === 1
        ? id === alias || label === alias
        : id.includes(alias) || label.includes(alias)
    ));
  })?.id;
}

function contourHeatmapGrid(
  table: DatasetPreviewTable,
  xColumnId: string,
  yColumnId: string,
  valueColumnId: string
) {
  const xBins = 8;
  const yBins = 5;
  const parsedRows = table.rows
    .map((row) => ({
      row,
      value: Number(row[valueColumnId]),
      x: Number(row[xColumnId]),
      y: Number(row[yColumnId])
    }))
    .filter((row) => Number.isFinite(row.x) && Number.isFinite(row.y));
  const xs = parsedRows.map((row) => row.x);
  const ys = parsedRows.map((row) => row.y);
  const minX = Math.min(...xs, 0);
  const maxX = Math.max(...xs, 0);
  const minY = Math.min(...ys, 0);
  const maxY = Math.max(...ys, 0);
  const xLabels = rangeLabels(minX, maxX, xBins);
  const yLabels = rangeLabels(minY, maxY, yBins).reverse();
  const cellMap = new Map<string, { count: number; value: number }>();

  parsedRows.forEach((row) => {
    const xIndex = heatmapBin(row.x, minX, maxX, xBins);
    const yIndex = yBins - 1 - heatmapBin(row.y, minY, maxY, yBins);
    const key = `${xIndex}:${yIndex}`;
    const current = cellMap.get(key) ?? { count: 0, value: 0 };
    current.count += 1;
    current.value += Number.isFinite(row.value) ? row.value : 1;
    cellMap.set(key, current);
  });

  const peakValue = Math.max(1, ...Array.from(cellMap.values()).map((cell) => cell.value / Math.max(1, cell.count)));
  const cells: ContourHeatmapCell[] = [];
  for (let yIndex = 0; yIndex < yBins; yIndex += 1) {
    for (let xIndex = 0; xIndex < xBins; xIndex += 1) {
      const cell = cellMap.get(`${xIndex}:${yIndex}`) ?? { count: 0, value: 0 };
      const average = cell.count ? cell.value / cell.count : 0;
      cells.push({
        average,
        count: cell.count,
        intensity: cell.count ? Math.max(0.08, average / peakValue) : 0,
        value: cell.value,
        xIndex,
        xLabel: xLabels[xIndex] ?? "",
        yIndex,
        yLabel: yLabels[yIndex] ?? ""
      });
    }
  }

  return {
    cells,
    occupiedCells: Array.from(cellMap.values()).filter((cell) => cell.count > 0).length,
    peakValue,
    sourceRows: parsedRows.map((row) => row.row),
    validRows: parsedRows.length,
    xLabels,
    yLabels
  };
}

function heatmapBin(value: number, min: number, max: number, bins: number) {
  if (max <= min) return Math.floor(bins / 2);
  return Math.min(bins - 1, Math.max(0, Math.floor(((value - min) / (max - min)) * bins)));
}

function rangeLabels(min: number, max: number, bins: number) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return Array.from({ length: bins }, (_, index) => String(index + 1));
  const step = (max - min) / bins;
  return Array.from({ length: bins }, (_, index) => {
    const start = min + step * index;
    const end = index === bins - 1 ? max : start + step;
    return `${formatHeatmapNumber(start)}-${formatHeatmapNumber(end)}`;
  });
}

function formatHeatmapNumber(value: number) {
  return String(Math.round(value * 10) / 10);
}

function contourHeatmapDataColumns(table: DatasetPreviewTable, preferredIds: string[]) {
  const preferred = preferredIds
    .map((id) => table.columns.find((column) => column.id === id))
    .filter((column): column is DatasetPreviewTable["columns"][number] => Boolean(column));
  const extras = table.columns.filter((column) => !preferredIds.includes(column.id)).slice(0, Math.max(0, 7 - preferred.length));
  return [...preferred, ...extras];
}

function contourHeatmapPreviewTable(
  table: DatasetPreviewTable,
  preferredIds: string[],
  rows: DatasetPreviewTable["rows"]
): DatasetPreviewTable {
  return {
    columns: contourHeatmapDataColumns(table, preferredIds),
    rows,
    totalRows: rows.length
  };
}
