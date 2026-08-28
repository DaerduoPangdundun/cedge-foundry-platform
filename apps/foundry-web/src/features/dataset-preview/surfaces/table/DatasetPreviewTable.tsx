import { Icon } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  datasetColumnProfiles,
  type DatasetPreviewColumn,
  type DatasetPreviewTable
} from "../../domain/datasetPreviewModel";
import { copyTextFallback } from "../../shared/datasetPreviewPresentation";

type DatasetCellSelection = {
  anchorRowIndex: number;
  focusRowIndex: number;
  columnId: string;
  hoverRowIndex?: number;
};

export function DatasetTable({
  calculatedRowCount,
  columnQuery,
  onOpenColumnStats,
  table
}: {
  calculatedRowCount: number | null;
  columnQuery: string;
  onOpenColumnStats: (column: DatasetPreviewColumn) => void;
  table: DatasetPreviewTable;
}) {
  const i18n = useI18n();
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const [sort, setSort] = useState<{ columnId: string; direction: "asc" | "desc" } | null>(null);
  const [openColumnMenuId, setOpenColumnMenuId] = useState<string | null>(null);
  const [selection, setSelection] = useState<DatasetCellSelection | null>(null);
  const [calculatedSelectionRowCount, setCalculatedSelectionRowCount] = useState<number | null>(null);
  const [copiedSelection, setCopiedSelection] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const copiedSelectionTimerRef = useRef<number | null>(null);
  const columnProfiles = useMemo(() => new Map(datasetColumnProfiles(table).map((column) => [column.id, column])), [table]);
  const visibleColumns = useMemo(() => {
    const normalizedQuery = columnQuery.trim().toLowerCase();
    if (!normalizedQuery) return table.columns;
    return table.columns.filter((column) =>
      column.id.toLowerCase().includes(normalizedQuery) ||
      (column.label || column.id).toLowerCase().includes(normalizedQuery) ||
      column.type.toLowerCase().includes(normalizedQuery)
    );
  }, [columnQuery, table.columns]);
  const sortedRows = useMemo(() => {
    if (!sort) return table.rows;
    const column = table.columns.find((item) => item.id === sort.columnId);
    if (!column) return table.rows;
    const direction = sort.direction === "asc" ? 1 : -1;
    return [...table.rows].sort((left, right) => compareDatasetValues(left[column.id], right[column.id], column.type) * direction);
  }, [sort, table.columns, table.rows]);

  useEffect(() => {
    if (!openColumnMenuId) return;
    if (!visibleColumns.some((column) => column.id === openColumnMenuId)) setOpenColumnMenuId(null);
  }, [openColumnMenuId, visibleColumns]);

  useEffect(() => {
    if (!selection) return;
    if (!visibleColumns.some((column) => column.id === selection.columnId)) setSelection(null);
  }, [selection, visibleColumns]);

  useEffect(() => {
    clearCopiedSelectionTimer();
    setCalculatedSelectionRowCount(null);
    setCopiedSelection(false);
  }, [selection]);

  useEffect(() => () => {
    clearCopiedSelectionTimer();
  }, []);

  useEffect(() => {
    if (!openColumnMenuId) return undefined;
    function closeMenu(event: MouseEvent) {
      if (tableWrapRef.current?.contains(event.target as Node)) return;
      setOpenColumnMenuId(null);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenColumnMenuId(null);
    }
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openColumnMenuId]);

  function toggleSort(columnId: string) {
    setSort((current) => {
      if (current?.columnId !== columnId) return { columnId, direction: "asc" };
      return { columnId, direction: current.direction === "asc" ? "desc" : "asc" };
    });
  }

  function setColumnSort(columnId: string, direction: "asc" | "desc") {
    setSort({ columnId, direction });
    setOpenColumnMenuId(null);
  }

  function clearColumnSort() {
    setSort(null);
    setOpenColumnMenuId(null);
  }

  function openColumnStats(column: DatasetPreviewColumn) {
    onOpenColumnStats(column);
    setOpenColumnMenuId(null);
  }

  async function copyColumnName(column: DatasetPreviewColumn) {
    const value = column.label || column.id;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        copyTextFallback(value);
      }
    } catch {
      copyTextFallback(value);
    }
    setOpenColumnMenuId(null);
  }

  function selectCell(rowIndex: number, columnId: string) {
    setSelection({ anchorRowIndex: rowIndex, focusRowIndex: rowIndex, columnId, hoverRowIndex: rowIndex });
    setSelecting(true);
  }

  function extendSelection(rowIndex: number, columnId: string) {
    setSelection((current) => {
      if (!selecting || !current || current.columnId !== columnId) return current;
      return { ...current, focusRowIndex: rowIndex, hoverRowIndex: rowIndex };
    });
  }

  function endSelection() {
    setSelecting(false);
  }

  function calculateSelectedRowCount() {
    if (!selection) return;
    const range = selectionRange(selection);
    setCalculatedSelectionRowCount(range.endRowIndex - range.startRowIndex + 1);
  }

  function clearSelection() {
    clearCopiedSelectionTimer();
    setSelection(null);
    setCalculatedSelectionRowCount(null);
    setCopiedSelection(false);
  }

  function clearCopiedSelectionTimer() {
    if (copiedSelectionTimerRef.current === null) return;
    window.clearTimeout(copiedSelectionTimerRef.current);
    copiedSelectionTimerRef.current = null;
  }

  async function copySelectedValues() {
    if (!selection) return;
    const range = selectionRange(selection);
    const value = sortedRows
      .slice(range.startRowIndex, range.endRowIndex + 1)
      .map((row) => row[selection.columnId] ?? "")
      .join("\n");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        copyTextFallback(value);
      }
    } catch {
      copyTextFallback(value);
    }
    setCopiedSelection(true);
    clearCopiedSelectionTimer();
    copiedSelectionTimerRef.current = window.setTimeout(() => {
      setCopiedSelection(false);
      copiedSelectionTimerRef.current = null;
    }, 1600);
  }

  const selectedRange = selection ? selectionRange(selection) : null;
  const selectedCellCount = selectedRange ? selectedRange.endRowIndex - selectedRange.startRowIndex + 1 : 0;
  const activeCalculatedRowCount = calculatedSelectionRowCount ?? calculatedRowCount;
  const showSelectionStatus = Boolean(selection || activeCalculatedRowCount !== null);

  return (
    <div className="dataset-preview-table-wrap" onPointerUp={endSelection} ref={tableWrapRef}>
      <table className="dataset-preview-table">
        <thead>
          <tr>
            <th aria-label={i18n.t("datasetPreview.rowHeader")} />
            {visibleColumns.map((column) => {
              const isSorted = sort?.columnId === column.id;
              const columnProfile = columnProfiles.get(column.id);
              const columnMenuOpen = openColumnMenuId === column.id;
              return (
                <th aria-sort={isSorted ? (sort.direction === "asc" ? "ascending" : "descending") : "none"} key={column.id}>
                  <div className="dataset-preview-column-header-wrap">
                    <button
                      aria-label={`${column.label}, ${column.type}`}
                      className={isSorted ? "dataset-preview-column-header is-sorted" : "dataset-preview-column-header"}
                      onClick={() => toggleSort(column.id)}
                      type="button"
                    >
                      <span className="dataset-preview-column-title">
                        <strong>{column.label}</strong>
                        <Icon icon={isSorted ? (sort.direction === "asc" ? "sort-asc" : "sort-desc") : "filter-list"} size={12} />
                      </span>
                      <small className="dataset-preview-column-type">
                        <span aria-hidden="true" className="dataset-preview-column-type-icon">
                          <Icon icon={datasetColumnTypeIcon(column.type)} size={11} />
                        </span>
                        <span>{column.type}</span>
                      </small>
                    </button>
                    <button
                      aria-expanded={columnMenuOpen}
                      aria-label={i18n.t("datasetPreview.columnMenu", { label: column.label })}
                      className="dataset-preview-column-menu-trigger"
                      onClick={() => setOpenColumnMenuId((current) => current === column.id ? null : column.id)}
                      type="button"
                    >
                      <Icon icon="caret-down" size={12} />
                    </button>
                    {columnMenuOpen ? (
                      <div className="dataset-preview-column-menu" role="menu">
                        <div className="dataset-preview-column-menu__summary">
                          <strong>{column.label}</strong>
                          <span>{column.type}</span>
                          <small>{i18n.t("contourAnalysis.profileMeta", {
                            distinct: i18n.number(columnProfile?.distinctValues ?? 0),
                            filled: i18n.number(columnProfile?.filledRows ?? 0)
                          })}</small>
                        </div>
                        <button onClick={() => setColumnSort(column.id, "asc")} role="menuitem" type="button">
                          <Icon icon="sort-asc" size={13} />
                          <span>{i18n.t("pipeline.preview.column.sortAsc" as never)}</span>
                        </button>
                        <button onClick={() => setColumnSort(column.id, "desc")} role="menuitem" type="button">
                          <Icon icon="sort-desc" size={13} />
                          <span>{i18n.t("pipeline.preview.column.sortDesc" as never)}</span>
                        </button>
                        {isSorted ? (
                          <button onClick={clearColumnSort} role="menuitem" type="button">
                            <Icon icon="filter-remove" size={13} />
                            <span>{i18n.t("pipeline.preview.column.clearSort" as never)}</span>
                          </button>
                        ) : null}
                        <button onClick={() => openColumnStats(column)} role="menuitem" type="button">
                          <Icon icon="timeline-events" size={13} />
                          <span>{i18n.t("pipeline.preview.column.viewStats" as never)}</span>
                        </button>
                        <button onClick={() => void copyColumnName(column)} role="menuitem" type="button">
                          <Icon icon="duplicate" size={13} />
                          <span>{i18n.t("pipeline.preview.column.copyColumnName" as never)}</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row, index) => (
            <tr key={index}>
              <td>{index + 1}</td>
              {visibleColumns.map((column) => {
                const selected = Boolean(
                  selectedRange
                  && selection?.columnId === column.id
                  && index >= selectedRange.startRowIndex
                  && index <= selectedRange.endRowIndex
                );
                const hovered = selected && selection?.hoverRowIndex === index;
                return (
                  <td
                    className={[
                      selected ? "is-selected" : "",
                      hovered ? "is-selection-focus" : ""
                    ].filter(Boolean).join(" ") || undefined}
                    data-column-id={column.id}
                    data-row-index={index}
                    key={column.id}
                    onPointerDown={() => selectCell(index, column.id)}
                    onPointerEnter={() => extendSelection(index, column.id)}
                    onPointerUp={endSelection}
                  >
                    {row[column.id]}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!visibleColumns.length ? (
        <div className="dataset-preview-table-empty">
          <Icon icon="search" />
          <strong>{i18n.t("datasetPreview.noColumnsMatch")}</strong>
          <span>{i18n.t("datasetPreview.noColumnsMatchDescription")}</span>
        </div>
      ) : null}
      {showSelectionStatus ? (
        <div className="dataset-preview-selection-status" role="status">
          {selection ? <span className="dataset-preview-selection-count">{i18n.t("datasetPreview.selectedCells" as never, { cells: i18n.number(selectedCellCount) } as never)}</span> : null}
          <button disabled={!selection} onClick={() => void copySelectedValues()} type="button">{i18n.t("datasetPreview.copySelection" as never)}</button>
          <button disabled={!selection} onClick={calculateSelectedRowCount} type="button">{i18n.t("datasetPreview.calculateRowCount")}</button>
          {activeCalculatedRowCount !== null ? (
            <strong>{i18n.number(activeCalculatedRowCount)}</strong>
          ) : null}
          {copiedSelection ? <span className="dataset-preview-selection-copied">{i18n.t("datasetPreview.selectionCopied")}</span> : null}
          <button disabled={!selection && activeCalculatedRowCount === null} onClick={clearSelection} type="button">{i18n.t("datasetPreview.clearSelection" as never)}</button>
        </div>
      ) : null}
    </div>
  );
}

function selectionRange(selection: DatasetCellSelection): { startRowIndex: number; endRowIndex: number } {
  return {
    startRowIndex: Math.min(selection.anchorRowIndex, selection.focusRowIndex),
    endRowIndex: Math.max(selection.anchorRowIndex, selection.focusRowIndex)
  };
}

function compareDatasetValues(left: string, right: string, type: DatasetPreviewTable["columns"][number]["type"]): number {
  if (type === "integer" || type === "double") {
    const leftNumber = Number(left);
    const rightNumber = Number(right);
    if (!Number.isNaN(leftNumber) && !Number.isNaN(rightNumber)) return leftNumber - rightNumber;
  }
  if (type === "date" || type === "timestamp") {
    const leftTime = Date.parse(left);
    const rightTime = Date.parse(right);
    if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime)) return leftTime - rightTime;
  }
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

function datasetColumnTypeIcon(type: DatasetPreviewTable["columns"][number]["type"]) {
  if (type === "integer" || type === "double") return "numerical";
  if (type === "date" || type === "timestamp") return "calendar";
  return "new-text-box";
}
