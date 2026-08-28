import type { ObjectType } from "../../../../shared/types";
import { mapOntologyGeopointBindings } from "../data/mapOntologyGeopoints";
import { ontologyPropertyTypeIsTemporal } from "#shared/ontology";
import type {
  MapDisplay,
  MapDisplayLoadingMethod,
  MapDisplayType,
  MapChoroplethDisplay,
  MapGeorectifiedImageDisplay,
  MapGeoshapeDisplay,
  MapH3HexagonDisplay,
  MapHeatmapDisplay,
  MapLayerStyle,
  MapLineSegmentDisplay,
  MapLineStrokeStyle,
  MapNumericStyle,
  MapNumericStyleValueSource,
  MapPointDisplay,
  MapPointClusterStyle,
  MapPointGeometrySource,
  MapPointLabelRow,
  MapPointLabelStyle,
  MapPointIconName,
  MapPointIconSource,
  MapPointMarkerShape,
  MapPointRadiusStyle,
  MapPointRotationStyle,
  MapStyleValueSource,
  MapTimelineEventDisplay,
  MapTrackColorStyle,
  MapTrackDisplay,
  MapZoomRange
} from "../shared/mapTypes";
import { mapGeorectifiedImageBindings } from "../data/mapGeorectifiedImages";
import { availableMapDisplayTypes } from "./mapDisplayCapabilities";
import { parseMapChoroplethValue } from "./mapChoroplethValue";
import { resolvedMapTimelineEventColorStyle } from "../time/mapTimelineEventColor";
import { parseMapFunctionValueSource } from "../functions/mapFunctionStyle";

export type MapResolvedPointDisplay = Required<
  Pick<
    MapPointDisplay,
    | "id"
    | "type"
    | "visible"
    | "radius"
    | "radiusStyle"
    | "shape"
    | "iconSource"
    | "rotation"
    | "loadingMethod"
    | "cluster"
  >
> & {
  geometrySource?: MapPointGeometrySource;
  zoom: MapZoomRange;
  label: MapPointLabelStyle;
};

export type MapResolvedLineSegmentDisplay = Required<
  Pick<
    MapLineSegmentDisplay,
    | "id"
    | "type"
    | "visible"
    | "sourceBindingId"
    | "targetBindingId"
    | "width"
    | "strokeStyle"
    | "arrows"
  >
> & { zoom: MapZoomRange; widthStyle?: MapNumericStyle };

export type MapResolvedGeoshapeDisplay = Required<
  Pick<
    MapGeoshapeDisplay,
    | "id"
    | "type"
    | "visible"
    | "shapeBindingId"
    | "width"
    | "strokeStyle"
    | "fill"
    | "loadingMethod"
  >
> & { zoom: MapZoomRange; widthStyle?: MapNumericStyle };

export type MapResolvedH3HexagonDisplay = Required<
  Pick<
    MapH3HexagonDisplay,
    "id" | "type" | "visible" | "h3BindingId" | "width" | "strokeStyle" | "fill"
  >
> & { zoom: MapZoomRange; widthStyle?: MapNumericStyle };

export type MapResolvedGeorectifiedImageDisplay = Required<
  Pick<
    MapGeorectifiedImageDisplay,
    | "id"
    | "type"
    | "visible"
    | "imageUrlPropertyId"
    | "boundsPropertyId"
    | "shapeBindingId"
  >
> & { zoom: MapZoomRange };

export type MapResolvedHeatmapDisplay = Required<
  Pick<MapHeatmapDisplay, "id" | "type" | "visible" | "intensity" | "radius">
> & {
  geometrySource?: MapPointGeometrySource;
  weightPropertyId?: string;
  zoom: MapZoomRange;
};

export type MapResolvedTimelineEventDisplay = MapTimelineEventDisplay;
export type MapResolvedChoroplethDisplay = Required<
  Pick<
    MapChoroplethDisplay,
    | "id"
    | "type"
    | "visible"
    | "regionPropertyId"
    | "regionObjectTypeId"
    | "regionIdentityPropertyId"
    | "regionShapeBindingId"
    | "value"
    | "startColor"
    | "endColor"
    | "noDataColor"
    | "strokeColor"
    | "width"
  >
> & { zoom: MapZoomRange };
export type MapResolvedTrackDisplay = Required<
  Pick<
    MapTrackDisplay,
    | "id"
    | "type"
    | "visible"
    | "trackBindingId"
    | "interpolationMode"
    | "maxTimeGapSeconds"
    | "width"
    | "radius"
    | "strokeStyle"
    | "color"
  >
> & { zoom: MapZoomRange };

