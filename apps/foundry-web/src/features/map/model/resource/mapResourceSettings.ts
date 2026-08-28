import {
  defaultMapSettings,
  isMapBasemap,
  isMapPollingIntervalSeconds,
  isMapTheme,
  isMapTimeSeriesBuckets,
  normalizeMapSettings,
  type MapSettings
} from "../settings/mapSettings";
import type { MapTimeFormat, MapTimeZone } from "../time/mapTimeFormat";

export function parseMapResourceSettings(value: unknown): MapSettings | null {
  if (value === undefined) return { ...defaultMapSettings };
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const timeZone = record.timeZone;
  const timeFormat = record.timeFormat;
  if (!isMapTimeZone(timeZone) || !isMapTimeFormat(timeFormat)) return null;
  const pollingIntervalSeconds = record.pollingIntervalSeconds
    ?? defaultMapSettings.pollingIntervalSeconds;
  const timeSeriesBuckets = record.timeSeriesBuckets
    ?? defaultMapSettings.timeSeriesBuckets;
  const theme = record.theme ?? defaultMapSettings.theme;
  const basemap = record.basemap ?? defaultMapSettings.basemap;
  const experimentalLabels = record.experimentalLabels
    ?? defaultMapSettings.experimentalLabels;
  if (!isMapPollingIntervalSeconds(pollingIntervalSeconds)) return null;
  if (!isMapTimeSeriesBuckets(timeSeriesBuckets)) return null;
  if (
    !isMapTheme(theme)
    || !isMapBasemap(basemap)
    || typeof experimentalLabels !== "boolean"
  ) {
    return null;
  }
  return normalizeMapSettings({
    timeZone,
    timeFormat,
    pollingIntervalSeconds,
    timeSeriesBuckets,
    theme,
    basemap,
    experimentalLabels
  });
}

function isMapTimeZone(value: unknown): value is MapTimeZone {
  return value === "local" || value === "utc";
}

function isMapTimeFormat(value: unknown): value is MapTimeFormat {
  return value === "local" || value === "12-hour" || value === "24-hour";
}
