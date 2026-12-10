import { analyzeCalculationExpression } from "../../calculation_analysis.js";
import { validateCalculationExpression } from "../../calculation_validation.js";
import type { CalculationExpression } from "../../calculation.js";
import {
  PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES,
  type PlatformMapChoroplethValueDefinition
} from "../../map_choropleth.js";
import type { PlatformObjectAggregationMetric } from "../../objects.js";

export type WorkshopMapBasemap = "osm_default" | "custom_raster" | "custom_vector" | "none";
export type WorkshopMapLayerLoadingMethod = "auto" | "tile" | "object";
export type WorkshopMapTrackInterpolationMode = "linear" | "last-known";
export type WorkshopMapGeometryKind =
  | "point"
  | "heatmap"
  | "line-segment"
  | "geoshape"
  | "h3-hexagon"
  | "choropleth"
  | "track-line"
  | "track-breadcrumb";
export type WorkshopMapGeometrySource = {
  type: "geopoint" | "geoshape" | "track";
  bindingId: string;
};
export type WorkshopMapFunctionValueSource = {
  type: "function";
  functionId: string;
  version: string;
  objectInputId: string;
  outputId: string;
  identityPath: string;
  /** Additional Function arguments mapped to canonical Workshop variable ids. */
  argumentBindings?: Record<string, string>;
};
export type WorkshopMapStyleValueSource =
  | { type: "property"; propertyId: string }
  | WorkshopMapFunctionValueSource
  | { type: "time-series"; propertyId: string };
export type WorkshopMapLayerColorStyle =
  | { mode: "fixed" }
  | {
      mode: "categorical";
      /** Legacy property shortcut retained for existing Workshop drafts. */
      propertyId?: string;
      valueSource?: WorkshopMapStyleValueSource;
      mapping?: "automatic" | "manual" | "none";
      palette?: string[];
      manualColors?: Record<string, string>;
    }
  | {
      mode: "continuous";
      /** Legacy property shortcut retained for existing Workshop drafts. */
      propertyId?: string;
      valueSource?: WorkshopMapStyleValueSource;
      domainMode?: "automatic" | "manual";
      min?: number;
      max?: number;
      startColor: string;
      endColor: string;
    };

export type WorkshopMapLayerOpacityStyle =
  | { mode: "fixed" }
  | {
      mode: "time";
      activeOpacity: number;
      inactiveOpacity: number;
      activeBufferSeconds: number;
      fadeDurationSeconds: number;
      hideUntilOccurred: boolean;
    };
export type WorkshopMapPointSizeStyle =
  | { mode: "fixed" }
  | {
      mode: "property";
      /** Legacy property shortcut retained for existing Workshop drafts. */
      propertyId?: string;
      valueSource?: WorkshopMapStyleValueSource;
      mapping?: "scaled" | "none";
      domainMode?: "automatic" | "manual";
      inputMin?: number;
      inputMax?: number;
      outputMin?: number;
      outputMax?: number;
    };
export type WorkshopMapLineWidthStyle =
  | { mode: "fixed" }
  | {
      mode: "value";
      valueSource: WorkshopMapStyleValueSource;
      mapping?: "scaled" | "none";
      domainMode?: "automatic" | "manual";
      inputMin?: number;
      inputMax?: number;
      outputMin?: number;
      outputMax?: number;
    };
export type WorkshopMapPointMarkerShape = "circle" | "pin" | "icon";
export type WorkshopMapPointIconName =
  | "arrow-up"
  | "circle"
  | "diamond"
  | "map-marker"
  | "ship"
  | "star";
export type WorkshopMapPointIconSource =
  | { type: "object-default" }
  | { type: "fixed"; icon: WorkshopMapPointIconName }
  | { type: "property"; propertyId: string };
export type WorkshopMapPointRotationValueSource =
  | { type: "property"; propertyId: string }
  | WorkshopMapFunctionValueSource;
export type WorkshopMapPointRotationStyle =
  | { mode: "automatic" }
  | { mode: "fixed"; degrees: number }
  | {
      mode: "value";
      valueSource: WorkshopMapPointRotationValueSource;
      mapping: "none";
    }
  | {
      mode: "value";
      valueSource: WorkshopMapPointRotationValueSource;
      mapping: "scaled";
      inputMin: number;
      inputMax: number;
      outputMin: number;
      outputMax: number;
    };
export type WorkshopMapPointLabelVisibility = "always" | "hover" | "hidden";
export type WorkshopMapPointLabelPresentation = "card" | "minimal";
export type WorkshopMapPointLabelRow = (
  | { type: "display-name" }
  | { type: "property"; propertyId: string }
  | { type: "series"; propertyId: string }
  /** @deprecated Use series. */
  | { type: "time-series-property"; propertyId: string }
  | { type: "function"; valueSource: WorkshopMapFunctionValueSource }
  | {
      type: "linked-object-count";
      linkTypeId: string;
      linkedObjectTypeId: string;
      direction: "outgoing" | "incoming";
    }
) & {
  displayName?: string;
  showTitle?: boolean;
};
export interface WorkshopMapPointLabelStyle {
  visibility: WorkshopMapPointLabelVisibility;
  presentation: WorkshopMapPointLabelPresentation;
  rows: WorkshopMapPointLabelRow[];
  enableHeader: boolean;
  showMissingData: boolean;
  zoom?: { min: number; max: number };
}
export interface WorkshopMapPointClusterStyle {
  enabled: boolean;
  radius?: number;
  maxZoom?: number;
  aggregation?: "count" | "sum" | "average";
  propertyId?: string;
  colorByValue?: boolean;
  radiusByValue?: boolean;
}
export interface WorkshopMapHeatmapStyle {
  intensity?: number;
  radius?: number;
  weightPropertyId?: string;
}
export type WorkshopMapLineStrokeStyle = "solid" | "dashed" | "dotted";
export type WorkshopMapDrawShape = "point" | "line" | "polygon" | "rectangle" | "circle";
/**
 * `geojson` and `wkt` are retained for drafts created before the official
 * Workshop output choices were modelled. New configurations should use one
 * of the explicit GeoJSON representations.
 */
