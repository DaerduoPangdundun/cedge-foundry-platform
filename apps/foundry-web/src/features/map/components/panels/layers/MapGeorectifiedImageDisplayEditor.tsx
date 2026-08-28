import { Button, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import { mapGeorectifiedImageBindings } from "../../../model/data/mapGeorectifiedImages";
import type {
  MapGeorectifiedImageDisplay,
  MapLayerState
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";

export type MapGeorectifiedImageDisplayEditorProps = {
  currentZoom: number;
  display: MapGeorectifiedImageDisplay;
  layer: MapLayerState;
  onChange: (patch: Partial<MapGeorectifiedImageDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
};

export function MapGeorectifiedImageDisplayEditor({
  currentZoom,
  display,
  layer,
  onChange,
  onRemove,
  removable
}: MapGeorectifiedImageDisplayEditorProps) {
  const i18n = useI18n();
  const bindings = mapGeorectifiedImageBindings(layer.objectType);
  const selectedKey = bindingKey(display.imageUrlPropertyId, display.boundsPropertyId);
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon="media" />
        <span>
          <strong>{i18n.t("map.display.georectified-image")}</strong>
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
        <span>{i18n.t("map.georectifiedImage.binding")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const binding = bindings.find((candidate) => (
              bindingKey(candidate.imageUrlPropertyId, candidate.boundsPropertyId)
              === event.currentTarget.value
            ));
            if (binding) onChange(binding);
          }}
          value={selectedKey}
        >
          {bindings.map((binding) => (
            <option
              key={`${binding.imageUrlPropertyId}:${binding.boundsPropertyId}`}
              value={bindingKey(binding.imageUrlPropertyId, binding.boundsPropertyId)}
            >
              {binding.imageUrlPropertyId} · {binding.boundsPropertyId}
            </option>
          ))}
        </HTMLSelect>
      </label>
      <small className="map-application__layer-style-hint">
        {i18n.t("map.georectifiedImage.contract")}
      </small>
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(zoom) => onChange({ zoom })}
        value={display.zoom ?? { min: 0, max: 24 }}
      />
    </section>
  );
}

function bindingKey(imageUrlPropertyId: string, boundsPropertyId: string): string {
  return JSON.stringify([imageUrlPropertyId, boundsPropertyId]);
}
