import type { PlatformMapObjectTileProvider } from "#shared/map-object-tiles";
import {
  workshopMapLayerHasCustomTooltip,
  workshopMapDisplayRequiresObjectLoading,
  type WorkshopMapGeometryDisplay,
  type WorkshopMapLayerLoadingMethod
} from "#shared/workshop";
import type { ObjectType } from "../../../shared/types";
import {
  mapLoadingMethodCapability,
  type MapLoadingMethodCapability
} from "../../map/model/layers/mapLoadingMethod";
import type {
  MapDisplay,
  MapChoroplethDisplay,
  MapGeoshapeDisplay,
  MapHeatmapDisplay,
  MapH3HexagonDisplay,
  MapLayerState,
  MapLineSegmentDisplay,
  MapFunctionValuesBySource,
  MapNumericStyle,
  MapPointColorStyle,
  MapPointDisplay,
  MapTrackDisplay
} from "../../map/model/shared/mapTypes";
import {
  workshopMapNumericDomain,
  workshopMapStyleValueSource,
  type WorkshopLocalMapLayerRuntime
} from "./localMapRuntime";
import { workshopPlatformRecordFromRuntimeObject } from "./workshopObjectRuntime";

export type WorkshopMapPointBindingResolution =
  | { state: "ready"; binding: NonNullable<ObjectType["spatial"]>["pointBindings"][number] }
  | { state: "missing" | "ambiguous" | "invalid_spatial_reference" };

export type WorkshopMapShapeBindingResolution =
  | { state: "ready"; binding: NonNullable<NonNullable<ObjectType["spatial"]>["shapeBindings"]>[number] }
  | { state: "missing" | "ambiguous" | "invalid_spatial_reference" };

export type WorkshopMapTrackBindingResolution =
  | { state: "ready"; binding: NonNullable<NonNullable<ObjectType["spatial"]>["trackBindings"]>[number] }
  | { state: "missing" | "ambiguous" | "invalid_spatial_reference" };

export type WorkshopMapLineSegmentBindingResolution =
  | {
      state: "ready";
      sourceBinding: NonNullable<ObjectType["spatial"]>["pointBindings"][number];
      targetBinding: NonNullable<ObjectType["spatial"]>["pointBindings"][number];
    }
  | { state: "missing" | "invalid_spatial_reference" };

export type WorkshopMapH3BindingResolution =
  | { state: "ready"; binding: NonNullable<NonNullable<ObjectType["spatial"]>["h3Bindings"]>[number] }
  | { state: "missing" | "ambiguous" };

export type WorkshopMapLoadingMethodBlocker =
  | MapLoadingMethodCapability["tileBlockers"][number]
  | "missing_project"
  | "missing_canonical_object_type"
  | "missing_published_binding"
  | "ambiguous_published_binding"
  | "invalid_spatial_reference";

export type WorkshopMapLoadingMethodCapability = {
  configured: WorkshopMapLayerLoadingMethod;
  effective: "tile" | "object" | "unavailable";
  tileSupported: boolean;
  blockers: WorkshopMapLoadingMethodBlocker[];
  layer?: MapLayerState;
  display?: MapPointDisplay | MapHeatmapDisplay | MapChoroplethDisplay | MapLineSegmentDisplay | MapGeoshapeDisplay | MapH3HexagonDisplay | MapTrackDisplay;
  mapCapability?: MapLoadingMethodCapability;
  tileCapability?: MapLoadingMethodCapability;
};

type WorkshopProjectedMapDisplay =
  | MapPointDisplay
  | MapHeatmapDisplay
  | MapChoroplethDisplay
  | MapLineSegmentDisplay
  | MapGeoshapeDisplay
  | MapH3HexagonDisplay
  | MapTrackDisplay;

export function workshopLocalMapTileLayerCandidate(
  layer: WorkshopLocalMapLayerRuntime,
  canonicalObjectType: ObjectType | undefined
): MapLayerState | null {
  if (layer.tileMembership !== "complete_explicit") return null;
  return workshopLocalMapCanonicalLayerCandidate(layer, canonicalObjectType, false);
}

