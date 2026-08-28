import type {
  PlatformObjectAggregationBucket,
  PlatformObjectAggregationGroupBy,
  PlatformObjectFilterExpression,
  PlatformObjectTimeSeriesValueSelection
} from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import type {
  MapHistogramBinning,
  MapHistogramFilter,
  MapHistogramMatch,
  MapHistogramRow,
  MapHistogramSection
} from "./mapHistogram";
import {
  histogramValueKey,
  mapHistogramRecordVisible,
  mapSelectionKey
} from "./mapHistogram";
import type { MapLayerState, MapSelection } from "../shared/mapTypes";

const OBJECT_TYPE_PROPERTY_ID = "__objectType";
const SELECTED_OBJECT_PROPERTY_ID = "__selectedObject";

export function mapHistogramPropertyIds(layer: MapLayerState): string[] {
  return layer.objectType.properties
    .filter((property) => histogramBinningOptions(property.type).length > 0
      || ["string", "boolean"].includes(property.type.trim().toLowerCase()))
    .map((property) => property.id);
}

export function mapHistogramSources(layer: MapLayerState): Array<{
  propertyId: string;
  propertyType: string;
  timeSeries: boolean;
}> {
  return [
    ...mapHistogramPropertyIds(layer).map((propertyId) => ({
      propertyId,
      propertyType: layer.objectType.properties.find((property) => property.id === propertyId)?.type ?? "string",
      timeSeries: false
    })),
    ...(layer.objectType.timeSeriesProperties ?? [])
      .filter((definition) => definition.valueType === "number")
      .map((definition) => ({ propertyId: definition.propertyId, propertyType: "number", timeSeries: true }))
  ];
}

export function mapHistogramDefaultBinning(
  propertyType: string | undefined,
  requested: MapHistogramBinning | undefined
): MapHistogramBinning {
  const options = histogramBinningOptions(propertyType);
  if (requested && (requested === "none" || options.includes(requested))) return requested;
  return options[0] ?? "none";
}

export function mapHistogramGrouping(
  objectType: ObjectType,
  propertyId: string,
  binning: MapHistogramBinning,
  bounds?: { min: number; max: number },
  timeSeries?: PlatformObjectTimeSeriesValueSelection
): PlatformObjectAggregationGroupBy {
  if (binning === "equal-size" && bounds && bounds.max > bounds.min) {
    return {
      kind: "fixed_width",
      propertyId,
      width: (bounds.max - bounds.min) / 5,
      ...(timeSeries ? { timeSeries } : {})
    };
  }
  if (binning === "logarithmic" && bounds) {
    return {
      kind: "ranges",
      propertyId,
      ranges: logarithmicRanges(bounds.min, bounds.max),
      ...(timeSeries ? { timeSeries } : {})
    };
  }
  const property = objectType.properties.find((candidate) => candidate.id === propertyId);
  if (["year", "year-month", "quarter", "month", "day"].includes(binning)) {
    const unit = binning === "year-month"
      ? "month"
      : binning === "year" || binning === "quarter" || binning === "month" || binning === "day"
        ? binning
        : "day";
    return {
      kind: "temporal",
      propertyId,
      valueType: property?.type.trim().toLowerCase() === "date" ? "date" : "timestamp",
      unit
    };
  }
  return { kind: "values", propertyId, selection: "top", ...(timeSeries ? { timeSeries } : {}) };
}

export function mapHistogramFilterExpression(
  objectType: ObjectType,
  filters: MapHistogramFilter[],
  timeSeriesSelection?: PlatformObjectTimeSeriesValueSelection
): PlatformObjectFilterExpression | undefined | null {
  const clauses: PlatformObjectFilterExpression[] = [];
  for (const filter of filters) {
    if (filter.propertyId === OBJECT_TYPE_PROPERTY_ID) {
      const contains = filter.values.includes(histogramValueKey(objectType.id));
      if ((filter.mode === "include" && !contains) || (filter.mode === "exclude" && contains)) {
        return null;
      }
      continue;
    }
    if (filter.objectTypeId !== "*" && filter.objectTypeId !== objectType.id) continue;
    const clause = filter.propertyId === SELECTED_OBJECT_PROPERTY_ID
      ? selectedObjectClause(objectType, filter)
      : propertyFilterClause(filter, timeSeriesSelection);
    if (!clause) return null;
    clauses.push(filter.mode === "exclude" ? { kind: "not", clause } : clause);
  }
  if (!clauses.length) return undefined;
  return clauses.length === 1
    ? clauses[0]
    : { kind: "group", operator: "and", clauses };
}

