import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import {
  contourSortRowsChanged,
  contourSortRowsTable,
  type ContourSortRowsState
} from "../models/ContourSortRowsModel";
export {
  compareContourSortValues,
  contourDefaultSortRowsState,
  contourSortRowsChanged,
  contourSortRowsTable,
  type ContourSortDirection,
  type ContourSortRowsState
} from "../models/ContourSortRowsModel";

export function ContourSortRowsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourSortRowsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourSortRowsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const selectedColumn = table.columns.find((column) => column.id === state.columnId) ?? table.columns[0];
  const previewState = {
    ...state,
    columnId: selectedColumn?.id ?? state.columnId,
    saved: true
  };
  const previewTable = contourSortRowsTable(table, previewState);
  const previewRows = previewTable.rows.slice(0, 7);

  return (
    <section className="contour-combine-board contour-sort-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="sort-alphabetical" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-sort-body">
        <aside className="contour-combine-config contour-sort-config">
          <div className="contour-sort-column-list" role="group" aria-label={i18n.t("contourAnalysis.sortColumn")}>
            <span>{i18n.t("contourAnalysis.sortColumn")}</span>
            {table.columns.map((column) => (
              <button
                aria-pressed={column.id === selectedColumn?.id}
                key={column.id}
                type="button"
                onClick={() => onChange({ columnId: column.id, saved: false })}
              >
                <Icon icon={column.id === selectedColumn?.id ? "small-tick" : "blank"} size={13} />
                <span>{column.label || column.id}</span>
              </button>
            ))}
          </div>
          <div className="contour-sort-direction-group" role="group" aria-label={i18n.t("contourAnalysis.sortDirection")}>
            <span>{i18n.t("contourAnalysis.sortDirection")}</span>
            <div>
              <button
                aria-pressed={state.direction === "ascending"}
                type="button"
                onClick={() => onChange({ direction: "ascending", saved: false })}
              >
                <Icon icon="sort-asc" size={13} />
                {i18n.t("contourAnalysis.sortAscending")}
              </button>
              <button
                aria-pressed={state.direction === "descending"}
                type="button"
                onClick={() => onChange({ direction: "descending", saved: false })}
              >
                <Icon icon="sort-desc" size={13} />
                {i18n.t("contourAnalysis.sortDescending")}
              </button>
            </div>
          </div>
          <Button disabled={!contourSortRowsChanged(table, previewState)} intent="primary" onClick={onSave}>
            {i18n.t("common.save")}
          </Button>
        </aside>
        <div className="contour-combine-preview contour-sort-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.sortPreviewDescription", {
              column: selectedColumn?.label || selectedColumn?.id || state.columnId
            })}</span>
          </header>
          <table>
            <thead>
              <tr>
                {previewTable.columns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {previewTable.columns.map((column) => <td key={column.id}>{String(row[column.id] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
