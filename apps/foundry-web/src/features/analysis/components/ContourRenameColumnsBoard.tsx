import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import {
  contourEffectiveRenames,
  type ContourRenameColumnsState
} from "../models/ContourRenameColumnsModel";
export {
  contourDefaultRenameColumnsState,
  contourEffectiveRenames,
  contourRenameColumnsTable,
  type ContourRenameColumnsState
} from "../models/ContourRenameColumnsModel";

export function ContourRenameColumnsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourRenameColumnsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourRenameColumnsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const effectiveRenames = contourEffectiveRenames(table, state);
  const previewColumns = table.columns.map((column) => ({
    ...column,
    previewId: effectiveRenames[column.id] ?? column.id
  }));
  const previewRows = table.rows.slice(0, 7);

  function updateRename(columnId: string, value: string) {
    onChange({
      renames: {
        ...state.renames,
        [columnId]: value
      },
      saved: false
    });
  }

  return (
    <section className="contour-combine-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="edit" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body">
        <aside className="contour-combine-config">
          <div className="contour-rename-column-list" role="group" aria-label={i18n.t("contourAnalysis.renameColumns")}>
            <span>{i18n.t("contourAnalysis.renameColumns")}</span>
            {table.columns.map((column) => (
              <label className="contour-rename-column-option" key={column.id}>
                <span>{column.label || column.id}</span>
                <input
                  onChange={(event) => updateRename(column.id, event.currentTarget.value)}
                  placeholder={column.id}
                  value={state.renames[column.id] ?? column.id}
                />
              </label>
            ))}
          </div>
          <Button disabled={Object.keys(effectiveRenames).length === 0} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.renamePreviewDescription", { count: i18n.number(Object.keys(effectiveRenames).length) })}</span>
          </header>
          <table>
            <thead>
              <tr>
                {previewColumns.map((column) => <th key={column.id}>{column.previewId}</th>)}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {table.columns.map((column) => <td key={column.id}>{String(row[column.id] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
