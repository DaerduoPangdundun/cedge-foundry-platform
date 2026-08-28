import type {
  ExpressionSpecification,
  Map as MapLibreMap
} from "maplibre-gl";
import type { MapPointLabelStyle } from "../../model/shared/mapTypes";

const labelCardImageId = "map-object-label-card";

export function configureMapLabelLayer(
  map: MapLibreMap,
  layerId: string,
  label: MapPointLabelStyle,
  textField: string | ExpressionSpecification
): void {
  const card = label.presentation === "card";
  const cardAvailable = card && ensureLabelCardImage(map);
  map.setLayoutProperty(layerId, "text-field", textField);
  map.setLayoutProperty(layerId, "text-size", label.enableHeader ? 12 : 11);
  map.setLayoutProperty(layerId, "text-line-height", 1.25);
  map.setLayoutProperty(layerId, "text-max-width", 24);
  map.setLayoutProperty(layerId, "icon-image", cardAvailable ? labelCardImageId : "");
  map.setLayoutProperty(layerId, "icon-text-fit", cardAvailable ? "both" : "none");
  map.setLayoutProperty(
    layerId,
    "icon-text-fit-padding",
    cardAvailable ? [5, 7, 5, 7] : [0, 0, 0, 0]
  );
  map.setPaintProperty(layerId, "text-color", "#182026");
  map.setPaintProperty(
    layerId,
    "text-halo-color",
    cardAvailable ? "rgba(0, 0, 0, 0)" : "#ffffff"
  );
  map.setPaintProperty(layerId, "text-halo-width", cardAvailable ? 0 : 1.5);
  map.setPaintProperty(layerId, "icon-opacity", cardAvailable ? 0.96 : 0);
}

function ensureLabelCardImage(map: MapLibreMap): boolean {
  if (typeof map.hasImage !== "function" || typeof map.addImage !== "function") return false;
  if (map.hasImage(labelCardImageId)) return true;
  const data = new Uint8Array(3 * 3 * 4);
  for (let index = 0; index < 9; index += 1) {
    const offset = index * 4;
    data[offset] = 255;
    data[offset + 1] = 255;
    data[offset + 2] = 255;
    data[offset + 3] = index === 4 ? 250 : 232;
  }
  map.addImage(labelCardImageId, {
    width: 3,
    height: 3,
    data
  }, {
    content: [1, 1, 2, 2],
    stretchX: [[1, 2]],
    stretchY: [[1, 2]]
  });
  return true;
}
