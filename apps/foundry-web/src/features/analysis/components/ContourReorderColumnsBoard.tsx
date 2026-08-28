import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import {
  contourOrderedColumns,
  contourReorderChanged,
  type ContourReorderColumnsState
} from "../models/ContourReorderColumnsModel";
export {
  contourDefaultReorderColumnsState,
  contourOrderedColumns,
  contourReorderChanged,
  contourReorderColumnsTable,
  type ContourReorderColumnsState
} from "../models/ContourReorderColumnsModel";

export function ContourReorderColumnsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourReorderColumnsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourReorderColumnsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const orderedColumns = contourOrderedColumns(table, state.columnOrder);
  const previewRows = table.rows.slice(0, 7);
  const hasChanges = contourReorderChanged(table, state);

  function moveColumn(columnId: string, direction: -1 | 1) {
    const currentIndex = orderedColumns.findIndex((column) => column.id === columnId);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= orderedColumns.length) return;
    const nextOrder = orderedColumns.map((column) => column.id);
    const [movedColumnId] = nextOrder.splice(currentIndex, 1);
    nextOrder.splice(nextIndex, 0, movedColumnId);
    onChange({ columnOrder: nextOrder, saved: false });
  }

  return (
    <section className="contour-combine-board contour-reorder-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="column-layout" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body">
        <aside className="contour-combine-config">
          <div className="contour-reorder-column-list" role="group" aria-label={i18n.t("contourAnalysis.reorderColumns")}>
            <span>{i18n.t("contourAnalysis.reorderColumns")}</span>
            {orderedColumns.map((column, index) => (
              <div className="contour-reorder-column-option" key={column.id}>
                <span>{column.label || column.id}</span>
                <div>
                  <Button
                    aria-label={i18n.t("contourAnalysis.moveColumnUp", { column: column.label || column.id })}
                    disabled={index === 0}
                    icon="chevron-up"
                    minimal
                    small
                    onClick={() => moveColumn(column.id, -1)}
                  />
                  <Button
                    aria-label={i18n.t("contourAnalysis.moveColumnDown", { column: column.label || column.id })}
                    disabled={index === orderedColumns.length - 1}
                    icon="chevron-down"
                    minimal
                    small
                    onClick={() => moveColumn(column.id, 1)}
                  />
                </div>
              </div>
            ))}
          </div>
          <Button disabled={!hasChanges} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.reorderPreviewDescription", { count: i18n.number(orderedColumns.length) })}</span>
          </header>
          <table>
            <thead>
              <tr>
                {orderedColumns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {orderedColumns.map((column) => <td key={column.id}>{String(row[column.id] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