/** Canonical Map layer projection used by governed Function styling as well as Tile loading. */
export function workshopLocalMapStyleLayerCandidate(
  layer: WorkshopLocalMapLayerRuntime,
  canonicalObjectType: ObjectType | undefined
): MapLayerState | null {
  return workshopLocalMapCanonicalLayerCandidate(layer, canonicalObjectType, true);
}

function workshopLocalMapCanonicalLayerCandidate(
  layer: WorkshopLocalMapLayerRuntime,
  canonicalObjectType: ObjectType | undefined,
  includeObjectDisplays: boolean
): MapLayerState | null {
  if (!canonicalObjectType) return null;
  const displays = layer.displays.flatMap<MapDisplay>((display) => {
    if (display.visible === false) return [];
    if (!includeObjectDisplays && display.loadingMethod === "object") return [];
    if (
      !includeObjectDisplays
      && workshopMapDisplayRequiresObjectLoading(
        display,
        workshopMapLayerHasCustomTooltip(layer),
        layer.opacityStyle?.mode === "time"
      )
    ) return [];
    if (display.kind === "track-line" || display.kind === "track-breadcrumb") return [];
    if (display.kind === "line-segment") {
      const resolution = resolveWorkshopMapLineSegmentBindings(canonicalObjectType, display);
      return resolution.state === "ready" ? [workshopLineSegmentDisplay(display)] : [];
    }
    if (display.kind === "h3-hexagon") {
      const resolution = resolveWorkshopMapH3Binding(canonicalObjectType, display);
      return resolution.state === "ready" ? [workshopH3HexagonDisplay(display)] : [];
    }
    if (display.kind === "choropleth") {
      const projected = workshopChoroplethDisplay(display);
      return projected ? [projected] : [];
    }
    if (display.kind === "point" || display.kind === "heatmap") {
      const resolution = display.geometrySource?.type === "track"
        ? resolveWorkshopMapTrackBinding(canonicalObjectType, display)
        : resolveWorkshopMapPointBinding(canonicalObjectType, display);
      return resolution.state === "ready"
        ? [display.kind === "heatmap"
            ? workshopHeatmapDisplay(display, resolution.binding.bindingId)
            : workshopPointDisplay(display, resolution.binding.bindingId, layer.records)]
        : [];
    }
    const resolution = resolveWorkshopMapShapeBinding(canonicalObjectType, display);
    return resolution.state === "ready"
      ? [workshopGeoshapeDisplay(display, resolution.binding.bindingId)]
      : [];
  });
  if (!displays.length) return null;
  return {
    id: layer.id,
    name: layer.name,
    objectType: canonicalObjectType,
    records: layer.records.map(workshopPlatformRecordFromRuntimeObject),
    points: [],
    excludedObjectIds: [],
    membershipMode: "explicit",
    status: "ready",
    visible: layer.visible,
    locked: layer.locked,
    color: layer.color,
    style: {
      opacity: layer.opacity ?? 1,
      opacityStyle: layer.opacityStyle ?? { mode: "fixed" },
      displays,
      color: workshopMapLayerColorStyle(layer),
      legend: { visible: layer.legendVisible, hiddenEntryIds: [] }
    }
  };
}

export function workshopLocalMapStyleLayerCandidates(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  canonicalObjectTypes: readonly ObjectType[],
  projectId?: string
): MapLayerState[] {
  if (!projectId?.trim()) return [];
  return layers.flatMap((layer) => {
    const canonical = canonicalObjectTypes.find(
      (candidate) => candidate.id === layer.objectTypeId
    );
    const candidate = workshopLocalMapStyleLayerCandidate(layer, canonical);
    return candidate ? [candidate] : [];
  });
}

