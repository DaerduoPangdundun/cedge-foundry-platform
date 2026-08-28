import { Button, Dialog, HTMLSelect, NumericInput, Switch } from "@blueprintjs/core";
import {
  DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD,
  type ControlPanelMapSettings
} from "#shared/control-panel";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  type MapTimeFormat,
  type MapTimeZone
} from "../../model/time/mapTimeFormat";
import {
  isMapPollingIntervalSeconds,
  isMapTimeSeriesBuckets,
  normalizeMapSettings,
  type MapTheme,
  type MapSettings
} from "../../model/settings/mapSettings";
import {
  type MapDistanceUnits,
  type MapUserSettings
} from "../../model/settings/mapUserSettings";

export type MapSettingsDialogProps = {
  constraints?: ControlPanelMapSettings["dataLoading"];
  isOpen: boolean;
  settings: MapSettings;
  userSettings: MapUserSettings;
  onApply: (settings: MapSettings) => void;
  onApplyUserSettings: (settings: MapUserSettings) => void;
  onClose: () => void;
};

export function MapSettingsDialog({
  constraints = {
    defaultPollingIntervalSeconds: 20,
    minimumPollingIntervalSeconds: 1,
    defaultTimeSeriesPointCount: 200,
    maximumTimeSeriesPointCount: Number.MAX_SAFE_INTEGER,
    objectSearchLimit: 100,
    searchAroundLimit: 500,
    objectTileAutoThreshold: DEFAULT_MAP_OBJECT_TILE_AUTO_THRESHOLD,
    automaticObjectSearch: true
  },
  isOpen,
  settings,
  userSettings,
  onApply,
  onApplyUserSettings,
  onClose
}: MapSettingsDialogProps) {
  const i18n = useI18n();
  const [draft, setDraft] = useState(settings);
  const [userDraft, setUserDraft] = useState(userSettings);

  useEffect(() => {
    if (!isOpen) return;
    setDraft(settings);
    setUserDraft(userSettings);
  }, [isOpen, settings, userSettings]);

  function changeTimeZone(timeZone: MapTimeZone) {
    setDraft((current) => normalizeMapSettings({
      ...current,
      timeZone
    }));
  }

  return (
    <Dialog
      className={`map-application__settings-dialog${settings.theme === "dark" ? " bp5-dark" : ""}`}
      isOpen={isOpen}
      onClose={onClose}
      title={i18n.t("map.settings")}
    >
      <div className="map-application__settings-form">
        <h3>{i18n.t("map.userSettings")}</h3>
        <p>{i18n.t("map.settingsStoredPerUser")}</p>
        <label>
          <span>{i18n.t("map.units")}</span>
          <HTMLSelect
            fill
            onChange={(event) => {
              const units = event.currentTarget.value as MapDistanceUnits;
              setUserDraft((current) => ({ ...current, units }));
            }}
            options={[
              { label: i18n.t("map.unitsMetric"), value: "metric" },
              { label: i18n.t("map.unitsImperial"), value: "imperial" },
              { label: i18n.t("map.unitsNautical"), value: "nautical" }
            ]}
            value={userDraft.units}
          />
        </label>
        <Switch
          checked={userDraft.geoJsonPanelEnabled}
          label={i18n.t("map.enableGeoJsonPanel")}
          onChange={(event) => {
            const geoJsonPanelEnabled = event.currentTarget.checked;
            setUserDraft((current) => ({ ...current, geoJsonPanelEnabled }));
          }}
        />
        <h3>{i18n.t("map.mapSettings")}</h3>
        <p>{i18n.t("map.settingsStoredPerMap")}</p>
        <label>
          <span>{i18n.t("map.pollingInterval")}</span>
          <div className="map-application__settings-number">
            <NumericInput
              aria-label={i18n.t("map.pollingInterval")}
              fill
              min={constraints.minimumPollingIntervalSeconds}
              onValueChange={(value) => setDraft((current) => ({
                ...current,
                pollingIntervalSeconds: value
              }))}
              selectAllOnFocus
              value={draft.pollingIntervalSeconds}
            />
            <span>{i18n.t("map.seconds")}</span>
          </div>
          <small>{i18n.t("map.pollingLatestOnly")}</small>
        </label>
        <label>
          <span>{i18n.t("map.theme")}</span>
          <HTMLSelect
            fill
            onChange={(event) => {
              const theme = event.currentTarget.value as MapTheme;
              setDraft((current) => ({ ...current, theme }));
            }}
            options={[
              { label: i18n.t("map.themeLight"), value: "light" },
              { label: i18n.t("map.themeDark"), value: "dark" }
            ]}
            value={draft.theme}
          />
          <small>{i18n.t("map.themeDescription")}</small>
        </label>
        <Switch
          checked={draft.experimentalLabels}
          label={i18n.t("map.enableExperimentalLabels")}
          onChange={(event) => {
            const experimentalLabels = event.currentTarget.checked;
            setDraft((current) => ({ ...current, experimentalLabels }));
          }}
        />
        <label>
          <span>{i18n.t("map.timeSeriesBuckets")}</span>
          <NumericInput
            aria-label={i18n.t("map.timeSeriesBuckets")}
            fill
            min={1}
            max={constraints.maximumTimeSeriesPointCount}
            onValueChange={(value) => setDraft((current) => ({
              ...current,
              timeSeriesBuckets: value
            }))}
            selectAllOnFocus
            value={draft.timeSeriesBuckets}
          />
          <small>{i18n.t("map.timeSeriesBucketsDescription")}</small>
        </label>
        <label>
          <span>{i18n.t("map.timeZone")}</span>
          <HTMLSelect
            fill
            onChange={(event) => changeTimeZone(event.currentTarget.value as MapTimeZone)}
            options={[
              { label: i18n.t("map.timeZoneLocal"), value: "local" },
              { label: i18n.t("map.timeZoneUtc"), value: "utc" }
            ]}
            value={draft.timeZone}
          />
        </label>
        <label>
          <span>{i18n.t("map.timeFormat")}</span>
          <HTMLSelect
            disabled={draft.timeZone === "utc"}
            fill
            onChange={(event) => {
              const timeFormat = event.currentTarget.value as MapTimeFormat;
              setDraft((current) => ({ ...current, timeFormat }));
            }}
            options={draft.timeZone === "utc"
              ? [{ label: i18n.t("map.timeFormat24Hour"), value: "24-hour" }]
              : [
                  { label: i18n.t("map.timeFormatLocal"), value: "local" },
                  { label: i18n.t("map.timeFormat12Hour"), value: "12-hour" },
                  { label: i18n.t("map.timeFormat24Hour"), value: "24-hour" }
                ]}
            value={draft.timeFormat}
          />
          {draft.timeZone === "utc" ? (
            <small>{i18n.t("map.utcRequires24Hour")}</small>
          ) : null}
        </label>
        <div className="map-application__dialog-actions">
          <Button onClick={onClose} text={i18n.t("common.cancel")} />
          <Button
            disabled={
              !isMapPollingIntervalSeconds(draft.pollingIntervalSeconds)
              || !isMapTimeSeriesBuckets(draft.timeSeriesBuckets)
              || draft.pollingIntervalSeconds < constraints.minimumPollingIntervalSeconds
              || draft.timeSeriesBuckets > constraints.maximumTimeSeriesPointCount
            }
            intent="primary"
            onClick={() => {
              if (!isMapPollingIntervalSeconds(draft.pollingIntervalSeconds)) return;
              if (!isMapTimeSeriesBuckets(draft.timeSeriesBuckets)) return;
              if (draft.pollingIntervalSeconds < constraints.minimumPollingIntervalSeconds) return;
              if (draft.timeSeriesBuckets > constraints.maximumTimeSeriesPointCount) return;
              onApplyUserSettings(userDraft);
              onApply(normalizeMapSettings(draft));
              onClose();
            }}
            text={i18n.t("map.applySettings")}
          />
        </div>
      </div>
    </Dialog>
  );
}