export type MapResolvedDisplay =
  | MapResolvedPointDisplay
  | MapResolvedHeatmapDisplay
  | MapResolvedLineSegmentDisplay
  | MapResolvedGeoshapeDisplay
  | MapResolvedH3HexagonDisplay
  | MapResolvedGeorectifiedImageDisplay
  | MapResolvedChoroplethDisplay
  | MapResolvedTimelineEventDisplay
  | MapResolvedTrackDisplay;

const loadingMethods = new Set<MapDisplayLoadingMethod>(["auto", "tile", "object"]);
const strokeStyles = new Set<MapLineStrokeStyle>(["solid", "dashed", "dotted"]);

function isMapLineStrokeStyle(value: unknown): value is MapLineStrokeStyle {
  return typeof value === "string" && strokeStyles.has(value as MapLineStrokeStyle);
}
const defaultZoom: MapZoomRange = { min: 0, max: 24 };

export function resolvedMapDisplays(style: MapLayerStyle): MapResolvedDisplay[] {
  const configured = style.displays.flatMap((display, index) => {
    const resolved = resolvedMapDisplay(display, index);
    return resolved ? [resolved] : [];
  });
  return uniqueDisplayIds(configured);
}

export function createMapDisplay(
  type: MapDisplayType,
  existing: MapDisplay[],
  objectType: ObjectType,
  objectTypes: readonly ObjectType[] = []
): MapDisplay | null {
  if (!availableMapDisplayTypes(objectType, objectTypes).includes(type)) return null;
  const id = nextDisplayId(type, existing);
  if (type === "line-segment") {
    const [source, target] = objectType.spatial?.pointBindings ?? [];
    if (!source || !target) return null;
    return {
      id,
      type,
      visible: true,
      sourceBindingId: source.bindingId,
      targetBindingId: target.bindingId,
      width: 2,
      strokeStyle: "solid",
      arrows: false,
      zoom: { ...defaultZoom }
    };
  }
  if (type === "geoshape") {
    const binding = objectType.spatial?.shapeBindings?.[0];
    if (!binding) return null;
    return {
      id,
      type,
      visible: true,
      shapeBindingId: binding.bindingId,
      width: 2,
      strokeStyle: "solid",
      fill: true,
      zoom: { ...defaultZoom },
      loadingMethod: "auto"
    };
  }
  if (type === "h3-hexagon") {
    const binding = objectType.spatial?.h3Bindings?.[0];
    if (!binding) return null;
    return {
      id,
      type,
      visible: true,
      h3BindingId: binding.bindingId,
      width: 2,
      strokeStyle: "solid",
      fill: true,
      zoom: { ...defaultZoom }
    };
  }
  if (type === "georectified-image") {
    const binding = mapGeorectifiedImageBindings(objectType)[0];
    if (!binding) return null;
    return {
      id,
      type,
      visible: true,
      ...binding,
      zoom: { ...defaultZoom }
    };
  }
  if (type === "choropleth") {
    const regionProperty = objectType.properties?.[0];
    const regionObjectType = objectTypes.find((candidate) => (
      (candidate.properties ?? []).length > 0
      && (candidate.spatial?.shapeBindings ?? []).length > 0
    ));
    const regionIdentityProperty = regionObjectType?.properties?.[0];
    const regionShapeBinding = regionObjectType?.spatial?.shapeBindings?.[0];
    if (!regionProperty || !regionObjectType || !regionIdentityProperty || !regionShapeBinding) {
      return null;
    }
    return {
      id,
      type,
      visible: true,
      regionPropertyId: regionProperty.id,
      regionObjectTypeId: regionObjectType.id,
      regionIdentityPropertyId: regionIdentityProperty.id,
      regionShapeBindingId: regionShapeBinding.bindingId,
      value: { kind: "standard", metric: { operation: "count" } },
      startColor: "#d6e4ff",
      endColor: "#0f4c81",
      noDataColor: "#d8e1e8",
      strokeColor: "#ffffff",
      width: 1,
      zoom: { ...defaultZoom }
    };
  }
  if (type === "heatmap") {
    const pointBinding = objectType.spatial?.pointBindings?.[0];
    const ontologyPointBinding = mapOntologyGeopointBindings(objectType)[0];
    const trackBinding = objectType.spatial?.trackBindings?.[0];
    const geometrySource: MapPointGeometrySource | undefined = pointBinding
      ? { type: "geopoint", bindingId: pointBinding.bindingId }
      : ontologyPointBinding
        ? { type: "geopoint", bindingId: ontologyPointBinding.bindingId }
      : trackBinding
        ? {
            type: "track",
            bindingId: trackBinding.bindingId,
            interpolationMode: "linear",
            maxTimeGapSeconds: 3600
          }
        : undefined;
    if (!geometrySource) return null;
    return {
      id,
      type,
      visible: true,
      intensity: 1,
      radius: 24,
      geometrySource,
      zoom: { ...defaultZoom }
    };
  }
  if (type === "timeline-event") {
    const timeProperty = (objectType.properties ?? []).find(
      (property) => ontologyPropertyTypeIsTemporal(property.type)
    );
    if (!timeProperty) return null;
    return {
      id,
      type,
      visible: true,
      timePropertyId: timeProperty.id,
      shape: "diamond",
      color: { mode: "fixed" }
    };
  }
  if (type === "track-line" || type === "track-breadcrumb") {
    const binding = objectType.spatial?.trackBindings?.[0];
    if (!binding) return null;
    return {
      id,
      type,
      visible: true,
      trackBindingId: binding.bindingId,
      interpolationMode: "linear",
      maxTimeGapSeconds: 3600,
      width: 2,
      radius: 4,
      strokeStyle: "solid",
      color: { mode: "fixed" },
      zoom: { ...defaultZoom }
    };
  }
  if (type !== "circle" && type !== "icon") return null;
  const pointBinding = objectType.spatial?.pointBindings?.[0];
  const ontologyPointBinding = mapOntologyGeopointBindings(objectType)[0];
  const trackBinding = objectType.spatial?.trackBindings?.[0];
  const geometrySource: MapPointGeometrySource | undefined = pointBinding
    ? { type: "geopoint", bindingId: pointBinding.bindingId }
    : ontologyPointBinding
      ? { type: "geopoint", bindingId: ontologyPointBinding.bindingId }
    : trackBinding
      ? {
          type: "track",
          bindingId: trackBinding.bindingId,
          interpolationMode: "linear",
          maxTimeGapSeconds: 3600
        }
      : undefined;
  if (!geometrySource) return null;
  return {
    id,
    type,
    visible: true,
    radius: type === "circle" ? 7 : 8,
    radiusStyle: type === "circle" && objectType.spatial?.radiusPropertyId
      ? { mode: "ontology-meters", propertyId: objectType.spatial.radiusPropertyId }
      : { mode: "fixed" },
    geometrySource,
    shape: "circle",
    ...(type === "icon"
      ? {
          iconSource: { type: "object-default" as const },
          rotation: geometrySource.type === "track"
            ? { mode: "automatic" as const }
            : { mode: "fixed" as const, degrees: 0 }
        }
      : {}),
    zoom: { ...defaultZoom },
    loadingMethod: "auto",
    label: {
      visibility: "hidden",
      presentation: "minimal",
      rows: [{ type: "display-name" }],
      enableHeader: false,
      showMissingData: false,
      zoom: { ...defaultZoom }
    },
    cluster: {
      enabled: false,
      radius: 50,
      maxZoom: 14,
      aggregation: "count",
      colorByValue: false,
      radiusByValue: true
    }
  };
}

