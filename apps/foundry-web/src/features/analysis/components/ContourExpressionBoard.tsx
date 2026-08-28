import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourExpressionDiagnostic,
  contourExpressionPreviewRows,
  contourParameterExpression,
  type ContourExpressionState
} from "../models/ContourExpressionModel";
import type { ContourParameter } from "./ContourParametersPanel";

export {
  DEFAULT_CONTOUR_EXPRESSION_STATE,
  DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE,
  contourExpressionTable,
  contourParameterExpression,
  type ContourExpressionState
} from "../models/ContourExpressionModel";

export function ContourExpressionBoard({
  parameters = [],
  state,
  table,
  onChange,
  onSave
}: {
  parameters?: ContourParameter[];
  state: ContourExpressionState;
  table: DatasetPreviewTable;
  onChange: (patch: Partial<ContourExpressionState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const previewRows = contourExpressionPreviewRows(table, state, parameters);
  const diagnostic = contourExpressionDiagnostic(state);
  return (
    <section className="contour-expression-board" aria-label={i18n.t("contourAnalysis.catalog.expression")}>
      <header className="contour-expression-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="function" size={15} />
        <strong>{i18n.t("contourAnalysis.catalog.expression")}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
      </header>
      <div className="contour-expression-board-body">
        <aside>
          <button className="active" type="button">
            <Icon icon="database" size={14} />
            <span>{i18n.t("contourAnalysis.dataTab")}</span>
          </button>
          <button type="button">
            <Icon icon="style" size={14} />
            <span>{i18n.t("contourAnalysis.formatTab")}</span>
          </button>
        </aside>
        <div className="contour-expression-config">
          <label>
            <span>{i18n.t("contourAnalysis.newColumnName")}</span>
            <InputGroup
              onChange={(event) => onChange({ columnName: event.currentTarget.value })}
              value={state.columnName}
            />
          </label>
          <label>
            <span>{i18n.t("contourAnalysis.expression")}</span>
            <textarea
              onChange={(event) => onChange({ expression: event.currentTarget.value })}
              value={state.expression}
            />
          </label>
          {diagnostic ? (
            <div className={`contour-expression-diagnostic contour-expression-diagnostic--${diagnostic.intent}`}>
              <Icon icon={diagnostic.intent === "warning" ? "warning-sign" : "tick-circle"} size={14} />
              <span>{i18n.t(diagnostic.messageKey)}</span>
            </div>
          ) : null}
          <div className="contour-expression-reference">
            <strong>{i18n.t("contourAnalysis.availableColumns")}</strong>
            <div>
              {table.columns.slice(0, 10).map((column) => (
                <Tag key={column.id} minimal>{column.id}</Tag>
              ))}
            </div>
          </div>
          {parameters.length ? (
            <div className="contour-expression-reference">
              <strong>{i18n.t("contourAnalysis.availableParameters")}</strong>
              <div>
                {parameters.map((parameter) => (
                  <button
                    className="contour-expression-parameter-tag"
                    key={parameter.id}
                    onClick={() => onChange({ expression: contourParameterExpression(parameter) })}
                    type="button"
                  >
                    <Icon icon="variable" size={12} />
                    <span>{parameter.name}</span>
                    <small>{parameter.defaultValue || i18n.t("contourAnalysis.emptyDefaultValue")}</small>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
        <div className="contour-expression-preview-table">
          <strong>{i18n.t("contourAnalysis.preview")}</strong>
          <table>
            <thead>
              <tr>
                <th>part_id</th>
                <th>part_purity</th>
                <th>equipment_capacity</th>
                <th>{state.columnName || "new_column"}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row) => (
                <tr key={row.part_id}>
                  <td>{row.part_id}</td>
                  <td>{row.part_purity}</td>
                  <td>{row.equipment_capacity}</td>
                  <td>{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <footer>
        <Button icon="floppy-disk" intent="primary" onClick={onSave}>
          {i18n.t("common.save")}
        </Button>
      </footer>
    </section>
  );
}