export function mapHistogramSectionFromBuckets(options: {
  binning: MapHistogramBinning;
  buckets: PlatformObjectAggregationBucket[];
  layer: MapLayerState;
  locale: string;
  propertyId: string;
  propertyLabel: string;
  objectTypeLabel: string;
  selections: MapSelection[];
  selectedKeys: Set<string>;
  timeSeries?: boolean;
  timeSeriesSelection?: PlatformObjectTimeSeriesValueSelection;
}): MapHistogramSection {
  const sectionId = `${options.layer.objectType.id}:${options.propertyId}${options.timeSeries ? ":time-series" : ""}`;
  const rows = options.buckets.flatMap((bucket, index) => {
    const match = bucketMatch(bucket.key, options.binning);
    if (!match) return [];
    const selections = options.selections.filter((selection) => (
      mapHistogramRecordVisible(options.layer.objectType.id, selection.record, [{
        id: "system-bucket",
        mode: "include",
        objectTypeId: options.layer.objectType.id,
        propertyId: options.propertyId,
        propertyLabel: options.propertyLabel,
        matches: [match],
        values: [],
        valueLabels: [],
        ...(options.timeSeries ? { timeSeries: true as const } : {})
      }], options.timeSeriesSelection)
    ));
    const valueKey = bucketValueKey(bucket.key, options.binning);
    const row: MapHistogramRow = {
      id: `${sectionId}:${valueKey}`,
      sectionId,
      objectTypeId: options.layer.objectType.id,
      propertyId: options.propertyId,
      propertyLabel: options.propertyLabel,
      valueKey,
      valueLabel: bucketLabel(bucket.key, options.binning, options.locale),
      sortValue: bucketSortValue(bucket.key),
      match,
      count: bucket.objectCount,
      selectedCount: selections.filter((selection) => (
        options.selectedKeys.has(mapSelectionKey(selection))
      )).length,
      selections,
      ...(options.timeSeries ? { timeSeries: true as const } : {})
    };
    return [row];
  }).sort((left, right) => {
    if (typeof left.sortValue === "number" && typeof right.sortValue === "number") {
      return left.sortValue - right.sortValue;
    }
    return String(left.sortValue).localeCompare(String(right.sortValue));
  });
  return {
    id: sectionId,
    objectTypeId: options.layer.objectType.id,
    objectTypeLabel: options.objectTypeLabel,
    propertyId: options.propertyId,
    propertyLabel: options.propertyLabel,
    binning: options.binning,
    binningOptions: histogramBinningOptions(
      options.timeSeries
        ? "number"
        : options.layer.objectType.properties.find((property) => property.id === options.propertyId)?.type
    ),
    rows,
    ...(options.timeSeries ? { timeSeries: true as const } : {})
  };
}

export function mapLayerHistogramSelections(layer: MapLayerState): MapSelection[] {
  const records = new Map(layer.records.map((record) => [record.objectId, record]));
  return layer.points.map((point) => ({
    objectTypeId: point.objectTypeId,
    objectId: point.objectId,
    displayName: point.displayName,
    bindingId: point.bindingId,
    point,
    record: records.get(point.objectId)
  }));
}

