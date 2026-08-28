import maplibregl from "maplibre-gl";
import type {
  MapOverlayDisplay,
  MapOverlayState
} from "../../model/overlays/mapOverlays";

export type MapOverlayRuntimeIds = {
  source: string;
  sources: string[];
  layers: string[];
};

export function mapOverlayRuntimePrefix(resourceId: string): string {
  return `map-overlay-${runtimePart(resourceId)}-`;
}

export function mapOverlayRuntimeIds(overlay: MapOverlayState): MapOverlayRuntimeIds {
  const prefix = mapOverlayRuntimePrefix(overlay.resourceId);
  if (overlay.source.type === "mapbox") {
    const sources = Object.keys(overlay.source.document.sources).map(
      (sourceId, index) => `${prefix}source-${index}-${runtimePart(sourceId)}`
    );
    return {
      source: sources[0] ?? `${prefix}source`,
      sources,
      layers: overlay.source.document.layers.map(
        (layer, index) => `${prefix}${index}-${runtimePart(layer.id)}`
      )
    };
  }
  return {
    source: `${prefix}source`,
    sources: [`${prefix}source`],
    layers: overlay.displays.map((display) => `${prefix}${runtimePart(display.id)}`)
  };
}

export function reconcileMapOverlay(
  map: maplibregl.Map,
  overlay: MapOverlayState
): MapOverlayRuntimeIds {
  const ids = mapOverlayRuntimeIds(overlay);
  if (overlay.source.type === "mapbox") {
    reconcileMapboxOverlay(map, overlay, ids);
    return ids;
  }
  if (
    overlay.source.type === "object"
    || overlay.source.type === "object-properties"
    || overlay.source.type === "saved-object-set"
    || overlay.source.type === "project-file"
  ) return ids;
  const existingSource = map.getSource(ids.source);
  if (!existingSource) {
    if (overlay.source.type === "geojson") {
      map.addSource(ids.source, {
        type: "geojson",
        data: overlay.source.data as never
      });
    } else if (overlay.source.type === "raster") {
      map.addSource(ids.source, {
        type: "raster",
        tiles: overlay.source.tiles,
        tileSize: overlay.source.tileSize,
        minzoom: overlay.source.minZoom,
        maxzoom: overlay.source.maxZoom
      });
    } else {
      map.addSource(ids.source, {
        type: "vector",
        tiles: overlay.source.tiles,
        minzoom: overlay.source.minZoom,
        maxzoom: overlay.source.maxZoom
      });
    }
  } else if (overlay.source.type === "geojson") {
    (existingSource as maplibregl.GeoJSONSource).setData(overlay.source.data as never);
  }

  overlay.displays.forEach((display, index) => {
    const layerId = ids.layers[index]!;
    if (!map.getLayer(layerId)) {
      map.addLayer(mapOverlayLayer(layerId, ids.source, display, overlay.opacity));
    }
    setOverlayPaint(map, layerId, display, overlay.opacity);
    map.setLayoutProperty(
      layerId,
      "visibility",
      overlay.visible ? "visible" : "none"
    );
  });
  return ids;
}

export function removeMapOverlayRuntime(
  map: maplibregl.Map,
  overlay: MapOverlayState
): void {
  const ids = mapOverlayRuntimeIds(overlay);
  [...ids.layers].reverse().forEach((layerId) => {
    if (map.getLayer(layerId)) map.removeLayer(layerId);
  });
  [...ids.sources].reverse().forEach((sourceId) => {
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  });
}

function reconcileMapboxOverlay(
  map: maplibregl.Map,
  overlay: Extract<MapOverlayState, { source: { type: "mapbox" } }> | MapOverlayState,
  ids: MapOverlayRuntimeIds
): void {
  if (overlay.source.type !== "mapbox") return;
  const sourceEntries = Object.entries(overlay.source.document.sources);
  const sourceRuntimeIds = new Map(
    sourceEntries.map(([sourceId], index) => [sourceId, ids.sources[index]!])
  );
  sourceEntries.forEach(([, source], index) => {
    const runtimeId = ids.sources[index]!;
    if (!map.getSource(runtimeId)) {
      map.addSource(runtimeId, source as maplibregl.SourceSpecification);
    }
  });
  overlay.source.document.layers.forEach((layer, index) => {
    const layerId = ids.layers[index]!;
    const sourceId = typeof layer.source === "string"
      ? sourceRuntimeIds.get(layer.source)
      : undefined;
    if (!sourceId) return;
    if (!map.getLayer(layerId)) {
      map.addLayer({
        ...layer,
        id: layerId,
        source: sourceId,
        layout: {
          ...(isRecord(layer.layout) ? layer.layout : {}),
          visibility: overlay.visible ? "visible" : "none"
        }
      } as maplibregl.LayerSpecification);
    }
    map.setLayoutProperty(
      layerId,
      "visibility",
      overlay.visible ? "visible" : "none"
    );
    setMapboxLayerOpacity(map, layerId, layer, overlay.opacity);
  });
}

