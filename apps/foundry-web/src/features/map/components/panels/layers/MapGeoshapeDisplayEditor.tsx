import { Button, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type {
  MapGeoshapeDisplay,
  MapLayerState,
  MapLineStrokeStyle
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";
import { MapLoadingMethodEditor } from "./MapLoadingMethodEditor";
import { mapLoadingMethodCapability } from "../../../model/layers/mapLoadingMethod";
import {
  MapNumericStyleEditor,
  type MapNumericStyleEditorProps
} from "./MapNumericStyleEditor";

export type MapGeoshapeDisplayEditorProps = {
  currentZoom: number;
  display: MapGeoshapeDisplay;
  layer: MapLayerState;
  onChange: (patch: Partial<MapGeoshapeDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
} & Pick<MapNumericStyleEditorProps,
  "functionDomainResolver" | "functionStyleCandidates" | "functionStyleErrors"
  | "functionStyleValues" | "propertyDomains" | "propertyDomainResolver">;

export function MapGeoshapeDisplayEditor({
  currentZoom,
  display,
  layer,
  onChange,
  onRemove,
  removable,
  ...numericStyleProps
}: MapGeoshapeDisplayEditorProps) {
  const i18n = useI18n();
  const bindings = layer.objectType.spatial?.shapeBindings ?? [];
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon="polygon-filter" />
        <span>
          <strong>{i18n.t("map.display.geoshape")}</strong>
          <small>{display.id}</small>
        </span>
        <Switch
          aria-label={i18n.t("map.toggleDisplay")}
          checked={display.visible}
          onChange={(event) => onChange({ visible: event.currentTarget.checked })}
        />
        <Button
          aria-label={i18n.t("map.removeDisplay")}
          disabled={!removable}
          icon="trash"
          minimal
          onClick={onRemove}
        />
      </header>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.shapeBinding")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({ shapeBindingId: event.currentTarget.value })}
          value={display.shapeBindingId}
        >
          {bindings.map((binding) => (
            <option key={binding.bindingId} value={binding.bindingId}>
              {binding.bindingId} · {binding.propertyId}
            </option>
          ))}
        </HTMLSelect>
      </label>
      <MapNumericStyleEditor
        {...numericStyleProps}
        fixedValue={display.width}
        label={i18n.t("map.lineWidth")}
        layer={layer}
        onChange={(widthStyle) => onChange({ widthStyle })}
        onFixedValueChange={(width) => onChange({ width })}
        style={display.widthStyle}
      />
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.strokeStyle")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({
            strokeStyle: event.currentTarget.value as MapLineStrokeStyle
          })}
          value={display.strokeStyle}
        >
          <option value="solid">{i18n.t("map.strokeStyle.solid")}</option>
          <option value="dashed">{i18n.t("map.strokeStyle.dashed")}</option>
          <option value="dotted">{i18n.t("map.strokeStyle.dotted")}</option>
        </HTMLSelect>
      </label>
      <Switch
        checked={display.fill}
        label={i18n.t("map.fillPolygons")}
        onChange={(event) => onChange({ fill: event.currentTarget.checked })}
      />
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(zoom) => onChange({ zoom })}
        value={display.zoom ?? { min: 0, max: 24 }}
      />
      <MapLoadingMethodEditor
        capability={mapLoadingMethodCapability(layer, display.loadingMethod ?? "auto", display)}
        tileCapability={mapLoadingMethodCapability(layer, "tile", display)}
        onChange={(loadingMethod) => onChange({ loadingMethod })}
        value={display.loadingMethod ?? "auto"}
      />
    </section>
  );
}