export type WorkshopMapShapeOutputType =
  | "geojson_feature"
  | "geojson_geometry_collection"
  | "geojson"
  | "wkt";

export type WorkshopMapLinearMeasurement = "none" | "segments" | "total";

export interface WorkshopMapMeasurementConfiguration {
  enabled?: boolean;
  line?: WorkshopMapLinearMeasurement;
  polygonPerimeter?: WorkshopMapLinearMeasurement;
  polygonArea?: boolean;
}

export interface WorkshopMapGeometryDisplay {
  id: string;
  kind: WorkshopMapGeometryKind;
  /** Whether this geometry is rendered when the layer is visible. */
  visible?: boolean;
  /** Whether viewers can toggle this geometry independently in the legend. */
  legendVisible?: boolean;
  /** Canonical published Ontology geometry binding used by new Map configurations. */
  geometrySource?: WorkshopMapGeometrySource;
  /** Legacy property-pair configuration retained for read compatibility. */
  geoshapePropertyId?: string;
  longitudePropertyId?: string;
  latitudePropertyId?: string;
  labelPropertyId?: string;
  color?: string;
  size?: number;
  /** Numeric property mapping used for point marker radius. */
  sizeStyle?: WorkshopMapPointSizeStyle;
  /** Point marker presentation and governed symbol source. */
  markerShape?: WorkshopMapPointMarkerShape;
  iconSource?: WorkshopMapPointIconSource;
  rotation?: WorkshopMapPointRotationStyle;
  /** Object-loaded label content, matching the main Map point-label contract. */
  label?: WorkshopMapPointLabelStyle;
  cluster?: WorkshopMapPointClusterStyle;
  /** Heatmap density or numeric property weighting. */
  heatmap?: WorkshopMapHeatmapStyle;
  /** Published point bindings connected by a same-object line segment. */
  sourceBindingId?: string;
  targetBindingId?: string;
  /** Published H3 cell binding rendered as a governed hexagon. */
  h3BindingId?: string;
  /** How a track position is resolved at the selected time. */
  interpolationMode?: WorkshopMapTrackInterpolationMode;
  /** Maximum supported gap between consecutive track samples. */
  maxTimeGapSeconds?: number;
  width?: number;
  /** Property, Function, or Measure-driven stroke width. */
  widthStyle?: WorkshopMapLineWidthStyle;
  strokeStyle?: WorkshopMapLineStrokeStyle;
  fill?: boolean;
  arrows?: boolean;
  /** Governed fact-to-region aggregation rendered by the platform Choropleth service. */
  regionPropertyId?: string;
  regionObjectTypeId?: string;
  regionIdentityPropertyId?: string;
  regionShapeBindingId?: string;
  value?: PlatformMapChoroplethValueDefinition;
  startColor?: string;
  endColor?: string;
  noDataColor?: string;
  strokeColor?: string;
  zoom?: { min: number; max: number };
  loadingMethod?: WorkshopMapLayerLoadingMethod;
}

export interface WorkshopMapObjectLayer {
  id: string;
  name?: string;
  inputObjectSetVariableId: string;
  selectedObjectsVariableId?: string;
  visibleObjectsVariableId?: string;
  visibilityBinding?: string;
  visible?: boolean;
  locked?: boolean;
  legendVisible?: boolean;
  /** Shared fixed opacity applied to every object-backed geometry in the layer. */
  opacity?: number;
  /** Temporal opacity applied to event objects and track samples. */
  opacityStyle?: WorkshopMapLayerOpacityStyle;
  /** Shared property-driven color style applied across the layer's geometries. */
  colorStyle?: WorkshopMapLayerColorStyle;
  /** Object-loaded hover content matching the official Map tooltip row contract. */
  tooltip?: WorkshopMapPointLabelStyle;
  /** Object properties included in object-loaded hover tooltips. */
  tooltipPropertyIds?: string[];
  displays?: WorkshopMapGeometryDisplay[];
}

/** Whether a layer needs full object records for a custom hover tooltip. */
export function workshopMapLayerHasCustomTooltip(
  layer: Pick<WorkshopMapObjectLayer, "tooltip" | "tooltipPropertyIds">
): boolean {
  return Boolean(layer.tooltip?.rows?.length || layer.tooltipPropertyIds?.length);
}

export type WorkshopMapObjectLoadingReason =
  | "custom_tooltip"
  | "label"
  | "time_opacity"
  | "unsupported_geometry_kind";

/**
 * Official Map labels and custom tooltips depend on full object records. Tile
 * loading is available only for point and geoshape displays without either
 * object-only presentation feature.
 */
export function workshopMapDisplayObjectLoadingReasons(
  display: WorkshopMapGeometryDisplay,
  customTooltipEnabled = false,
  timeOpacityEnabled = false
): WorkshopMapObjectLoadingReason[] {
  const reasons: WorkshopMapObjectLoadingReason[] = [];
  const tileGeometrySupported = (
    display.kind === "point" && display.geometrySource?.type !== "track"
  ) || display.kind === "geoshape";
  if (!tileGeometrySupported) reasons.push("unsupported_geometry_kind");
  const legacyLabelConfigured = typeof display.labelPropertyId === "string"
    && Boolean(display.labelPropertyId.trim());
  const pointLabelVisible = display.kind === "point"
    && display.label !== undefined
    && display.label.visibility !== "hidden";
  if (legacyLabelConfigured || pointLabelVisible) reasons.push("label");
  if (customTooltipEnabled && tileGeometrySupported) reasons.push("custom_tooltip");
  if (timeOpacityEnabled) reasons.push("time_opacity");
  return reasons;
}

export function workshopMapDisplayRequiresObjectLoading(
  display: WorkshopMapGeometryDisplay,
  customTooltipEnabled = false,
  timeOpacityEnabled = false
): boolean {
  return workshopMapDisplayObjectLoadingReasons(
    display,
    customTooltipEnabled,
    timeOpacityEnabled
  ).length > 0;
}