export function updateMapDisplay(
  displays: MapDisplay[],
  displayId: string,
  patch: Partial<MapDisplay>
): MapDisplay[] {
  return displays.map((display) => {
    if (display.id !== displayId) return display;
    return { ...display, ...patch, id: display.id, type: display.type } as MapDisplay;
  });
}

export function removeMapDisplay(displays: MapDisplay[], displayId: string): MapDisplay[] {
  return displays.length <= 1 ? displays : displays.filter((display) => display.id !== displayId);
}

export function materializedMapDisplays(style: MapLayerStyle): MapDisplay[] {
  return resolvedMapDisplays(style).map((display) => (
    display.type === "line-segment"
      ? {
          ...display,
          zoom: { ...display.zoom }
        }
      : display.type === "circle" || display.type === "icon"
        ? {
          ...display,
          zoom: { ...display.zoom },
          label: {
            ...display.label,
            zoom: { ...(display.label.zoom ?? defaultZoom) }
          },
          cluster: { ...display.cluster }
        }
        : { ...display }
  ));
}

export function isMapPointDisplay(display: MapDisplay): display is MapPointDisplay;
export function isMapPointDisplay(
  display: MapResolvedDisplay
): display is MapResolvedPointDisplay;
export function isMapPointDisplay(display: MapDisplay | MapResolvedDisplay): boolean {
  return display.type === "circle" || display.type === "icon";
}

