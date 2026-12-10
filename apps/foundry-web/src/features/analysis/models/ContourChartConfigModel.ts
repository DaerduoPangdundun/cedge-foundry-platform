import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourChartConfig = {
  xColumnId: string | null;
  yColumnId: string;
  segmentColumnId: string | null;
  chartType: "bar" | "line" | "scatter";
  sortOrder: "x-ascending" | "x-descending" | "count-ascending" | "count-descending" | "custom";
  overlayOpen: boolean;
  overlayYColumnId: string;
};

export function readContourChartConfig(value: unknown): ContourChartConfig | undefined {
  if (!value || typeof value !== "object") return undefined;
  const c = value as Record<string, unknown>;
  if (!(typeof c.xColumnId === "string" || c.xColumnId === null)
    || typeof c.yColumnId !== "string"
    || !(typeof c.segmentColumnId === "string" || c.segmentColumnId === null)
    || !["bar", "line", "scatter"].includes(String(c.chartType))
    || !["x-ascending", "x-descending", "count-ascending", "count-descending", "custom"].includes(String(c.sortOrder))
    || typeof c.overlayOpen !== "boolean" || typeof c.overlayYColumnId !== "string") return undefined;
  return c as ContourChartConfig;
}

// Group by the pair of source values, before sorting or rendering. JSON tuple
// keys keep blank values and text containing separators distinct.
export function contourSegmentedChartRows(
  table: DatasetPreviewTable, xColumnId: string | null, yColumnId: string, segmentColumnId: string | null
) {
  if (!xColumnId || !table.columns.some(c => c.id === xColumnId)
    || (segmentColumnId && !table.columns.some(c => c.id === segmentColumnId))) return [];
  const groups = new Map<string, { value: string; xValue: string; segmentValue: string | null; count: number; values: Set<string> }>();
  for (const row of table.rows) {
    const x = String(row[xColumnId] ?? "");
    const segment = segmentColumnId ? String(row[segmentColumnId] ?? "") : null;
    const key = JSON.stringify([x, segment]);
    const group = groups.get(key) ?? {
      value: segment === null ? x || "(blank)" : `${x || "(blank)"} / ${segment || "(blank)"}`,
      xValue: x, segmentValue: segment,
      count: 0, values: new Set<string>()
    };
    group.count += 1;
    const y = String(row[yColumnId] ?? "").trim();
    if (y) group.values.add(y);
    groups.set(key, group);
  }
  const rows = [...groups.values()].map(g => ({ value: g.value, xValue: g.xValue, segmentValue: g.segmentValue, count: yColumnId === "row-count" ? g.count : g.values.size }));
  const max = Math.max(1, ...rows.map(r => r.count));
  return rows.map(r => ({ ...r, percentage: Math.max(8, r.count / max * 100) }));
}