/**
 * Keep interactive edits valid without rewriting Auto. Auto remains portable
 * and resolves to Object whenever object-only presentation is configured.
 */
export function normalizeWorkshopMapEditedObjectLayer(
  layer: WorkshopMapObjectLayer
): WorkshopMapObjectLayer {
  const customTooltipEnabled = workshopMapLayerHasCustomTooltip(layer);
  const timeOpacityEnabled = layer.opacityStyle?.mode === "time";
  let changed = false;
  const displays = layer.displays?.map((display) => {
    if (
      display.loadingMethod !== "tile"
      || !workshopMapDisplayRequiresObjectLoading(
        display,
        customTooltipEnabled,
        timeOpacityEnabled
      )
    ) return display;
    changed = true;
    return { ...display, loadingMethod: "object" as const };
  });
  return changed ? { ...layer, displays } : layer;
}

/** A governed, reusable project Map Layer referenced by resource identity. */
export interface WorkshopMapOverlayLayer {
  resourceId: string;
  visible?: boolean;
  opacity?: number;
  legendVisible?: boolean;
}

export interface WorkshopMapDrawingConfiguration {
  enabled?: boolean;
  shapes?: WorkshopMapDrawShape[];
  color?: string;
  opacity?: number;
  outputType?: WorkshopMapShapeOutputType;
  drawnShapesBinding?: string;
  selectedShapeBinding?: string;
  singleDrawMode?: boolean;
  /** Enable the official Workshop "select intersecting" shape operation. */
  shapeBasedSelectionEnabled?: boolean;
  /** Clear drawn Shapes after an enabled Shape operation completes. */
  clearShapesAfterOperation?: boolean;
  /** Split lines and polygons crossing the antimeridian into valid GeoJSON parts. */
  splitOnAntimeridian?: boolean;
  /** Allow users to modify vertices of an existing drawn Shape. */
  shapeEditingEnabled?: boolean;
  /** Search the governed Ontology for objects intersecting a selected Shape. */
  geospatialObjectSearchEnabled?: boolean;
  /** Search governed track projections intersecting a selected Shape. */
  trackSearchEnabled?: boolean;
  /** Filter rendered track breadcrumb samples to a selected Shape. */
  trackBreadcrumbFilterEnabled?: boolean;
  /** Render governed distance, perimeter, and area labels for drawn Shapes. */
  measurements?: WorkshopMapMeasurementConfiguration;
}

export type WorkshopMapEventTrigger =
  | "selected_objects_change"
  | "selected_action_application"
  | "create_new_map"
  | "drawn_shape_change";

export interface WorkshopMapEventBinding {
  trigger: WorkshopMapEventTrigger;
  effect: {
    type: "navigate_page";
    pageId: string;
  };
}

export function normalizeWorkshopMapEventBindings(
  value: unknown
): WorkshopMapEventBinding[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const bindings = value.filter(isRecord).flatMap((entry) => {
    const trigger = entry.trigger;
    const effect = isRecord(entry.effect) ? entry.effect : undefined;
    const pageId = stringValue(effect?.pageId);
    if (
      (
        trigger !== "selected_objects_change"
        && trigger !== "selected_action_application"
        && trigger !== "create_new_map"
        && trigger !== "drawn_shape_change"
      )
      || effect?.type !== "navigate_page"
      || !pageId
    ) return [];
    return [{
      trigger: trigger as WorkshopMapEventTrigger,
      effect: { type: "navigate_page" as const, pageId }
    }];
  });
  return bindings.length ? bindings : undefined;
}

export function normalizeWorkshopMapObjectLayers(
  value: unknown
): WorkshopMapObjectLayer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const layers = value.filter(isRecord).flatMap((entry) => {
    const id = stringValue(entry.id);
    const inputObjectSetVariableId = stringValue(entry.inputObjectSetVariableId);
    if (!id || !inputObjectSetVariableId) return [];
    const displays = mapGeometryDisplaysValue(entry.displays);
    const opacity = numberValue(entry.opacity);
    const opacityStyle = mapLayerOpacityStyleValue(entry.opacityStyle);
    const colorStyle = mapLayerColorStyleValue(entry.colorStyle);
    const tooltip = mapPointLabelStyleValue(entry.tooltip);
    const tooltipPropertyIds = stringArrayValue(entry.tooltipPropertyIds);
    return [{
      id,
      inputObjectSetVariableId,
      ...(stringValue(entry.name) ? { name: stringValue(entry.name) } : {}),
      ...(stringValue(entry.selectedObjectsVariableId)
        ? { selectedObjectsVariableId: stringValue(entry.selectedObjectsVariableId) }
        : {}),
      ...(stringValue(entry.visibleObjectsVariableId)
        ? { visibleObjectsVariableId: stringValue(entry.visibleObjectsVariableId) }
        : {}),
      ...(stringValue(entry.visibilityBinding)
        ? { visibilityBinding: stringValue(entry.visibilityBinding) }
        : {}),
      ...(typeof entry.visible === "boolean" ? { visible: entry.visible } : {}),
      ...(typeof entry.locked === "boolean" ? { locked: entry.locked } : {}),
      ...(typeof entry.legendVisible === "boolean" ? { legendVisible: entry.legendVisible } : {}),
      ...(opacity !== undefined ? { opacity: Math.max(0, Math.min(1, opacity)) } : {}),
      ...(opacityStyle ? { opacityStyle } : {}),
      ...(colorStyle ? { colorStyle } : {}),
      ...(tooltip ? { tooltip } : {}),
      ...(tooltipPropertyIds?.length ? { tooltipPropertyIds } : {}),
      ...(displays ? { displays } : {})
    }];
  });
  const unique = new Map(layers.map((layer) => [layer.id, layer]));
  return unique.size ? [...unique.values()] : undefined;
}

