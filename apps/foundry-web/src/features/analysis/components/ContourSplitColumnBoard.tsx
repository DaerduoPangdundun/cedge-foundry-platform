import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourSplitColumnCount,
  contourSplitOutputColumnIds,
  contourSplitValue,
  type ContourSplitColumnState
} from "../models/ContourSplitColumnModel";
export {
  DEFAULT_CONTOUR_SPLIT_OUTPUT_COUNT,
  DEFAULT_CONTOUR_SPLIT_SEPARATOR,
  contourDefaultSplitColumnState,
  contourSplitColumnTable,
  contourSplitOutputColumnIds,
  type ContourSplitColumnState
} from "../models/ContourSplitColumnModel";

export function ContourSplitColumnBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourSplitColumnState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourSplitColumnState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const sourceColumn = table.columns.find((column) => column.id === state.sourceColumnId);
  const outputColumnIds = contourSplitOutputColumnIds(state);
  const previewRows = table.rows.slice(0, 7).map((row) => ({
    source: String(row[state.sourceColumnId] ?? ""),
    parts: contourSplitValue(row[state.sourceColumnId], state.separator)
  }));

  function selectColumn(columnId: string) {
    const patch: Partial<ContourSplitColumnState> = { sourceColumnId: columnId, saved: false };
    if (!state.outputColumnPrefix || state.outputColumnPrefix === `${state.sourceColumnId}_part`) {
      patch.outputColumnPrefix = `${columnId}_part`;
    }
    onChange(patch);
    setMenuOpen(false);
  }

  return (
    <section className="contour-combine-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="split-columns" size={16} />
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
            <span>{i18n.t("contourAnalysis.splitSourceColumn")}</span>
            <button aria-expanded={menuOpen} aria-haspopup="listbox" onClick={() => setMenuOpen((open) => !open)} type="button">
              {sourceColumn?.label || sourceColumn?.id || i18n.t("contourAnalysis.selectColumn")}
              <Icon icon="chevron-down" size={12} />
            </button>
            {menuOpen ? (
              <div className="contour-combine-menu" role="listbox" aria-label={i18n.t("contourAnalysis.splitSourceColumn")}>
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
            <span>{i18n.t("contourAnalysis.splitSeparator")}</span>
            <input
              onChange={(event) => onChange({ separator: event.currentTarget.value, saved: false })}
              value={state.separator}
            />
          </label>
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.splitOutputPrefix")}</span>
            <input
              onChange={(event) => onChange({ outputColumnPrefix: event.currentTarget.value, saved: false })}
              value={state.outputColumnPrefix}
            />
          </label>
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.splitOutputCount")}</span>
            <input
              min={1}
              max={8}
              onChange={(event) => onChange({ outputColumnCount: contourSplitColumnCount(Number(event.currentTarget.value)), saved: false })}
              type="number"
              value={state.outputColumnCount}
            />
          </label>
          <Button intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.splitPreviewDescription", { column: sourceColumn?.label || state.sourceColumnId })}</span>
          </header>
          <table>
            <thead>
              <tr>
                <th>{sourceColumn?.label || state.sourceColumnId}</th>
                {outputColumnIds.map((columnId) => <th key={columnId}>{columnId}</th>)}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td>{row.source}</td>
                  {outputColumnIds.map((columnId, index) => <td key={columnId}>{row.parts[index] ?? ""}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
