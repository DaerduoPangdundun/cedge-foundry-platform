import type { PlatformObjectRecord, PlatformObjectTimeSeriesValueSelection } from "#shared/objects";
import { mapTimeSeriesValueAt } from "../time/mapTimeSeries";
import type { MapTimeExtent } from "../time/mapTime";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";

export type MapHistogramFilterMode = "include" | "exclude";

type DateHistogramBinning = "year" | "year-month" | "quarter" | "month" | "day";

export type MapHistogramBinning =
  | "none"
  | "equal-size"
  | "logarithmic"
  | DateHistogramBinning;

export type MapHistogramMatch =
  | { kind: "exact"; valueKey: string }
  | { kind: "empty" }
  | {
      kind: "numeric-range";
      min: number;
      max: number;
      includeMin: boolean;
      includeMax: boolean;
    }
  | { kind: "date-bin"; mode: DateHistogramBinning; valueKey: string };

export type MapHistogramFilter = {
  id: string;
  mode: MapHistogramFilterMode;
  objectTypeId: string;
  propertyId: string;
  propertyLabel: string;
  matches?: MapHistogramMatch[];
  values: string[];
  valueLabels: string[];
  timeSeries?: true;
};

export type MapHistogramRow = {
  id: string;
  sectionId: string;
  objectTypeId: string;
  propertyId: string;
  propertyLabel: string;
  valueKey: string;
  valueLabel: string;
  sortValue: string | number;
  match: MapHistogramMatch;
  count: number;
  selectedCount: number;
  selections: MapSelection[];
  timeSeries?: true;
};

export type MapHistogramSection = {
  id: string;
  objectTypeId: string;
  objectTypeLabel: string;
  propertyId: string;
  propertyLabel: string;
  binning?: MapHistogramBinning;
  binningOptions?: MapHistogramBinning[];
  rows: MapHistogramRow[];
  timeSeries?: true;
};

const OBJECT_TYPE_PROPERTY_ID = "__objectType";
const SELECTED_OBJECT_PROPERTY_ID = "__selectedObject";

export function mapHistogramFiltersFromRows(
  rows: MapHistogramRow[],
  mode: MapHistogramFilterMode
): MapHistogramFilter[] {
  const grouped = new Map<string, MapHistogramRow[]>();
  for (const row of rows) {
    const current = grouped.get(row.sectionId) ?? [];
    current.push(row);
    grouped.set(row.sectionId, current);
  }
  return [...grouped.values()].map((group) => {
    const first = group[0]!;
    return {
      id: `${mode}:${first.sectionId}`,
      mode,
      objectTypeId: first.propertyId === OBJECT_TYPE_PROPERTY_ID ? "*" : first.objectTypeId,
      propertyId: first.propertyId,
      propertyLabel: first.propertyLabel,
      matches: group.map((row) => row.match),
      values: [...new Set(group.map((row) => row.valueKey))],
      valueLabels: [...new Set(group.map((row) => row.valueLabel))],
      ...(first.timeSeries ? { timeSeries: first.timeSeries } : {})
    };
  });
}

export function mapHistogramFiltersFromSelections(
  selections: MapSelection[],
  propertyLabel: string
): MapHistogramFilter[] {
  if (!selections.length) return [];
  const unique = new Map(selections.map((selection) => [
    `${selection.objectTypeId}:${selection.objectId}`,
    selection
  ]));
  const selected = [...unique.values()];
  const labels = selected.slice(0, 5).map((selection) => selection.displayName);
  if (selected.length > 5) labels.push(`+${selected.length - 5}`);
  return [{
    id: `include:*:${SELECTED_OBJECT_PROPERTY_ID}`,
    mode: "include",
    objectTypeId: "*",
    propertyId: SELECTED_OBJECT_PROPERTY_ID,
    propertyLabel,
    values: selected.map((selection) => histogramValueKey(
      `${selection.objectTypeId}:${selection.objectId}`
    )),
    valueLabels: labels
  }];
}

export function mergeMapHistogramFilters(
  current: MapHistogramFilter[],
  incoming: MapHistogramFilter[]
): MapHistogramFilter[] {
  const incomingSections = new Set(
    incoming.map(mapHistogramFilterSectionKey)
  );
  return [
    ...current.filter((filter) => !incomingSections.has(
      mapHistogramFilterSectionKey(filter)
    )),
    ...incoming
  ];
}

function mapHistogramFilterSectionKey(filter: MapHistogramFilter): string {
  return `${filter.objectTypeId}:${filter.propertyId}:${filter.timeSeries ? "time-series" : "property"}`;
}

