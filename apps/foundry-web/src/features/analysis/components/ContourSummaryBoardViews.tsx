import { Button, Icon } from "@blueprintjs/core";
import type { CSSProperties } from "react";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  ContourAddToDashboardButton,
  ContourBoardFullscreenButton,
  ContourBoardMenuButton
} from "./ContourWorkspaceShell";

export function ContourSummaryBoard({
  addToDashboardLabel,
  boardMenuLabel,
  roleCounts,
  table,
  title
}: {
  addToDashboardLabel: string;
  boardMenuLabel: string;
  roleCounts: Record<"dimension" | "measure" | "time", number>;
  table: DatasetPreviewTable;
  title: string;
}) {
  const i18n = useI18n();
  const [computed, setComputed] = useState(false);
  const rowCount = table.totalRows || table.rows.length;
  const columnCount = table.columns.length;
  const previewedRows = table.rows.length;
  const filledCellCount = table.rows.reduce((count, row) =>
    count + table.columns.filter((column) => String(row[column.id] ?? "").trim()).length, 0);
  const totalPreviewCells = Math.max(1, previewedRows * Math.max(1, columnCount));
  const completeness = Math.round((filledCellCount / totalPreviewCells) * 100);
  const fieldSummaries = contourSummaryFieldSummaries(table).slice(0, 5);
  const numericSummaries = contourSummaryNumericColumns(table).slice(0, 3);
  const primaryField = fieldSummaries[0];

  return (
    <section className="contour-summary-board" aria-label={title}>
      <header className="contour-table-board-header contour-summary-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="properties" size={15} />
        <strong>{title}</strong>
        <span />
        {computed ? <span className="contour-summary-computed-notice">{i18n.t("contourAnalysis.summaryComputedNotice")}</span> : null}
        <Button intent="primary" onClick={() => setComputed(true)} small>{i18n.t("contourAnalysis.calculateSummary")}</Button>
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button aria-label={boardMenuLabel} icon="caret-down" minimal small />
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      {computed ? (
        <div className="contour-summary-board-body">
        <section className="contour-summary-board-metrics" aria-label={i18n.t("contourAnalysis.summaryKeyMetrics")}>
          <div>
            <dt>{i18n.t("contourAnalysis.rows")}</dt>
            <dd>{i18n.number(rowCount)}</dd>
            <span>{i18n.t("contourAnalysis.summaryRowsVerified")}</span>
          </div>
          <div>
            <dt>{i18n.t("contourAnalysis.columns")}</dt>
            <dd>{i18n.number(columnCount)}</dd>
            <span>{i18n.t("contourAnalysis.summaryColumnsProfiled", { count: i18n.number(previewedRows) })}</span>
          </div>
          <div>
            <dt>{i18n.t("contourAnalysis.summaryCompleteness")}</dt>
            <dd>{i18n.number(completeness)}%</dd>
            <span>{i18n.t("contourAnalysis.summaryPreviewCells", { count: i18n.number(totalPreviewCells) })}</span>
          </div>
        </section>
        <section className="contour-summary-board-roles" aria-label={i18n.t("contourAnalysis.summaryColumnRoles")}>
          {[
            { icon: "properties" as const, label: i18n.t("contourAnalysis.dimensionColumns"), value: roleCounts.dimension },
            { icon: "numerical" as const, label: i18n.t("contourAnalysis.measureColumns"), value: roleCounts.measure },
            { icon: "timeline-events" as const, label: i18n.t("contourAnalysis.timeColumns"), value: roleCounts.time }
          ].map((item) => (
            <div key={item.label}>
              <Icon icon={item.icon} size={14} />
              <span>{item.label}</span>
              <strong>{i18n.number(item.value)}</strong>
            </div>
          ))}
        </section>
        <section className="contour-summary-board-fields" aria-label={i18n.t("contourAnalysis.summaryFieldCoverage")}>
          <header>
            <strong>{i18n.t("contourAnalysis.summaryFieldCoverage")}</strong>
            <span>{primaryField ? i18n.t("contourAnalysis.summaryMostComplete", { column: primaryField.label }) : i18n.t("contourAnalysis.noColumns")}</span>
          </header>
          <div>
            {fieldSummaries.map((field) => (
              <article key={field.id}>
                <div>
                  <strong>{field.label}</strong>
                  <span>{i18n.t("contourAnalysis.summaryDistinctValues", { count: i18n.number(field.distinctValues) })}</span>
                </div>
                <div className="contour-summary-board-bar" aria-label={i18n.t("contourAnalysis.summaryCoveragePercent", { percent: i18n.number(field.coverage) })}>
                  <span style={{ "--summary-coverage": field.coverage } as CSSProperties} />
                </div>
                <em>{i18n.number(field.coverage)}%</em>
              </article>
            ))}
          </div>
        </section>
        <section className="contour-summary-board-numeric" aria-label={i18n.t("contourAnalysis.summaryNumericSignals")}>
          <header>
            <strong>{i18n.t("contourAnalysis.summaryNumericSignals")}</strong>
            <span>{numericSummaries.length ? i18n.t("contourAnalysis.summaryNumericDescription") : i18n.t("contourAnalysis.summaryNoNumericColumns")}</span>
          </header>
          <div>
            {numericSummaries.map((column) => (
              <article key={column.id}>
                <span>{column.label}</span>
                <strong>{i18n.number(Math.round(column.average * 100) / 100)}</strong>
                <small>{i18n.t("contourAnalysis.summaryMinMax", {
                  min: i18n.number(Math.round(column.min * 100) / 100),
                  max: i18n.number(Math.round(column.max * 100) / 100)
                })}</small>
              </article>
            ))}
          </div>
        </section>
      </div>
      ) : (
        <div className="contour-summary-board-pending" role="status">
          <Icon icon="properties" size={20} />
          <strong>{i18n.t("contourAnalysis.summaryPendingTitle")}</strong>
          <span>{i18n.t("contourAnalysis.summaryPendingDescription")}</span>
        </div>
      )}
    </section>
  );
}

function contourSummaryFieldSummaries(table: DatasetPreviewTable) {
  const previewRows = Math.max(1, table.rows.length);
  return table.columns.map((column) => {
    const values = table.rows.map((row) => String(row[column.id] ?? "").trim()).filter(Boolean);
    return {
      id: column.id,
      label: column.label || column.id,
      coverage: Math.round((values.length / previewRows) * 100),
      distinctValues: new Set(values).size
    };
  }).sort((left, right) => {
    if (right.coverage !== left.coverage) return right.coverage - left.coverage;
    return right.distinctValues - left.distinctValues;
  });
}

function contourSummaryNumericColumns(table: DatasetPreviewTable) {
  return table.columns
    .filter((column) => column.type === "integer" || column.type === "double")
    .map((column) => {
      const values = table.rows
        .map((row) => Number(String(row[column.id] ?? "").trim()))
        .filter((value) => Number.isFinite(value));
      if (!values.length) return null;
      const total = values.reduce((sum, value) => sum + value, 0);
      return {
        id: column.id,
        label: column.label || column.id,
        average: total / values.length,
        min: Math.min(...values),
        max: Math.max(...values)
      };
    })
    .filter((column): column is NonNullable<typeof column> => Boolean(column));
}