function mapLayerColorStyleValue(value: unknown): WorkshopMapLayerColorStyle | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode === "fixed") return { mode: "fixed" };
  const valueSource = mapStyleValueSourceValue(value.valueSource)
    ?? (stringValue(value.propertyId)
      ? { type: "property" as const, propertyId: stringValue(value.propertyId)! }
      : undefined);
  if (!valueSource) return undefined;
  if (value.mode === "categorical") {
    if (valueSource.type === "time-series") return undefined;
    const mapping = value.mapping === "manual" || value.mapping === "none"
      ? value.mapping
      : "automatic";
    const palette = Array.isArray(value.palette)
      ? value.palette.flatMap((candidate) => hexColorValue(candidate) ? [hexColorValue(candidate)!] : [])
      : undefined;
    const manualColors = isRecord(value.manualColors)
      ? Object.fromEntries(Object.entries(value.manualColors).flatMap(([key, candidate]) => {
          const color = hexColorValue(candidate);
          return key.trim() && color ? [[key.trim(), color]] : [];
        }))
      : undefined;
    return {
      mode: "categorical",
      ...(valueSource.type === "property" ? { propertyId: valueSource.propertyId } : {}),
      ...(isRecord(value.valueSource) ? { valueSource } : {}),
      mapping,
      ...(palette?.length ? { palette } : {}),
      ...(manualColors && Object.keys(manualColors).length ? { manualColors } : {})
    };
  }
  if (value.mode !== "continuous") return undefined;
  const startColor = hexColorValue(value.startColor);
  const endColor = hexColorValue(value.endColor);
  if (!startColor || !endColor) return undefined;
  const domainMode = value.domainMode === "manual" ? "manual" : "automatic";
  const min = numberValue(value.min);
  const max = numberValue(value.max);
  if (domainMode === "manual" && (min === undefined || max === undefined || min >= max)) return undefined;
  return {
    mode: "continuous",
    ...(valueSource.type === "property" ? { propertyId: valueSource.propertyId } : {}),
    ...(isRecord(value.valueSource) ? { valueSource } : {}),
    domainMode,
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    startColor,
    endColor
  };
}

function mapLayerOpacityStyleValue(value: unknown): WorkshopMapLayerOpacityStyle | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode === "fixed") return { mode: "fixed" };
  if (value.mode !== "time") return undefined;
  const activeOpacity = numberValue(value.activeOpacity);
  const inactiveOpacity = numberValue(value.inactiveOpacity);
  const activeBufferSeconds = numberValue(value.activeBufferSeconds);
  const fadeDurationSeconds = numberValue(value.fadeDurationSeconds);
  if (
    activeOpacity === undefined
    || inactiveOpacity === undefined
    || activeBufferSeconds === undefined
    || fadeDurationSeconds === undefined
  ) return undefined;
  return {
    mode: "time",
    activeOpacity: Math.max(0, Math.min(1, activeOpacity)),
    inactiveOpacity: Math.max(0, Math.min(1, inactiveOpacity)),
    activeBufferSeconds: Math.max(0, Math.min(31_536_000, Math.round(activeBufferSeconds))),
    fadeDurationSeconds: Math.max(0, Math.min(31_536_000, Math.round(fadeDurationSeconds))),
    hideUntilOccurred: value.hideUntilOccurred === true
  };
}

export function normalizeWorkshopMapOverlayLayers(
  value: unknown
): WorkshopMapOverlayLayer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const layers = value.filter(isRecord).flatMap((entry) => {
    const resourceId = stringValue(entry.resourceId);
    if (!resourceId) return [];
    const opacity = numberValue(entry.opacity);
    return [{
      resourceId,
      ...(typeof entry.visible === "boolean" ? { visible: entry.visible } : {}),
      ...(opacity !== undefined ? { opacity: Math.max(0, Math.min(1, opacity)) } : {}),
      ...(typeof entry.legendVisible === "boolean"
        ? { legendVisible: entry.legendVisible }
        : {})
    }];
  });
  const unique = new Map(layers.map((layer) => [layer.resourceId, layer]));
  return unique.size ? [...unique.values()] : undefined;
}

export function normalizeWorkshopMapDrawing(
  value: unknown
): WorkshopMapDrawingConfiguration | undefined {
  if (!isRecord(value)) return undefined;
  const shapes = Array.isArray(value.shapes)
    ? [...new Set(value.shapes.filter((shape): shape is WorkshopMapDrawShape => (
        shape === "point"
        || shape === "line"
        || shape === "polygon"
        || shape === "rectangle"
        || shape === "circle"
      )))]
    : undefined;
  const opacity = numberValue(value.opacity);
  const measurements = mapMeasurementConfigurationValue(value.measurements);
  const drawing: WorkshopMapDrawingConfiguration = {
    ...(typeof value.enabled === "boolean" ? { enabled: value.enabled } : {}),
    ...(shapes?.length ? { shapes } : {}),
    ...(hexColorValue(value.color) ? { color: hexColorValue(value.color) } : {}),
    ...(opacity !== undefined ? { opacity: Math.max(0, Math.min(1, opacity)) } : {}),
    ...(value.outputType === "geojson_feature"
      || value.outputType === "geojson_geometry_collection"
      || value.outputType === "geojson"
      || value.outputType === "wkt"
      ? { outputType: value.outputType }
      : {}),
    ...(stringValue(value.drawnShapesBinding)
      ? { drawnShapesBinding: stringValue(value.drawnShapesBinding) }
      : {}),
    ...(stringValue(value.selectedShapeBinding)
      ? { selectedShapeBinding: stringValue(value.selectedShapeBinding) }
      : {}),
    ...(typeof value.singleDrawMode === "boolean"
      ? { singleDrawMode: value.singleDrawMode }
      : {}),
    ...(typeof value.shapeBasedSelectionEnabled === "boolean"
      ? { shapeBasedSelectionEnabled: value.shapeBasedSelectionEnabled }
      : {}),
    ...(typeof value.clearShapesAfterOperation === "boolean"
      ? { clearShapesAfterOperation: value.clearShapesAfterOperation }
      : {}),
    ...(typeof value.splitOnAntimeridian === "boolean"
      ? { splitOnAntimeridian: value.splitOnAntimeridian }
      : {}),
    ...(typeof value.shapeEditingEnabled === "boolean"
      ? { shapeEditingEnabled: value.shapeEditingEnabled }
      : {}),
    ...(typeof value.geospatialObjectSearchEnabled === "boolean"
      ? { geospatialObjectSearchEnabled: value.geospatialObjectSearchEnabled }
      : {}),
    ...(typeof value.trackSearchEnabled === "boolean"
      ? { trackSearchEnabled: value.trackSearchEnabled }
      : {}),
    ...(typeof value.trackBreadcrumbFilterEnabled === "boolean"
      ? { trackBreadcrumbFilterEnabled: value.trackBreadcrumbFilterEnabled }
      : {}),
    ...(measurements ? { measurements } : {})
  };
  return Object.keys(drawing).length ? drawing : undefined;
}

