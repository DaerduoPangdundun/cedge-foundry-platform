import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourUnpivotColumnsTable,
  contourUnpivotValueColumns,
  type ContourUnpivotColumnsState
} from "../models/ContourUnpivotColumnsModel";
export {
  contourDefaultUnpivotColumnsState,
  contourUnpivotColumnsTable,
  contourUnpivotValueColumns,
  type ContourUnpivotColumnsState
} from "../models/ContourUnpivotColumnsModel";

export function ContourUnpivotColumnsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourUnpivotColumnsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourUnpivotColumnsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const previewState = { ...state, saved: true };
  const previewTable = contourUnpivotColumnsTable(table, previewState);
  const previewRows = previewTable.rows.slice(0, 7);
  const selectedValueColumns = contourUnpivotValueColumns(table, state);
  const selectedValueColumnIds = new Set(selectedValueColumns.map((column) => column.id));

  function toggleColumn(columnId: string) {
    const currentColumnIds = selectedValueColumns.map((column) => column.id);
    const nextColumnIds = selectedValueColumnIds.has(columnId)
      ? currentColumnIds.filter((candidate) => candidate !== columnId)
      : [...currentColumnIds, columnId];
    onChange({ valueColumnIds: nextColumnIds.length ? nextColumnIds : [columnId], saved: false });
  }

  return (
    <section className="contour-combine-board contour-unpivot-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="pivot-table" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-unpivot-body">
        <aside className="contour-combine-config contour-unpivot-config">
          <div className="contour-remove-duplicates-column-list" role="group" aria-label={i18n.t("contourAnalysis.unpivotValueColumns")}>
            <span>{i18n.t("contourAnalysis.unpivotValueColumns")}</span>
            {table.columns.map((column) => (
              <button
                aria-pressed={selectedValueColumnIds.has(column.id)}
                key={column.id}
                onClick={() => toggleColumn(column.id)}
                type="button"
              >
                <Icon icon={selectedValueColumnIds.has(column.id) ? "small-tick" : "blank"} size={13} />
                <span>{column.label || column.id}</span>
              </button>
            ))}
          </div>
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.unpivotNameColumn")}</span>
            <input
              onChange={(event) => onChange({ nameColumnId: event.currentTarget.value, saved: false })}
              value={state.nameColumnId}
            />
          </label>
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.unpivotValueColumn")}</span>
            <input
              onChange={(event) => onChange({ valueColumnId: event.currentTarget.value, saved: false })}
              value={state.valueColumnId}
            />
          </label>
          <div className="contour-remove-duplicates-summary">
            <span>{i18n.t("contourAnalysis.unpivotSelectedColumns", { count: i18n.number(selectedValueColumns.length) })}</span>
            <span>{i18n.t("contourAnalysis.unpivotOutputRows", { count: i18n.number(previewTable.totalRows || previewTable.rows.length) })}</span>
          </div>
          <Button disabled={!state.valueColumnIds.length} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview contour-unpivot-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.unpivotPreviewDescription", {
              count: i18n.number(selectedValueColumns.length)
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
