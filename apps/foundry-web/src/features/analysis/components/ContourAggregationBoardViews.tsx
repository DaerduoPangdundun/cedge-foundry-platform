import { Button, Icon } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { contourPivotTable } from "../AnalysisViewModel";
import {
  ContourAddToDashboardButton,
  ContourBoardFullscreenButton,
  ContourBoardMenuButton
} from "./ContourWorkspaceShell";
import { contourColumnTypeLabel } from "./ContourPrimaryBoardFields";
import { contourDownloadCsv } from "./ContourPrimaryBoardDownload";

export function ContourGroupByBoard({
  addToDashboardLabel,
  boardMenuLabel,
  computeLabel,
  showDataLabel,
  table
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  computeLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
}) {
  const i18n = useI18n();
  const [dataOpen, setDataOpen] = useState(false);
  const [dataMode, setDataMode] = useState<"grouped" | "source">("grouped");
  const [computedTable, setComputedTable] = useState<DatasetPreviewTable | null>(null);
  const draftGroupedTable = contourPivotTable(table);
  const groupedTable = computedTable ?? draftGroupedTable;
  const groupColumns = draftGroupedTable.columns.slice(0, Math.max(0, draftGroupedTable.columns.length - 1));
  const aggregateColumn = draftGroupedTable.columns[draftGroupedTable.columns.length - 1];
  const visibleRows = computedTable?.rows.slice(0, 10) ?? [];
  const boardTitle = i18n.t("contourAnalysis.untitledGroupByBoard");
  const computed = Boolean(computedTable);

  function computeGroupBy() {
    setComputedTable(draftGroupedTable);
    setDataMode("grouped");
  }

  function exportGroupByBoardData() {
    if (!computedTable) return;
    contourDownloadCsv(boardTitle, computedTable);
  }

  return (
    <section className="contour-pivot-board contour-group-board" aria-label={boardTitle}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="group-objects" size={15} />
        <strong>{boardTitle}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!computedTable} icon="export" minimal onClick={exportGroupByBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-pivot-body contour-group-body">
        <div className={`contour-pivot-result contour-group-result${computed ? "" : " is-pending-compute"}`}>
          <div className="contour-pivot-result-toolbar">
            <span>
              {computed
                ? i18n.t("contourAnalysis.displayingRows", { count: i18n.number(groupedTable.rows.length) })
                : i18n.t("contourAnalysis.groupByDraftNotice")}
            </span>
            <span />
            <button type="button">{i18n.t("contourAnalysis.reorderColumns")}</button>
            <button type="button">{i18n.t("contourAnalysis.formatCells")}</button>
          </div>
          {computed ? (
            <table>
              <thead>
                <tr>
                  {groupedTable.columns.map((column) => (
                    <th key={column.id}>{column.label || column.id}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {groupedTable.columns.map((column) => (
                      <td key={column.id}>{String(row[column.id] ?? "")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="contour-group-pending-result" role="status">
              <Icon icon="function" size={18} />
              <strong>{i18n.t("contourAnalysis.groupByPendingTitle")}</strong>
              <span>{i18n.t("contourAnalysis.groupByPendingDescription")}</span>
            </div>
          )}
        </div>
        <aside className="contour-pivot-config contour-group-config" aria-label={i18n.t("contourAnalysis.groupByConfiguration")}>
          <strong>{i18n.t("contourAnalysis.groupBy")}</strong>
          <button type="button">{i18n.t("contourAnalysis.pressEnterToAdd")}</button>
          {groupColumns.map((column) => (
            <span className="contour-pivot-chip" key={column.id}>
              <Icon icon="drag-handle-vertical" size={10} />
              {column.label || column.id}
              <Icon icon="cross" size={10} />
            </span>
          ))}
          <strong>{i18n.t("contourAnalysis.aggregates")}</strong>
          <button type="button">{i18n.t("contourAnalysis.pressEnterToAdd")}</button>
          {aggregateColumn ? (
            <span className="contour-pivot-chip">
              <Icon icon="function" size={10} />
              {aggregateColumn.id.replace("count_distinct_of_", "")}
              <small>{i18n.t("contourAnalysis.uniqueCount")}</small>
            </span>
          ) : null}
          <dl className="contour-group-summary">
            <div>
              <dt>{i18n.t("contourAnalysis.sourceRows")}</dt>
              <dd>{i18n.number(table.totalRows || table.rows.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.groupedRows")}</dt>
              <dd>{computed ? i18n.number(groupedTable.rows.length) : "-"}</dd>
            </div>
          </dl>
          {computed ? <span className="contour-group-computed-notice">{i18n.t("contourAnalysis.groupByComputedNotice")}</span> : null}
          <Button className="contour-pivot-compute" intent="primary" onClick={computeGroupBy}>{computeLabel}</Button>
        </aside>
      </div>
      <div className={`contour-pivot-transform-summary${computed ? "" : " is-pending-compute"}`}>
        <Icon icon="exchange" size={14} />
        <strong>{i18n.t("contourAnalysis.switchToGroupedData")}:</strong>
        <span>{i18n.t("contourAnalysis.groupedBy")}</span>
        {groupColumns.map((column, index) => (
          <span className="contour-pivot-inline-chip" key={column.id}>
            {index > 0 ? `${i18n.t("contourAnalysis.groupAnd")} ` : ""}
            {column.label || column.id}
          </span>
        ))}
        {aggregateColumn ? (
          <>
            <span>{i18n.t("contourAnalysis.aggregatedBy")}</span>
            <span className="contour-pivot-inline-chip">{i18n.t("contourAnalysis.uniqueCount")}</span>
            <span>{i18n.t("contourAnalysis.of")}</span>
            <span className="contour-pivot-inline-chip">{aggregateColumn.id.replace("count_distinct_of_", "")}</span>
          </>
        ) : null}
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </div>
      <footer className="contour-pivot-footer">
        <button className={dataOpen ? "active" : ""} onClick={() => setDataOpen((open) => !open)} type="button">
          <Icon icon="panel-table" size={13} />
          {showDataLabel}
        </button>
      </footer>
      {dataOpen && computedTable ? (
        <ContourGroupByDataPanel
          groupedTable={computedTable}
          mode={dataMode}
          sourceTable={table}
          title={boardTitle}
          onModeChange={setDataMode}
        />
      ) : dataOpen ? (
        <section className="contour-pivot-data-panel contour-group-data-panel contour-group-data-panel--pending" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: boardTitle })}>
          <Icon icon="function" size={16} />
          <span>{i18n.t("contourAnalysis.groupByDataPending")}</span>
        </section>
      ) : null}
    </section>
  );
}

function ContourGroupByDataPanel({
  groupedTable,
  mode,
  sourceTable,
  title,
  onModeChange
}: {
  groupedTable: DatasetPreviewTable;
  mode: "grouped" | "source";
  sourceTable: DatasetPreviewTable;
  title: string;
  onModeChange: (mode: "grouped" | "source") => void;
}) {
  const i18n = useI18n();
  const table = mode === "grouped" ? groupedTable : sourceTable;
  const columns = table.columns.slice(0, mode === "grouped" ? 8 : 10);
  const rows = table.rows.slice(0, 16);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = useState(() => columns.map((column) => column.id));
  const availableColumnIds = new Set(columns.map((column) => column.id));
  const activeSelectedColumnIds = selectedColumnIds.filter((columnId) => availableColumnIds.has(columnId));
  const selectedColumnIdSet = new Set(activeSelectedColumnIds.length ? activeSelectedColumnIds : columns.map((column) => column.id));
  const visibleColumns = columns.filter((column) => selectedColumnIdSet.has(column.id));

  useEffect(() => {
    setColumnMenuOpen(false);
    setSelectedColumnIds(columns.map((column) => column.id));
  }, [mode]);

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

  function exportGroupByData() {
    contourDownloadCsv(title, {
      columns: visibleColumns,
      rows,
      totalRows: rows.length
    });
  }

  return (
    <section className="contour-pivot-data-panel contour-group-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <div className="contour-pivot-data-tabs">
          <button className={mode === "grouped" ? "active" : ""} onClick={() => onModeChange("grouped")} type="button">{i18n.t("contourAnalysis.groupedResult")}</button>
          <button className={mode === "source" ? "active" : ""} onClick={() => onModeChange("source")} type="button">{i18n.t("contourAnalysis.sourceRows")}</button>
        </div>
        <Button icon="export" minimal onClick={exportGroupByData} small>{i18n.t("contourAnalysis.export")}</Button>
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

export function ContourPivotTableBoard({
  addToDashboardLabel,
  boardMenuLabel,
  computeLabel,
  showDataLabel,
  table
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  computeLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
}) {
  const i18n = useI18n();
  const [dataOpen, setDataOpen] = useState(false);
  const [dataMode, setDataMode] = useState<"pivot" | "source">("pivot");
  const [computedTable, setComputedTable] = useState<DatasetPreviewTable | null>(null);
  const draftPivotTable = contourPivotTable(table);
  const pivotTable = computedTable ?? draftPivotTable;
  const rowColumns = draftPivotTable.columns.slice(0, Math.max(0, draftPivotTable.columns.length - 1));
  const aggregateColumn = draftPivotTable.columns[draftPivotTable.columns.length - 1];
  const visibleRows = computedTable?.rows.slice(0, 8) ?? [];
  const boardTitle = i18n.t("contourAnalysis.untitledPivotTableBoard");
  const computed = Boolean(computedTable);

  function computePivotTable() {
    setComputedTable(draftPivotTable);
    setDataMode("pivot");
  }

  function exportPivotBoardData() {
    if (!computedTable) return;
    contourDownloadCsv(boardTitle, computedTable);
  }

  return (
    <section className="contour-pivot-board" aria-label={boardTitle}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="pivot-table" size={15} />
        <strong>{boardTitle}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button disabled={!computedTable} icon="export" minimal onClick={exportPivotBoardData} small>{i18n.t("contourAnalysis.exportCsv")}</Button>
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-pivot-body">
        <div className={`contour-pivot-result${computed ? "" : " is-pending-compute"}`}>
          <div className="contour-pivot-result-toolbar">
            <span>
              {computed
                ? i18n.t("contourAnalysis.displayingRows", { count: i18n.number(pivotTable.rows.length) })
                : i18n.t("contourAnalysis.pivotDraftNotice")}
            </span>
            <span />
            <button type="button">{i18n.t("contourAnalysis.reorderColumns")}</button>
            <button type="button">{i18n.t("contourAnalysis.formatCells")}</button>
          </div>
          {computed ? (
            <table>
              <thead>
                <tr>
                  {pivotTable.columns.map((column) => (
                    <th key={column.id}>{column.label || column.id}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {pivotTable.columns.map((column) => (
                      <td key={column.id}>{String(row[column.id] ?? "")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="contour-group-pending-result" role="status">
              <Icon icon="pivot-table" size={18} />
              <strong>{i18n.t("contourAnalysis.pivotPendingTitle")}</strong>
              <span>{i18n.t("contourAnalysis.pivotPendingDescription")}</span>
            </div>
          )}
        </div>
        <aside className="contour-pivot-config" aria-label={i18n.t("contourAnalysis.pivotTableConfiguration")}>
          <label>
            <input type="checkbox" />
            <span>{i18n.t("contourAnalysis.displayRowSubtotals")}</span>
          </label>
          <strong>{i18n.t("contourAnalysis.rows")}</strong>
          <button type="button">{i18n.t("contourAnalysis.pressEnterToAdd")}</button>
          {rowColumns.map((column) => (
            <span className="contour-pivot-chip" key={column.id}>
              <Icon icon="drag-handle-vertical" size={10} />
              {column.label || column.id}
              <Icon icon="cross" size={10} />
            </span>
          ))}
          <strong>{i18n.t("contourAnalysis.columns")}</strong>
          <button type="button">{i18n.t("contourAnalysis.pressEnterToAdd")}</button>
          <strong>{i18n.t("contourAnalysis.aggregates")}</strong>
          <button type="button">{i18n.t("contourAnalysis.pressEnterToAdd")}</button>
          {aggregateColumn ? (
            <span className="contour-pivot-chip">
              <Icon icon="drag-handle-vertical" size={10} />
              {aggregateColumn.id.replace("count_distinct_of_", "")}
              <small>{i18n.t("contourAnalysis.uniqueCount")}</small>
              <Icon icon="cross" size={10} />
            </span>
          ) : null}
          <span className="contour-pivot-display">{i18n.t("contourAnalysis.displayResultsAs")} <strong>{i18n.t("contourAnalysis.values")}</strong></span>
          {computed ? <span className="contour-group-computed-notice">{i18n.t("contourAnalysis.pivotComputedNotice")}</span> : null}
          <Button className="contour-pivot-compute" intent="primary" onClick={computePivotTable}>{computeLabel}</Button>
        </aside>
      </div>
      <div className={`contour-pivot-transform-summary${computed ? "" : " is-pending-compute"}`}>
        <Icon icon="exchange" size={14} />
        <strong>{i18n.t("contourAnalysis.switchToPivotedData")}:</strong>
        <span>{i18n.t("contourAnalysis.groupedBy")}</span>
        {rowColumns.map((column, index) => (
          <span className="contour-pivot-inline-chip" key={column.id}>
            {index > 0 ? `${i18n.t("contourAnalysis.groupAnd")} ` : ""}
            {column.label || column.id}
          </span>
        ))}
        {aggregateColumn ? (
          <>
            <span>{i18n.t("contourAnalysis.aggregatedBy")}</span>
            <span className="contour-pivot-inline-chip">{i18n.t("contourAnalysis.uniqueCount")}</span>
            <span>{i18n.t("contourAnalysis.of")}</span>
            <span className="contour-pivot-inline-chip">{aggregateColumn.id.replace("count_distinct_of_", "")}</span>
          </>
        ) : null}
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </div>
      <footer className="contour-pivot-footer">
        <button className={dataOpen ? "active" : ""} onClick={() => setDataOpen((open) => !open)} type="button">
          <Icon icon="panel-table" size={13} />
          {showDataLabel}
        </button>
      </footer>
      {dataOpen && computedTable ? (
        <ContourPivotDataPanel
          mode={dataMode}
          pivotTable={computedTable}
          sourceTable={table}
          title={boardTitle}
          onModeChange={setDataMode}
        />
      ) : dataOpen ? (
        <section className="contour-pivot-data-panel contour-group-data-panel--pending" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: boardTitle })}>
          <Icon icon="pivot-table" size={16} />
          <span>{i18n.t("contourAnalysis.pivotDataPending")}</span>
        </section>
      ) : null}
    </section>
  );
}

function ContourPivotDataPanel({
  mode,
  pivotTable,
  sourceTable,
  title,
  onModeChange
}: {
  mode: "pivot" | "source";
  pivotTable: DatasetPreviewTable;
  sourceTable: DatasetPreviewTable;
  title: string;
  onModeChange: (mode: "pivot" | "source") => void;
}) {
  const i18n = useI18n();
  const table = mode === "pivot" ? pivotTable : sourceTable;
  const columns = table.columns.slice(0, mode === "pivot" ? 8 : 10);
  const rows = table.rows.slice(0, 16);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [selectedColumnIds, setSelectedColumnIds] = useState(() => columns.map((column) => column.id));
  const availableColumnIds = new Set(columns.map((column) => column.id));
  const activeSelectedColumnIds = selectedColumnIds.filter((columnId) => availableColumnIds.has(columnId));
  const selectedColumnIdSet = new Set(activeSelectedColumnIds.length ? activeSelectedColumnIds : columns.map((column) => column.id));
  const visibleColumns = columns.filter((column) => selectedColumnIdSet.has(column.id));

  useEffect(() => {
    setColumnMenuOpen(false);
    setSelectedColumnIds(columns.map((column) => column.id));
  }, [mode]);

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

  function exportPivotData() {
    contourDownloadCsv(title, {
      columns: visibleColumns,
      rows,
      totalRows: rows.length
    });
  }

  return (
    <section className="contour-pivot-data-panel" aria-label={i18n.t("contourAnalysis.dataForNamed", { name: title })}>
      <header>
        <strong>
          <Icon icon="panel-table" size={13} />
          {i18n.t("contourAnalysis.dataForNamed", { name: title })}
        </strong>
        <div className="contour-pivot-data-tabs">
          <button className={mode === "pivot" ? "active" : ""} onClick={() => onModeChange("pivot")} type="button">{i18n.t("contourAnalysis.pivotResult")}</button>
          <button className={mode === "source" ? "active" : ""} onClick={() => onModeChange("source")} type="button">{i18n.t("contourAnalysis.sourceRows")}</button>
        </div>
        <Button icon="export" minimal onClick={exportPivotData} small>{i18n.t("contourAnalysis.export")}</Button>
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
                <td>{mode === "source" ? rowIndex + 31 : rowIndex + 1}</td>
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
