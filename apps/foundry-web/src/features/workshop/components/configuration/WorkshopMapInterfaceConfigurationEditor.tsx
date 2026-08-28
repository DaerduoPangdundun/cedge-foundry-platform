import { FormGroup, HTMLSelect, InputGroup, NumericInput, Switch } from "@blueprintjs/core";
import type { WorkshopVariable } from "#shared/workshop";
import { useI18n } from "../../../../i18n/context";

export function WorkshopMapInterfaceConfigurationEditor({
  configuration,
  objectSetVariables,
  onChange
}: {
  configuration: Record<string, unknown>;
  objectSetVariables: WorkshopVariable[];
  onChange: (updates: Record<string, unknown>) => void;
}) {
  const i18n = useI18n();
  const basemap = typeof configuration.mapBasemap === "string" ? configuration.mapBasemap : "osm_default";
  const autoZoom = typeof configuration.mapViewportAutoZoom === "string"
    ? configuration.mapViewportAutoZoom
    : "disabled";
  return <>
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.basemap")}</strong></div>
    <FormGroup label={i18n.t("workshop.map.defaultBaseMap")}>
      <HTMLSelect fill value={basemap} onChange={(event) => onChange({ mapBasemap: event.currentTarget.value })}>
        <option value="osm_default">{i18n.t("workshop.map.basemapOsm")}</option>
        <option value="custom_vector">{i18n.t("workshop.map.basemapCustomVector")}</option>
        <option value="custom_raster">{i18n.t("workshop.map.basemapCustomRaster")}</option>
        <option value="none">{i18n.t("workshop.map.basemapNone")}</option>
      </HTMLSelect>
    </FormGroup>
    {basemap === "custom_raster" ? <>
      <FormGroup label={i18n.t("workshop.map.rasterTileUrlTemplate")}>
        <InputGroup value={typeof configuration.mapTileUrlTemplate === "string" ? configuration.mapTileUrlTemplate : ""} onChange={(event) => onChange({ mapTileUrlTemplate: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("workshop.map.attribution")}>
        <InputGroup value={typeof configuration.mapAttribution === "string" ? configuration.mapAttribution : ""} onChange={(event) => onChange({ mapAttribution: event.currentTarget.value })} />
      </FormGroup>
    </> : null}
    <Switch checked={configuration.mapShowBaseLayerPicker === true} label={i18n.t("workshop.map.showBaseLayerPicker")} onChange={(event) => onChange({ mapShowBaseLayerPicker: event.currentTarget.checked })} />
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.legendAndSelection")}</strong></div>
    <Switch checked={configuration.mapShowLayersPanel !== false} label={i18n.t("workshop.map.showLegendPanel")} onChange={(event) => onChange({ mapShowLayersPanel: event.currentTarget.checked })} />
    <Switch checked={configuration.mapLegendCollapsed === true} label={i18n.t("workshop.map.collapseLegendByDefault")} onChange={(event) => onChange({ mapLegendCollapsed: event.currentTarget.checked })} />
    <FormGroup label={i18n.t("workshop.map.legendPanelSize")}>
      <HTMLSelect fill value={configuration.mapLegendPanelSize === "full" ? "full" : "compact"} onChange={(event) => onChange({ mapLegendPanelSize: event.currentTarget.value })}>
        <option value="compact">{i18n.t("workshop.map.legendPanelCompact")}</option>
        <option value="full">{i18n.t("workshop.map.legendPanelFull")}</option>
      </HTMLSelect>
    </FormGroup>
    <Switch checked={configuration.mapSearchAroundEnabled === true} label={i18n.t("workshop.map.enableSearchAround")} onChange={(event) => onChange({ mapSearchAroundEnabled: event.currentTarget.checked })} />
    <Switch checked={configuration.mapAdvancedSelectionEnabled === true} label={i18n.t("workshop.map.enableAdvancedSelection")} onChange={(event) => onChange({ mapAdvancedSelectionEnabled: event.currentTarget.checked })} />
    <Switch checked={configuration.mapShowSelectionPanel === true} label={i18n.t("workshop.map.showSelectionPanel")} onChange={(event) => onChange({ mapShowSelectionPanel: event.currentTarget.checked })} />
    <Switch checked={configuration.mapExperimentalLabels === true} label={i18n.t("workshop.map.enableExperimentalLabelPlacement")} onChange={(event) => onChange({ mapExperimentalLabels: event.currentTarget.checked })} />
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.viewport")}</strong></div>
    <FormGroup label={i18n.t("workshop.map.viewportAutoZoom")}>
      <HTMLSelect fill value={autoZoom} onChange={(event) => {
        const next = event.currentTarget.value;
        onChange(next === "objectSet"
          ? {
              mapViewportAutoZoom: next,
              mapViewportAutoZoomObjectSetVariableId:
                typeof configuration.mapViewportAutoZoomObjectSetVariableId === "string"
                  && objectSetVariables.some((variable) => variable.id === configuration.mapViewportAutoZoomObjectSetVariableId)
                  ? configuration.mapViewportAutoZoomObjectSetVariableId
                  : objectSetVariables[0]?.id
            }
          : {
              mapViewportAutoZoom: next,
              mapViewportAutoZoomObjectSetVariableId: undefined,
              ...(next === "disabled" ? { mapViewportAutoZoomOnlyWhenOutside: undefined } : {})
            });
      }}>
        <option value="disabled">{i18n.t("workshop.map.viewportAutoZoomDisabled")}</option>
        <option value="objectSet" disabled={!objectSetVariables.length}>{i18n.t("workshop.map.viewportAutoZoomObjectSet")}</option>
        <option value="allObjects">{i18n.t("workshop.map.viewportAutoZoomAllObjects")}</option>
      </HTMLSelect>
    </FormGroup>
    {autoZoom === "objectSet" ? <FormGroup label={i18n.t("workshop.map.viewportAutoZoomObjectSet")}>
      <HTMLSelect
        fill
        value={typeof configuration.mapViewportAutoZoomObjectSetVariableId === "string"
          ? configuration.mapViewportAutoZoomObjectSetVariableId
          : ""}
        onChange={(event) => onChange({ mapViewportAutoZoomObjectSetVariableId: event.currentTarget.value || undefined })}
      >
        <option value="">{i18n.t("workshop.map.viewportAutoZoomObjectSetPlaceholder")}</option>
        {objectSetVariables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
      </HTMLSelect>
    </FormGroup> : null}
    <Switch checked={configuration.mapViewportAutoZoomOnlyWhenOutside === true} disabled={autoZoom === "disabled"} label={i18n.t("workshop.map.onlyUpdateWhenOutside")} onChange={(event) => onChange({ mapViewportAutoZoomOnlyWhenOutside: event.currentTarget.checked })} />
    <div className="workshop-canonical__map-display-fields">
       <NumberField label={i18n.t("workshop.map.initialLongitude")} max={180} min={-180} value={numericValue(configuration.mapInitialLongitude, 0)} onChange={(mapInitialLongitude) => onChange({ mapInitialLongitude })} />
       <NumberField label={i18n.t("workshop.map.initialLatitude")} max={90} min={-90} value={numericValue(configuration.mapInitialLatitude, 0)} onChange={(mapInitialLatitude) => onChange({ mapInitialLatitude })} />
       <NumberField label={i18n.t("workshop.map.initialZoom")} max={24} min={0} value={numericValue(configuration.mapInitialZoom, 3)} onChange={(mapInitialZoom) => onChange({ mapInitialZoom })} />
    </div>
    <Switch checked={configuration.mapTransitionToFullMapEnabled === true} label={i18n.t("workshop.map.allowTransitionToFullMap")} onChange={(event) => onChange({ mapTransitionToFullMapEnabled: event.currentTarget.checked })} />
  </>;
}

function NumberField({ label, max, min, value, onChange }: { label: string; max: number; min: number; value: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill max={max} min={min} value={value} onValueChange={(next) => Number.isFinite(next) && onChange(Math.max(min, Math.min(max, next)))} /></FormGroup>;
}

function numericValue(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