function propertyFilterClause(
  filter: MapHistogramFilter,
  timeSeriesSelection?: PlatformObjectTimeSeriesValueSelection
): PlatformObjectFilterExpression | undefined {
  if (filter.timeSeries && !timeSeriesSelection) return undefined;
  const source = filter.timeSeries ? timeSeriesSelection : undefined;
  const term = (
    operator: "equals" | "not_has_property" | "gt" | "gte" | "lt" | "lte",
    value?: string | number | boolean
  ): PlatformObjectFilterExpression => source
    ? {
      kind: "time_series",
      propertyId: filter.propertyId,
      operator,
      ...(value === undefined ? {} : { value }),
      ...source
    }
    : {
      kind: "property",
      propertyId: filter.propertyId,
      operator,
      ...(value === undefined ? {} : { value })
    };
  const matches = filter.matches ?? [];
  const clauses: PlatformObjectFilterExpression[] = [];
  for (const match of matches) {
    if (match.kind === "empty") {
      clauses.push(term("not_has_property"));
      continue;
    }
    if (match.kind === "exact") {
      const value = parseHistogramValueKey(match.valueKey);
      if (value !== undefined) {
        clauses.push(term("equals", value));
      }
      continue;
    }
    if (match.kind === "numeric-range") {
      clauses.push({
        kind: "group",
        operator: "and",
        clauses: [
          term(match.includeMin ? "gte" : "gt", match.min),
          term(match.includeMax ? "lte" : "lt", match.max)
        ]
      });
      continue;
    }
    const range = dateMatchRange(match);
    if (range) {
      clauses.push({
        kind: "group",
        operator: "and",
        clauses: [
          { kind: "property", propertyId: filter.propertyId, operator: "gte", value: range.min },
          { kind: "property", propertyId: filter.propertyId, operator: "lt", value: range.max }
        ]
      });
    }
  }
  if (!clauses.length) return undefined;
  return clauses.length === 1
    ? clauses[0]
    : { kind: "group", operator: "or", clauses };
}

function selectedObjectClause(
  objectType: ObjectType,
  filter: MapHistogramFilter
): PlatformObjectFilterExpression | undefined {
  if (!objectType.primaryKey) return undefined;
  const prefix = `string:${objectType.id}:`;
  const objectIds = filter.values
    .filter((value) => value.startsWith(prefix))
    .map((value) => value.slice(prefix.length));
  if (!objectIds.length) return undefined;
  return {
    kind: "property",
    propertyId: objectType.primaryKey,
    operator: "in",
    value: objectIds
  };
}

function parseHistogramValueKey(key: string): string | number | boolean | undefined {
  const separator = key.indexOf(":");
  if (separator < 0) return undefined;
  const type = key.slice(0, separator);
  const raw = key.slice(separator + 1);
  if (type === "string") return raw;
  if (type === "number") {
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  }
  if (type === "boolean") return raw === "true";
  return undefined;
}

