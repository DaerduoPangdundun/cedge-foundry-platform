import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourUngroupRowsTable,
  contourUngroupValues,
  type ContourUngroupRowsState
} from "../models/ContourUngroupRowsModel";
export {
  DEFAULT_CONTOUR_UNGROUP_SEPARATOR,
  contourDefaultUngroupRowsState,
  contourUngroupRowsTable,
  type ContourUngroupRowsState
} from "../models/ContourUngroupRowsModel";

export function ContourUngroupRowsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourUngroupRowsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourUngroupRowsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const sourceColumn = table.columns.find((column) => column.id === state.sourceColumnId);
  const previewRows = table.rows.slice(0, 6).flatMap((row) => {
    const original = String(row[state.sourceColumnId] ?? "");
    const values = contourUngroupValues(original, state.separator, state.keepEmptyValues);
    return (values.length ? values : [""]).map((value) => ({ original, value }));
  }).slice(0, 8);
  const previewTable = contourUngroupRowsTable(table, { ...state, saved: true });

  function selectColumn(columnId: string) {
    onChange({ sourceColumnId: columnId, saved: false });
    setMenuOpen(false);
  }

  return (
    <section className="contour-combine-board contour-ungroup-board" aria-label={title}>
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
            <span>{i18n.t("contourAnalysis.ungroupSourceColumn")}</span>
            <button aria-expanded={menuOpen} aria-haspopup="listbox" onClick={() => setMenuOpen((open) => !open)} type="button">
              {sourceColumn?.label || sourceColumn?.id || i18n.t("contourAnalysis.selectColumn")}
              <Icon icon="chevron-down" size={12} />
            </button>
            {menuOpen ? (
              <div className="contour-combine-menu" role="listbox" aria-label={i18n.t("contourAnalysis.ungroupSourceColumn")}>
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
            <span>{i18n.t("contourAnalysis.ungroupSeparator")}</span>
            <input
              onChange={(event) => onChange({ separator: event.currentTarget.value, saved: false })}
              value={state.separator}
            />
          </label>
          <label className="contour-remove-column-option">
            <input
              checked={state.keepEmptyValues}
              onChange={(event) => onChange({ keepEmptyValues: event.currentTarget.checked, saved: false })}
              type="checkbox"
            />
            <span>{i18n.t("contourAnalysis.ungroupKeepEmptyValues")}</span>
          </label>
          <Button disabled={!state.sourceColumnId} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview contour-ungroup-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.ungroupPreviewDescription", { column: sourceColumn?.label || state.sourceColumnId })}</span>
          </header>
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.ungroupInputRows")}</dt>
              <dd>{i18n.number(table.totalRows || table.rows.length)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.ungroupOutputRows")}</dt>
              <dd>{i18n.number(previewTable.totalRows || previewTable.rows.length)}</dd>
            </div>
          </dl>
          <table>
            <thead>
              <tr>
                <th>{sourceColumn?.label || state.sourceColumnId}</th>
                <th>{i18n.t("contourAnalysis.ungroupExpandedValue")}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={`${row.original}-${row.value}-${rowIndex}`}>
                  <td>{row.original}</td>
                  <td>{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
