import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { contourObfuscateValue, type ContourObfuscateState } from "../models/ContourObfuscateModel";
export {
  contourDefaultObfuscateState,
  contourObfuscateTable,
  contourObfuscateValue,
  type ContourObfuscateMode,
  type ContourObfuscateState
} from "../models/ContourObfuscateModel";

export function ContourObfuscateBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourObfuscateState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourObfuscateState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const selectedColumn = table.columns.find((column) => column.id === state.columnId);
  const previewRows = table.rows.slice(0, 7);

  return (
    <section className="contour-combine-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="shield" size={16} />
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
            <span>{i18n.t("contourAnalysis.obfuscateColumn")}</span>
            <Button
              alignText="left"
              fill
              icon="panel-table"
              rightIcon="chevron-down"
              onClick={() => setColumnMenuOpen((open) => !open)}
            >
              {selectedColumn?.label || selectedColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            </Button>
            {columnMenuOpen ? (
              <div className="contour-combine-menu" role="listbox" aria-label={i18n.t("contourAnalysis.obfuscateColumn")}>
                {table.columns.map((column) => (
                  <button
                    aria-selected={column.id === state.columnId}
                    key={column.id}
                    onClick={() => {
                      onChange({ columnId: column.id, saved: false });
                      setColumnMenuOpen(false);
                    }}
                    role="option"
                    type="button"
                  >
                    <span>{column.label || column.id}</span>
                    <small>{column.type}</small>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="contour-obfuscate-mode-list" role="group" aria-label={i18n.t("contourAnalysis.obfuscateMode")}>
            <span>{i18n.t("contourAnalysis.obfuscateMode")}</span>
            <button
              aria-pressed={state.mode === "hash"}
              onClick={() => onChange({ mode: "hash", saved: false })}
              type="button"
            >
              <Icon icon="key" size={14} />
              <span>{i18n.t("contourAnalysis.obfuscateHash")}</span>
            </button>
            <button
              aria-pressed={state.mode === "mask"}
              onClick={() => onChange({ mode: "mask", saved: false })}
              type="button"
            >
              <Icon icon="eye-off" size={14} />
              <span>{i18n.t("contourAnalysis.obfuscateMask")}</span>
            </button>
          </div>
          <Button disabled={!state.columnId} intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.obfuscatePreviewDescription", {
              column: selectedColumn?.label || selectedColumn?.id || i18n.t("contourAnalysis.selectColumn")
            })}</span>
          </header>
          <table>
            <thead>
              <tr>
                <th>{selectedColumn?.label || selectedColumn?.id || i18n.t("contourAnalysis.selectColumn")}</th>
                <th>{i18n.t("contourAnalysis.obfuscatePreviewOutput")}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td>{String(row[state.columnId] ?? "")}</td>
                  <td>{contourObfuscateValue(row[state.columnId], state.mode)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
