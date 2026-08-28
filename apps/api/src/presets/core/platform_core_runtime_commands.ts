import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_AGENT_COMMANDS_TOOL,
  PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL,
  PLATFORM_AGENT_QUERY_OBJECTS_TOOL
} from "./platform_core_runtime_seed.js";
import {
  firstStringValue,
  numericValue,
  queryFromAgentInput,
  recordArray,
  recordValue,
  stringArrayValue,
  stringValue,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

const VISUALIZE_WITH_VEGA_COMMAND_ID = "visualize_with_vega";
const PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME = "agent.inspect_excel";
const CHART_COMMAND_PATTERN = /vega|visuali[sz]e|chart|plot|graph|bar|line|可视化|图表|绘图|画图/i;

type VegaChartMark = "bar" | "line" | "area" | "point";

interface VegaChartDataset {
  rows: Record<string, unknown>[];
  columns: string[];
  source: "input" | "previous_tool";
}

interface VegaChartFields {
  rows: Record<string, unknown>[];
  columns: string[];
  xField: string;
  yField: string;
  colorField?: string;
}

function configuredCommandsFromAgentInput(record: Record<string, unknown>): Record<string, unknown>[] {
  const config = recordValue(record.toolConfig);
  return [
    ...recordArray(config.commands),
    ...recordArray(record.commands)
  ];
}

function commandRecordId(command: Record<string, unknown>): string | undefined {
  return firstStringValue(command.commandId, command.id);
}

function shouldRunVegaCommand(record: Record<string, unknown>): boolean {
  const requested = firstStringValue(
    record.commandId,
    record.command,
    record.title,
    record.query,
    record.message
  ) ?? "";
  if (requested === VISUALIZE_WITH_VEGA_COMMAND_ID) return true;
  const config = recordValue(record.toolConfig);
  const configured = configuredCommandsFromAgentInput(record);
  const configuredVega = configured.some((command) => commandRecordId(command) === VISUALIZE_WITH_VEGA_COMMAND_ID);
  const activeVega = stringValue(config.activeCommandId) === VISUALIZE_WITH_VEGA_COMMAND_ID;
  return (configuredVega || activeVega || !configured.length) && CHART_COMMAND_PATTERN.test(requested);
}

function recordsToChartRows(value: unknown): Record<string, unknown>[] {
  return recordArray(value).map((record) => {
    const properties = recordValue(record.properties);
    return {
      ...properties,
      ...(stringValue(record.objectId) ? { objectId: stringValue(record.objectId) } : {}),
      ...(stringValue(record.displayName) ? { displayName: stringValue(record.displayName) } : {})
    };
  });
}

function chartRowsFromPreview(preview: Record<string, unknown>): Record<string, unknown>[] {
  const rows = recordArray(preview.rows);
  if (rows.length) return rows;
  const records = recordsToChartRows(preview.records);
  if (records.length) return records;
  for (const sheet of recordArray(preview.sheets)) {
    const sheetRows = recordArray(sheet.rows);
    if (sheetRows.length) return sheetRows;
    const windowRows = recordArray(recordValue(sheet.rowWindow).rows);
    if (windowRows.length) return windowRows;
  }
  return [];
}

function distinctNonEmptyValueCount(rows: Record<string, unknown>[], column: string): number {
  return new Set(rows.map((row) => String(row[column] ?? "").trim()).filter(Boolean)).size;
}

function chartDatasetScore(rows: Record<string, unknown>[], columns: string[]): number {
  const preferredColumns = orderedChartColumns(rows, columns);
  const numericColumns = preferredColumns.filter((column) => columnHasNumericValues(rows, column));
  const dimensionColumns = preferredColumns.filter((column) =>
    !numericColumns.includes(column) &&
    columnHasStringValues(rows, column) &&
    distinctNonEmptyValueCount(rows, column) > 1
  );
  let score = Math.min(rows.length, 100);
  if (rows.length > 1) score += 200;
  if (numericColumns.length) score += 60;
  if (dimensionColumns.length) score += 100;
  if (preferredColumns.some((column) => columnLooksTemporal(rows, column))) score += 25;
  if (preferredColumns.some((column) => /product|category|customer|segment|region|country/i.test(column))) score += 20;
  if (rows.length === 1 && numericColumns.length === 1 && !dimensionColumns.length) score -= 300;
  return score;
}

function previousToolDataset(record: Record<string, unknown>): VegaChartDataset | null {
  const previousToolCalls = recordArray(record.previousToolCalls);
  let best: { dataset: VegaChartDataset; score: number } | null = null;
  for (const [index, call] of previousToolCalls.entries()) {
    if (![PLATFORM_AGENT_QUERY_OBJECTS_TOOL.name, PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME].includes(stringValue(call.name) ?? "")) continue;
    const preview = recordValue(call.resultPreview);
    const rows = chartRowsFromPreview(preview);
    if (!rows.length) continue;
    const dataset = {
      rows,
      columns: stringArrayValue(preview.columns),
      source: "previous_tool"
    } satisfies VegaChartDataset;
    const score = chartDatasetScore(rows, dataset.columns) + index / 1000;
    if (!best || score > best.score) best = { dataset, score };
  }
  return best?.dataset ?? null;
}

function chartDatasetFromCommandInput(record: Record<string, unknown>): VegaChartDataset | null {
  const directRows = recordArray(record.rows);
  if (directRows.length) {
    return {
      rows: directRows,
      columns: stringArrayValue(record.columns),
      source: "input"
    };
  }
  const dataRows = recordArray(record.data);
  if (dataRows.length) {
    return {
      rows: dataRows,
      columns: stringArrayValue(record.columns),
      source: "input"
    };
  }
  const data = recordValue(record.data);
  const values = recordArray(data.values);
  if (values.length) {
    return {
      rows: values,
      columns: stringArrayValue(record.columns),
      source: "input"
    };
  }
  const resultPreview = recordValue(record.resultPreview);
  const previewRows = chartRowsFromPreview(resultPreview);
  if (previewRows.length) {
    return {
      rows: previewRows,
      columns: stringArrayValue(resultPreview.columns),
      source: "input"
    };
  }
  return previousToolDataset(record);
}

function orderedChartColumns(rows: Record<string, unknown>[], preferredColumns: string[]): string[] {
  const seen = new Set<string>();
  const columns: string[] = [];
  for (const column of preferredColumns) {
    if (!seen.has(column)) {
      seen.add(column);
      columns.push(column);
    }
  }
  for (const row of rows) {
    for (const column of Object.keys(row)) {
      if (seen.has(column)) continue;
      seen.add(column);
      columns.push(column);
    }
  }
  return columns;
}

function columnHasNumericValues(rows: Record<string, unknown>[], column: string): boolean {
  return rows.some((row) => numericValue(row[column]) !== null);
}

function columnHasStringValues(rows: Record<string, unknown>[], column: string): boolean {
  return rows.some((row) => typeof row[column] === "string" && Boolean(String(row[column]).trim()));
}

function columnLooksTemporal(rows: Record<string, unknown>[], column: string): boolean {
  if (/date|time|month|year|day/i.test(column)) return true;
  return rows.some((row) => typeof row[column] === "string" && /^\d{4}-\d{2}-\d{2}/.test(String(row[column])));
}

function columnLooksLikeIdentifier(column: string): boolean {
  return /(^id$|_id$|Id$|objectId|order_id|orderId|order_number|orderNumber)/.test(column);
}

function columnLooksLikeSyntheticIndex(column: string): boolean {
  return /^(row(number|index)?|index|序号|行号)$/i.test(column.trim());
}

function dimensionFieldScore(rows: Record<string, unknown>[], column: string): number {
  if (columnLooksLikeIdentifier(column) || columnLooksLikeSyntheticIndex(column)) return -1000;
  let score = 0;
  if (/category|segment|type|class|类别|分类|类型/i.test(column)) score += 100;
  if (/name|title|名称/i.test(column)) score += 30;
  const distinct = distinctNonEmptyValueCount(rows, column);
  if (distinct > 1 && distinct < rows.length) score += 25;
  return score;
}

function numericFieldScore(column: string): number {
  if (columnLooksLikeIdentifier(column) || columnLooksLikeSyntheticIndex(column)) return -1000;
  let score = 0;
  if (/amount|total|sum|revenue|sales|cost|price|value|金额|总额|合计|采购额|价格/i.test(column)) score += 100;
  if (/quantity|count|qty|数量|采购量/i.test(column)) score += 30;
  return score;
}

function colorFieldScore(rows: Record<string, unknown>[], column: string): number {
  const distinct = distinctNonEmptyValueCount(rows, column);
  if (distinct <= 1 || distinct > 8 || distinct >= rows.length) return -1;
  if (columnLooksLikeIdentifier(column)) return -1;
  let score = 20 - distinct;
  if (/category|segment|type|status|region|country|customer/i.test(column)) score += 20;
  return score;
}

function normalizeSingleMetricRow(rows: Record<string, unknown>[], columns: string[]): VegaChartFields | null {
  if (rows.length !== 1) return null;
  const numericColumns = columns.filter((column) => numericValue(rows[0]?.[column]) !== null);
  if (numericColumns.length < 2) return null;
  return {
    rows: numericColumns.map((column) => ({
      metric: column,
      value: numericValue(rows[0]?.[column]) ?? 0
    })),
    columns: ["metric", "value"],
    xField: "metric",
    yField: "value"
  };
}

function chooseVegaChartFields(
  rows: Record<string, unknown>[],
  columns: string[],
  record: Record<string, unknown>
): VegaChartFields | null {
  const preferredColumns = orderedChartColumns(rows, columns)
    .filter((column) => !columnLooksLikeSyntheticIndex(column));
  if (!rows.length || !preferredColumns.length) return null;
  const explicitX = stringValue(record.xField);
  const explicitY = stringValue(record.yField);
  const explicitColor = stringValue(record.colorField) ?? stringValue(record.seriesField);
  if (!explicitX && !explicitY) {
    const metricChart = normalizeSingleMetricRow(rows, preferredColumns);
    if (metricChart) return metricChart;
  }
  const dimensionColumns = preferredColumns
    .filter((column) => columnHasStringValues(rows, column) && !columnHasNumericValues(rows, column))
    .map((column, index) => ({ column, index, score: dimensionFieldScore(rows, column) }))
    .sort((left, right) => right.score - left.score || left.index - right.index);
  const numericColumns = preferredColumns
    .filter((column) => columnHasNumericValues(rows, column))
    .map((column, index) => ({ column, index, score: numericFieldScore(column) }))
    .sort((left, right) => right.score - left.score || left.index - right.index);
  const xField = explicitX
    ?? preferredColumns.find((column) => columnLooksTemporal(rows, column))
    ?? dimensionColumns[0]?.column
    ?? preferredColumns[0];
  const yField = explicitY
    ?? numericColumns.find(({ column }) => column !== xField)?.column
    ?? numericColumns[0]?.column;
  if (!xField || !yField) return null;
  if (xField === yField) return null;
  const colorCandidates = preferredColumns
    .filter((column) => column !== xField && column !== yField && columnHasStringValues(rows, column))
    .map((column) => ({ column, score: colorFieldScore(rows, column) }))
    .filter((candidate) => candidate.score >= 0)
    .sort((left, right) => right.score - left.score);
  const colorField = explicitColor ?? colorCandidates[0]?.column;
  return {
    rows,
    columns: preferredColumns,
    xField,
    yField,
    ...(colorField ? { colorField } : {})
  };
}

function chartMark(value: unknown): VegaChartMark {
  const mark = stringValue(value)?.toLowerCase();
  return mark === "line" || mark === "area" || mark === "point" ? mark : "bar";
}

function createVegaSpec(fields: VegaChartFields, title: string, mark: VegaChartMark): Record<string, unknown> {
  const tooltip = fields.columns.map((column) => ({
    field: column,
    type: columnHasNumericValues(fields.rows, column) ? "quantitative" : "nominal"
  }));
  const horizontalBar = mark === "bar" &&
    columnHasStringValues(fields.rows, fields.xField) &&
    !columnHasNumericValues(fields.rows, fields.xField) &&
    !columnLooksTemporal(fields.rows, fields.xField);
  const aggregateMeasure = mark === "bar" && distinctNonEmptyValueCount(fields.rows, fields.xField) < fields.rows.length;
  const xType = columnLooksTemporal(fields.rows, fields.xField) ? "temporal" : "nominal";
  if (horizontalBar) {
    return {
      $schema: "https://vega.github.io/schema/vega-lite/v5.json",
      title,
      data: {
        values: fields.rows
      },
      mark: { type: mark, tooltip: true },
      encoding: {
        y: { field: fields.xField, type: "nominal", sort: "-x", title: fields.xField },
        x: { field: fields.yField, type: "quantitative", title: fields.yField, ...(aggregateMeasure ? { aggregate: "sum" } : {}) },
        ...(fields.colorField ? { color: { field: fields.colorField, type: "nominal" } } : {}),
        tooltip
      }
    };
  }
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    title,
    data: {
      values: fields.rows
    },
    mark: { type: mark, tooltip: true },
    encoding: {
      x: { field: fields.xField, type: xType },
      y: { field: fields.yField, type: "quantitative", ...(aggregateMeasure ? { aggregate: "sum" } : {}) },
      ...(fields.colorField ? { color: { field: fields.colorField, type: "nominal" } } : {}),
      tooltip
    }
  };
}

