import type {
  MapDisplay,
  MapDisplayLoadingMethod,
  MapLayerState
} from "../shared/mapTypes";
import type { PlatformMapObjectTileProvider } from "#shared/map-object-tiles";
import {
  isMapChoroplethDisplay,
  isMapGeoshapeDisplay,
  isMapPointDisplay,
  isMapTimelineEventDisplay,
  mapPointGeometrySourceForObjectType
} from "../displays/mapDisplays";
import { resolvedMapLayerStyle } from "./mapLayerStyle";
import { mapPointDisplayUsesMedia } from "../media/mapMediaIcons";

export type MapObjectTileProvider = PlatformMapObjectTileProvider;

export type MapLoadingMethodCapability = {
  configured: MapDisplayLoadingMethod;
  effective: "tile" | "object" | "unavailable";
  objectSupported: boolean;
  tileSupported: boolean;
  tileBlockers: Array<
    | "missing_geometry"
    | "unsearchable_geometry"
    | "missing_object_tile_provider"
    | "unsupported_geometry_kind"
    | "unsupported_style"
  >;
  tileProvider?: MapObjectTileProvider;
};

/**
 * Resolve a display's requested loading method against published platform
 * capabilities. Basemap tiles are intentionally not treated as object tiles.
 */
export function mapLoadingMethodCapability(
  layer: Pick<MapLayerState, "objectType">,
  configured: MapDisplayLoadingMethod,
  display?: MapDisplay,
  tileProvider = (layer as MapLayerState).objectTileProvider,
  autoThreshold = (layer as MapLayerState).objectTileAutoThreshold
): MapLoadingMethodCapability {
  const hasGeometry = Boolean(
    layer.objectType.spatial?.pointBindings.length
    || layer.objectType.spatial?.trackBindings?.length
    || layer.objectType.spatial?.shapeBindings?.length
    || layer.objectType.spatial?.h3Bindings?.length
  );
  const tileBlockers: MapLoadingMethodCapability["tileBlockers"] = [];
  const pointGeometry = display && isMapPointDisplay(display)
    ? mapPointGeometrySourceForObjectType(display, layer.objectType)
    : undefined;
  const tileGeometryKindSupported = !display
    || (isMapPointDisplay(display) && pointGeometry?.type === "geopoint")
    || isMapGeoshapeDisplay(display);
  const searchableGeometry = display
    ? mapDisplayUsesSearchableGeometry(layer.objectType, display)
    : mapObjectTypeHasSearchableGeometry(layer.objectType);
  const mediaPointDisplay = Boolean(
    display
    && isMapPointDisplay(display)
    && mapPointDisplayUsesMedia(
      display,
      (propertyId) => layer.objectType.properties.find(
        (property) => property.id === propertyId
      )?.type
    )
  );
  const layerStyle = (layer as MapLayerState).style
    ? resolvedMapLayerStyle((layer as MapLayerState).style)
    : null;
  const functionColor = Boolean(
    layerStyle?.color.mode !== "fixed"
    && layerStyle?.color.valueSource.type === "function"
  );
  const timeSeriesColor = layerStyle?.color.mode === "continuous"
    && layerStyle.color.valueSource.type === "time-series";
  const functionRadius = display && isMapPointDisplay(display)
    && display.radiusStyle?.mode === "value"
    && display.radiusStyle.valueSource.type === "function";
  const timeSeriesRadius = display && isMapPointDisplay(display)
    && display.radiusStyle?.mode === "value"
    && display.radiusStyle.valueSource.type === "time-series";
  const ontologyMeterRadiusWithoutTileLatitude = Boolean(
    display
    && isMapPointDisplay(display)
    && display.radiusStyle?.mode === "ontology-meters"
    && pointGeometry?.type === "geopoint"
    && !layer.objectType.spatial?.pointBindings.some(
      (binding) => binding.bindingId === pointGeometry.bindingId
        && Boolean(binding.latitudePropertyId?.trim())
    )
  );
  const functionRotation = display?.type === "icon"
    && display.rotation?.mode === "value"
    && display.rotation.valueSource.type === "function";
  const valueDrivenWidth = display?.type === "geoshape"
    && display.widthStyle?.mode === "value";
  const timelineGeometry = layerStyle?.displays.some(
    (candidate) => candidate.visible && isMapTimelineEventDisplay(candidate)
  );
  const labels = Boolean(
    display
    && isMapPointDisplay(display)
    && display.label?.visibility !== undefined
    && display.label.visibility !== "hidden"
  );
  if (!hasGeometry) tileBlockers.push("missing_geometry");
  if (hasGeometry && tileGeometryKindSupported && !searchableGeometry) {
    tileBlockers.push("unsearchable_geometry");
  }
  if (!tileProvider) tileBlockers.push("missing_object_tile_provider");
  if (
    display
    && display.type !== "circle"
    && display.type !== "icon"
    && display.type !== "geoshape"
  ) {
    tileBlockers.push("unsupported_geometry_kind");
  }
  if (pointGeometry?.type === "track") {
    tileBlockers.push("unsupported_geometry_kind");
  }
  const unsupportedStyle = Boolean(
    layerStyle?.opacityStyle.mode === "time"
    || functionColor
    || timeSeriesColor
    || timelineGeometry
    || labels
    || valueDrivenWidth
    || (
      display
      && (display.type === "circle" || display.type === "icon")
      && (
        display.cluster?.enabled
        || functionRadius
        || timeSeriesRadius
        || ontologyMeterRadiusWithoutTileLatitude
        || functionRotation
        || mediaPointDisplay
      )
    )
  );
  if (
    display
    && (
      display.type === "circle"
      || display.type === "icon"
      || display.type === "geoshape"
    )
    && unsupportedStyle
  ) {
    tileBlockers.push("unsupported_style");
  }
  const tileSupported = tileBlockers.length === 0;
  const objectSupported = true;
  const autoUsesTiles = (
    tileSupported
    && typeof autoThreshold === "number"
    && Number.isFinite(autoThreshold)
    && tileProvider!.coverage.objectSetMembers >= autoThreshold
  );
  const effective = configured === "object"
    ? "object"
    : configured === "tile"
      ? tileSupported ? "tile" : "unavailable"
      : autoUsesTiles ? "tile" : "object";
  return {
    configured,
    effective,
    objectSupported,
    tileSupported,
    tileBlockers,
    ...(tileProvider ? { tileProvider } : {})
  };
}

