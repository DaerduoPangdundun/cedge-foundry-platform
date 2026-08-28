import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import type { ContourDuplicateColumnState } from "../models/ContourDuplicateColumnModel";
export {
  contourDefaultDuplicateColumnState,
  contourDuplicateColumnTable,
  type ContourDuplicateColumnState
} from "../models/ContourDuplicateColumnModel";

export function ContourDuplicateColumnBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourDuplicateColumnState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourDuplicateColumnState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const sourceColumn = table.columns.find((column) => column.id === state.sourceColumnId);
  const outputColumnId = state.outputColumnId.trim() || (state.sourceColumnId ? `${state.sourceColumnId}_copy` : "column_copy");
  const previewRows = table.rows.slice(0, 7);

  function selectColumn(columnId: string) {
    const patch: Partial<ContourDuplicateColumnState> = { sourceColumnId: columnId, saved: false };
    if (!state.outputColumnId || state.outputColumnId === `${state.sourceColumnId}_copy`) {
      patch.outputColumnId = `${columnId}_copy`;
    }
    onChange(patch);
    setMenuOpen(false);
  }

  return (
    <section className="contour-combine-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="duplicate" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body">
        <aside className="contour-combine-config">
          <div className="contour-combine-select">
            <span>{i18n.t("contourAnalysis.duplicateSourceColumn")}</span>
            <button aria-expanded={menuOpen} aria-haspopup="listbox" onClick={() => setMenuOpen((open) => !open)} type="button">
              {sourceColumn?.label || sourceColumn?.id || i18n.t("contourAnalysis.selectColumn")}
              <Icon icon="chevron-down" size={12} />
            </button>
            {menuOpen ? (
              <div className="contour-combine-menu" role="listbox" aria-label={i18n.t("contourAnalysis.duplicateSourceColumn")}>
                {table.columns.map((option) => (
                  <button
                    aria-selected={state.sourceColumnId === option.id}
                    className={state.sourceColumnId === option.id ? "active" : ""}
                    key={option.id}
                    onClick={() => selectColumn(option.id)}
                    role="option"
                    type="button"
                  >
                    <Icon icon={state.sourceColumnId === option.id ? "tick" : "blank"} size={12} />
                    <span>{option.label || option.id}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.newColumnName")}</span>
            <input
              onChange={(event) => onChange({ outputColumnId: event.currentTarget.value, saved: false })}
              value={state.outputColumnId}
            />
          </label>
          <Button intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.duplicatePreviewDescription", { column: outputColumnId })}</span>
          </header>
          <table>
            <thead>
              <tr>
                <th>{sourceColumn?.label || state.sourceColumnId}</th>
                <th>{outputColumnId}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td>{String(row[state.sourceColumnId] ?? "")}</td>
                  <td>{String(row[state.sourceColumnId] ?? "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
