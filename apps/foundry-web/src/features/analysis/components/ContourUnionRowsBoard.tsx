import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourUnionRowsTable,
  type ContourUnionRowsMode,
  type ContourUnionRowsState
} from "../models/ContourUnionRowsModel";
export {
  DEFAULT_CONTOUR_UNION_ROWS_STATE,
  contourDefaultUnionRowsState,
  contourUnionRowsTable,
  type ContourUnionRowsFamily,
  type ContourUnionRowsMode,
  type ContourUnionRowsState
} from "../models/ContourUnionRowsModel";

export function ContourUnionRowsBoard({
  boardMenuLabel,
  datasetOptions,
  mode,
  state,
  table,
  title,
  onChange,
  onSave
}: {
  boardMenuLabel: string;
  datasetOptions: string[];
  mode: ContourUnionRowsMode;
  state: ContourUnionRowsState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourUnionRowsState>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const previewTable = contourUnionRowsTable(table, {
    ...state,
    mode,
    selectedDatasetName: state.selectedDatasetName ?? datasetOptions[0] ?? null,
    saved: true
  });
  const inputRows = table.totalRows || table.rows.length;
  const outputRows = previewTable.totalRows || previewTable.rows.length;
  const selectedDatasetName = state.selectedDatasetName ?? i18n.t("contourAnalysis.selectDatasetTitle");

  return (
    <section className="contour-combine-board contour-union-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="add-column-left" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.saved ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-union-body">
        <aside className="contour-combine-config">
          <div className="contour-combine-select">
            <span>{i18n.t("contourAnalysis.unionDataset")}</span>
            <div className="contour-union-dataset-list">
              {datasetOptions.map((datasetName) => (
                <button
                  className={state.selectedDatasetName === datasetName ? "active" : ""}
                  key={datasetName}
                  onClick={() => onChange({ selectedDatasetName: datasetName, saved: false })}
                  type="button"
                >
                  <Icon icon={state.selectedDatasetName === datasetName ? "tick" : "panel-table"} size={12} />
                  <span>{datasetName}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="contour-union-mode-group" role="group" aria-label={i18n.t("contourAnalysis.unionMode")}>
            <button
              className={mode === "appendRows" ? "active" : ""}
              onClick={() => onChange({ mode: "appendRows", saved: false })}
              type="button"
            >
              <Icon icon="add-row-bottom" size={14} />
              <span>
                <strong>{i18n.t("contourAnalysis.unionMode.appendRows")}</strong>
                <small>{i18n.t("contourAnalysis.unionMode.appendRowsDescription")}</small>
              </span>
            </button>
            <button
              className={mode === "intersectRows" ? "active" : ""}
              onClick={() => onChange({ mode: "intersectRows", saved: false })}
              type="button"
            >
              <Icon icon="intersection" size={14} />
              <span>
                <strong>{i18n.t("contourAnalysis.unionMode.intersectRows")}</strong>
                <small>{i18n.t("contourAnalysis.unionMode.intersectRowsDescription")}</small>
              </span>
            </button>
            <button
              className={mode === "removeRows" ? "active" : ""}
              onClick={() => onChange({ mode: "removeRows", saved: false })}
              type="button"
            >
              <Icon icon="minus" size={14} />
              <span>
                <strong>{i18n.t("contourAnalysis.unionMode.removeRows")}</strong>
                <small>{i18n.t("contourAnalysis.unionMode.removeRowsDescription")}</small>
              </span>
            </button>
          </div>
          <Button disabled={!state.selectedDatasetName && !datasetOptions.length} intent="primary" onClick={onSave}>
            {i18n.t("common.save")}
          </Button>
        </aside>
        <div className="contour-combine-preview contour-union-preview">
          <header>
            <strong>{i18n.t("contourAnalysis.preview")}</strong>
            <span>{i18n.t("contourAnalysis.unionPreviewDescription", { dataset: selectedDatasetName })}</span>
          </header>
          <dl>
            <div>
              <dt>{i18n.t("contourAnalysis.unionInputRows")}</dt>
              <dd>{i18n.number(inputRows)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.unionOutputRows")}</dt>
              <dd>{i18n.number(outputRows)}</dd>
            </div>
            <div>
              <dt>{i18n.t("contourAnalysis.columns")}</dt>
              <dd>{i18n.number(table.columns.length)}</dd>
            </div>
          </dl>
          <table>
            <thead>
              <tr>
                {table.columns.slice(0, 4).map((column) => (
                  <th key={column.id}>{column.label || column.id}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewTable.rows.slice(0, 5).map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {table.columns.slice(0, 4).map((column) => (
                    <td key={column.id}>{String(row[column.id] ?? "")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
