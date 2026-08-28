import {
  MAP_PINNED_TIME_SERIES_LIMIT,
  mapPinnedTimeSeriesId,
  validSeriesColor,
  type MapPinnedTimeSeries
} from "../time/mapTimeSeries";

export type SavedMapTimeState = {
  timelineOpen: boolean;
  latest: boolean;
  selectedTime?: string;
  rangeStart?: string;
  rangeEnd?: string;
  filterStart?: string;
  filterEnd?: string;
  series?: MapPinnedTimeSeries[];
};

export function parseMapResourceTimeState(
  value: unknown
): { time?: SavedMapTimeState } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  if (typeof record.timelineOpen !== "boolean" || typeof record.latest !== "boolean") {
    return {};
  }
  const selectedTime = cleanText(record.selectedTime);
  if (selectedTime && !Number.isFinite(Date.parse(selectedTime))) return {};
  const range = parseTimePair(record.rangeStart, record.rangeEnd);
  const filter = parseTimePair(record.filterStart, record.filterEnd);
  const series = parsePinnedTimeSeries(record.series);
  return {
    time: {
      timelineOpen: record.timelineOpen,
      latest: record.latest,
      ...(selectedTime ? { selectedTime } : {}),
      ...(range ? { rangeStart: range.start, rangeEnd: range.end } : {}),
      ...(filter ? { filterStart: filter.start, filterEnd: filter.end } : {}),
      ...(series.length ? { series } : {})
    }
  };
}

function parsePinnedTimeSeries(value: unknown): MapPinnedTimeSeries[] {
  if (!Array.isArray(value)) return [];
  const parsed = value.slice(0, MAP_PINNED_TIME_SERIES_LIMIT).flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const layerId = cleanText(record.layerId);
    const objectTypeId = cleanText(record.objectTypeId);
    const objectId = cleanText(record.objectId);
    const propertyId = cleanText(record.propertyId);
    const color = cleanText(record.color);
    if (
      !layerId || !objectTypeId || !objectId || !propertyId || !color
      || !validSeriesColor(color) || typeof record.visible !== "boolean"
    ) return [];
    return [{ layerId, objectTypeId, objectId, propertyId, color, visible: record.visible }];
  });
  const unique = new Map(parsed.map((pin) => [mapPinnedTimeSeriesId(pin), pin]));
  return [...unique.values()];
}

function parseTimePair(
  startValue: unknown,
  endValue: unknown
): { start: string; end: string } | undefined {
  const start = cleanText(startValue);
  const end = cleanText(endValue);
  if (!start || !end) return undefined;
  const startTimestamp = Date.parse(start);
  const endTimestamp = Date.parse(end);
  if (
    !Number.isFinite(startTimestamp)
    || !Number.isFinite(endTimestamp)
    || startTimestamp > endTimestamp
  ) {
    return undefined;
  }
  return { start, end };
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
