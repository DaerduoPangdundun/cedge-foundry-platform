import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  Intent,
  NumericInput,
  Switch
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPut } from "../../../shared/api";
import type {
  ControlPanelMapSettings,
  ControlPanelMapSettingsResponse,
  ControlPanelModuleDescriptor,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { serviceAccountErrorMessage } from "../shared/utils";
import "./MapModuleSettings.css";

export function ControlPanelMapSettings({
  authSession,
  module,
  onBack
}: {
  authSession: PlatformAuthSessionResponse | null;
  module: ControlPanelModuleDescriptor | null;
  onBack: () => void;
}) {
  const i18n = useI18n();
  const canManage = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [settings, setSettings] = useState<ControlPanelMapSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function loadSettings() {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiGet<ControlPanelMapSettingsResponse>(
        "/api/control-panel/modules/map/settings"
      );
      setSettings(response.settings);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.map.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSettings();
  }, [canManage]);

  function update(patch: Partial<ControlPanelMapSettings>) {
    setSettings((current) => current ? { ...current, ...patch } : current);
    setSaved(false);
  }

  async function saveSettings() {
    if (!settings || !canManage) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await apiPut<ControlPanelMapSettingsResponse>(
        "/api/control-panel/modules/map/settings",
        { settings }
      );
      setSettings(response.settings);
      setSaved(true);
    } catch (saveError) {
      setError(serviceAccountErrorMessage(saveError, i18n.t("controlPanel.map.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.map.title")}</h1>
            <p>{i18n.t("controlPanel.map.subtitle")}</p>
          </div>
          <div className="aip-control-module-actions">
            <Button icon="arrow-left" onClick={onBack}>{i18n.t("aipControl.modules.backToSettings")}</Button>
            <Button icon="refresh" loading={loading} disabled={!canManage} onClick={() => void loadSettings()}>
              {i18n.t("aipControl.modules.refresh")}
            </Button>
            <Button icon="floppy-disk" intent={Intent.PRIMARY} loading={saving} disabled={!settings || !canManage} onClick={() => void saveSettings()}>
              {i18n.t("controlPanel.map.save")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canManage ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.modules.permissionTitle")}>
            {i18n.t("aipControl.modules.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER}>{error}</Callout> : null}
        {saved ? <Callout intent={Intent.SUCCESS}>{i18n.t("controlPanel.map.saved")}</Callout> : null}
        {settings ? (
          <div className="control-panel-map-settings">
            <MapDefaultsSection settings={settings} update={update} />
            <MapDataLoadingSection settings={settings} update={update} />
            <section className="control-panel-home-panel">
              <header><h2>{i18n.t("controlPanel.map.baseMaps")}</h2></header>
              <Switch
                checked={settings.baseMaps.platformManagedEnabled}
                label={i18n.t("controlPanel.map.platformManagedEnabled")}
                onChange={(event) => update({
                  baseMaps: { platformManagedEnabled: event.currentTarget.checked }
                })}
              />
            </section>
          </div>
        ) : loading ? <p className="control-panel-home-empty">{i18n.t("aipControl.modules.loading")}</p> : null}
        {module ? <p className="control-panel-map-settings-meta">{module.moduleId} · {module.managePermission}</p> : null}
      </div>
    </>
  );
}

function MapDefaultsSection({
  settings,
  update
}: {
  settings: ControlPanelMapSettings;
  update: (patch: Partial<ControlPanelMapSettings>) => void;
}) {
  const i18n = useI18n();
  const viewport = settings.defaultViewport;
  const time = settings.defaultTimeSelection;
  return (
    <section className="control-panel-home-panel">
      <header><h2>{i18n.t("controlPanel.map.defaults")}</h2></header>
      <div className="control-panel-map-settings-grid">
        <FormGroup label={i18n.t("controlPanel.map.longitude")}>
          <NumericInput fill min={-180} max={180} value={viewport.longitude} onValueChange={(value) => update({ defaultViewport: { ...viewport, longitude: value } })} />
        </FormGroup>
        <FormGroup label={i18n.t("controlPanel.map.latitude")}>
          <NumericInput fill min={-90} max={90} value={viewport.latitude} onValueChange={(value) => update({ defaultViewport: { ...viewport, latitude: value } })} />
        </FormGroup>
        <FormGroup label={i18n.t("controlPanel.map.zoom")}>
          <NumericInput fill min={0} max={24} value={viewport.zoom} onValueChange={(value) => update({ defaultViewport: { ...viewport, zoom: value } })} />
        </FormGroup>
        <FormGroup label={i18n.t("controlPanel.map.timeSelection")}>
          <HTMLSelect
            fill
            value={time.mode}
            onChange={(event) => update({ defaultTimeSelection: { ...time, mode: event.currentTarget.value as "latest" | "relative" } })}
            options={[
              { value: "latest", label: i18n.t("controlPanel.map.timeLatest") },
              { value: "relative", label: i18n.t("controlPanel.map.timeRelative") }
            ]}
          />
        </FormGroup>
        <FormGroup label={i18n.t("controlPanel.map.relativeHours")}>
          <NumericInput fill min={1 / 60} max={8_760} value={time.relativeDurationHours} onValueChange={(value) => update({ defaultTimeSelection: { ...time, relativeDurationHours: value } })} />
        </FormGroup>
        <FormGroup label={i18n.t("controlPanel.map.unitSystem")}>
          <HTMLSelect
            fill
            value={settings.defaultUnitSystem}
            onChange={(event) => update({ defaultUnitSystem: event.currentTarget.value as ControlPanelMapSettings["defaultUnitSystem"] })}
            options={[
              { value: "metric", label: i18n.t("controlPanel.map.metric") },
              { value: "imperial", label: i18n.t("controlPanel.map.imperial") },
              { value: "nautical", label: i18n.t("controlPanel.map.nautical") }
            ]}
          />
        </FormGroup>
      </div>
    </section>
  );
}

function MapDataLoadingSection({
  settings,
  update
}: {
  settings: ControlPanelMapSettings;
  update: (patch: Partial<ControlPanelMapSettings>) => void;
}) {
  const i18n = useI18n();
  const data = settings.dataLoading;
  const set = (patch: Partial<ControlPanelMapSettings["dataLoading"]>) => update({ dataLoading: { ...data, ...patch } });
  return (
    <section className="control-panel-home-panel">
      <header><h2>{i18n.t("controlPanel.map.dataLoading")}</h2></header>
      <div className="control-panel-map-settings-grid">
        <MapNumber label={i18n.t("controlPanel.map.defaultPolling")} value={data.defaultPollingIntervalSeconds} min={data.minimumPollingIntervalSeconds} max={86_400} onChange={(value) => set({ defaultPollingIntervalSeconds: value })} />
        <MapNumber label={i18n.t("controlPanel.map.minimumPolling")} value={data.minimumPollingIntervalSeconds} min={1} max={3_600} onChange={(value) => set({ minimumPollingIntervalSeconds: value })} />
        <MapNumber label={i18n.t("controlPanel.map.defaultPoints")} value={data.defaultTimeSeriesPointCount} min={10} max={data.maximumTimeSeriesPointCount} onChange={(value) => set({ defaultTimeSeriesPointCount: value })} />
        <MapNumber label={i18n.t("controlPanel.map.maximumPoints")} value={data.maximumTimeSeriesPointCount} min={10} max={100_000} onChange={(value) => set({ maximumTimeSeriesPointCount: value })} />
        <MapNumber label={i18n.t("controlPanel.map.objectSearchLimit")} value={data.objectSearchLimit} min={1} max={5_000} onChange={(value) => set({ objectSearchLimit: value })} />
        <MapNumber label={i18n.t("controlPanel.map.searchAroundLimit")} value={data.searchAroundLimit} min={1} max={5_000} onChange={(value) => set({ searchAroundLimit: value })} />
      </div>
      <Switch checked={data.automaticObjectSearch} label={i18n.t("controlPanel.map.automaticSearch")} onChange={(event) => set({ automaticObjectSearch: event.currentTarget.checked })} />
    </section>
  );
}

function MapNumber({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill min={min} max={max} value={value} onValueChange={onChange} /></FormGroup>;
}
