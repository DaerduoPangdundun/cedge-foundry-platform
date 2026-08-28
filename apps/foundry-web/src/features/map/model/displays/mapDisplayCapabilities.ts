import type { ObjectType } from "../../../../shared/types";
import { ontologyPropertyTypeIsTemporal } from "#shared/ontology";
import type { MapDisplayType } from "../shared/mapTypes";
import { mapGeorectifiedImageBindings } from "../data/mapGeorectifiedImages";
import { mapOntologyGeopointBindings } from "../data/mapOntologyGeopoints";

export type MapDisplayCapability = {
  type: MapDisplayType;
  available: boolean;
  reason?:
    | "requires-geopoint"
    | "requires-point-geometry"
    | "requires-two-geopoints"
    | "requires-geoshape"
    | "requires-h3-cell"
    | "requires-georectified-image"
    | "requires-region-object"
    | "requires-datetime"
    | "requires-track";
};

export function mapDisplayCapabilities(
  objectType: ObjectType,
  objectTypes: readonly ObjectType[] = []
): MapDisplayCapability[] {
  const pointBindings = objectType.spatial?.pointBindings ?? [];
  const ontologyPointBindings = mapOntologyGeopointBindings(objectType);
  const trackBindings = objectType.spatial?.trackBindings ?? [];
  const shapeBindings = objectType.spatial?.shapeBindings ?? [];
  const h3Bindings = objectType.spatial?.h3Bindings ?? [];
  const hasDatetimeProperty = (objectType.properties ?? []).some(
    (property) => ontologyPropertyTypeIsTemporal(property.type)
  );
  return [
    {
      type: "circle",
      available: pointBindings.length >= 1 || ontologyPointBindings.length >= 1 || trackBindings.length >= 1,
      reason: "requires-geopoint"
    },
    {
      type: "icon",
      available: pointBindings.length >= 1 || ontologyPointBindings.length >= 1 || trackBindings.length >= 1,
      reason: "requires-geopoint"
    },
    {
      type: "heatmap",
      available: pointBindings.length >= 1 || ontologyPointBindings.length >= 1 || trackBindings.length >= 1,
      reason: "requires-point-geometry"
    },
    {
      type: "line-segment",
      available: pointBindings.length >= 2,
      reason: "requires-two-geopoints"
    },
    {
      type: "geoshape",
      available: shapeBindings.length >= 1,
      reason: "requires-geoshape"
    },
    {
      type: "h3-hexagon",
      available: h3Bindings.length >= 1,
      reason: "requires-h3-cell"
    },
    {
      type: "georectified-image",
      available: mapGeorectifiedImageBindings(objectType).length >= 1,
      reason: "requires-georectified-image"
    },
    {
      type: "choropleth",
      available: (objectType.properties ?? []).length > 0
        && objectTypes.some((candidate) => (
          (candidate.properties ?? []).length > 0
          && (candidate.spatial?.shapeBindings ?? []).length > 0
        )),
      reason: "requires-region-object"
    },
    {
      type: "timeline-event",
      available: hasDatetimeProperty,
      reason: "requires-datetime"
    },
    { type: "track-line", available: trackBindings.length >= 1, reason: "requires-track" },
    { type: "track-breadcrumb", available: trackBindings.length >= 1, reason: "requires-track" }
  ];
}

export function availableMapDisplayTypes(
  objectType: ObjectType,
  objectTypes: readonly ObjectType[] = []
): MapDisplayType[] {
  return mapDisplayCapabilities(objectType, objectTypes)
    .filter((capability) => capability.available)
    .map((capability) => capability.type);
}