export function mapHistogramRecordVisible(
  objectTypeId: string,
  record: PlatformObjectRecord | undefined,
  filters: MapHistogramFilter[],
  timeSeriesSelection?: PlatformObjectTimeSeriesValueSelection
): boolean {
  if (!record) return false;
  return filters.every((filter) => {
    if (filter.objectTypeId !== "*" && filter.objectTypeId !== objectTypeId) return true;
    const value = filter.propertyId === OBJECT_TYPE_PROPERTY_ID
      ? objectTypeId
      : filter.propertyId === SELECTED_OBJECT_PROPERTY_ID
        ? `${objectTypeId}:${record.objectId}`
        : filter.timeSeries && timeSeriesSelection
          ? mapHistogramTimeSeriesValue(
            record.timeSeries?.properties[filter.propertyId] ?? [],
            timeSeriesSelection
          )
          : record.properties[filter.propertyId];
    const matches = filter.matches?.length
      ? filter.matches.some((match) => histogramMatchValue(match, value))
      : filter.values.includes(histogramValueKey(value));
    return filter.mode === "include" ? matches : !matches;
  });
}

function mapHistogramTimeSeriesValue(
  samples: NonNullable<PlatformObjectRecord["timeSeries"]>["properties"][string],
  selection: PlatformObjectTimeSeriesValueSelection
): number | undefined {
  const sample = mapTimeSeriesValueAt(samples, Date.parse(selection.selectedTime));
  if (!sample) return undefined;
  const timestamp = Date.parse(sample.timestamp);
  if (selection.rangeStart && timestamp < Date.parse(selection.rangeStart)) return undefined;
  if (selection.rangeEnd && timestamp > Date.parse(selection.rangeEnd)) return undefined;
  return sample.value;
}

export function mapHistogramFilteredPointKeys(
  layers: MapLayerState[],
  filters: MapHistogramFilter[],
  timeSeriesSelection?: PlatformObjectTimeSeriesValueSelection
): Set<string> {
  const filtered = new Set<string>();
  if (!filters.length) return filtered;
  for (const layer of layers) {
    const records = new Map(layer.records.map((record) => [record.objectId, record]));
    for (const point of layer.points) {
      if (!mapHistogramRecordVisible(
        layer.objectType.id,
        records.get(point.objectId),
        filters,
        timeSeriesSelection
      )) {
        filtered.add(`${point.objectTypeId}:${point.objectId}:${point.bindingId}`);
      }
    }
  }
  return filtered;
}

export function mapHistogramTimeSeriesSelection(
  selectedTime: number | null,
  timeRange: MapTimeExtent | null
): PlatformObjectTimeSeriesValueSelection | undefined {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return undefined;
  if (timeRange && (selectedTime < timeRange.start || selectedTime > timeRange.end)) return undefined;
  return {
    selectedTime: new Date(selectedTime).toISOString(),
    ...(timeRange ? {
      rangeStart: new Date(timeRange.start).toISOString(),
      rangeEnd: new Date(timeRange.end).toISOString()
    } : {})
  };
}

export function mapSelectionKey(selection: MapSelection): string {
  return `${selection.objectTypeId}:${selection.objectId}:${selection.bindingId}`;
}

export function histogramValueKey(value: unknown): string {
  if (value === null || value === undefined) return "null:";
  return `${typeof value}:${String(value)}`;
}

export function compareHistogramValue(
  left: MapHistogramRow,
  right: MapHistogramRow
): number {
  if (typeof left.sortValue === "number" && typeof right.sortValue === "number") {
    return left.sortValue - right.sortValue;
  }
  return String(left.sortValue).localeCompare(String(right.sortValue));
}

function histogramMatchValue(match: MapHistogramMatch, value: unknown): boolean {
  if (match.kind === "empty") {
    return value === null || value === undefined || value === "";
  }
  if (match.kind === "exact") return histogramValueKey(value) === match.valueKey;
  if (match.kind === "numeric-range") {
    if (typeof value !== "number" || !Number.isFinite(value)) return false;
    const aboveMin = match.includeMin ? value >= match.min : value > match.min;
    const belowMax = match.includeMax ? value <= match.max : value < match.max;
    return aboveMin && belowMax;
  }
  const date = parseHistogramDate(value);
  return date ? dateBinKey(date, match.mode) === match.valueKey : false;
}

function parseHistogramDate(value: unknown): Date | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateBinKey(date: Date, mode: DateHistogramBinning): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (mode === "year") return String(year);
  if (mode === "year-month" || mode === "month") {
    return `${year}-${String(month + 1).padStart(2, "0")}`;
  }
  if (mode === "quarter") return `${year}-Q${Math.floor(month / 3) + 1}`;
  return date.toISOString().slice(0, 10);
}
