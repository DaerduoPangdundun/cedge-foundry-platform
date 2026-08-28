import { Button, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type {
  MapLayerState,
  MapLineSegmentDisplay,
  MapLineStrokeStyle
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";
import {
  MapNumericStyleEditor,
  type MapNumericStyleEditorProps
} from "./MapNumericStyleEditor";

export type MapLineSegmentDisplayEditorProps = {
  currentZoom: number;
  display: MapLineSegmentDisplay;
  layer: MapLayerState;
  onChange: (patch: Partial<MapLineSegmentDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
} & Pick<MapNumericStyleEditorProps,
  "functionDomainResolver" | "functionStyleCandidates" | "functionStyleErrors"
  | "functionStyleValues" | "propertyDomains" | "propertyDomainResolver">;

export function MapLineSegmentDisplayEditor({
  currentZoom,
  display,
  layer,
  onChange,
  onRemove,
  removable,
  ...numericStyleProps
}: MapLineSegmentDisplayEditorProps) {
  const i18n = useI18n();
  const bindings = layer.objectType.spatial?.pointBindings ?? [];
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon="flows" />
        <span>
          <strong>{i18n.t("map.display.line-segment")}</strong>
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
        <span>{i18n.t("map.lineSourceBinding")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({ sourceBindingId: event.currentTarget.value })}
          value={display.sourceBindingId}
        >
          {bindings.map((binding) => (
            <option disabled={binding.bindingId === display.targetBindingId} key={binding.bindingId}>
              {binding.bindingId}
            </option>
          ))}
        </HTMLSelect>
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.lineTargetBinding")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({ targetBindingId: event.currentTarget.value })}
          value={display.targetBindingId}
        >
          {bindings.map((binding) => (
            <option disabled={binding.bindingId === display.sourceBindingId} key={binding.bindingId}>
              {binding.bindingId}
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
        checked={display.arrows}
        label={i18n.t("map.lineArrows")}
        onChange={(event) => onChange({ arrows: event.currentTarget.checked })}
      />
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(zoom) => onChange({ zoom })}
        value={display.zoom ?? { min: 0, max: 24 }}
      />
    </section>
  );
}
