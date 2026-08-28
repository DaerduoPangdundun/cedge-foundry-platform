import { Button, Icon, Switch, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import {
  contourRemoveDuplicatesColumns,
  contourRemoveDuplicatesRemovedCount,
  contourRemoveDuplicatesTable,
  type ContourRemoveDuplicatesState
} from "../models/ContourRemoveDuplicatesModel";
export {
  contourDefaultRemoveDuplicatesState,
  contourRemoveDuplicatesColumns,
  contourRemoveDuplicatesRemovedCount,
  contourRemoveDuplicatesTable,
  type ContourRemoveDuplicatesState
} from "../models/ContourRemoveDuplicatesModel";

export function ContourRemoveDuplicatesBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourRemoveDuplicatesState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourRemoveDuplicatesState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const columns = contourRemoveDuplicatesColumns(table, state);
  const previewState = { ...state, saved: true };
  const previewTable = contourRemoveDuplicatesTable(table, previewState);
  const removedCount = contourRemoveDuplicatesRemovedCount(table, previewState);
  const previewRows = previewTable.rows.slice(0, 7);

  function toggleColumn(columnId: string) {
    const nextColumnIds = state.columnIds.includes(columnId)
      ? state.columnIds.filter((candidate) => candidate !== columnId)
      : [...state.columnIds, columnId];
    onChange({
      columnIds: nextColumnIds.length ? nextColumnIds : [columnId],
      saved: false,
      useAllColumns: false
    });
  }

  return (
    <section className="contour-combine-board contour-remove-duplicates-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="clean" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-remove-duplicates-body">
        <aside className="contour-combine-config contour-remove-duplicates-config">
          <Switch
            checked={state.useAllColumns}
            label={i18n.t("contourAnalysis.removeDuplicatesAllColumns")}
            onChange={() => onChange({ useAllColumns: !state.useAllColumns, saved: false })}
          />
          <div className="contour-remove-duplicates-column-list" role="group" aria-label={i18n.t("contourAnalysis.removeDuplicatesColumns")}>
            <span>{i18n.t("contourAnalysis.removeDuplicatesColumns")}</span>
            {table.columns.map((column) => (
              <button
                aria-pressed={state.useAllColumns || state.columnIds.includes(column.id)}
                disabled={state.useAllColumns}
                key={column.id}
                type="button"
                onClick={() => toggleColumn(column.id)}
              >
                <Icon icon={state.useAllColumns || state.columnIds.includes(column.id) ? "small-tick" : "blank"} size={13} />
                <span>{column.label || column.id}</span>
              </button>
            ))}
          </div>
          <div className="contour-remove-duplicates-summary">
            <span>{i18n.t("contourAnalysis.removeDuplicatesUsingColumns", { count: i18n.number(columns.length) })}</span>
            <span>{i18n.t("contourAnalysis.removeDuplicatesRemovedRows", { count: i18n.number(removedCount) })}</span>
          </div>
          <Button disabled={!columns.length} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview contour-remove-duplicates-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.removeDuplicatesPreviewDescription", {
              count: i18n.number(removedCount)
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
