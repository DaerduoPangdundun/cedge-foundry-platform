import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

import {
  contourCombineColumnOptions,
  contourCombinePreviewRows,
  contourCombinedColumnName,
  type ContourCombineColumnsState
} from "../models/ContourCombineColumnsModel";
export {
  DEFAULT_CONTOUR_COMBINE_SEPARATOR,
  contourCombineColumnsTable,
  contourDefaultCombineColumnsState,
  type ContourCombineColumnsState
} from "../models/ContourCombineColumnsModel";

export function ContourCombineColumnsBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourCombineColumnsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourCombineColumnsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [openMenu, setOpenMenu] = useState<"left" | "right" | null>(null);
  const options = contourCombineColumnOptions(table);
  const leftColumn = table.columns.find((column) => column.id === state.leftColumnId);
  const rightColumn = table.columns.find((column) => column.id === state.rightColumnId);
  const outputColumnId = state.outputColumnId.trim() || contourCombinedColumnName(state.leftColumnId, state.rightColumnId);
  const previewRows = contourCombinePreviewRows(table, state).slice(0, 7);

  function selectColumn(side: "left" | "right", columnId: string) {
    const patch: Partial<ContourCombineColumnsState> = side === "left"
      ? { leftColumnId: columnId, saved: false }
      : { rightColumnId: columnId, saved: false };
    const nextLeft = side === "left" ? columnId : state.leftColumnId;
    const nextRight = side === "right" ? columnId : state.rightColumnId;
    if (!state.outputColumnId || state.outputColumnId === contourCombinedColumnName(state.leftColumnId, state.rightColumnId)) {
      patch.outputColumnId = contourCombinedColumnName(nextLeft, nextRight);
    }
    onChange(patch);
    setOpenMenu(null);
  }

  return (
    <section className="contour-combine-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="merge-columns" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body">
        <aside className="contour-combine-config">
          <ContourCombineSelect
            label={i18n.t("contourAnalysis.combineLeftColumn")}
            menuOpen={openMenu === "left"}
            options={options}
            selectedId={state.leftColumnId}
            selectedLabel={leftColumn?.label || leftColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => selectColumn("left", columnId)}
            onToggle={() => setOpenMenu((menu) => menu === "left" ? null : "left")}
          />
          <ContourCombineSelect
            label={i18n.t("contourAnalysis.combineRightColumn")}
            menuOpen={openMenu === "right"}
            options={options}
            selectedId={state.rightColumnId}
            selectedLabel={rightColumn?.label || rightColumn?.id || i18n.t("contourAnalysis.selectColumn")}
            onSelect={(columnId) => selectColumn("right", columnId)}
            onToggle={() => setOpenMenu((menu) => menu === "right" ? null : "right")}
          />
          <label className="contour-combine-input">
            <span>{i18n.t("contourAnalysis.combineSeparator")}</span>
            <input
              onChange={(event) => onChange({ separator: event.currentTarget.value, saved: false })}
              value={state.separator}
            />
          </label>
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
            <span>{i18n.t("contourAnalysis.combinePreviewDescription", { column: outputColumnId })}</span>
          </header>
          <table>
            <thead>
              <tr>
                <th>{leftColumn?.label || state.leftColumnId}</th>
                <th>{rightColumn?.label || state.rightColumnId}</th>
                <th>{outputColumnId}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td>{row.left}</td>
                  <td>{row.right}</td>
                  <td>{row.combined}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function ContourCombineSelect({
  label,
  menuOpen,
  options,
  selectedId,
  selectedLabel,
  onSelect,
  onToggle
}: {
  label: string;
  menuOpen: boolean;
  options: DatasetPreviewTable["columns"];
  selectedId: string;
  selectedLabel: string;
  onSelect: (columnId: string) => void;
  onToggle: () => void;
}) {
  return (
    <div className="contour-combine-select">
      <span>{label}</span>
      <button aria-expanded={menuOpen} aria-haspopup="listbox" onClick={onToggle} type="button">
        {selectedLabel}
        <Icon icon="chevron-down" size={12} />
      </button>
      {menuOpen ? (
        <div className="contour-combine-menu" role="listbox" aria-label={label}>
          {options.map((option) => (
            <button
              aria-selected={selectedId === option.id}
              className={selectedId === option.id ? "active" : ""}
              key={option.id}
              onClick={() => onSelect(option.id)}
              role="option"
              type="button"
            >
              <Icon icon={selectedId === option.id ? "tick" : "blank"} size={12} />
              <span>{option.label || option.id}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