function mapMeasurementConfigurationValue(
  value: unknown
): WorkshopMapMeasurementConfiguration | undefined {
  if (!isRecord(value)) return undefined;
  const line = mapLinearMeasurementValue(value.line);
  const polygonPerimeter = mapLinearMeasurementValue(value.polygonPerimeter);
  const measurements: WorkshopMapMeasurementConfiguration = {
    ...(typeof value.enabled === "boolean" ? { enabled: value.enabled } : {}),
    ...(line ? { line } : {}),
    ...(polygonPerimeter ? { polygonPerimeter } : {}),
    ...(typeof value.polygonArea === "boolean"
      ? { polygonArea: value.polygonArea }
      : {})
  };
  return Object.keys(measurements).length ? measurements : undefined;
}

function mapLinearMeasurementValue(
  value: unknown
): WorkshopMapLinearMeasurement | undefined {
  return value === "none" || value === "segments" || value === "total"
    ? value
    : undefined;
}

function mapGeometryDisplaysValue(value: unknown): WorkshopMapGeometryDisplay[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const displays = value.filter(isRecord).flatMap((entry) => {
    const id = stringValue(entry.id);
    if (!id || (
      entry.kind !== "point"
      && entry.kind !== "heatmap"
      && entry.kind !== "line-segment"
      && entry.kind !== "geoshape"
      && entry.kind !== "h3-hexagon"
      && entry.kind !== "choropleth"
      && entry.kind !== "track-line"
      && entry.kind !== "track-breadcrumb"
    )) return [];
    const kind = entry.kind as WorkshopMapGeometryKind;
    const size = numberValue(entry.size);
    const sizeStyle = mapPointSizeStyleValue(entry.sizeStyle);
    const loadingMethod = mapLoadingMethodValue(entry.loadingMethod);
    const geometrySource = mapGeometrySourceValue(entry.geometrySource);
    const zoom = mapZoomRangeValue(entry.zoom);
    const markerShape = mapPointMarkerShapeValue(entry.markerShape);
    const iconSource = mapPointIconSourceValue(entry.iconSource);
    const rotation = mapPointRotationStyleValue(entry.rotation);
    const label = mapPointLabelStyleValue(entry.label);
    const cluster = mapPointClusterStyleValue(entry.cluster);
    const heatmap = mapHeatmapStyleValue(entry.heatmap);
    const sourceBindingId = stringValue(entry.sourceBindingId);
    const targetBindingId = stringValue(entry.targetBindingId);
    const h3BindingId = stringValue(entry.h3BindingId);
    const interpolationMode = mapTrackInterpolationModeValue(entry.interpolationMode);
    const maxTimeGapSeconds = numberValue(entry.maxTimeGapSeconds);
    const width = numberValue(entry.width);
    const widthStyle = mapLineWidthStyleValue(entry.widthStyle);
    const strokeStyle = mapLineStrokeStyleValue(entry.strokeStyle);
    const choroplethValue = normalizeWorkshopMapChoroplethValue(entry.value);
    return [{
      id,
      kind,
      ...(typeof entry.visible === "boolean" ? { visible: entry.visible } : {}),
      ...(typeof entry.legendVisible === "boolean"
        ? { legendVisible: entry.legendVisible }
        : {}),
      ...(geometrySource ? { geometrySource } : {}),
      ...(stringValue(entry.geoshapePropertyId)
        ? { geoshapePropertyId: stringValue(entry.geoshapePropertyId) }
        : {}),
      ...(stringValue(entry.longitudePropertyId)
        ? { longitudePropertyId: stringValue(entry.longitudePropertyId) }
        : {}),
      ...(stringValue(entry.latitudePropertyId)
        ? { latitudePropertyId: stringValue(entry.latitudePropertyId) }
        : {}),
      ...(stringValue(entry.labelPropertyId)
        ? { labelPropertyId: stringValue(entry.labelPropertyId) }
        : {}),
      ...(hexColorValue(entry.color) ? { color: hexColorValue(entry.color) } : {}),
      ...(size !== undefined ? { size: Math.max(6, Math.min(48, Math.round(size))) } : {}),
      ...(kind === "point" && sizeStyle ? { sizeStyle } : {}),
      ...(kind === "point" && markerShape ? { markerShape } : {}),
      ...(kind === "point" && iconSource ? { iconSource } : {}),
      ...(kind === "point" && rotation ? { rotation } : {}),
      ...(kind === "point" && label ? { label } : {}),
      ...(kind === "point" && cluster ? { cluster } : {}),
      ...(kind === "heatmap" && heatmap ? { heatmap } : {}),
      ...(kind === "line-segment" && sourceBindingId && targetBindingId
        && sourceBindingId !== targetBindingId
        ? { sourceBindingId, targetBindingId }
        : {}),
      ...(kind === "h3-hexagon" && h3BindingId ? { h3BindingId } : {}),
      ...((kind === "track-line"
        || kind === "track-breadcrumb"
        || ((kind === "point" || kind === "heatmap") && geometrySource?.type === "track"))
        && interpolationMode
        ? { interpolationMode }
        : {}),
      ...((kind === "track-line"
        || kind === "track-breadcrumb"
        || ((kind === "point" || kind === "heatmap") && geometrySource?.type === "track"))
        && maxTimeGapSeconds !== undefined
        ? {
            maxTimeGapSeconds: Math.min(
              31_536_000,
              Math.max(1, Math.round(maxTimeGapSeconds))
            )
          }
        : {}),
      ...((kind === "line-segment" || kind === "h3-hexagon") && width !== undefined
        ? { width: Math.max(1, Math.min(20, width)) }
        : {}),
      ...((kind === "line-segment" || kind === "geoshape" || kind === "h3-hexagon") && widthStyle
        ? { widthStyle }
        : {}),
      ...((kind === "line-segment" || kind === "h3-hexagon") && strokeStyle
        ? { strokeStyle }
        : {}),
      ...(kind === "line-segment" && typeof entry.arrows === "boolean"
        ? { arrows: entry.arrows }
        : {}),
      ...(kind === "h3-hexagon" && typeof entry.fill === "boolean"
        ? { fill: entry.fill }
        : {}),
      ...(kind === "choropleth" && stringValue(entry.regionPropertyId)
        ? { regionPropertyId: stringValue(entry.regionPropertyId) }
        : {}),
      ...(kind === "choropleth" && stringValue(entry.regionObjectTypeId)
        ? { regionObjectTypeId: stringValue(entry.regionObjectTypeId) }
        : {}),
      ...(kind === "choropleth" && stringValue(entry.regionIdentityPropertyId)
        ? { regionIdentityPropertyId: stringValue(entry.regionIdentityPropertyId) }
        : {}),
      ...(kind === "choropleth" && stringValue(entry.regionShapeBindingId)
        ? { regionShapeBindingId: stringValue(entry.regionShapeBindingId) }
        : {}),
      ...(kind === "choropleth" && choroplethValue ? { value: choroplethValue } : {}),
      ...(kind === "choropleth" && hexColorValue(entry.startColor)
        ? { startColor: hexColorValue(entry.startColor) }
        : {}),
      ...(kind === "choropleth" && hexColorValue(entry.endColor)
        ? { endColor: hexColorValue(entry.endColor) }
        : {}),
      ...(kind === "choropleth" && hexColorValue(entry.noDataColor)
        ? { noDataColor: hexColorValue(entry.noDataColor) }
        : {}),
      ...(kind === "choropleth" && hexColorValue(entry.strokeColor)
        ? { strokeColor: hexColorValue(entry.strokeColor) }
        : {}),
      ...(kind === "choropleth" && width !== undefined
        ? { width: Math.max(1, Math.min(20, width)) }
        : {}),
      ...(zoom ? { zoom } : {}),
      ...(loadingMethod ? { loadingMethod } : {})
    }];
  });
  return displays.length ? displays : undefined;
}