export function mapPointGeometrySourceForObjectType(
  display: Pick<MapPointDisplay, "geometrySource">,
  objectType: ObjectType
): MapPointGeometrySource | undefined {
  const configured = resolvedPointGeometrySource(display.geometrySource);
  if (configured?.type === "geopoint") {
    return objectType.spatial?.pointBindings?.some(
      (binding) => binding.bindingId === configured.bindingId
    ) || mapOntologyGeopointBindings(objectType).some(
      (binding) => binding.bindingId === configured.bindingId
    )
      ? configured
      : undefined;
  }
  if (configured?.type === "track") {
    return objectType.spatial?.trackBindings?.some(
      (binding) => binding.bindingId === configured.bindingId
    )
      ? configured
      : undefined;
  }
  const point = objectType.spatial?.pointBindings?.[0];
  if (point) return { type: "geopoint", bindingId: point.bindingId };
  const ontologyPoint = mapOntologyGeopointBindings(objectType)[0];
  if (ontologyPoint) return { type: "geopoint", bindingId: ontologyPoint.bindingId };
  const track = objectType.spatial?.trackBindings?.[0];
  return track
    ? {
        type: "track",
        bindingId: track.bindingId,
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600
      }
    : undefined;
}

export function isMapLineSegmentDisplay(
  display: MapDisplay
): display is MapLineSegmentDisplay;
export function isMapLineSegmentDisplay(
  display: MapResolvedDisplay
): display is MapResolvedLineSegmentDisplay;
export function isMapLineSegmentDisplay(display: MapDisplay | MapResolvedDisplay): boolean {
  return display.type === "line-segment";
}

export function isMapHeatmapDisplay(display: MapDisplay): display is MapHeatmapDisplay;
export function isMapHeatmapDisplay(
  display: MapResolvedDisplay
): display is MapResolvedHeatmapDisplay;
export function isMapHeatmapDisplay(display: MapDisplay | MapResolvedDisplay): boolean {
  return display.type === "heatmap";
}

export function isMapTimelineEventDisplay(
  display: MapDisplay
): display is MapTimelineEventDisplay;
export function isMapTimelineEventDisplay(
  display: MapResolvedDisplay
): display is MapResolvedTimelineEventDisplay;
export function isMapTimelineEventDisplay(
  display: MapDisplay | MapResolvedDisplay
): boolean {
  return display.type === "timeline-event";
}

export function isMapGeoshapeDisplay(
  display: MapDisplay
): display is MapGeoshapeDisplay;
export function isMapGeoshapeDisplay(
  display: MapResolvedDisplay
): display is MapResolvedGeoshapeDisplay;
export function isMapGeoshapeDisplay(
  display: MapDisplay | MapResolvedDisplay
): boolean {
  return display.type === "geoshape";
}

export function isMapH3HexagonDisplay(
  display: MapDisplay
): display is MapH3HexagonDisplay;
export function isMapH3HexagonDisplay(
  display: MapResolvedDisplay
): display is MapResolvedH3HexagonDisplay;
export function isMapH3HexagonDisplay(
  display: MapDisplay | MapResolvedDisplay
): boolean {
  return display.type === "h3-hexagon";
}

export function isMapGeorectifiedImageDisplay(
  display: MapDisplay
): display is MapGeorectifiedImageDisplay;
export function isMapGeorectifiedImageDisplay(
  display: MapResolvedDisplay
): display is MapResolvedGeorectifiedImageDisplay;
export function isMapGeorectifiedImageDisplay(
  display: MapDisplay | MapResolvedDisplay
): boolean {
  return display.type === "georectified-image";
}

export function isMapChoroplethDisplay(
  display: MapDisplay
): display is MapChoroplethDisplay;
export function isMapChoroplethDisplay(
  display: MapResolvedDisplay
): display is MapResolvedChoroplethDisplay;
export function isMapChoroplethDisplay(
  display: MapDisplay | MapResolvedDisplay
): boolean {
  return display.type === "choropleth";
}

export function isMapTrackDisplay(display: MapDisplay): display is MapTrackDisplay;
export function isMapTrackDisplay(
  display: MapResolvedDisplay
): display is MapResolvedTrackDisplay;
export function isMapTrackDisplay(display: MapDisplay | MapResolvedDisplay): boolean {
  return display.type === "track-line"
    || display.type === "track-breadcrumb";
}

