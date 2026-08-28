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

export function ContourGridBoard({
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
  const dimensionColumns = table.columns.filter((column) => column.type === "string" || column.type === "date");
  const metricColumns = table.columns.filter((column) => column.type === "integer" || column.type === "double");
  const defaultRowColumnId = findPreferredColumnByAliasOrder(dimensionColumns, ["location", "equipment_plant", "region", "status", "vibe"]) ?? dimensionColumns[0]?.id ?? "";
  const defaultColumnColumnId = findPreferredColumnByAliasOrder(
    dimensionColumns.filter((column) => column.id !== defaultRowColumnId),
    ["vibe", "category", "equipment_id", "type", "name"]
  ) ?? dimensionColumns.find((column) => column.id !== defaultRowColumnId)?.id ?? defaultRowColumnId;
  const defaultMetricId = "row-count";
  const [rowColumnId, setRowColumnId] = useState(defaultRowColumnId);
  const [columnColumnId, setColumnColumnId] = useState(defaultColumnColumnId);
  const [metricColumnId, setMetricColumnId] = useState(defaultMetricId);
  const [openMenu, setOpenMenu] = useState<"row" | "column" | "metric" | null>(null);
  const [dataOpen, setDataOpen] = useState(false);
  const rowColumn = table.columns.find((column) => column.id === rowColumnId);
  const columnColumn = table.columns.find((column) => column.id === columnColumnId);
  const metricColumn = metricColumnId === "row-count" ? null : table.columns.find((column) => column.id === metricColumnId);
  const grid = contourCategoricalGrid(table, rowColumnId, columnColumnId, metricColumnId);
  const gridPreviewTable = contourGridPreviewTable(i18n, grid);
  const metricOptions = [
    { id: "row-count", label: i18n.t("contourAnalysis.rowCount") },
    ...metricColumns.map((column) => ({ id: column.id, label: `${i18n.t("contourAnalysis.sum")} ${column.label || column.id}` }))
  ];
  const hasGridFields = Boolean(rowColumn && columnColumn && grid.rowLabels.length && grid.columnLabels.length);

  function exportGridBoardData() {
    contourDownloadCsv(title, gridPreviewTable);
  }

  return (
    <section className="contour-grid-board" aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="grid" size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!hasGridFields} icon="export" minimal onClick={exportGridBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-grid-board-body">
        <aside className="contour-grid-board-config" aria-label={i18n.t("contourAnalysis.gridConfiguration")}>
          <ContourHeatmapFieldSelect
            label={i18n.t("contourAnalysis.gridRows")}
            menuId="grid-row"
            menuOpen={openMenu === "row"}
            options={dimensionColumns}
            selectedId={rowColumnId}
            selectedLabel={rowColumn?.label || rowColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setRowColumnId(columnId);
              if (columnId === columnColumnId) {
                setColumnColumnId(dimensionColumns.find((column) => column.id !== columnId)?.id ?? columnId);
              }
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "row" ? null : "row")}
          />
          <ContourHeatmapFieldSelect
            label={i18n.t("contourAnalysis.gridColumns")}
            menuId="grid-column"
            menuOpen={openMenu === "column"}
            options={dimensionColumns}
            selectedId={columnColumnId}
            selectedLabel={columnColumn?.label || columnColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => {
              setColumnColumnId(columnId);
              if (columnId === rowColumnId) {
                setRowColumnId(dimensionColumns.find((column) => column.id !== columnId)?.id ?? columnId);
              }
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "column" ? null : "column")}
          />
          <ContourTimeSeriesFieldSelect
            label={i18n.t("contourAnalysis.gridMetric")}
            menuId="grid-metric"
            menuOpen={openMenu === "metric"}
            options={metricOptions}
            selectedId={metricColumnId}
            selectedLabel={metricColumn ? `${i18n.t("contourAnalysis.sum")} ${metricColumn.label || metricColumn.id}` : i18n.t("contourAnalysis.rowCount")}
            onSelect={(columnId) => {
              setMetricColumnId(columnId);
              setOpenMenu(null);
            }}
            onToggle={() => setOpenMenu((menu) => menu === "metric" ? null : "metric")}
          />
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.groupedRows")}</dt>
              <dd>{i18n.number(grid.rowLabels.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.columns")}</dt>
              <dd>{i18n.number(grid.columnLabels.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.gridOccupiedCells")}</dt>
              <dd>{i18n.number(grid.occupiedCells)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.gridPeakValue")}</dt>
              <dd>{i18n.number(Math.round(grid.peakValue * 100) / 100)}</dd>
            </div>
          </dl>
        </aside>
        <div className="contour-grid-board-matrix">
          {hasGridFields ? (
            <>
              <header>
                <strong>{i18n.t("contourAnalysis.gridByCategories", {
                  rows: rowColumn?.label || rowColumnId,
                  columns: columnColumn?.label || columnColumnId
                })}</strong>
                <span>{metricColumn ? `${i18n.t("contourAnalysis.sum")} ${metricColumn.label || metricColumn.id}` : i18n.t("contourAnalysis.rowCount")}</span>
              </header>
              <div
                className="contour-grid-matrix-table"
                style={{ "--grid-columns": grid.columnLabels.length } as CSSProperties}
                role="table"
                aria-label={title}
              >
                <div className="contour-grid-matrix-corner" role="columnheader">{rowColumn?.label || rowColumnId}</div>
                {grid.columnLabels.map((label) => (
                  <div className="contour-grid-matrix-column" key={label} role="columnheader">{label}</div>
                ))}
                {grid.rows.map((row) => (
                  <div className="contour-grid-matrix-row" key={row.label} role="row">
                    <div className="contour-grid-matrix-row-label" role="rowheader">{row.label}</div>
                    {row.cells.map((cell) => (
                      <button
                        className={cell.count ? "has-data" : ""}
                        key={`${row.label}-${cell.columnLabel}`}
                        role="cell"
                        style={{ "--grid-intensity": cell.intensity } as CSSProperties}
                        title={`${row.label} / ${cell.columnLabel}: ${i18n.number(Math.round(cell.value * 100) / 100)}`}
                        type="button"
                      >
                        <strong>{cell.count ? i18n.number(Math.round(cell.value * 100) / 100) : ""}</strong>
                        {cell.count ? <span>{i18n.t("contourAnalysis.rowsCount", { count: i18n.number(cell.count) })}</span> : null}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <div className="contour-heatmap-scale" aria-label={i18n.t("contourAnalysis.dashboard.property.legend")}>
                <span>{i18n.t("contourAnalysis.low")}</span>
                <i />
                <span>{i18n.t("contourAnalysis.high")}</span>
              </div>
            </>
          ) : (
            <div className="contour-grid-empty">
              <Icon icon="grid" size={22} />
              <strong>{i18n.t("contourAnalysis.gridNeedsCategoricalColumns")}</strong>
              <span>{i18n.t("contourAnalysis.gridNeedsCategoricalColumnsDescription")}</span>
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
        <ContourGridDataPanel
          columns={gridPreviewTable.columns}
          rows={gridPreviewTable.rows}
          title={title}
        />
      ) : null}
    </section>
  );
}

function ContourGridDataPanel({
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

  function exportGridData() {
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
    <section className="contour-pivot-data-panel contour-grid-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <span>{i18n.t("contourAnalysis.gridSortedPreview")}</span>
        <Button icon="export" minimal onClick={exportGridData} small>{i18n.t("contourAnalysis.export")}</Button>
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
            {rows.map((row, rowIndex) => (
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

type ContourGridCell = {
  columnLabel: string;
  count: number;
  value: number;
  intensity: number;
};

type ContourCategoricalGrid = {
  columnLabels: string[];
  occupiedCells: number;
  peakValue: number;
  rowLabels: string[];
  rows: Array<{
    label: string;
    cells: ContourGridCell[];
  }>;
};

function contourCategoricalGrid(
  table: DatasetPreviewTable,
  rowColumnId: string,
  columnColumnId: string,
  metricColumnId: string
): ContourCategoricalGrid {
  const rowLabels = distinctGridLabels(table, rowColumnId).slice(0, 8);
  const columnLabels = distinctGridLabels(table, columnColumnId).slice(0, 8);
  const groups = new Map<string, { count: number; sum: number }>();

  table.rows.forEach((row) => {
    const rowLabel = gridCellText(row[rowColumnId]);
    const columnLabel = gridCellText(row[columnColumnId]);
    if (!rowLabels.includes(rowLabel) || !columnLabels.includes(columnLabel)) return;
    const key = `${rowLabel}\u001f${columnLabel}`;
    const group = groups.get(key) ?? { count: 0, sum: 0 };
    group.count += 1;
    group.sum += metricColumnId === "row-count" ? 1 : numericCellValue(row[metricColumnId]);
    groups.set(key, group);
  });

  const peakValue = Math.max(0, ...Array.from(groups.values()).map((group) => group.sum));
  const rows = rowLabels.map((rowLabel) => ({
    label: rowLabel,
    cells: columnLabels.map((columnLabel) => {
      const group = groups.get(`${rowLabel}\u001f${columnLabel}`) ?? { count: 0, sum: 0 };
      return {
        columnLabel,
        count: group.count,
        value: group.sum,
        intensity: peakValue > 0 ? group.sum / peakValue : 0
      };
    })
  }));

  return {
    columnLabels,
    occupiedCells: Array.from(groups.values()).filter((group) => group.count > 0).length,
    peakValue,
    rowLabels,
    rows
  };
}

function distinctGridLabels(table: DatasetPreviewTable, columnId: string) {
  const counts = new Map<string, number>();
  table.rows.forEach((row) => {
    const label = gridCellText(row[columnId]);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  });
  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], undefined, { numeric: true }))
    .map(([label]) => label);
}

function contourGridDataColumns(i18n: I18nApi, columnLabels: string[]): DatasetPreviewTable["columns"] {
  return [
    { id: "row", label: i18n.t("contourAnalysis.gridRows"), type: "string" },
    ...columnLabels.map((label) => ({
      id: `grid_${slugId(label)}`,
      label,
      type: "double" as const
    }))
  ];
}

function contourGridDataRows(grid: ContourCategoricalGrid): DatasetPreviewTable["rows"] {
  return grid.rows.map((row) => ({
    row: row.label,
    ...Object.fromEntries(row.cells.map((cell) => [`grid_${slugId(cell.columnLabel)}`, String(Math.round(cell.value * 100) / 100)]))
  }));
}

function contourGridPreviewTable(i18n: I18nApi, grid: ContourCategoricalGrid): DatasetPreviewTable {
  const rows = contourGridDataRows(grid);
  return {
    columns: contourGridDataColumns(i18n, grid.columnLabels),
    rows,
    totalRows: rows.length
  };
}

function gridCellText(value: unknown) {
  return String(value ?? "").trim() || "(blank)";
}

function numericCellValue(value: unknown) {
  const numberValue = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function slugId(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "blank";
}