export function normalizeWorkshopMapChoroplethValue(
  value: unknown
): PlatformMapChoroplethValueDefinition | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "standard") {
    const metric = mapChoroplethMetric(value.metric);
    return metric ? { kind: "standard", metric } : undefined;
  }
  if (
    value.kind !== "expression"
    || !Array.isArray(value.aggregations)
    || !Array.isArray(value.regionProperties)
    || value.aggregations.length === 0
    || value.aggregations.length + value.regionProperties.length
      > PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES
  ) return undefined;
  const aggregationIds = new Set<string>();
  const aggregations = value.aggregations.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const id = mapChoroplethReferenceId(candidate.id, aggregationIds);
    const metric = mapChoroplethMetric(candidate.metric);
    return id && metric ? [{ id, metric }] : [];
  });
  const regionIds = new Set<string>();
  const regionProperties = value.regionProperties.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const id = mapChoroplethReferenceId(candidate.id, regionIds);
    const propertyId = stringValue(candidate.propertyId);
    return id && propertyId ? [{ id, propertyId }] : [];
  });
  if (
    aggregations.length !== value.aggregations.length
    || regionProperties.length !== value.regionProperties.length
  ) return undefined;
  const expression = value.expression as CalculationExpression;
  const validation = validateCalculationExpression(expression);
  if (!validation.ok) return undefined;
  const analysis = analyzeCalculationExpression(expression);
  const allowedPaths = new Set([
    ...aggregations.map(({ id }) => `aggregations.${id}`),
    ...regionProperties.map(({ id }) => `region.${id}`)
  ]);
  if (
    analysis.inputPaths.length === 0
    || analysis.inputPaths.some((path) => !allowedPaths.has(path))
    || analysis.inferredType !== "number" && analysis.inferredType !== "unknown"
  ) return undefined;
  return { kind: "expression", aggregations, regionProperties, expression };
}

function mapChoroplethMetric(value: unknown): PlatformObjectAggregationMetric | undefined {
  if (!isRecord(value)) return undefined;
  if (value.operation === "count") return { operation: "count" };
  if (![
    "sum",
    "average",
    "min",
    "max",
    "cardinality"
  ].includes(String(value.operation))) return undefined;
  const propertyId = stringValue(value.propertyId);
  if (!propertyId || value.valueType !== undefined && value.valueType !== "number") return undefined;
  return {
    operation: value.operation as Exclude<PlatformObjectAggregationMetric["operation"], "count" | "median">,
    propertyId,
    ...(value.operation !== "cardinality" && value.valueType === "number"
      ? { valueType: "number" as const }
      : {})
  };
}

function mapChoroplethReferenceId(value: unknown, identities: Set<string>): string | undefined {
  const id = stringValue(value);
  if (!id || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id) || identities.has(id)) {
    return undefined;
  }
  identities.add(id);
  return id;
}

function mapLineStrokeStyleValue(value: unknown): WorkshopMapLineStrokeStyle | undefined {
  return value === "solid" || value === "dashed" || value === "dotted"
    ? value
    : undefined;
}

function mapPointMarkerShapeValue(value: unknown): WorkshopMapPointMarkerShape | undefined {
  return value === "circle" || value === "pin" || value === "icon" ? value : undefined;
}