function setMapboxLayerOpacity(
  map: maplibregl.Map,
  layerId: string,
  layer: Record<string, unknown>,
  overlayOpacity: number
): void {
  const paint = isRecord(layer.paint) ? layer.paint : {};
  const property = layer.type === "circle"
    ? "circle-opacity"
    : layer.type === "line"
      ? "line-opacity"
      : layer.type === "fill"
        ? "fill-opacity"
        : layer.type === "raster"
          ? "raster-opacity"
          : layer.type === "heatmap"
            ? "heatmap-opacity"
            : layer.type === "symbol"
              ? "text-opacity"
            : null;
  if (!property) return;
  const configured = typeof paint[property] === "number" ? paint[property] : 1;
  map.setPaintProperty(layerId, property, configured * overlayOpacity);
  if (layer.type === "symbol") {
    const iconOpacity = typeof paint["icon-opacity"] === "number"
      ? paint["icon-opacity"]
      : 1;
    map.setPaintProperty(layerId, "icon-opacity", iconOpacity * overlayOpacity);
  }
}

function mapOverlayLayer(
  id: string,
  source: string,
  display: MapOverlayDisplay,
  overlayOpacity: number
): maplibregl.LayerSpecification {
  if (display.type === "raster") {
    return {
      id,
      source,
      type: "raster",
      minzoom: display.minZoom,
      maxzoom: display.maxZoom,
      paint: {
        "raster-opacity": display.opacity * overlayOpacity,
        "raster-resampling": display.sampling
      }
    };
  }
  const shared = {
    source,
    minzoom: display.minZoom,
    maxzoom: display.maxZoom,
    ...(display.sourceLayer ? { "source-layer": display.sourceLayer } : {})
  };
  if (display.type === "circle") {
    return {
      id,
      ...shared,
      type: "circle",
      filter: ["in", ["geometry-type"], ["literal", ["Point", "MultiPoint"]]],
      paint: {
        "circle-color": display.color,
        "circle-radius": display.radius,
        "circle-opacity": display.opacity * overlayOpacity
      }
    };
  }
  if (display.type === "line") {
    return {
      id,
      ...shared,
      type: "line",
      filter: ["in", ["geometry-type"], ["literal", [
        "LineString",
        "MultiLineString",
        "Polygon",
        "MultiPolygon"
      ]]],
      paint: {
        "line-color": display.color,
        "line-width": display.width,
        "line-opacity": display.opacity * overlayOpacity
      }
    };
  }
  return {
    id,
    ...shared,
    type: "fill",
    filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
    paint: {
      "fill-color": display.color,
      "fill-opacity": display.opacity * overlayOpacity
    }
  };
}

function setOverlayPaint(
  map: maplibregl.Map,
  layerId: string,
  display: MapOverlayDisplay,
  overlayOpacity: number
): void {
  const opacity = display.opacity * overlayOpacity;
  if (display.type === "raster") {
    map.setPaintProperty(layerId, "raster-opacity", opacity);
    map.setPaintProperty(layerId, "raster-resampling", display.sampling);
  } else if (display.type === "circle") {
    map.setPaintProperty(layerId, "circle-color", display.color);
    map.setPaintProperty(layerId, "circle-radius", display.radius);
    map.setPaintProperty(layerId, "circle-opacity", opacity);
  } else if (display.type === "line") {
    map.setPaintProperty(layerId, "line-color", display.color);
    map.setPaintProperty(layerId, "line-width", display.width);
    map.setPaintProperty(layerId, "line-opacity", opacity);
  } else {
    map.setPaintProperty(layerId, "fill-color", display.color);
    map.setPaintProperty(layerId, "fill-opacity", opacity);
  }
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "layer";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
