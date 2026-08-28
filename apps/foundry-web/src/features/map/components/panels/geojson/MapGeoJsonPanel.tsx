import { Button, Callout, TextArea } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { parseMapGeoJson } from "../../../model/tools/mapGeoJson";
import {
  mapAnnotationsFromDrawings,
  type MapAnnotation
} from "../../../model/annotations/mapAnnotations";

export type MapGeoJsonPanelProps = {
  onAdd: (annotations: MapAnnotation[]) => void;
  onClose: () => void;
};

export function MapGeoJsonPanel({ onAdd, onClose }: MapGeoJsonPanelProps) {
  const i18n = useI18n();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function addGeoJson() {
    const result = parseMapGeoJson(value);
    if (!result.ok) {
      setError(i18n.t(`map.geoJsonError.${result.error}`));
      return;
    }
    onAdd(mapAnnotationsFromDrawings(result.drawings, i18n.t("map.importedGeoJson")));
    setValue("");
    setError(null);
  }

  return (
    <aside className="map-application__geojson-panel" aria-label={i18n.t("map.geoJsonPanel")}>
      <header>
        <strong>{i18n.t("map.geoJsonPanel")}</strong>
        <Button
          aria-label={i18n.t("common.close")}
          icon="cross"
          minimal
          onClick={onClose}
          small
        />
      </header>
      <p>{i18n.t("map.geoJsonPanelDescription")}</p>
      <TextArea
        aria-label={i18n.t("map.geoJsonInput")}
        fill
        onChange={(event) => setValue(event.currentTarget.value)}
        placeholder='{"type":"FeatureCollection","features":[]}'
        value={value}
      />
      {error ? <Callout intent="danger">{error}</Callout> : null}
      <Button
        disabled={!value.trim()}
        intent="primary"
        onClick={addGeoJson}
        text={i18n.t("map.addGeoJson")}
      />
    </aside>
  );
}
