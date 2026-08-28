import {
  DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD,
  type ControlPanelMapSettings
} from "#shared/control-panel";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  defaultMapSettings,
  type MapSettings
} from "../../model/settings/mapSettings";
import {
  MAP_USER_SETTINGS_STORAGE_KEY,
  type MapUserSettings
} from "../../model/settings/mapUserSettings";
import { loadMapControlPanelSettings } from "../services/mapPlatformService";

export const defaultMapControlPanelSettings: ControlPanelMapSettings = {
  schemaVersion: 1,
  defaultViewport: { longitude: 0, latitude: 20, zoom: 1 },
  defaultTimeSelection: { mode: "latest", relativeDurationHours: 24 },
  defaultUnitSystem: "metric",
  dataLoading: {
    defaultPollingIntervalSeconds: 20,
    minimumPollingIntervalSeconds: 5,
    defaultTimeSeriesPointCount: 200,
    maximumTimeSeriesPointCount: 1_000,
    objectSearchLimit: 100,
    searchAroundLimit: 500,
    objectTileAutoThreshold: DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD,
    automaticObjectSearch: true
  },
  baseMaps: { platformManagedEnabled: true }
};

export type MapControlPanelPolicyState = {
  ready: boolean;
  settings: ControlPanelMapSettings;
  error: string | null;
};

export function useMapControlPanelSettings({
  applyDefaults,
  setMapSettings,
  setUserSettings
}: {
  applyDefaults: boolean;
  setMapSettings: Dispatch<SetStateAction<MapSettings>>;
  setUserSettings: Dispatch<SetStateAction<MapUserSettings>>;
}): MapControlPanelPolicyState {
  const [state, setState] = useState<MapControlPanelPolicyState>({
    ready: false,
    settings: defaultMapControlPanelSettings,
    error: null
  });

  useEffect(() => {
    const controller = new AbortController();
    loadMapControlPanelSettings(controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        const policy = response.effective ?? response.settings;
        if (applyDefaults) {
          setMapSettings({
            ...defaultMapSettings,
            pollingIntervalSeconds: policy.dataLoading.defaultPollingIntervalSeconds,
            timeSeriesBuckets: policy.dataLoading.defaultTimeSeriesPointCount
          });
          if (!window.localStorage.getItem(MAP_USER_SETTINGS_STORAGE_KEY)) {
            setUserSettings((current) => ({ ...current, units: policy.defaultUnitSystem }));
          }
        }
        setState({ ready: true, settings: policy, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          ready: true,
          settings: defaultMapControlPanelSettings,
          error: error instanceof Error ? error.message : "Map organization settings are unavailable"
        });
      });
    return () => controller.abort();
  }, [applyDefaults, setMapSettings, setUserSettings]);

  return state;
}