function resolvedMapDisplay(value: MapDisplay, index: number): MapResolvedDisplay | null {
  if (!value || typeof value !== "object") return null;
  if (value.type === "heatmap") {
    const weightPropertyId = cleanText(value.weightPropertyId);
    const geometrySource = resolvedPointGeometrySource(value.geometrySource);
    return {
      id: cleanDisplayId(value.id) ?? `heatmap-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      intensity: resolvedHeatmapIntensity(value.intensity),
      radius: resolvedHeatmapRadius(value.radius),
      ...(geometrySource ? { geometrySource } : {}),
      ...(weightPropertyId ? { weightPropertyId } : {}),
      zoom: resolvedZoom(value.zoom)
    };
  }
  if (value.type === "line-segment") {
    const sourceBindingId = cleanText(value.sourceBindingId);
    const targetBindingId = cleanText(value.targetBindingId);
    if (!sourceBindingId || !targetBindingId || sourceBindingId === targetBindingId) return null;
    return {
      id: cleanDisplayId(value.id) ?? `line-segment-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      sourceBindingId,
      targetBindingId,
      width: resolvedWidth(value.width),
      widthStyle: resolvedNumericStyle(value.widthStyle),
      strokeStyle: isMapLineStrokeStyle(value.strokeStyle) ? value.strokeStyle : "solid",
      arrows: value.arrows === true,
      zoom: resolvedZoom(value.zoom)
    };
  }
  if (value.type === "geoshape") {
    const shapeBindingId = cleanText(value.shapeBindingId);
    if (!shapeBindingId) return null;
    return {
      id: cleanDisplayId(value.id) ?? `geoshape-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      shapeBindingId,
      width: resolvedWidth(value.width),
      widthStyle: resolvedNumericStyle(value.widthStyle),
      strokeStyle: isMapLineStrokeStyle(value.strokeStyle) ? value.strokeStyle : "solid",
      fill: value.fill !== false,
      zoom: resolvedZoom(value.zoom),
      loadingMethod: resolvedLoadingMethod(value.loadingMethod)
    };
  }
  if (value.type === "h3-hexagon") {
    const h3BindingId = cleanText(value.h3BindingId);
    if (!h3BindingId) return null;
    return {
      id: cleanDisplayId(value.id) ?? `h3-hexagon-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      h3BindingId,
      width: resolvedWidth(value.width),
      widthStyle: resolvedNumericStyle(value.widthStyle),
      strokeStyle: isMapLineStrokeStyle(value.strokeStyle) ? value.strokeStyle : "solid",
      fill: value.fill !== false,
      zoom: resolvedZoom(value.zoom)
    };
  }
  if (value.type === "georectified-image") {
    const imageUrlPropertyId = cleanText(value.imageUrlPropertyId);
    const boundsPropertyId = cleanText(value.boundsPropertyId);
    const shapeBindingId = cleanText(value.shapeBindingId);
    if (!imageUrlPropertyId || !boundsPropertyId || !shapeBindingId) return null;
    return {
      id: cleanDisplayId(value.id) ?? `georectified-image-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      imageUrlPropertyId,
      boundsPropertyId,
      shapeBindingId,
      zoom: resolvedZoom(value.zoom)
    };
  }
  if (value.type === "choropleth") {
    const regionPropertyId = cleanText(value.regionPropertyId);
    const regionObjectTypeId = cleanText(value.regionObjectTypeId);
    const regionIdentityPropertyId = cleanText(value.regionIdentityPropertyId);
    const regionShapeBindingId = cleanText(value.regionShapeBindingId);
    const choroplethValue = parseMapChoroplethValue(value.value);
    if (
      !regionPropertyId
      || !regionObjectTypeId
      || !regionIdentityPropertyId
      || !regionShapeBindingId
      || !choroplethValue
    ) return null;
    return {
      id: cleanDisplayId(value.id) ?? `choropleth-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      regionPropertyId,
      regionObjectTypeId,
      regionIdentityPropertyId,
      regionShapeBindingId,
      value: choroplethValue,
      startColor: resolvedColor(value.startColor, "#d6e4ff"),
      endColor: resolvedColor(value.endColor, "#0f4c81"),
      noDataColor: resolvedColor(value.noDataColor, "#d8e1e8"),
      strokeColor: resolvedColor(value.strokeColor, "#ffffff"),
      width: resolvedWidth(value.width),
      zoom: resolvedZoom(value.zoom)
    };
  }
  if (value.type === "timeline-event") {
    const base = {
      id: cleanDisplayId(value.id) ?? `timeline-event-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      color: resolvedMapTimelineEventColorStyle(value.color)
    } as const;
    if (value.shape === "diamond") {
      const timePropertyId = cleanText(value.timePropertyId);
      return timePropertyId ? { ...base, shape: value.shape, timePropertyId } : null;
    }
    if (value.shape === "bar") {
      const startPropertyId = cleanText(value.startPropertyId);
      const endPropertyId = cleanText(value.endPropertyId);
      return startPropertyId && endPropertyId
        ? { ...base, shape: value.shape, startPropertyId, endPropertyId }
        : null;
    }
    return null;
  }
  if (
    value.type === "track-line"
    || value.type === "track-breadcrumb"
  ) {
    const trackBindingId = cleanText(value.trackBindingId);
    if (!trackBindingId) return null;
    return {
      id: cleanDisplayId(value.id) ?? `${value.type}-${index + 1}`,
      type: value.type,
      visible: value.visible !== false,
      trackBindingId,
      interpolationMode: value.interpolationMode === "last-known" ? "last-known" : "linear",
      maxTimeGapSeconds: resolvedMaxTimeGapSeconds(value.maxTimeGapSeconds),
      width: resolvedWidth(value.width),
      radius: resolvedRadius(value.radius),
      strokeStyle: isMapLineStrokeStyle(value.strokeStyle) ? value.strokeStyle : "solid",
      color: resolvedTrackColorStyle(value.color),
      zoom: resolvedZoom(value.zoom)
    };
  }
  if (value.type !== "circle" && value.type !== "icon") return null;
  return {
    id: cleanDisplayId(value.id) ?? `${value.type}-${index + 1}`,
    type: value.type,
    visible: value.visible !== false,
    radius: resolvedRadius(value.radius),
    radiusStyle: resolvedRadiusStyle(value.radiusStyle),
    ...(resolvedPointGeometrySource(value.geometrySource)
      ? { geometrySource: resolvedPointGeometrySource(value.geometrySource)! }
      : {}),
    shape: resolvedShape(value.shape, value.type),
    iconSource: resolvedIconSource(value.iconSource),
    rotation: resolvedRotationStyle(value.rotation, value.geometrySource?.type === "track"),
    zoom: resolvedZoom(value.zoom),
    loadingMethod: resolvedLoadingMethod(value.loadingMethod),
    label: resolvedLabel(value.label),
    cluster: resolvedCluster(value.cluster, value.type)
  };
}

function uniqueDisplayIds(displays: MapResolvedDisplay[]): MapResolvedDisplay[] {
  const counts = new Map<string, number>();
  return displays.map((display) => {
    const count = counts.get(display.id) ?? 0;
    counts.set(display.id, count + 1);
    return count === 0 ? display : { ...display, id: `${display.id}-${count + 1}` };
  });
}

function nextDisplayId(type: MapDisplayType, displays: MapDisplay[]): string {
  const used = new Set(displays.map((display) => display.id));
  let ordinal = 1;
  while (used.has(`${type}-${ordinal}`)) ordinal += 1;
  return `${type}-${ordinal}`;
}

function cleanDisplayId(value: unknown): string | undefined {
  const text = cleanText(value);
  const cleaned = text?.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || undefined;
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function resolvedRadius(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(24, Math.max(2, value))
    : 7;
}

function resolvedHeatmapIntensity(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(3, Math.max(0.1, value))
    : 1;
}

function resolvedHeatmapRadius(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(60, Math.max(5, value))
    : 24;
}

function resolvedRadiusStyle(value: MapPointRadiusStyle | undefined): MapPointRadiusStyle {
  if (!value || value.mode === "fixed") return { mode: "fixed" };
  if (value.mode === "ontology-meters") {
    const propertyId = cleanText(value.propertyId);
    return propertyId ? { mode: "ontology-meters", propertyId } : { mode: "fixed" };
  }
  const valueSource = resolvedRadiusValueSource(value.valueSource);
  if (!valueSource) return { mode: "fixed" };
  if (value.mapping === "none") {
    return { mode: "value", valueSource, mapping: "none" };
  }
  if (
    value.mapping === "scaled"
    && Number.isFinite(value.inputMin)
    && Number.isFinite(value.inputMax)
    && value.inputMax > value.inputMin
    && Number.isFinite(value.outputMin)
    && Number.isFinite(value.outputMax)
    && value.outputMin >= 0
    && value.outputMax > value.outputMin
  ) {
    return {
      mode: "value",
      valueSource,
      mapping: "scaled",
      inputMin: value.inputMin,
      inputMax: value.inputMax,
      outputMin: value.outputMin,
      outputMax: value.outputMax
    };
  }
  return { mode: "fixed" };
}

function resolvedRadiusValueSource(
  value: MapNumericStyleValueSource | undefined
): MapNumericStyleValueSource | null {
  if (value?.type === "time-series") {
    const propertyId = cleanText(value.propertyId);
    return propertyId ? { type: "time-series", propertyId } : null;
  }
  return resolvedStyleValueSource(value);
}

function resolvedNumericStyle(value: MapNumericStyle | undefined): MapNumericStyle {
  if (!value || value.mode === "fixed") return { mode: "fixed" };
  const valueSource = resolvedRadiusValueSource(value.valueSource);
  if (!valueSource) return { mode: "fixed" };
  if (value.mapping === "none") return { mode: "value", valueSource, mapping: "none" };
  if (
    value.mapping === "scaled"
    && Number.isFinite(value.inputMin)
    && Number.isFinite(value.inputMax)
    && value.inputMax > value.inputMin
    && Number.isFinite(value.outputMin)
    && Number.isFinite(value.outputMax)
    && value.outputMin >= 1
    && value.outputMax <= 20
    && value.outputMax > value.outputMin
  ) return {
    mode: "value",
    valueSource,
    mapping: "scaled",
    inputMin: value.inputMin,
    inputMax: value.inputMax,
    outputMin: value.outputMin,
    outputMax: value.outputMax
  };
  return { mode: "fixed" };
}

function resolvedStyleValueSource(
  value: MapStyleValueSource | undefined
): MapStyleValueSource | null {
  if (value?.type === "property") {
    const propertyId = cleanText(value.propertyId);
    return propertyId ? { type: "property", propertyId } : null;
  }
  return parseMapFunctionValueSource(value);
}

function resolvedWidth(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(20, Math.max(1, value))
    : 2;
}

function resolvedColor(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback;
}

function resolvedTrackColorStyle(value: unknown): MapTrackColorStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { mode: "fixed" };
  const record = value as Record<string, unknown>;
  if (record.mode !== "time-series") return { mode: "fixed" };
  const propertyId = cleanText(record.propertyId);
  if (
    !propertyId
    || typeof record.min !== "number"
    || typeof record.max !== "number"
    || !Number.isFinite(record.min)
    || !Number.isFinite(record.max)
    || record.max <= record.min
  ) {
    return { mode: "fixed" };
  }
  return {
    mode: "time-series",
    propertyId,
    min: record.min,
    max: record.max,
    startColor: resolvedColor(record.startColor, "#2d72d2"),
    endColor: resolvedColor(record.endColor, "#f29d49")
  };
}

function resolvedMaxTimeGapSeconds(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(31_536_000, Math.max(1, Math.round(value)))
    : 3600;
}

function resolvedShape(
  value: MapPointMarkerShape | undefined,
  type: MapPointDisplay["type"]
): MapPointMarkerShape {
  if (type === "circle") return "circle";
  return value === "pin" || value === "none" ? value : "circle";
}

const iconNames = new Set<MapPointIconName>([
  "arrow-up",
  "circle",
  "diamond",
  "map-marker",
  "ship",
  "star"
]);

function resolvedIconSource(value: MapPointIconSource | undefined): MapPointIconSource {
  if (value?.type === "media") {
    const mediaSourceRid = cleanText(value.mediaSourceRid);
    const mediaId = cleanText(value.mediaId);
    if (mediaSourceRid && mediaId) {
      return {
        type: "media",
        mediaSourceRid,
        mediaId,
        ...(cleanText(value.fileName) ? { fileName: cleanText(value.fileName) } : {}),
        ...(cleanText(value.contentType) ? { contentType: cleanText(value.contentType) } : {})
      };
    }
  }
  if (value?.type === "fixed" && iconNames.has(value.icon)) {
    return { type: "fixed", icon: value.icon };
  }
  if (value?.type === "property") {
    const propertyId = cleanText(value.propertyId);
    if (propertyId) return { type: "property", propertyId };
  }
  return { type: "object-default" };
}

function resolvedRotationStyle(
  value: MapPointRotationStyle | undefined,
  trackGeometry = false
): MapPointRotationStyle {
  if (value?.mode === "automatic") {
    return trackGeometry ? { mode: "automatic" } : { mode: "fixed", degrees: 0 };
  }
  if (value?.mode === "value") {
    const valueSource = resolvedStyleValueSource(value.valueSource);
    if (!valueSource) return { mode: "fixed", degrees: 0 };
    if (value.mapping === "none") return { mode: "value", valueSource, mapping: "none" };
    if (
      value.mapping === "scaled"
      && Number.isFinite(value.inputMin)
      && Number.isFinite(value.inputMax)
      && value.inputMax > value.inputMin
      && Number.isFinite(value.outputMin)
      && Number.isFinite(value.outputMax)
      && value.outputMax > value.outputMin
    ) {
      return {
        mode: "value",
        valueSource,
        mapping: "scaled",
        inputMin: value.inputMin,
        inputMax: value.inputMax,
        outputMin: value.outputMin,
        outputMax: value.outputMax
      };
    }
  }
  const degrees = value?.mode === "fixed" && Number.isFinite(value.degrees)
    ? value.degrees
    : 0;
  return { mode: "fixed", degrees: ((degrees % 360) + 360) % 360 };
}

function resolvedPointGeometrySource(
  value: MapPointGeometrySource | undefined
): MapPointGeometrySource | undefined {
  const bindingId = cleanText(value?.bindingId);
  if (!bindingId) return undefined;
  if (value?.type === "geopoint") return { type: "geopoint", bindingId };
  if (value?.type !== "track") return undefined;
  return {
    type: "track",
    bindingId,
    interpolationMode: value.interpolationMode === "last-known" ? "last-known" : "linear",
    maxTimeGapSeconds: resolvedMaxTimeGapSeconds(value.maxTimeGapSeconds)
  };
}

function resolvedZoom(value: MapZoomRange | undefined): MapZoomRange {
  if (!value || !Number.isFinite(value.min) || !Number.isFinite(value.max)) return { ...defaultZoom };
  const min = Math.min(23, Math.max(0, Math.round(value.min)));
  const max = Math.min(24, Math.max(1, Math.round(value.max)));
  return min < max ? { min, max } : { min: Math.max(0, max - 1), max };
}

function resolvedLoadingMethod(value: MapDisplayLoadingMethod | undefined): MapDisplayLoadingMethod {
  return loadingMethods.has(value as MapDisplayLoadingMethod)
    ? value as MapDisplayLoadingMethod
    : "auto";
}

function resolvedLabel(value: MapPointLabelStyle | undefined): MapPointLabelStyle {
  const rows: MapPointLabelRow[] = (value?.rows ?? []).flatMap<MapPointLabelRow>((row) => {
    const presentation = resolvedLabelRowPresentation(row);
    if (row.type === "display-name") {
      return [{ type: "display-name", ...presentation } as const];
    }
    if (row.type === "active-linked-event-count" || row.type === "linked-object-count") {
      const linkTypeId = cleanText(row.linkTypeId);
      const linkedObjectTypeId = cleanText(row.linkedObjectTypeId);
      return linkTypeId && linkedObjectTypeId
        ? [{
            type: row.type,
            linkTypeId,
            linkedObjectTypeId,
            direction: row.direction === "incoming" ? "incoming" : "outgoing",
            ...presentation
          } as const]
        : [];
    }
    if (row.type === "function") {
      const valueSource = parseMapFunctionValueSource(row.valueSource);
      return valueSource ? [{ type: "function", valueSource, ...presentation } as const] : [];
    }
    const propertyId = cleanText(row.propertyId);
    if (!propertyId) return [];
    return row.type === "series"
      ? [{ type: "series", propertyId, ...presentation } as const]
      : row.type === "time-series-property"
        ? [{ type: "time-series-property", propertyId, ...presentation } as const]
      : [{ type: "property", propertyId, ...presentation } as const];
  }).slice(0, 8);
  return {
    visibility: value?.visibility === "always" || value?.visibility === "hover"
      ? value.visibility
      : "hidden",
    presentation: value?.presentation === "card" ? "card" : "minimal",
    rows: rows.length ? rows : [{ type: "display-name" }],
    enableHeader: value?.enableHeader === true,
    showMissingData: value?.showMissingData === true,
    zoom: resolvedZoom(value?.zoom)
  };
}

function resolvedLabelRowPresentation(row: MapPointLabelRow) {
  const displayName = (cleanText(row.displayName) ?? "").slice(0, 120);
  return {
    ...(displayName ? { displayName } : {}),
    ...(row.showTitle === true ? { showTitle: true } : {})
  };
}

function resolvedCluster(
  value: MapPointClusterStyle | undefined,
  type: MapPointDisplay["type"]
): MapPointClusterStyle {
  const radius = typeof value?.radius === "number" && Number.isFinite(value.radius)
    ? Math.min(100, Math.max(10, Math.round(value.radius)))
    : 50;
  const maxZoom = typeof value?.maxZoom === "number" && Number.isFinite(value.maxZoom)
    ? Math.min(22, Math.max(0, Math.round(value.maxZoom)))
    : 14;
  const propertyId = cleanText(value?.propertyId);
  const aggregation = value?.aggregation === "sum" || value?.aggregation === "average"
    ? value.aggregation
    : "count";
  return {
    enabled: type === "circle"
      && value?.enabled === true
      && (aggregation === "count" || Boolean(propertyId)),
    radius,
    maxZoom,
    aggregation,
    ...(aggregation !== "count" && propertyId ? { propertyId } : {}),
    colorByValue: value?.colorByValue === true,
    radiusByValue: value?.radiusByValue !== false
  };
}