export function mapObjectTileBindingIds(layer: MapLayerState): string[] {
  if (layer.previewMode === "validated_draft") return [];
  const displays = resolvedMapLayerStyle(layer.style).displays.filter(
    (display) => isMapPointDisplay(display) || isMapGeoshapeDisplay(display)
  );
  const bindingIds = new Set<string>();
  for (const display of displays.filter(isMapPointDisplay)) {
    if (mapPointDisplayUsesMedia(
      display,
      (propertyId) => layer.objectType.properties.find(
        (property) => property.id === propertyId
      )?.type
    )) {
      continue;
    }
    const source = mapPointGeometrySourceForObjectType(display, layer.objectType);
    const binding = source?.type === "geopoint"
      ? layer.objectType.spatial?.pointBindings.find(
        (candidate) => candidate.bindingId === source.bindingId
      )
      : undefined;
    if (binding?.searchable === true && source?.bindingId.trim()) {
      bindingIds.add(source.bindingId.trim());
    }
  }
  for (const display of displays.filter(isMapGeoshapeDisplay)) {
    const bindingId = display.shapeBindingId.trim();
    const binding = layer.objectType.spatial?.shapeBindings?.find(
      (candidate) => candidate.bindingId === bindingId
    );
    if (bindingId && binding?.searchable === true) bindingIds.add(bindingId);
  }
  return [...bindingIds].sort();
}

function mapObjectTypeHasSearchableGeometry(
  objectType: MapLayerState["objectType"]
): boolean {
  return Boolean(
    objectType.spatial?.pointBindings.some((binding) => binding.searchable === true)
    || objectType.spatial?.shapeBindings?.some((binding) => binding.searchable === true)
  );
}

function mapDisplayUsesSearchableGeometry(
  objectType: MapLayerState["objectType"],
  display: MapDisplay
): boolean {
  if (isMapPointDisplay(display)) {
    const source = mapPointGeometrySourceForObjectType(display, objectType);
    return source?.type === "geopoint"
      && objectType.spatial?.pointBindings.some(
        (binding) => binding.bindingId === source.bindingId && binding.searchable === true
      ) === true;
  }
  if (isMapGeoshapeDisplay(display)) {
    return objectType.spatial?.shapeBindings?.some(
      (binding) => binding.bindingId === display.shapeBindingId && binding.searchable === true
    ) === true;
  }
  return false;
}

