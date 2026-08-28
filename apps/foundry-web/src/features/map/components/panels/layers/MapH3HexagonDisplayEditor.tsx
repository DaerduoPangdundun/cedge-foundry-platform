import { Button, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type {
  MapH3HexagonDisplay,
  MapLayerState,
  MapLineStrokeStyle
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";
import {
  MapNumericStyleEditor,
  type MapNumericStyleEditorProps
} from "./MapNumericStyleEditor";

export type MapH3HexagonDisplayEditorProps = {
  currentZoom: number;
  display: MapH3HexagonDisplay;
  layer: MapLayerState;
  onChange: (patch: Partial<MapH3HexagonDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
} & Pick<MapNumericStyleEditorProps,
  "functionDomainResolver" | "functionStyleCandidates" | "functionStyleErrors"
  | "functionStyleValues" | "propertyDomains" | "propertyDomainResolver">;

export function MapH3HexagonDisplayEditor({
  currentZoom,
  display,
  layer,
  onChange,
  onRemove,
  removable,
  ...numericStyleProps
}: MapH3HexagonDisplayEditorProps) {
  const i18n = useI18n();
  const bindings = layer.objectType.spatial?.h3Bindings ?? [];
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon="polygon-filter" />
        <span>
          <strong>{i18n.t("map.display.h3-hexagon")}</strong>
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
        <span>{i18n.t("map.h3Binding")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({ h3BindingId: event.currentTarget.value })}
          value={display.h3BindingId}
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
    </section>
  );
}
