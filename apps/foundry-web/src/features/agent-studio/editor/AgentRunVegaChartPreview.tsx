import { VegaEmbed } from "react-vega";
import type { VisualizationSpec } from "vega-embed";

export type VegaChartArtifact = {
  kind?: unknown;
  title?: unknown;
  mark?: unknown;
  xField?: unknown;
  yField?: unknown;
  colorField?: unknown;
  data?: unknown;
  columns?: unknown;
  spec?: unknown;
};

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function objectRows(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.map(recordValue).filter((row) => Object.keys(row).length > 0)
    : [];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function compactCellValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function distinctChartValueCount(rows: Array<Record<string, unknown>>, field: string): number {
  return new Set(rows.map((row) => compactCellValue(row[field])).filter(Boolean)).size;
}

function fallbackVegaSpec(chart: VegaChartArtifact): Record<string, unknown> {
  const rows = objectRows(chart.data).slice(0, 80);
  const xField = stringValue(chart.xField);
  const yField = stringValue(chart.yField);
  const colorField = stringValue(chart.colorField);
  if (!rows.length || !xField || !yField) return {};
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    title: stringValue(chart.title) || `${yField} by ${xField}`,
    data: { values: rows },
    mark: stringValue(chart.mark) || "bar",
    encoding: {
      x: { field: xField, type: "nominal", axis: { labelAngle: -35 } },
      y: { field: yField, type: "quantitative" },
      ...(colorField ? { color: { field: colorField, type: "nominal" } } : {}),
      tooltip: stringArray(chart.columns).map((column) => ({ field: column, type: "nominal" }))
    }
  };
}

function responsiveVegaSpec(chart: VegaChartArtifact): VisualizationSpec | null {
  const artifactSpec = recordValue(chart.spec);
  const baseSpec = Object.keys(artifactSpec).length ? artifactSpec : fallbackVegaSpec(chart);
  if (!Object.keys(baseSpec).length) return null;
  const rows = objectRows(chart.data);
  const xField = stringValue(chart.xField);
  const yField = stringValue(chart.yField);
  const colorField = stringValue(chart.colorField);
  const horizontal = recordValue(recordValue(baseSpec.encoding).y).field === xField &&
    recordValue(recordValue(baseSpec.encoding).x).field === yField;
  const xCount = xField ? distinctChartValueCount(rows, xField) : rows.length;
  const colorCount = colorField ? distinctChartValueCount(rows, colorField) : 0;
  const chartWidth = Math.max(640, Math.min(1800, (horizontal ? 580 : xCount * 54) + Math.min(colorCount, 8) * 18));
  const chartHeight = Math.max(280, Math.min(520, horizontal ? rows.length * 28 + 96 : 300));
  return {
    ...baseSpec,
    width: chartWidth,
    height: chartHeight,
    autosize: { type: "pad", contains: "padding", resize: true },
    config: {
      ...(recordValue(baseSpec.config)),
      view: { stroke: null },
      axis: {
        labelFont: "Inter, Arial, sans-serif",
        titleFont: "Inter, Arial, sans-serif",
        labelColor: "#526271",
        titleColor: "#202b33",
        gridColor: "#dce2e8"
      },
      legend: {
        labelFont: "Inter, Arial, sans-serif",
        titleFont: "Inter, Arial, sans-serif"
      }
    }
  } as VisualizationSpec;
}

export function AgentRunVegaChartPreview({ chart }: { chart: VegaChartArtifact }) {
  const spec = responsiveVegaSpec(chart);
  if (!spec) return null;
  return (
    <div className="agent-studio-editor__vega-chart">
      <VegaEmbed options={{ actions: false, renderer: "svg" }} spec={spec} />
    </div>
  );
}
