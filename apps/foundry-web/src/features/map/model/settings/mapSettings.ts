import {
  defaultMapTimeDisplaySettings,
  normalizeMapTimeDisplaySettings,
  type MapTimeDisplaySettings
} from "../time/mapTimeFormat";

export const DEFAULT_MAP_POLLING_INTERVAL_SECONDS = 20;
export const DEFAULT_MAP_TIME_SERIES_BUCKETS = 200;
export const MAX_MAP_POLLING_INTERVAL_SECONDS = Math.floor(2_147_483_647 / 1_000);

export type MapTheme = "light" | "dark";
export type MapBasemap = string;

export type MapSettings = MapTimeDisplaySettings & {
  pollingIntervalSeconds: number;
  timeSeriesBuckets: number;
  theme: MapTheme;
  basemap: MapBasemap;
  experimentalLabels: boolean;
};

export const defaultMapSettings: MapSettings = {
  ...defaultMapTimeDisplaySettings,
  pollingIntervalSeconds: DEFAULT_MAP_POLLING_INTERVAL_SECONDS,
  timeSeriesBuckets: DEFAULT_MAP_TIME_SERIES_BUCKETS,
  theme: "light",
  basemap: "none",
  experimentalLabels: false
};

export function isMapPollingIntervalSeconds(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isInteger(value)
    && value >= 1
    && value <= MAX_MAP_POLLING_INTERVAL_SECONDS
  );
}

export function isMapTimeSeriesBuckets(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 1
  );
}

export function normalizeMapSettings(settings: MapSettings): MapSettings {
  return {
    ...settings,
    ...normalizeMapTimeDisplaySettings(settings)
  };
}

export function isMapTheme(value: unknown): value is MapTheme {
  return value === "light" || value === "dark";
}

export function isMapBasemap(value: unknown): value is MapBasemap {
  return typeof value === "string"
    && (value === "none" || /^[a-z][a-z0-9_.-]{1,100}$/u.test(value));
}
