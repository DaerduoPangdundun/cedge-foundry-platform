import { Button, Icon, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { ContourObjectCell, useContourObjectBinding } from "./ContourObjectNavigation";
import {
  datasetPreviewTableToCsv,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";
import { contourCellText, contourTableColumnTypeLabel, contourVisibleTableColumns } from "../AnalysisViewModel";
import { ContourAddToDashboardButton, ContourBoardFullscreenButton, ContourBoardMenuButton } from "./ContourWorkspaceShell";

const ContourSaveObjectSet = lazy(() =>
  import("./ContourSaveObjectSet").then(module => ({ default: module.ContourSaveObjectSet }))
);
const ContourBatchRecovery = lazy(() =>
  import("./ContourBatchRecovery").then(module => ({ default: module.ContourBatchRecovery }))
);

export type ContourTableBoardPhase = "shell" | "loading" | "ready";
export function ContourTableBoard({
  addToDashboardLabel,
  boardMenuLabel,
  phase,
  previewLabel,
  showDataLabel,
  table,
  title,
  onShowData
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  phase: ContourTableBoardPhase;
  previewLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  onShowData: () => void;
}) {
  const i18n = useI18n();
  const visibleColumns = table.columns.slice(0, 11);
  const visibleRows = table.rows.slice(0, 18);
  const visibleColumnSignature = visibleColumns.map((column) => column.id).join("|");
  const isShell = phase === "shell";
  const isLoading = phase === "loading";
  const [selectedCell, setSelectedCell] = useState<{ columnId: string; rowIndex: number } | null>(null);

  useEffect(() => {
    setSelectedCell(isShell || isLoading || !visibleColumns.length ? null : { columnId: visibleColumns[0].id, rowIndex: 0 });
  }, [isLoading, isShell, visibleColumnSignature]);

  return (
    <section className={`contour-table-board contour-table-board--${phase}`} aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="panel-table" size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button aria-label={boardMenuLabel} icon="caret-down" minimal small />
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      {isShell ? (
        <div className="contour-table-board-shell" aria-hidden="true">
          <span />
        </div>
      ) : (
        <>
          {isLoading ? null : <div className="contour-table-board-summary">{previewLabel}</div>}
          <div className="contour-table-board-grid" role="region" aria-label={previewLabel}>
            <table aria-hidden={isLoading}>
              <thead>
                <tr>
                  <th className="contour-table-board-row-number" aria-label="#" />
                  {visibleColumns.map((column) => (
                    <th key={column.id}>
                      <span>
                        <Icon icon="drag-handle-vertical" size={11} />
                        <strong>{column.label}</strong>
                      </span>
                      <small>{contourTableColumnTypeLabel(column.type)}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    <td className="contour-table-board-row-number">{rowIndex + 1}</td>
                    {visibleColumns.map((column) => (
                      <td
                        aria-selected={isLoading ? undefined : selectedCell?.rowIndex === rowIndex && selectedCell.columnId === column.id}
                        className={!isLoading && selectedCell?.rowIndex === rowIndex && selectedCell.columnId === column.id ? "active" : ""}
                        key={column.id}
                        onClick={isLoading ? undefined : () => setSelectedCell({ columnId: column.id, rowIndex })}
                        onKeyDown={isLoading ? undefined : (event) => {
                          if (event.key !== "Enter" && event.key !== " ") return;
                          event.preventDefault();
                          setSelectedCell({ columnId: column.id, rowIndex });
                        }}
                        tabIndex={isLoading ? undefined : 0}
                        title={isLoading ? undefined : contourCellText(row[column.id])}
                      >
                        {isLoading ? <span className="contour-table-board-skeleton-cell" /> : <ContourObjectCell columnId={column.id} value={contourCellText(row[column.id])} />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {isLoading ? (
              <div className="contour-table-board-computing" role="status">
                <span>{i18n.t("contourAnalysis.tableComputationWaiting")}</span>
                <div className="contour-table-board-progress" aria-hidden="true"><i /></div>
                <small>{i18n.t("contourAnalysis.jobsQueued", { count: 1 })}</small>
              </div>
            ) : null}
          </div>
        </>
      )}
      <button className="contour-table-board-show-data" onClick={onShowData} type="button">
        <Icon icon="panel-table" size={13} />
        <span>{showDataLabel}</span>
      </button>
    </section>
  );
}

export function ContourTableDataDrawer({
  actionLabel,
  loading,
  previewingRowsLabel,
  sizeLabel,
  table,
  title,
  titleIcon = "panel-table",
  onClose
}: {
  actionLabel?: string;
  loading: boolean;
  previewingRowsLabel: string;
  sizeLabel?: string;
  table: DatasetPreviewTable;
  title: string;
  titleIcon?: "panel-table" | "multi-select" | "search" | "flows" | "join-table" | "merge-columns" | "duplicate" | "split-columns" | "remove-column" | "edit" | "shield" | "add-row-bottom";
  onClose: () => void;
}) {
  const i18n = useI18n();
  const binding = useContourObjectBinding();
  const [selectedDataCell, setSelectedDataCell] = useState<{ columnId: string; rowIndex: number } | null>(null);
  const [columnQuery, setColumnQuery] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const visibleColumns = useMemo(() => contourVisibleTableColumns(table, columnQuery), [columnQuery, table]);
  const visibleColumnSignature = visibleColumns.map((column) => column.id).join("|");
  const pageSize = 16;
  const pageCount = Math.max(1, Math.ceil(table.rows.length / pageSize));
  const currentPage = Math.min(pageIndex, pageCount - 1);
  const rowOffset = currentPage * pageSize;
  const visibleRows = table.rows.slice(rowOffset, rowOffset + pageSize);
  useEffect(() => { setPageIndex(0); }, [table.rows]);
  const skeletonRows = Array.from({ length: 13 }, (_, index) => index);
  const displayedRows = !loading && !visibleColumns.length ? [] : (loading ? skeletonRows : visibleRows);
  const fillerColumns = Array.from(
    { length: visibleColumns.length <= 6 ? Math.max(0, 10 - visibleColumns.length) : 0 },
    (_, index) => index
  );

  useEffect(() => {
    setSelectedDataCell(loading || !visibleColumns.length ? null : { columnId: visibleColumns[0].id, rowIndex: 0 });
    if (!loading) gridRef.current?.scrollTo({ left: 0 });
  }, [loading, visibleColumnSignature, currentPage]);

  function exportCsv() {
    const csv = datasetPreviewTableToCsv(table);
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
    <section className={`contour-analysis-data-drawer ${loading ? "is-loading" : "is-ready"}`} aria-label={`${i18n.t("contourAnalysis.dataFor")} ${title}`}>
      <header className="contour-analysis-data-drawer-header">
        <button
          aria-expanded="true"
          className="active contour-analysis-data-target"
          onClick={onClose}
          type="button"
        >
          <Icon icon="caret-down" size={12} />
          <span>{i18n.t("contourAnalysis.dataFor")}</span>
          <Tag minimal icon={titleIcon}>{title}</Tag>
        </button>
        <span className="contour-analysis-data-size">
          {loading ? i18n.t("contourAnalysis.loadingTable") : actionLabel ?? sizeLabel}
        </span>
        <span />
        {loading ? null : (
          <>
            <Button icon="export" minimal onClick={exportCsv} small>{i18n.t("contourAnalysis.export")}</Button>
            {binding ? (
              <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
                <ContourSaveObjectSet table={table} title={title} />
                <ContourBatchRecovery />
              </Suspense>
            ) : null}
            <Button aria-label={i18n.t("contourAnalysis.export")} icon="caret-down" minimal small />
            <label className="contour-analysis-data-column-search">
              <Icon icon="search" size={13} />
              <input
                aria-label={i18n.t("contourAnalysis.selectColumns")}
                onChange={(event) => setColumnQuery(event.currentTarget.value)}
                placeholder={i18n.t("contourAnalysis.selectColumns")}
                value={columnQuery}
              />
            </label>
          </>
        )}
        <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
      </header>
      <div className={`contour-analysis-data-drawer-grid${loading ? " is-loading" : ""}`} ref={gridRef}>
        <table aria-hidden={loading}>
          <thead>
            <tr>
              <th className="contour-table-board-row-number" aria-label="#" />
              {visibleColumns.map((column) => (
                <th key={column.id}>
                  <strong>{column.label || column.id}</strong>
                  <small>{contourTableColumnTypeLabel(column.type)}</small>
                </th>
              ))}
              {fillerColumns.map((columnIndex) => (
                <th aria-hidden="true" className="contour-analysis-data-empty-cell" key={`filler-header-${columnIndex}`} />
              ))}
            </tr>
          </thead>
          <tbody>
            {!loading && !visibleColumns.length ? (
              <tr>
                <td className="contour-analysis-data-no-columns" colSpan={Math.max(fillerColumns.length + 1, 2)}>
                  {i18n.t("contourAnalysis.noMatchingColumns")}
                </td>
              </tr>
            ) : null}
            {displayedRows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <td className="contour-table-board-row-number">{rowOffset + rowIndex + 1}</td>
                {visibleColumns.map((column, columnIndex) => {
                  const cellText = loading ? "" : contourCellText((row as DatasetPreviewTable["rows"][number])[column.id]);
                  const isSelected = selectedDataCell?.rowIndex === rowIndex && selectedDataCell.columnId === column.id;
                  return (
                    <td
                      aria-selected={loading ? undefined : isSelected}
                      className={isSelected ? "is-selected" : undefined}
                      key={column.id}
                      onClick={loading ? undefined : () => setSelectedDataCell({ columnId: column.id, rowIndex })}
                      onKeyDown={loading ? undefined : (event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        setSelectedDataCell({ columnId: column.id, rowIndex });
                      }}
                      tabIndex={loading ? undefined : 0}
                      title={loading ? undefined : cellText}
                    >
                      {loading ? (
                        <span
                          className="contour-table-board-skeleton-cell"
                          style={{ width: `${52 + ((rowIndex + columnIndex) % 5) * 8}%` }}
                        />
                      ) : (
                        <ContourObjectCell columnId={column.id} value={cellText} />
                      )}
                    </td>
                  );
                })}
                {fillerColumns.map((columnIndex) => (
                  <td aria-hidden="true" className="contour-analysis-data-empty-cell" key={`filler-${rowIndex}-${columnIndex}`} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading ? null : <div className="contour-analysis-data-pagination">
        <Button aria-label={i18n.t("contourAnalysis.previousPage")} icon="chevron-left" minimal small
          disabled={currentPage === 0} onClick={() => setPageIndex(currentPage - 1)} />
        <span role="status" aria-live="polite" title={previewingRowsLabel}>
          {i18n.number(table.rows.length ? rowOffset + 1 : 0)}–{i18n.number(Math.min(rowOffset + pageSize, table.rows.length))} / {i18n.number(table.rows.length)}
        </span>
        <Button aria-label={i18n.t("contourAnalysis.nextPage")} icon="chevron-right" minimal small
          disabled={currentPage >= pageCount - 1} onClick={() => setPageIndex(currentPage + 1)} />
      </div>}
    </section>
  );
}

function downloadName(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "contour-data";
}
