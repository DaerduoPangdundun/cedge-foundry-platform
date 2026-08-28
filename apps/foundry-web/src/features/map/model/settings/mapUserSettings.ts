export const MAP_USER_SETTINGS_STORAGE_KEY = "foundry.map.user-settings.v1";

export type MapDistanceUnits = "metric" | "imperial" | "nautical";

export type MapUserSettings = {
  units: MapDistanceUnits;
  geoJsonPanelEnabled: boolean;
};

export const defaultMapUserSettings: MapUserSettings = {
  units: "metric",
  geoJsonPanelEnabled: false
};

export function parseMapUserSettings(value: string | null): MapUserSettings {
  if (!value) return { ...defaultMapUserSettings };
  try {
    const candidate = JSON.parse(value) as Record<string, unknown>;
    return {
      units: isMapDistanceUnits(candidate.units)
        ? candidate.units
        : defaultMapUserSettings.units,
      geoJsonPanelEnabled: candidate.geoJsonPanelEnabled === true
    };
  } catch {
    return { ...defaultMapUserSettings };
  }
}

export function writeMapUserSettings(
  storage: Pick<Storage, "setItem">,
  settings: MapUserSettings
) {
  storage.setItem(MAP_USER_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

export function isMapDistanceUnits(value: unknown): value is MapDistanceUnits {
  return value === "metric" || value === "imperial" || value === "nautical";
}
