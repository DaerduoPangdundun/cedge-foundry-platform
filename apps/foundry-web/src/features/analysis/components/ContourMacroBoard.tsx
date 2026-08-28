import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  CONTOUR_MACRO_TEMPLATES,
  contourMacroResultColumns,
  contourMacroTable,
  type ContourMacroState
} from "../models/ContourMacroModel";
export {
  CONTOUR_MACRO_TEMPLATES,
  contourDefaultMacroState,
  contourMacroResultColumns,
  contourMacroTable,
  type ContourMacroState,
  type ContourMacroTemplateId
} from "../models/ContourMacroModel";

export function ContourMacroBoard({
  boardMenuLabel,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  state: ContourMacroState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourMacroState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const previewState = { ...state, saved: true };
  const previewTable = contourMacroTable(table, previewState);
  const addedColumns = contourMacroResultColumns(table, previewState);
  const selectedTemplate = CONTOUR_MACRO_TEMPLATES.find((template) => template.id === state.templateId)
    ?? CONTOUR_MACRO_TEMPLATES[0];

  return (
    <section className="contour-combine-board contour-macro-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="flows" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-macro-body">
        <aside className="contour-combine-config contour-macro-config">
          <div className="contour-remove-duplicates-column-list" role="group" aria-label={i18n.t("contourAnalysis.macroTemplate")}>
            <span>{i18n.t("contourAnalysis.macroTemplate")}</span>
            {CONTOUR_MACRO_TEMPLATES.map((template) => (
              <button
                aria-pressed={state.templateId === template.id}
                key={template.id}
                onClick={() => onChange({ templateId: template.id, saved: false })}
                type="button"
              >
                <Icon icon={state.templateId === template.id ? "small-tick" : template.icon as never} size={13} />
                <span>{i18n.t(template.labelKey)}</span>
              </button>
            ))}
          </div>
          <div className="contour-remove-duplicates-summary">
            <span>{i18n.t("contourAnalysis.macroOutputRows", { count: i18n.number(previewTable.totalRows || previewTable.rows.length) })}</span>
            <span>{i18n.t("contourAnalysis.macroAddedColumns", { count: i18n.number(addedColumns.length) })}</span>
          </div>
          <Button intent="primary" onClick={onSave}>{i18n.t("common.save")}</Button>
        </aside>
        <div className="contour-combine-preview contour-macro-preview">
          <header>
            <strong>{i18n.t(selectedTemplate.labelKey)}</strong>
            <span>{i18n.t(selectedTemplate.descriptionKey)}</span>
          </header>
          <table>
            <thead>
              <tr>
                {previewTable.columns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {previewTable.rows.slice(0, 7).map((row, rowIndex) => (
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
