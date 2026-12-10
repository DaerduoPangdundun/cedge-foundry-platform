import { Button, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useState, type CSSProperties } from "react";
import type { SqlStudioTable } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import { typeGlyph } from "../model/sqlStudioFormatters";
import { copyTextToClipboard } from "../model/sqlStudioResultData";
import {
  aggregateResultChartRows,
  aggregateResultHistogramRows,
  pickResultChartLabelColumn,
  pickResultChartNumericColumn,
  resultChartNumericColumns,
  resultChartSegmentColor,
  resultChartVegaLiteSpec,
  type SqlStudioResultChartColumn,
  type SqlStudioResultChartType
} from "../model/sqlStudioResultChart";

export function ResultChart({ table, maxRows }: { table: SqlStudioTable; maxRows: number }) {
  const i18n = useI18n();
  const rows = table.rows.slice(0, maxRows);
  const numericColumns = resultChartNumericColumns(table, rows, i18n.t("sqlStudio.result.chartRowCountMetric"));
  const defaultNumericColumn = pickResultChartNumericColumn(table, rows, i18n.t("sqlStudio.result.chartRowCountMetric"));
  const [numericColumnId, setNumericColumnId] = useState(defaultNumericColumn?.id ?? "");
  const numericColumn = numericColumns.find((column) => column.id === numericColumnId) ?? defaultNumericColumn;
  const labelColumns = table.columns.filter((column) => column.id !== numericColumn?.id);
  const defaultLabelColumn = pickResultChartLabelColumn(table, numericColumn?.id);
  const [labelColumnId, setLabelColumnId] = useState(defaultLabelColumn?.id ?? "");
  const labelColumn = labelColumns.find((column) => column.id === labelColumnId) ?? defaultLabelColumn;
  const [chartType, setChartType] = useState<SqlStudioResultChartType>("bar");
  const [vegaCopyStatus, setVegaCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [vegaSpecOpen, setVegaSpecOpen] = useState(false);

  useEffect(() => {
    if (defaultNumericColumn && !numericColumns.some((column) => column.id === numericColumnId)) {
      setNumericColumnId(defaultNumericColumn.id);
    }
  }, [defaultNumericColumn, numericColumnId, numericColumns]);

  useEffect(() => {
    if (defaultLabelColumn && !labelColumns.some((column) => column.id === labelColumnId)) {
      setLabelColumnId(defaultLabelColumn.id);
    }
  }, [defaultLabelColumn, labelColumnId, labelColumns]);

  if (!numericColumn) {
    return (
      <div className="sql-studio-result-chart is-empty">
        <Icon icon="timeline-bar-chart" size={42} />
        <strong>{i18n.t("sqlStudio.result.chartUnavailable")}</strong>
        <span>{i18n.t("sqlStudio.result.chartUnavailableDescription")}</span>
      </div>
    );
  }

  const chartRows = aggregateResultChartRows(rows, numericColumn.id, labelColumn?.id).slice(0, 12);
  const histogramRows = numericColumn.synthetic === "rowCount"
    ? chartRows
    : aggregateResultHistogramRows(rows, numericColumn.id, i18n.locale).slice(0, 12);
  const visibleRows = chartType === "histogram" ? histogramRows : chartRows;
  const maxValue = Math.max(...visibleRows.map((row) => Math.abs(row.value)), 1);
  const vegaSpec = resultChartVegaLiteSpec({
    chartType,
    label: labelColumn?.label ?? i18n.t("sqlStudio.rowNumber"),
    metric: numericColumn.label,
    rows: visibleRows
  });

  useEffect(() => {
    if (vegaCopyStatus === "idle") return undefined;
    const timer = window.setTimeout(() => setVegaCopyStatus("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [vegaCopyStatus]);

  async function copyVegaSpec() {
    try {
      await copyTextToClipboard(JSON.stringify(vegaSpec, null, 2));
      setVegaCopyStatus("copied");
    } catch {
      setVegaCopyStatus("failed");
    }
  }
  const vegaCopyLabel = vegaCopyStatus === "copied"
    ? i18n.t("sqlStudio.result.chartVegaCopied")
    : vegaCopyStatus === "failed"
      ? i18n.t("sqlStudio.result.chartVegaCopyFailed")
      : i18n.t("sqlStudio.result.copyVegaSpec");
  const vegaCopyIcon = vegaCopyStatus === "copied" ? "tick" : vegaCopyStatus === "failed" ? "error" : "clipboard";
  const vegaSpecJson = JSON.stringify(vegaSpec, null, 2);

  return (
    <div className={`sql-studio-result-chart is-${chartType}`}>
      <header>
        <span>
          <strong>{i18n.t("sqlStudio.result.chartTitle")}</strong>
          <small>{i18n.t("sqlStudio.result.chartSubtitle", { value: numericColumn.label, label: labelColumn?.label ?? i18n.t("sqlStudio.rowNumber") })}</small>
        </span>
        <div className="sql-studio-result-chart-controls">
          <ResultChartTypeControl chartType={chartType} onChartTypeChange={setChartType} />
          <ResultChartColumnMenu
            columns={numericColumns}
            icon="timeline-bar-chart"
            label={i18n.t("sqlStudio.result.chartMetric")}
            selectedColumnId={numericColumn.id}
            onSelect={setNumericColumnId}
          />
          {labelColumn ? (
            <ResultChartColumnMenu
              columns={labelColumns}
              icon="group-objects"
              label={i18n.t("sqlStudio.result.chartDimension")}
              selectedColumnId={labelColumn.id}
              onSelect={setLabelColumnId}
            />
          ) : null}
          <Tag minimal>{i18n.t("sqlStudio.result.chartPreviewRows", { count: chartRows.length })}</Tag>
          <Popover
            content={(
              <div className="sql-studio-result-vega-panel">
                <header>
                  <span>
                    <strong>{i18n.t("sqlStudio.result.vegaSpecTitle")}</strong>
                    <small>{i18n.t("sqlStudio.result.vegaSpecDescription")}</small>
                  </span>
                  <Button icon={vegaCopyIcon} small onClick={() => void copyVegaSpec()}>{vegaCopyLabel}</Button>
                </header>
                <pre>{vegaSpecJson}</pre>
              </div>
            )}
            isOpen={vegaSpecOpen}
            placement="bottom-end"
            onInteraction={setVegaSpecOpen}
          >
            <Button icon="code" minimal small onClick={() => setVegaSpecOpen((open) => !open)}>
              {i18n.t("sqlStudio.result.viewVegaSpec")}
            </Button>
          </Popover>
          <Button icon={vegaCopyIcon} minimal small onClick={() => void copyVegaSpec()}>
            {vegaCopyLabel}
          </Button>
        </div>
      </header>
      {chartType === "pie" ? (
        <ResultPieChart rows={chartRows} />
      ) : (
        <div className="sql-studio-result-chart-bars">
          {visibleRows.map((row, index) => (
            <div
              className="sql-studio-result-chart-row"
              key={`${row.label}-${index}`}
              style={{ "--sql-studio-chart-value": `${Math.max(3, (Math.abs(row.value) / maxValue) * 100)}%` } as CSSProperties}
            >
              <span title={row.label}>{row.label}</span>
              <div>
                <i />
              </div>
              <strong>{i18n.number(row.value)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ResultPieChart({ rows }: { rows: Array<{ label: string; value: number }> }) {
  const i18n = useI18n();
  const total = Math.max(rows.reduce((sum, row) => sum + Math.abs(row.value), 0), 1);
  let offset = 0;
  const segments = rows.map((row, index) => {
    const start = offset;
    const size = (Math.abs(row.value) / total) * 100;
    offset += size;
    return {
      color: resultChartSegmentColor(index),
      end: offset,
      label: row.label,
      start,
      value: row.value
    };
  });
  const background = segments.length
    ? `conic-gradient(${segments.map((segment) => `${segment.color} ${segment.start}% ${segment.end}%`).join(", ")})`
    : "#edf2f7";
  return (
    <div className="sql-studio-result-chart-pie">
      <div aria-hidden="true" className="sql-studio-result-chart-pie-donut" style={{ background }} />
      <div className="sql-studio-result-chart-pie-legend">
        {segments.map((segment) => (
          <div className="sql-studio-result-chart-pie-row" key={segment.label}>
            <i style={{ background: segment.color }} />
            <span title={segment.label}>{segment.label}</span>
            <strong>{i18n.number(segment.value)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function ResultChartTypeControl({
  chartType,
  onChartTypeChange
}: {
  chartType: SqlStudioResultChartType;
  onChartTypeChange: (chartType: SqlStudioResultChartType) => void;
}) {
  const i18n = useI18n();
  const options: Array<{
    id: SqlStudioResultChartType;
    icon: "timeline-bar-chart" | "timeline-line-chart" | "scatter-plot" | "pie-chart" | "vertical-bar-chart-desc";
    label: string;
  }> = [
    { id: "bar", icon: "timeline-bar-chart", label: i18n.t("sqlStudio.result.chartTypeBar") },
    { id: "line", icon: "timeline-line-chart", label: i18n.t("sqlStudio.result.chartTypeLine") },
    { id: "scatter", icon: "scatter-plot", label: i18n.t("sqlStudio.result.chartTypeScatter") },
    { id: "pie", icon: "pie-chart", label: i18n.t("sqlStudio.result.chartTypePie") },
    { id: "histogram", icon: "vertical-bar-chart-desc", label: i18n.t("sqlStudio.result.chartTypeHistogram") }
  ];
  return (
    <div className="sql-studio-result-chart-type" aria-label={i18n.t("sqlStudio.result.chartType")} role="group">
      {options.map((option) => (
        <button
          aria-pressed={chartType === option.id}
          key={option.id}
          title={option.label}
          type="button"
          onClick={() => onChartTypeChange(option.id)}
        >
          <Icon icon={option.icon} />
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

function ResultChartColumnMenu({
  columns,
  icon,
  label,
  selectedColumnId,
  onSelect
}: {
  columns: SqlStudioResultChartColumn[];
  icon: "group-objects" | "timeline-bar-chart";
  label: string;
  selectedColumnId: string;
  onSelect: (columnId: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const selectedColumn = columns.find((column) => column.id === selectedColumnId) ?? columns[0];
  if (!selectedColumn) return null;
  return (
    <Popover
      content={
        <Menu className="sql-studio-result-chart-menu">
          {columns.map((column) => (
            <MenuItem
              icon={column.id === selectedColumn.id ? "tick" : "blank"}
              key={column.id}
              label={`${typeGlyph(column.type)} ${column.type}`}
              text={column.label}
              onClick={() => {
                onSelect(column.id);
                setMenuOpen(false);
              }}
            />
          ))}
        </Menu>
      }
      isOpen={menuOpen}
      placement="bottom-end"
      onInteraction={setMenuOpen}
    >
      <Button aria-expanded={menuOpen} icon={icon} rightIcon="caret-down" small onClick={() => setMenuOpen((open) => !open)}>
        <span className="sql-studio-result-chart-control-label">{label}</span>
        <span>{selectedColumn.label}</span>
      </Button>
    </Popover>
  );
}