function mapPointIconSourceValue(value: unknown): WorkshopMapPointIconSource | undefined {
  if (!isRecord(value)) return undefined;
  if (value.type === "object-default") return { type: "object-default" };
  if (value.type === "property") {
    const propertyId = stringValue(value.propertyId);
    return propertyId ? { type: "property", propertyId } : undefined;
  }
  if (value.type !== "fixed" || !mapPointIconNameValue(value.icon)) return undefined;
  return { type: "fixed", icon: value.icon };
}

function mapPointIconNameValue(value: unknown): value is WorkshopMapPointIconName {
  return value === "arrow-up"
    || value === "circle"
    || value === "diamond"
    || value === "map-marker"
    || value === "ship"
    || value === "star";
}

function mapPointRotationStyleValue(value: unknown): WorkshopMapPointRotationStyle | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode === "automatic") return { mode: "automatic" };
  if (value.mode === "fixed") {
    const degrees = numberValue(value.degrees);
    return degrees === undefined ? undefined : { mode: "fixed", degrees };
  }
  if (value.mode !== "value") return undefined;
  const source = mapStyleValueSourceValue(value.valueSource);
  if (!source || source.type === "time-series") return undefined;
  if (value.mapping === "none") return { mode: "value", valueSource: source, mapping: "none" };
  const inputMin = numberValue(value.inputMin);
  const inputMax = numberValue(value.inputMax);
  const outputMin = numberValue(value.outputMin);
  const outputMax = numberValue(value.outputMax);
  return inputMin !== undefined
    && inputMax !== undefined
    && inputMin < inputMax
    && outputMin !== undefined
    && outputMax !== undefined
    && outputMin < outputMax
    ? {
        mode: "value",
        valueSource: source,
        mapping: "scaled",
        inputMin,
        inputMax,
        outputMin,
        outputMax
      }
    : undefined;
}

function mapPointLabelStyleValue(value: unknown): WorkshopMapPointLabelStyle | undefined {
  if (!isRecord(value)) return undefined;
  const visibility = value.visibility === "always" || value.visibility === "hover"
    || value.visibility === "hidden"
    ? value.visibility
    : undefined;
  const presentation = value.presentation === "card" || value.presentation === "minimal"
    ? value.presentation
    : undefined;
  if (!visibility || !presentation || !Array.isArray(value.rows)) return undefined;
  const rows = value.rows.slice(0, 8).flatMap<WorkshopMapPointLabelRow>((candidate) => {
    if (!isRecord(candidate)) return [];
    const displayName = stringValue(candidate.displayName);
    const rowPresentation = {
      ...(displayName ? { displayName } : {}),
      ...(typeof candidate.showTitle === "boolean" ? { showTitle: candidate.showTitle } : {})
    };
    if (candidate.type === "display-name") return [{ type: "display-name", ...rowPresentation }];
    const propertyId = stringValue(candidate.propertyId);
    if (candidate.type === "property" && propertyId) {
      return [{ type: "property", propertyId, ...rowPresentation }];
    }
    if (candidate.type === "series" && propertyId) {
      return [{ type: "series", propertyId, ...rowPresentation }];
    }
    if (candidate.type === "time-series-property" && propertyId) {
      return [{ type: "time-series-property", propertyId, ...rowPresentation }];
    }
    const linkTypeId = stringValue(candidate.linkTypeId);
    const linkedObjectTypeId = stringValue(candidate.linkedObjectTypeId);
    if (candidate.type === "linked-object-count" && linkTypeId && linkedObjectTypeId) {
      return [{
        type: "linked-object-count",
        linkTypeId,
        linkedObjectTypeId,
        direction: candidate.direction === "incoming" ? "incoming" : "outgoing",
        ...rowPresentation
      }];
    }
    const source = mapStyleValueSourceValue(candidate.valueSource);
    return candidate.type === "function" && source?.type === "function"
      ? [{ type: "function", valueSource: source, ...rowPresentation }]
      : [];
  });
  if (!rows.length) return undefined;
  const zoom = mapZoomRangeValue(value.zoom);
  return {
    visibility,
    presentation,
    rows,
    enableHeader: value.enableHeader === true,
    showMissingData: value.showMissingData === true,
    ...(zoom ? { zoom } : {})
  };
}

function mapPointClusterStyleValue(value: unknown): WorkshopMapPointClusterStyle | undefined {
  if (!isRecord(value) || typeof value.enabled !== "boolean") return undefined;
  const radius = numberValue(value.radius);
  const maxZoom = numberValue(value.maxZoom);
  const aggregation = value.aggregation === "sum" || value.aggregation === "average"
    ? value.aggregation
    : "count";
  const propertyId = stringValue(value.propertyId);
  return {
    enabled: value.enabled,
    ...(radius !== undefined ? { radius: Math.max(10, Math.min(100, Math.round(radius))) } : {}),
    ...(maxZoom !== undefined ? { maxZoom: Math.max(0, Math.min(24, Math.round(maxZoom))) } : {}),
    aggregation,
    ...(aggregation !== "count" && propertyId ? { propertyId } : {}),
    ...(typeof value.colorByValue === "boolean" ? { colorByValue: value.colorByValue } : {}),
    ...(typeof value.radiusByValue === "boolean" ? { radiusByValue: value.radiusByValue } : {})
  };
}

function mapHeatmapStyleValue(value: unknown): WorkshopMapHeatmapStyle | undefined {
  if (!isRecord(value)) return undefined;
  const intensity = numberValue(value.intensity);
  const radius = numberValue(value.radius);
  const weightPropertyId = stringValue(value.weightPropertyId);
  const style: WorkshopMapHeatmapStyle = {
    ...(intensity !== undefined ? { intensity: Math.max(0.1, Math.min(5, intensity)) } : {}),
    ...(radius !== undefined ? { radius: Math.max(1, Math.min(100, radius)) } : {}),
    ...(weightPropertyId ? { weightPropertyId } : {})
  };
  return Object.keys(style).length ? style : undefined;
}

