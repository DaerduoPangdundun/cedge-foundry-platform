import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type { SqlStudioTable, SqlStudioValue } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { typeGlyph } from "../model/sqlStudioFormatters";
import {
  compareSqlStudioResultCells,
  copyTextToClipboard,
  filterSqlStudioTableRows,
  resultRowsCsv,
  sqlStudioDisplayValue
} from "../model/sqlStudioResultData";

type SqlStudioResultSort = { columnId: string; direction: "asc" | "desc" } | null;

function DataGridColumnType({ type }: { type: SqlStudioTable["columns"][number]["type"] }) {
  return (
    <span className="sql-studio-column-type-inline">
      <span className="sql-studio-column-type-glyph" aria-hidden="true">{typeGlyph(type)}</span>{" "}
      <span>{type}</span>
    </span>
  );
}

export function DataGrid({
  filterText,
  hideFilterInput = false,
  maxRows,
  table,
  onFilterTextChange
}: {
  filterText?: string;
  hideFilterInput?: boolean;
  maxRows: number;
  table: SqlStudioTable;
  onFilterTextChange?: (value: string) => void;
}) {
  const i18n = useI18n();
  const copyFallbackRef = useRef<HTMLTextAreaElement | null>(null);
  const [localFilterText, setLocalFilterText] = useState("");
  const [sort, setSort] = useState<SqlStudioResultSort>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "selected" | "failed">("idle");
  const [copyFallbackText, setCopyFallbackText] = useState("");
  const effectiveFilterText = filterText ?? localFilterText;
  const filteredRows = filterSqlStudioTableRows(table, effectiveFilterText);
  const sortedRows = sort
    ? [...filteredRows].sort((left, right) => compareSqlStudioResultCells(left[sort.columnId], right[sort.columnId], sort.direction))
    : filteredRows;
  const rows = sortedRows.slice(0, maxRows);
  const activeSortColumn = sort ? table.columns.find((column) => column.id === sort.columnId) : null;
  const copyVisibleButtonText = copyStatus === "copied"
    ? i18n.t("sqlStudio.result.visibleRowsCopied")
    : copyStatus === "selected"
      ? i18n.t("sqlStudio.result.visibleRowsSelectedForCopy")
      : copyStatus === "failed"
        ? i18n.t("sqlStudio.copyFailed")
        : i18n.t("sqlStudio.result.copyVisibleRows");
  const copyVisibleButtonIcon = copyStatus === "copied" ? "tick" : copyStatus === "failed" ? "error" : "clipboard";

  useEffect(() => {
    if (copyStatus === "idle" || copyStatus === "selected") return undefined;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  useEffect(() => {
    if (copyStatus !== "selected") return;
    copyFallbackRef.current?.focus();
    copyFallbackRef.current?.select();
  }, [copyStatus, copyFallbackText]);

  function toggleSort(columnId: string) {
    setSort((current) => {
      if (!current || current.columnId !== columnId) return { columnId, direction: "asc" };
      if (current.direction === "asc") return { columnId, direction: "desc" };
      return null;
    });
  }

  function clearTableControls() {
    if (onFilterTextChange) onFilterTextChange("");
    else setLocalFilterText("");
    setSort(null);
    setCopyStatus("idle");
    setCopyFallbackText("");
  }

  function handleFilterTextChange(value: string) {
    if (onFilterTextChange) onFilterTextChange(value);
    else setLocalFilterText(value);
  }

  async function copyVisibleRows() {
    const csv = resultRowsCsv(table, rows);
    try {
      await copyTextToClipboard(csv);
      setCopyFallbackText("");
      setCopyStatus("copied");
    } catch {
      setCopyFallbackText(csv);
      setCopyStatus(csv ? "selected" : "failed");
    }
  }

  return (
    <div className="sql-studio-data-grid">
      <div className="sql-studio-data-grid-toolbar">
        {hideFilterInput ? null : (
          <InputGroup
            leftIcon="filter"
            placeholder={i18n.t("sqlStudio.result.filterRows")}
            small
            value={effectiveFilterText}
            onChange={(event) => handleFilterTextChange(event.currentTarget.value)}
          />
        )}
        <span>
          <Icon icon="eye-open" size={13} />
          {i18n.t("sqlStudio.result.filteredRows", {
            shown: rows.length.toLocaleString(),
            total: table.rows.length.toLocaleString()
          })}
        </span>
        {activeSortColumn ? (
          <Tag minimal icon={sort?.direction === "desc" ? "caret-down" : "caret-up"}>
            {i18n.t("sqlStudio.result.sortedBy", { column: activeSortColumn.label })}
          </Tag>
        ) : null}
        {(effectiveFilterText || sort) ? (
          <Button icon="cross" minimal small onClick={clearTableControls}>{i18n.t("sqlStudio.result.clearTableControls")}</Button>
        ) : null}
        <Button
          disabled={!rows.length}
          icon={copyVisibleButtonIcon}
          minimal
          small
          onClick={() => void copyVisibleRows()}
        >
          {copyVisibleButtonText}
        </Button>
      </div>
      {copyStatus === "selected" ? (
        <textarea
          ref={copyFallbackRef}
          aria-label={i18n.t("sqlStudio.result.visibleRowsSelectionLabel")}
          className="sql-studio-data-grid-copy-fallback"
          readOnly
          value={copyFallbackText}
        />
      ) : null}
      <div className="sql-studio-data-grid-scroll">
        <table>
          <thead>
            <tr>
              <th aria-label={i18n.t("sqlStudio.rowNumber")} />
              {table.columns.map((column) => {
                const sorted = sort?.columnId === column.id ? sort.direction : undefined;
                return (
                  <th aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"} key={column.id}>
                    <button
                      aria-label={`${column.label}, ${column.type}`}
                      className="sql-studio-column-sort-button"
                      type="button"
                      onClick={() => toggleSort(column.id)}
                    >
                      <span>{column.label}</span>
                      <small><DataGridColumnType type={column.type} /></small>
                      <Icon className="sql-studio-column-menu" icon={sorted === "asc" ? "caret-up" : "caret-down"} size={11} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((row, rowIndex) => (
              <tr key={`${rowIndex}-${sort?.columnId ?? "natural"}-${filterText}`}>
                <td>{rowIndex + 1}</td>
                {table.columns.map((column) => (
                  <td key={column.id}>{formatCell(row[column.id])}</td>
                ))}
              </tr>
            )) : (
              <tr className="sql-studio-data-grid-empty-row">
                <td colSpan={table.columns.length + 1}>{i18n.t("sqlStudio.result.noFilteredRows")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatCell(value: SqlStudioValue | undefined) {
  if (value === null || value === undefined) return <em>null</em>;
  return sqlStudioDisplayValue(value);
}