function dateMatchRange(match: Extract<MapHistogramMatch, { kind: "date-bin" }>) {
  const start = match.mode === "quarter"
    ? new Date(`${match.valueKey.slice(0, 4)}-${(Number(match.valueKey.slice(-1)) - 1) * 3 + 1}-01T00:00:00.000Z`)
    : match.mode === "year"
      ? new Date(`${match.valueKey}-01-01T00:00:00.000Z`)
      : new Date(`${match.valueKey}${match.mode === "year-month" ? "-01" : ""}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) return undefined;
  const end = new Date(start);
  if (match.mode === "year") end.setUTCFullYear(end.getUTCFullYear() + 1);
  else if (match.mode === "quarter") end.setUTCMonth(end.getUTCMonth() + 3);
  else if (match.mode === "year-month" || match.mode === "month") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCDate(end.getUTCDate() + 1);
  return { min: start.toISOString(), max: end.toISOString() };
}

function histogramBinningOptions(propertyType: string | undefined): MapHistogramBinning[] {
  const type = propertyType?.trim().toLowerCase() ?? "";
  if (["number", "double", "float", "decimal", "integer", "int", "long", "short"].includes(type)) {
    return ["none", "equal-size", "logarithmic"];
  }
  if (["datetime", "date", "timestamp", "instant"].includes(type)) {
    return ["year", "year-month", "quarter", "month", "day"];
  }
  return [];
}

function bucketMatch(key: unknown, binning: MapHistogramBinning): MapHistogramMatch | undefined {
  if (key && typeof key === "object" && "min" in key && "max" in key) {
    const range = key as { min: unknown; max: unknown };
    if (typeof range.min === "number" && typeof range.max === "number") {
      return {
        kind: "numeric-range",
        min: range.min,
        max: range.max,
        includeMin: true,
        includeMax: false
      };
    }
    if (typeof range.min === "string") {
      return {
        kind: "date-bin",
        mode: binning as Extract<MapHistogramBinning, "year" | "year-month" | "quarter" | "month" | "day">,
        valueKey: temporalValueKey(range.min, binning)
      };
    }
  }
  return key === null
    ? { kind: "empty" }
    : { kind: "exact", valueKey: histogramValueKey(key) };
}

function bucketValueKey(key: unknown, binning: MapHistogramBinning): string {
  const match = bucketMatch(key, binning);
  if (!match) return String(key);
  if (match.kind === "numeric-range") return `range:${match.min}:${match.max}:true:false`;
  if (match.kind === "date-bin") return `date:${binning}:${match.valueKey}`;
  if (match.kind === "empty") return "empty:";
  return match.valueKey;
}

function bucketLabel(key: unknown, binning: MapHistogramBinning, locale: string): string {
  if (key === null || key === undefined || key === "") return "—";
  if (key && typeof key === "object" && "min" in key && "max" in key) {
    const range = key as { min: unknown; max: unknown };
    if (typeof range.min === "number" && typeof range.max === "number") {
      return `${formatNumber(range.min)} – <${formatNumber(range.max)}`;
    }
    if (typeof range.min === "string") {
      const date = new Date(range.min);
      if (!Number.isNaN(date.getTime())) {
        if (binning === "year") return String(date.getUTCFullYear());
        if (binning === "quarter") return `${date.getUTCFullYear()} Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
        if (binning === "year-month" || binning === "month") {
          return new Intl.DateTimeFormat(locale, {
            month: "short",
            timeZone: "UTC",
            year: "numeric"
          }).format(date);
        }
        return new Intl.DateTimeFormat(locale, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
          year: "numeric"
        }).format(date);
      }
    }
  }
  return String(key);
}

function bucketSortValue(key: unknown): string | number {
  if (key && typeof key === "object" && "min" in key) {
    const min = (key as { min: unknown }).min;
    if (typeof min === "number") return min;
    if (typeof min === "string") return Date.parse(min);
  }
  return typeof key === "number" ? key : String(key ?? "");
}

function temporalValueKey(min: string, binning: MapHistogramBinning): string {
  const date = new Date(min);
  if (binning === "year") return String(date.getUTCFullYear());
  if (binning === "quarter") return `${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
  if (binning === "year-month" || binning === "month") {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return min.slice(0, 10);
}

function logarithmicRanges(min: number, max: number) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return [];
  const ranges: Array<{ min: number; max: number }> = [];
  if (min < 0) {
    const high = Math.ceil(Math.log10(Math.abs(min)));
    for (let power = high; power >= -12; power -= 1) {
      const lower = -(10 ** power);
      const upper = -(10 ** (power - 1));
      if (upper >= min && lower <= max) ranges.push({ min: lower, max: upper });
      if (upper >= 0) break;
    }
  }
  if (min <= 0 && max >= 0) ranges.push({ min: 0, max: Number.MIN_VALUE });
  if (max > 0) {
    const low = Math.floor(Math.log10(Math.max(min, Number.MIN_VALUE)));
    const high = Math.ceil(Math.log10(max));
    for (let power = Math.max(-12, low); power <= high; power += 1) {
      const lower = 10 ** power;
      const upper = 10 ** (power + 1);
      if (upper >= min && lower <= max) ranges.push({ min: lower, max: upper });
    }
  }
  return ranges.slice(0, 100);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en", {
    maximumFractionDigits: 4,
    notation: Math.abs(value) >= 1_000_000 ? "compact" : "standard"
  }).format(value);
}