function mapPointSizeStyleValue(value: unknown): WorkshopMapPointSizeStyle | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode === "fixed") return { mode: "fixed" };
  if (value.mode !== "property") return undefined;
  const valueSource = mapStyleValueSourceValue(value.valueSource)
    ?? (stringValue(value.propertyId)
      ? { type: "property" as const, propertyId: stringValue(value.propertyId)! }
      : undefined);
  if (!valueSource) return undefined;
  const mapping = value.mapping === "none" ? "none" : "scaled";
  if (mapping === "none") return {
    mode: "property",
    ...(valueSource.type === "property" ? { propertyId: valueSource.propertyId } : {}),
    ...(isRecord(value.valueSource) ? { valueSource } : {}),
    mapping
  };
  const inputMin = numberValue(value.inputMin);
  const inputMax = numberValue(value.inputMax);
  const outputMin = numberValue(value.outputMin);
  const outputMax = numberValue(value.outputMax);
  const manualDomain = value.domainMode === "manual"
    && inputMin !== undefined
    && inputMax !== undefined
    && inputMin < inputMax;
  return {
    mode: "property",
    ...(valueSource.type === "property" ? { propertyId: valueSource.propertyId } : {}),
    ...(isRecord(value.valueSource) ? { valueSource } : {}),
    mapping,
    domainMode: manualDomain ? "manual" : "automatic",
    ...(manualDomain ? { inputMin, inputMax } : {}),
    ...(outputMin !== undefined && outputMax !== undefined && outputMin < outputMax
      ? {
          outputMin: Math.max(3, Math.min(48, outputMin)),
          outputMax: Math.max(3, Math.min(48, outputMax))
        }
      : {})
  };
}

function mapLineWidthStyleValue(value: unknown): WorkshopMapLineWidthStyle | undefined {
  if (!isRecord(value)) return undefined;
  if (value.mode === "fixed") return { mode: "fixed" };
  if (value.mode !== "value") return undefined;
  const valueSource = mapStyleValueSourceValue(value.valueSource);
  if (!valueSource) return undefined;
  const mapping = value.mapping === "none" ? "none" : "scaled";
  if (mapping === "none") return { mode: "value", valueSource, mapping };
  const inputMin = numberValue(value.inputMin);
  const inputMax = numberValue(value.inputMax);
  const outputMin = numberValue(value.outputMin);
  const outputMax = numberValue(value.outputMax);
  const boundedOutputMin = outputMin === undefined ? undefined : Math.max(1, Math.min(20, outputMin));
  const boundedOutputMax = outputMax === undefined ? undefined : Math.max(1, Math.min(20, outputMax));
  const manualDomain = value.domainMode === "manual"
    && inputMin !== undefined
    && inputMax !== undefined
    && inputMin < inputMax;
  return {
    mode: "value",
    valueSource,
    mapping,
    domainMode: manualDomain ? "manual" : "automatic",
    ...(manualDomain ? { inputMin, inputMax } : {}),
    ...(boundedOutputMin !== undefined && boundedOutputMax !== undefined
      && boundedOutputMin < boundedOutputMax
      ? {
          outputMin: boundedOutputMin,
          outputMax: boundedOutputMax
        }
      : {})
  };
}

function mapStyleValueSourceValue(value: unknown): WorkshopMapStyleValueSource | undefined {
  if (!isRecord(value)) return undefined;
  if (value.type === "property") {
    const propertyId = stringValue(value.propertyId);
    return propertyId ? { type: "property", propertyId } : undefined;
  }
  if (value.type === "time-series") {
    const propertyId = stringValue(value.propertyId);
    return propertyId ? { type: "time-series", propertyId } : undefined;
  }
  if (value.type !== "function") return undefined;
  const functionId = stringValue(value.functionId);
  const version = stringValue(value.version);
  const objectInputId = stringValue(value.objectInputId);
  const outputId = stringValue(value.outputId);
  const identityPath = stringValue(value.identityPath);
  const argumentBindings = isRecord(value.argumentBindings)
    ? Object.fromEntries(Object.entries(value.argumentBindings).flatMap(([inputId, candidate]) => {
        const variableId = stringValue(candidate);
        return inputId.trim() && variableId ? [[inputId.trim(), variableId]] : [];
      }))
    : undefined;
  return functionId && version && objectInputId && outputId && identityPath
    ? {
        type: "function",
        functionId,
        version,
        objectInputId,
        outputId,
        identityPath,
        ...(argumentBindings && Object.keys(argumentBindings).length ? { argumentBindings } : {})
      }
    : undefined;
}

function mapLoadingMethodValue(value: unknown): WorkshopMapLayerLoadingMethod | undefined {
  if (value === "auto" || value === "tile" || value === "object") return value;
  if (value === "all") return "object";
  if (value === "viewport") return "auto";
  return undefined;
}

function mapTrackInterpolationModeValue(
  value: unknown
): WorkshopMapTrackInterpolationMode | undefined {
  return value === "linear" || value === "last-known" ? value : undefined;
}

function mapGeometrySourceValue(value: unknown): WorkshopMapGeometrySource | undefined {
  if (!isRecord(value) || (
    value.type !== "geopoint"
    && value.type !== "geoshape"
    && value.type !== "track"
  )) return undefined;
  const bindingId = stringValue(value.bindingId);
  return bindingId ? { type: value.type, bindingId } : undefined;
}

function mapZoomRangeValue(value: unknown): { min: number; max: number } | undefined {
  if (!isRecord(value)) return undefined;
  const parsedMin = numberValue(value.min);
  const parsedMax = numberValue(value.max);
  if (parsedMin === undefined || parsedMax === undefined) return undefined;
  const min = Math.max(0, Math.min(24, Math.round(parsedMin)));
  const max = Math.max(min, Math.min(24, Math.round(parsedMax)));
  return { min, max };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArrayValue(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = [...new Set(value.flatMap((entry) => {
    const parsed = stringValue(entry);
    return parsed ? [parsed] : [];
  }))];
  return values.length ? values : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function hexColorValue(value: unknown): string | undefined {
  return value === "transparent" || (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value))
    ? value
    : undefined;
}
