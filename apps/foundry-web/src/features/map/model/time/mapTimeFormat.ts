export type MapTimeZone = "local" | "utc";
export type MapTimeFormat = "local" | "12-hour" | "24-hour";

export type MapTimeDisplaySettings = {
  timeZone: MapTimeZone;
  timeFormat: MapTimeFormat;
};

export const defaultMapTimeDisplaySettings: MapTimeDisplaySettings = {
  timeZone: "local",
  timeFormat: "local"
};

export function normalizeMapTimeDisplaySettings(
  settings: MapTimeDisplaySettings
): MapTimeDisplaySettings {
  return settings.timeZone === "utc"
    ? { timeZone: "utc", timeFormat: "24-hour" }
    : settings;
}

export function formatMapTimestamp(
  timestamp: number,
  locale: string,
  settings: MapTimeDisplaySettings
): string {
  const normalized = normalizeMapTimeDisplaySettings(settings);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
    ...(normalized.timeZone === "utc" ? { timeZone: "UTC" } : {}),
    ...(normalized.timeFormat === "12-hour"
      ? { hour12: true }
      : normalized.timeFormat === "24-hour"
        ? { hour12: false }
        : {})
  }).format(timestamp);
}

export function formatMapTimeRange(
  extent: { start: number; end: number },
  locale: string,
  settings: MapTimeDisplaySettings
): string {
  return `${formatMapTimestamp(extent.start, locale, settings)} – ${formatMapTimestamp(
    extent.end,
    locale,
    settings
  )}`;
}

export function mapTimestampInputValue(
  timestamp: number,
  timeZone: MapTimeZone
): string {
  if (timeZone === "utc") return new Date(timestamp).toISOString().slice(0, 19);
  const date = new Date(timestamp);
  const local = new Date(timestamp - (date.getTimezoneOffset() * 60_000));
  return local.toISOString().slice(0, 19);
}

export function mapTimestampFromInputValue(
  value: string,
  timeZone: MapTimeZone
): number {
  return Date.parse(timeZone === "utc" ? `${value}Z` : value);
}
