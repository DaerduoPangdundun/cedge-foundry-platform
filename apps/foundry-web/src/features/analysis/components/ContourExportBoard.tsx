import { Button, Icon, Switch, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { contourExportPayload, type ContourExportState } from "../models/ContourExportModel";
export {
  DEFAULT_CONTOUR_EXPORT_STATE,
  contourDefaultExportState,
  contourExportCsv,
  contourExportFileName,
  contourExportPayload,
  type ContourExportFormat,
  type ContourExportPayload,
  type ContourExportState
} from "../models/ContourExportModel";

export function ContourExportBoard({
  boardMenuLabel,
  sourceTitle,
  state,
  table,
  title,
  onChange,
  onDownload
}: {
  boardMenuLabel: string;
  sourceTitle: string;
  state: ContourExportState;
  table: DatasetPreviewTable;
  title: string;
  onChange: (patch: Partial<ContourExportState>) => void;
  onDownload: () => void;
}) {
  const i18n = useI18n();
  const previewRows = table.rows.slice(0, 7);
  const payload = contourExportPayload(table, state);

  return (
    <section className="contour-combine-board contour-export-board" aria-label={title}>
      <header className="contour-combine-header">
        <Icon icon="export" size={16} />
        <strong>{title}</strong>
        <Tag minimal>{state.exported ? i18n.t("contourAnalysis.expressionSaved") : i18n.t("contourAnalysis.unsaved")}</Tag>
        <span className="contour-combine-header-spacer" />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-combine-body contour-export-body">
        <aside className="contour-combine-config contour-export-config">
          <label>
            <span>{i18n.t("contourAnalysis.exportFileName")}</span>
            <input
              value={state.fileName}
              onChange={(event) => onChange({ fileName: event.currentTarget.value, exported: false })}
            />
          </label>
          <div className="contour-export-format-group" role="group" aria-label={i18n.t("contourAnalysis.exportFormat")}>
            <span>{i18n.t("contourAnalysis.exportFormat")}</span>
            <div>
              <button
                className={state.format === "csv" ? "active" : ""}
                type="button"
                onClick={() => onChange({ format: "csv", exported: false })}
              >
                CSV
              </button>
              <button
                className={state.format === "xls" ? "active" : ""}
                type="button"
                onClick={() => onChange({ format: "xls", exported: false })}
              >
                Excel
              </button>
            </div>
          </div>
          <Switch
            checked={state.includeHeaders}
            label={i18n.t("contourAnalysis.includeHeaders")}
            onChange={() => onChange({ includeHeaders: !state.includeHeaders, exported: false })}
          />
          <div className="contour-export-summary">
            <span>{i18n.t("contourAnalysis.exportRows", { count: i18n.number(table.totalRows || table.rows.length) })}</span>
            <span>{i18n.t("contourAnalysis.exportColumns", { count: i18n.number(table.columns.length) })}</span>
            <span>{payload.fileName}</span>
          </div>
          <Button icon="download" intent="primary" onClick={onDownload}>
            {i18n.t("contourAnalysis.downloadExport")}
          </Button>
        </aside>
        <div className="contour-combine-preview contour-export-preview">
          <header>
            <strong>{sourceTitle}</strong>
            <span>{i18n.t("contourAnalysis.exportPreviewDescription")}</span>
          </header>
          <table>
            {state.includeHeaders ? (
              <thead>
                <tr>
                  {table.columns.map((column) => <th key={column.id}>{column.label || column.id}</th>)}
                </tr>
              </thead>
            ) : null}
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