export function workshopMapLayerColorStyle(
  layer: Pick<WorkshopLocalMapLayerRuntime, "colorStyle" | "records">,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapPointColorStyle {
  const style = layer.colorStyle;
  if (!style || style.mode === "fixed") return { mode: "fixed" };
  const valueSource = workshopMapStyleValueSource(style);
  if (style.mode === "categorical") {
    if (valueSource.type === "time-series") return { mode: "fixed" };
    return {
      mode: "categorical",
      valueSource,
      mapping: style.mapping ?? "automatic",
      ...(style.palette?.length ? { palette: style.palette } : {}),
      ...(style.manualColors ? { manualColors: style.manualColors } : {})
    };
  }
  const automaticDomain = workshopMapNumericDomain(
    layer.records,
    valueSource,
    functionValuesBySource,
    selectedTime
  );
  const min = style.domainMode === "manual" ? style.min : automaticDomain?.[0];
  const max = style.domainMode === "manual" ? style.max : automaticDomain?.[1];
  return {
    mode: "continuous",
    valueSource,
    domainMode: style.domainMode ?? "automatic",
    min: min ?? 0,
    max: max ?? 1,
    startColor: style.startColor,
    endColor: style.endColor
  };
}

/** Preserves governed Workshop geometry semantics when materializing a full Map resource. */
export function workshopMapDisplayFromConfiguration(
  display: WorkshopMapGeometryDisplay,
  records: WorkshopLocalMapLayerRuntime["records"] = [],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapDisplay | null {
  if (display.kind === "line-segment" && display.sourceBindingId && display.targetBindingId) {
    return workshopLineSegmentDisplay(display, records, functionValuesBySource, selectedTime);
  }
  if (display.kind === "h3-hexagon" && display.h3BindingId) {
    return workshopH3HexagonDisplay(display, records, functionValuesBySource, selectedTime);
  }
  if (display.kind === "choropleth") {
    return workshopChoroplethDisplay(display);
  }
  const source = display.geometrySource;
  if (!source) return null;
  if (display.kind === "point" && (source.type === "geopoint" || source.type === "track")) {
    return workshopPointDisplay(
      display,
      source.bindingId,
      records,
      functionValuesBySource,
      selectedTime
    );
  }
  if (display.kind === "heatmap" && (source.type === "geopoint" || source.type === "track")) {
    return workshopHeatmapDisplay(display, source.bindingId);
  }
  if (display.kind === "geoshape" && source.type === "geoshape") {
    return workshopGeoshapeDisplay(
      display, source.bindingId, records, functionValuesBySource, selectedTime
    );
  }
  if (
    (display.kind === "track-line" || display.kind === "track-breadcrumb")
    && source.type === "track"
  ) {
    return workshopTrackDisplay(display, source.bindingId);
  }
  return null;
}

export function workshopLocalMapTileLayerCandidates(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  canonicalObjectTypes: readonly ObjectType[],
  projectId?: string
): MapLayerState[] {
  if (!projectId?.trim()) return [];
  return layers.flatMap((layer) => {
    const canonical = canonicalObjectTypes.find(
      (candidate) => candidate.id === layer.objectTypeId
    );
    const candidate = workshopLocalMapTileLayerCandidate(layer, canonical);
    return candidate ? [candidate] : [];
  });
}

export function resolveWorkshopMapPointBinding(
  objectType: ObjectType | undefined,
  display: Pick<WorkshopMapGeometryDisplay,
    "geometrySource" | "longitudePropertyId" | "latitudePropertyId">
): WorkshopMapPointBindingResolution {
  if (display.geometrySource && display.geometrySource.type !== "geopoint") {
    return { state: "missing" };
  }
  const bindings = objectType?.spatial?.pointBindings ?? [];
  const configuredBindingId = display.geometrySource?.type === "geopoint"
    ? display.geometrySource.bindingId.trim()
    : "";
  const hasLegacyPair = Boolean(display.longitudePropertyId || display.latitudePropertyId);
  const candidates = configuredBindingId
    ? bindings.filter((binding) => binding.bindingId === configuredBindingId)
    : hasLegacyPair
      ? bindings.filter((binding) => (
          Boolean(display.longitudePropertyId)
          && Boolean(display.latitudePropertyId)
          && binding.longitudePropertyId === display.longitudePropertyId
          && binding.latitudePropertyId === display.latitudePropertyId
        ))
      : bindings;
  if (!candidates.length) return { state: "missing" };
  if (candidates.length !== 1) return { state: "ambiguous" };
  const binding = candidates[0]!;
  if (
    binding.spatialReference?.srid !== undefined
    && binding.spatialReference.srid !== 4326
  ) return { state: "invalid_spatial_reference" };
  if (
    binding.spatialReference?.axisOrder !== undefined
    && binding.spatialReference.axisOrder !== "longitude_latitude"
  ) return { state: "invalid_spatial_reference" };
  return { state: "ready", binding };
}

export function resolveWorkshopMapShapeBinding(
  objectType: ObjectType | undefined,
  display: Pick<WorkshopMapGeometryDisplay, "geometrySource" | "geoshapePropertyId">
): WorkshopMapShapeBindingResolution {
  if (display.geometrySource && display.geometrySource.type !== "geoshape") {
    return { state: "missing" };
  }
  const bindings = objectType?.spatial?.shapeBindings ?? [];
  const configuredBindingId = display.geometrySource?.type === "geoshape"
    ? display.geometrySource.bindingId.trim()
    : "";
  const legacyPropertyId = display.geoshapePropertyId?.trim() ?? "";
  const candidates = configuredBindingId
    ? bindings.filter((binding) => binding.bindingId === configuredBindingId)
    : legacyPropertyId
      ? bindings.filter((binding) => binding.propertyId === legacyPropertyId)
      : bindings;
  if (!candidates.length) return { state: "missing" };
  if (candidates.length !== 1) return { state: "ambiguous" };
  const binding = candidates[0]!;
  if (binding.spatialReference?.srid !== undefined && binding.spatialReference.srid !== 4326) {
    return { state: "invalid_spatial_reference" };
  }
  if (
    binding.spatialReference?.axisOrder !== undefined
    && binding.spatialReference.axisOrder !== "longitude_latitude"
  ) return { state: "invalid_spatial_reference" };
  return { state: "ready", binding };
}

export function resolveWorkshopMapTrackBinding(
  objectType: ObjectType | undefined,
  display: Pick<WorkshopMapGeometryDisplay, "geometrySource">
): WorkshopMapTrackBindingResolution {
  if (display.geometrySource && display.geometrySource.type !== "track") {
    return { state: "missing" };
  }
  const bindings = objectType?.spatial?.trackBindings ?? [];
  const configuredBindingId = display.geometrySource?.type === "track"
    ? display.geometrySource.bindingId.trim()
    : "";
  const candidates = configuredBindingId
    ? bindings.filter((binding) => binding.bindingId === configuredBindingId)
    : bindings;
  if (!candidates.length) return { state: "missing" };
  if (candidates.length !== 1) return { state: "ambiguous" };
  const binding = candidates[0]!;
  if (
    (binding.spatialReference?.srid !== undefined && binding.spatialReference.srid !== 4326)
    || (binding.spatialReference?.axisOrder !== undefined
      && binding.spatialReference.axisOrder !== "longitude_latitude")
  ) return { state: "invalid_spatial_reference" };
  return { state: "ready", binding };
}

export function resolveWorkshopMapLineSegmentBindings(
  objectType: ObjectType | undefined,
  display: Pick<WorkshopMapGeometryDisplay, "sourceBindingId" | "targetBindingId">
): WorkshopMapLineSegmentBindingResolution {
  const sourceBindingId = display.sourceBindingId?.trim();
  const targetBindingId = display.targetBindingId?.trim();
  if (!sourceBindingId || !targetBindingId || sourceBindingId === targetBindingId) {
    return { state: "missing" };
  }
  const bindings = objectType?.spatial?.pointBindings ?? [];
  const sourceBinding = bindings.find((binding) => binding.bindingId === sourceBindingId);
  const targetBinding = bindings.find((binding) => binding.bindingId === targetBindingId);
  if (!sourceBinding || !targetBinding) return { state: "missing" };
  if ([sourceBinding, targetBinding].some((binding) => (
    (binding.spatialReference?.srid !== undefined && binding.spatialReference.srid !== 4326)
    || (binding.spatialReference?.axisOrder !== undefined
      && binding.spatialReference.axisOrder !== "longitude_latitude")
  ))) return { state: "invalid_spatial_reference" };
  return { state: "ready", sourceBinding, targetBinding };
}

export function resolveWorkshopMapH3Binding(
  objectType: ObjectType | undefined,
  display: Pick<WorkshopMapGeometryDisplay, "h3BindingId">
): WorkshopMapH3BindingResolution {
  const bindings = objectType?.spatial?.h3Bindings ?? [];
  const bindingId = display.h3BindingId?.trim();
  const candidates = bindingId
    ? bindings.filter((binding) => binding.bindingId === bindingId)
    : bindings;
  if (!candidates.length) return { state: "missing" };
  if (candidates.length !== 1) return { state: "ambiguous" };
  return { state: "ready", binding: candidates[0]! };
}

export function workshopMapLoadingMethodCapability({
  canonicalObjectType,
  display,
  layerId,
  layerName,
  projectId,
  tileProvider
}: {
  canonicalObjectType?: ObjectType;
  display: WorkshopMapGeometryDisplay;
  layerId: string;
  layerName: string;
  projectId?: string;
  tileProvider?: PlatformMapObjectTileProvider;
}): WorkshopMapLoadingMethodCapability {
  const configured = display.loadingMethod ?? "auto";
  const blockers: WorkshopMapLoadingMethodBlocker[] = [];
  if (!projectId?.trim()) blockers.push("missing_project");
  if (!canonicalObjectType) blockers.push("missing_canonical_object_type");
  let resolutionState: "ready" | "missing" | "ambiguous" | "invalid_spatial_reference" = "missing";
  let mapDisplay: WorkshopProjectedMapDisplay | undefined;
  if (display.kind === "choropleth") {
    resolutionState = workshopChoroplethDisplay(display) ? "ready" : "missing";
    mapDisplay = workshopChoroplethDisplay(display) ?? undefined;
  } else if (display.kind === "line-segment") {
    const resolution = resolveWorkshopMapLineSegmentBindings(canonicalObjectType, display);
    resolutionState = resolution.state;
    if (resolution.state === "ready") mapDisplay = workshopLineSegmentDisplay(display);
  } else if (display.kind === "h3-hexagon") {
    const resolution = resolveWorkshopMapH3Binding(canonicalObjectType, display);
    resolutionState = resolution.state;
    if (resolution.state === "ready") mapDisplay = workshopH3HexagonDisplay(display);
  } else if (display.kind === "geoshape") {
    const resolution = resolveWorkshopMapShapeBinding(canonicalObjectType, display);
    resolutionState = resolution.state;
    if (resolution.state === "ready") {
      mapDisplay = workshopGeoshapeDisplay(display, resolution.binding.bindingId);
    }
  } else if (display.kind === "track-line" || display.kind === "track-breadcrumb") {
    const resolution = resolveWorkshopMapTrackBinding(canonicalObjectType, display);
    resolutionState = resolution.state;
    if (resolution.state === "ready") {
      mapDisplay = workshopTrackDisplay(display, resolution.binding.bindingId);
    }
  } else {
    const resolution = display.geometrySource?.type === "track"
      ? resolveWorkshopMapTrackBinding(canonicalObjectType, display)
      : resolveWorkshopMapPointBinding(canonicalObjectType, display);
    resolutionState = resolution.state;
    if (resolution.state === "ready") {
      mapDisplay = display.kind === "heatmap"
        ? workshopHeatmapDisplay(display, resolution.binding.bindingId)
        : workshopPointDisplay(display, resolution.binding.bindingId, []);
    }
  }
  if (resolutionState === "missing") blockers.push("missing_published_binding");
  if (resolutionState === "ambiguous") blockers.push("ambiguous_published_binding");
  if (resolutionState === "invalid_spatial_reference") blockers.push("invalid_spatial_reference");

  if (!canonicalObjectType || !mapDisplay) {
    return {
      configured,
      effective: configured === "tile" ? "unavailable" : "object",
      tileSupported: false,
      blockers
    };
  }

  const mapLayer = workshopCapabilityLayer({
    display: mapDisplay,
    layerId,
    layerName,
    objectType: canonicalObjectType,
    tileProvider
  });
  const base = mapLoadingMethodCapability(
    mapLayer,
    configured,
    mapDisplay,
    tileProvider
  );
  const tileCapability = mapLoadingMethodCapability(
    mapLayer,
    "tile",
    mapDisplay,
    tileProvider
  );
  const combinedBlockers = [...new Set([...blockers, ...base.tileBlockers])];
  const tileSupported = combinedBlockers.length === 0;
  return {
    configured,
    effective: configured === "tile"
      ? tileSupported ? "tile" : "unavailable"
      : configured === "object"
        ? "object"
        : tileSupported && base.effective === "tile" ? "tile" : "object",
    tileSupported,
    blockers: combinedBlockers,
    layer: mapLayer,
    display: mapDisplay,
    mapCapability: base,
    tileCapability
  };
}

function workshopTrackDisplay(
  display: WorkshopMapGeometryDisplay,
  bindingId: string
): MapTrackDisplay {
  return {
    id: display.id,
    type: display.kind === "track-breadcrumb" ? "track-breadcrumb" : "track-line",
    visible: display.visible !== false,
    trackBindingId: bindingId,
    interpolationMode: display.interpolationMode ?? "linear",
    maxTimeGapSeconds: display.maxTimeGapSeconds ?? 3_600,
    width: Math.max(1, Math.min(12, display.size ?? 3)),
    radius: Math.max(3, (display.size ?? 10) / 2),
    zoom: display.zoom ?? { min: 0, max: 24 }
  };
}

function workshopLineSegmentDisplay(
  display: WorkshopMapGeometryDisplay,
  records: WorkshopLocalMapLayerRuntime["records"] = [],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapLineSegmentDisplay {
  return {
    id: display.id,
    type: "line-segment",
    visible: display.visible !== false,
    sourceBindingId: display.sourceBindingId ?? "",
    targetBindingId: display.targetBindingId ?? "",
    width: Math.max(1, Math.min(20, display.width ?? 2)),
    widthStyle: workshopMapWidthStyle(display, records, functionValuesBySource, selectedTime),
    strokeStyle: display.strokeStyle ?? "solid",
    arrows: display.arrows === true,
    zoom: display.zoom ?? { min: 0, max: 24 }
  };
}

function workshopH3HexagonDisplay(
  display: WorkshopMapGeometryDisplay,
  records: WorkshopLocalMapLayerRuntime["records"] = [],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapH3HexagonDisplay {
  return {
    id: display.id,
    type: "h3-hexagon",
    visible: display.visible !== false,
    h3BindingId: display.h3BindingId ?? "",
    width: Math.max(1, Math.min(20, display.width ?? 2)),
    widthStyle: workshopMapWidthStyle(display, records, functionValuesBySource, selectedTime),
    strokeStyle: display.strokeStyle ?? "solid",
    fill: display.fill !== false,
    zoom: display.zoom ?? { min: 0, max: 24 }
  };
}

function workshopChoroplethDisplay(
  display: WorkshopMapGeometryDisplay
): MapChoroplethDisplay | null {
  if (
    !display.regionPropertyId
    || !display.regionObjectTypeId
    || !display.regionIdentityPropertyId
    || !display.regionShapeBindingId
    || !display.value
  ) return null;
  return {
    id: display.id,
    type: "choropleth",
    visible: display.visible !== false,
    regionPropertyId: display.regionPropertyId,
    regionObjectTypeId: display.regionObjectTypeId,
    regionIdentityPropertyId: display.regionIdentityPropertyId,
    regionShapeBindingId: display.regionShapeBindingId,
    value: display.value,
    startColor: display.startColor ?? "#d6e4ff",
    endColor: display.endColor ?? "#0f4c81",
    noDataColor: display.noDataColor ?? "#d8e1e8",
    strokeColor: display.strokeColor ?? "#ffffff",
    width: Math.max(1, Math.min(20, display.width ?? 1)),
    zoom: display.zoom ?? { min: 0, max: 24 }
  };
}

function workshopPointDisplay(
  display: WorkshopMapGeometryDisplay,
  bindingId: string,
  records: WorkshopLocalMapLayerRuntime["records"] = [],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapPointDisplay {
  const sizeStyle = display.sizeStyle;
  const sizeValueSource = sizeStyle?.mode === "property"
    ? workshopMapStyleValueSource(sizeStyle)
    : undefined;
  const automaticDomain = sizeStyle?.mode === "property"
    ? workshopMapNumericDomain(records, sizeValueSource!, functionValuesBySource, selectedTime)
    : undefined;
  const inputMin = sizeStyle?.mode === "property" && sizeStyle.domainMode === "manual"
    ? sizeStyle.inputMin
    : automaticDomain?.[0];
  const inputMax = sizeStyle?.mode === "property" && sizeStyle.domainMode === "manual"
    ? sizeStyle.inputMax
    : automaticDomain?.[1];
  const radiusStyle: MapPointDisplay["radiusStyle"] = sizeStyle?.mode === "property"
    ? sizeStyle.mapping === "none"
      ? {
          mode: "value",
          valueSource: sizeValueSource!,
          mapping: "none"
        }
      : {
          mode: "value",
          valueSource: sizeValueSource!,
          mapping: "scaled",
          inputMin: inputMin ?? 0,
          inputMax: inputMax ?? 1,
          outputMin: (sizeStyle.outputMin ?? 6) / 2,
          outputMax: (sizeStyle.outputMax ?? 36) / 2
        }
    : { mode: "fixed" };
  return {
    id: display.id,
    type: display.markerShape === "icon" ? "icon" : "circle",
    visible: display.visible !== false,
    radius: Math.max(3, (display.size ?? 18) / 2),
    radiusStyle,
    geometrySource: display.geometrySource?.type === "track"
      ? {
          type: "track",
          bindingId,
          interpolationMode: display.interpolationMode ?? "linear",
          maxTimeGapSeconds: display.maxTimeGapSeconds ?? 3_600
        }
      : { type: "geopoint", bindingId },
    shape: display.markerShape === "icon"
      ? "none"
      : display.markerShape === "pin" ? "pin" : "circle",
    iconSource: display.iconSource ?? { type: "object-default" },
    rotation: display.rotation ?? { mode: "fixed", degrees: 0 },
    zoom: display.zoom ?? { min: 0, max: 24 },
    loadingMethod: display.loadingMethod ?? "auto",
    label: display.label ?? (display.labelPropertyId ? {
      visibility: "hover",
      presentation: "minimal",
      rows: [{ type: "property", propertyId: display.labelPropertyId }],
      enableHeader: false,
      showMissingData: false,
      zoom: display.zoom ?? { min: 0, max: 24 }
    } : {
      visibility: "hidden",
      presentation: "minimal",
      rows: [{ type: "display-name" }],
      enableHeader: false,
      showMissingData: false,
      zoom: { min: 0, max: 24 }
    }),
    cluster: {
      enabled: display.cluster?.enabled === true && display.markerShape !== "icon",
      radius: display.cluster?.radius ?? 50,
      maxZoom: display.cluster?.maxZoom ?? 14,
      aggregation: display.cluster?.aggregation ?? "count",
      ...(display.cluster?.aggregation !== undefined
        && display.cluster.aggregation !== "count"
        && display.cluster.propertyId
        ? { propertyId: display.cluster.propertyId }
        : {}),
      colorByValue: display.cluster?.colorByValue === true,
      radiusByValue: display.cluster?.radiusByValue !== false
    }
  };
}

function workshopHeatmapDisplay(
  display: WorkshopMapGeometryDisplay,
  bindingId: string
): MapHeatmapDisplay {
  return {
    id: display.id,
    type: "heatmap",
    visible: display.visible !== false,
    intensity: display.heatmap?.intensity ?? 1,
    radius: display.heatmap?.radius ?? 24,
    geometrySource: display.geometrySource?.type === "track"
      ? {
          type: "track",
          bindingId,
          interpolationMode: display.interpolationMode ?? "linear",
          maxTimeGapSeconds: display.maxTimeGapSeconds ?? 3_600
        }
      : { type: "geopoint", bindingId },
    ...(display.heatmap?.weightPropertyId
      ? { weightPropertyId: display.heatmap.weightPropertyId }
      : {}),
    zoom: display.zoom ?? { min: 0, max: 24 }
  };
}

function workshopGeoshapeDisplay(
  display: WorkshopMapGeometryDisplay,
  bindingId: string,
  records: WorkshopLocalMapLayerRuntime["records"] = [],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapGeoshapeDisplay {
  return {
    id: display.id,
    type: "geoshape",
    visible: display.visible !== false,
    shapeBindingId: bindingId,
    width: Math.max(1, Math.min(20, display.width ?? display.size ?? 2)),
    widthStyle: workshopMapWidthStyle(display, records, functionValuesBySource, selectedTime),
    strokeStyle: display.strokeStyle ?? "solid",
    fill: display.fill !== false,
    zoom: display.zoom ?? { min: 0, max: 24 },
    loadingMethod: display.loadingMethod ?? "auto"
  };
}

function workshopMapWidthStyle(
  display: WorkshopMapGeometryDisplay,
  records: WorkshopLocalMapLayerRuntime["records"],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapNumericStyle {
  const style = display.widthStyle;
  if (!style || style.mode === "fixed") return { mode: "fixed" };
  if (style.mapping === "none") {
    return { mode: "value", valueSource: style.valueSource, mapping: "none" };
  }
  const automaticDomain = workshopMapNumericDomain(
    records, style.valueSource, functionValuesBySource, selectedTime
  );
  const inputMin = style.domainMode === "manual" ? style.inputMin : automaticDomain?.[0];
  const inputMax = style.domainMode === "manual" ? style.inputMax : automaticDomain?.[1];
  return {
    mode: "value",
    valueSource: style.valueSource,
    mapping: "scaled",
    inputMin: inputMin ?? 0,
    inputMax: inputMax ?? 1,
    outputMin: style.outputMin ?? 1,
    outputMax: style.outputMax ?? 10
  };
}

function workshopCapabilityLayer({
  display,
  layerId,
  layerName,
  objectType,
  tileProvider
}: {
  display: WorkshopProjectedMapDisplay;
  layerId: string;
  layerName: string;
  objectType: ObjectType;
  tileProvider?: PlatformMapObjectTileProvider;
}): MapLayerState {
  return {
    id: layerId,
    name: layerName,
    objectType,
    records: [],
    points: [],
    excludedObjectIds: [],
    membershipMode: "all",
    status: "ready",
    visible: true,
    locked: false,
    color: "#137cbd",
    style: {
      opacity: 0.92,
      opacityStyle: { mode: "fixed" },
      displays: [display],
      color: { mode: "fixed" },
      legend: { visible: true, hiddenEntryIds: [] }
    },
    ...(tileProvider ? {
      objectTileProvider: tileProvider,
      objectTileProviderStatus: "ready"
    } : {})
  };
}
