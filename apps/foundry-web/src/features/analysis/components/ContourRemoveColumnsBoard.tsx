import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import type { ContourRemoveColumnsState } from "../models/ContourRemoveColumnsModel";
export {
  contourDefaultRemoveColumnsState,
  contourRemoveColumnsTable,
  type ContourRemoveColumnsState
} from "../models/ContourRemoveColumnsModel";

export function ContourRemoveColumnsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourRemoveColumnsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourRemoveColumnsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const removedColumnIds = new Set(state.removedColumnIds);
  const keptColumns = table.columns.filter((column) => !removedColumnIds.has(column.id));
  const previewRows = table.rows.slice(0, 7);

  function toggleColumn(columnId: string) {
    const nextRemoved = removedColumnIds.has(columnId)
      ? state.removedColumnIds.filter((candidate) => candidate !== columnId)
      : [...state.removedColumnIds, columnId];
    onChange({ removedColumnIds: nextRemoved, saved: false });
  }

  return (
    <section className="contour-combine-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="remove-column" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body">
        <aside className="contour-combine-config">
          <div className="contour-remove-column-list" role="group" aria-label={i18n.t("contourAnalysis.removeColumns")}>
            <span>{i18n.t("contourAnalysis.removeColumns")}</span>
            {table.columns.map((column) => (
              <label className="contour-remove-column-option" key={column.id}>
                <input
                  checked={removedColumnIds.has(column.id)}
                  onChange={() => toggleColumn(column.id)}
                  type="checkbox"
                />
                <span>{column.label || column.id}</span>
              </label>
            ))}
          </div>
          <Button disabled={state.removedColumnIds.length === 0} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.removePreviewDescription", { count: i18n.number(state.removedColumnIds.length) })}</span>
          </header>
          <table>
            <thead>
              <tr>
                {keptColumns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {keptColumns.map((column) => <td key={column.id}>{String(row[column.id] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