function createVegaCommandToolRun(input: unknown): PlatformToolRun {
  const record = recordValue(input);
  const dataset = chartDatasetFromCommandInput(record);
  if (!dataset) {
    return {
      tool: PLATFORM_AGENT_COMMANDS_TOOL,
      call: toolCall(PLATFORM_AGENT_COMMANDS_TOOL, input, "Vega visualization requires rows from a SQL or object query tool result."),
      result: {
        ok: false,
        supported: true,
        commandId: VISUALIZE_WITH_VEGA_COMMAND_ID,
        error: "chart data unavailable",
        reason: "Run the SQL/object query tool first, or pass rows/data into the command."
      }
    };
  }
  const fields = chooseVegaChartFields(dataset.rows, dataset.columns, record);
  if (!fields) {
    return {
      tool: PLATFORM_AGENT_COMMANDS_TOOL,
      call: toolCall(PLATFORM_AGENT_COMMANDS_TOOL, input, "Vega visualization could not infer chart fields from the tool result."),
      result: {
        ok: false,
        supported: true,
        commandId: VISUALIZE_WITH_VEGA_COMMAND_ID,
        rows: dataset.rows.slice(0, 20),
        columns: orderedChartColumns(dataset.rows, dataset.columns),
        error: "chart fields unavailable"
      }
    };
  }
  const mark = chartMark(record.mark ?? record.chartType);
  const title = stringValue(record.title)
    ?? `${fields.yField} by ${fields.xField}${fields.colorField ? ` and ${fields.colorField}` : ""}`;
  const artifact = {
    kind: "vega_chart",
    commandId: VISUALIZE_WITH_VEGA_COMMAND_ID,
    title,
    mark,
    xField: fields.xField,
    yField: fields.yField,
    ...(fields.colorField ? { colorField: fields.colorField } : {}),
    columns: fields.columns,
    data: fields.rows.slice(0, 200),
    source: dataset.source,
    spec: createVegaSpec(fields, title, mark)
  };
  return {
    tool: PLATFORM_AGENT_COMMANDS_TOOL,
    call: toolCall(PLATFORM_AGENT_COMMANDS_TOOL, input, `Created Vega chart "${title}" from ${fields.rows.length} row(s).`),
    result: {
      ok: true,
      supported: true,
      commandId: VISUALIZE_WITH_VEGA_COMMAND_ID,
      commandTitle: "Visualize with Vega",
      artifact
    }
  };
}