/**
 * Object records are a detail-mode dependency, not a prerequisite for every
 * Map layer. Tile-backed point/shape displays and governed Choropleths render
 * without copying the complete ObjectSet into the browser.
 */
export function mapLayerRequiresObjectRecords(
  layer: MapLayerState
): boolean {
  if (!layer.visible) return false;
  const style = resolvedMapLayerStyle(layer.style);
  return style.displays.some((display) => {
    if (!display.visible) return false;
    if (isMapPointDisplay(display) || isMapGeoshapeDisplay(display)) {
      return mapLoadingMethodCapability(
        layer,
        display.loadingMethod,
        display
      ).effective === "object";
    }
    if (isMapChoroplethDisplay(display)) return false;
    if (isMapTimelineEventDisplay(display)) return false;
    return true;
  });
}

export function mapLayerWaitsForObjectTileDecision(layer: MapLayerState): boolean {
  if (
    layer.objectTileProviderStatus === "ready"
    || layer.objectTileProviderStatus === "error"
    || mapObjectTileBindingIds(layer).length === 0
  ) return false;
  return resolvedMapLayerStyle(layer.style).displays.some((display) => {
    if (
      !display.visible
      || (!isMapPointDisplay(display) && !isMapGeoshapeDisplay(display))
      || display.loadingMethod === "object"
    ) return false;
    const capability = mapLoadingMethodCapability(
      layer,
      display.loadingMethod,
      display,
      undefined,
      layer.objectTileAutoThreshold
    );
    return capability.tileBlockers.every(
      (blocker) => blocker === "missing_object_tile_provider"
    );
  });
}

export function mapLayerRendersObjectTiles(layer: MapLayerState): boolean {
  if (!layer.visible) return false;
  return resolvedMapLayerStyle(layer.style).displays.some((display) => (
    display.visible
    && (isMapPointDisplay(display) || isMapGeoshapeDisplay(display))
    && mapLoadingMethodCapability(layer, display.loadingMethod, display).effective === "tile"
  ));
}

export function mapVisibleObjectTileBindingIds(layer: MapLayerState): string[] {
  if (!layer.visible) return [];
  const bindingIds = new Set<string>();
  for (const display of resolvedMapLayerStyle(layer.style).displays) {
    if (
      !display.visible
      || (!isMapPointDisplay(display) && !isMapGeoshapeDisplay(display))
      || mapLoadingMethodCapability(
        layer,
        display.loadingMethod,
        display
      ).effective !== "tile"
    ) continue;
    if (isMapPointDisplay(display)) {
      const source = mapPointGeometrySourceForObjectType(display, layer.objectType);
      if (source?.type === "geopoint") bindingIds.add(source.bindingId);
    } else {
      bindingIds.add(display.shapeBindingId);
    }
  }
  return [...bindingIds].filter(Boolean).sort();
}

/**
 * Keep newly edited layer state valid at the configuration boundary. This is
 * not a runtime fallback: persisted legacy Tile configurations still fail
 * closed, while an edit that introduces an official Tile incompatibility is
 * committed atomically as explicit Object loading.
 */
export function normalizeMapEditedTileLoadingMethods(
  layer: MapLayerState
): MapLayerState {
  let changed = false;
  const displays = layer.style.displays.map((display) => {
    if (
      (!isMapPointDisplay(display) && !isMapGeoshapeDisplay(display))
      || display.loadingMethod !== "tile"
    ) {
      return display;
    }
    const capability = mapLoadingMethodCapability(
      layer,
      "tile",
      display
    );
    const hasConfigurationBlocker = capability.tileBlockers.some(
      (blocker) => blocker !== "missing_object_tile_provider"
    );
    if (!hasConfigurationBlocker) return display;
    changed = true;
    return { ...display, loadingMethod: "object" as const };
  });
  if (!changed) return layer;
  return {
    ...layer,
    style: {
      ...layer.style,
      displays
    }
  };
}