export function createCommandsToolRun(input: unknown): PlatformToolRun {
  const record = recordValue(input);
  if (shouldRunVegaCommand(record)) return createVegaCommandToolRun(input);
  return {
    tool: PLATFORM_AGENT_COMMANDS_TOOL,
    call: toolCall(PLATFORM_AGENT_COMMANDS_TOOL, input, "Command execution is not enabled in this Agent Studio runtime."),
    result: {
      ok: false,
      supported: false,
      requiredCapability: "host_command_bridge",
      command: stringValue(record.command) ?? queryFromAgentInput(input),
      error: "host command bridge unavailable",
      reason: "Commands require an application command bridge; published functions and this source-neutral runtime do not execute host commands directly."
    }
  };
}

export function createGeotemporalToolRun(input: unknown): PlatformToolRun {
  const record = recordValue(input);
  return {
    tool: PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL,
    call: toolCall(PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL, input, "No geotemporal series provider is configured for this runtime."),
    result: {
      ok: false,
      supported: false,
      requiredProvider: "geotemporal_series",
      seriesId: stringValue(record.seriesId),
      query: queryFromAgentInput(input),
      points: [],
      error: "geotemporal series provider unavailable",
      reason: "A runtime geotemporal provider must be installed before series data can be queried."
    }
  };
}
