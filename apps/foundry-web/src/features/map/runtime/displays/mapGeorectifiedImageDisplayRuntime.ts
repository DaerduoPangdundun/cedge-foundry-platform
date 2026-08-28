import maplibregl from "maplibre-gl";
import {
  mapObjectGeorectifiedImages,
  type MapObjectGeorectifiedImage
} from "../../model/data/mapGeorectifiedImages";
import type { MapResolvedGeorectifiedImageDisplay } from "../../model/displays/mapDisplays";
import type { MapLayerState } from "../../model/shared/mapTypes";

export type MapGeorectifiedImageRuntime = {
  expectedIds: Set<string>;
  hitLayerId: string;
};

export function mapGeorectifiedImageRuntimePrefix(layerId: string): string {
  return `map-georectified-image-${runtimePart(layerId)}-`;
}

export function mapGeorectifiedImageDisplayRuntimePrefix(
  layerId: string,
  displayId: string
): string {
  return `${mapGeorectifiedImageRuntimePrefix(layerId)}${runtimePart(displayId)}-`;
}

export function reconcileMapGeorectifiedImageDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedGeorectifiedImageDisplay,
  opacity: number,
  filteredObjectKeys: ReadonlySet<string>,
  selectedKeys: ReadonlySet<string>,
  objectOpacityById: ReadonlyMap<string, number>
): MapGeorectifiedImageRuntime {
  const prefix = mapGeorectifiedImageDisplayRuntimePrefix(layer.id, display.id);
  const expectedIds = new Set<string>();
  const images = mapObjectGeorectifiedImages(layer.records, layer.objectType, display);
  for (const image of images) {
    const ids = imageRuntimeIds(prefix, image);
    expectedIds.add(ids.source);
    expectedIds.add(ids.raster);
    const source = map.getSource(ids.source) as maplibregl.ImageSource | undefined;
    const coordinates = mapLibreImageCoordinates(image);
    if (source) source.updateImage({ url: image.imageUrl, coordinates });
    else {
      map.addSource(ids.source, {
        type: "image",
        url: image.imageUrl,
        coordinates
      });
    }
    if (!map.getLayer(ids.raster)) {
      map.addLayer({
        id: ids.raster,
        type: "raster",
        source: ids.source,
        metadata: {
          platformMapLayerId: layer.id,
          platformObjectImage: true
        },
        paint: { "raster-opacity": imageOpacity(image, opacity, filteredObjectKeys, objectOpacityById) }
      });
    }
    map.setPaintProperty(
      ids.raster,
      "raster-opacity",
      imageOpacity(image, opacity, filteredObjectKeys, objectOpacityById)
    );
    map.setLayerZoomRange(ids.raster, display.zoom.min, display.zoom.max);
    map.setLayoutProperty(
      ids.raster,
      "visibility",
      layer.visible && display.visible ? "visible" : "none"
    );
  }

  const hitSourceId = `${prefix}hit-source`;
  const hitLayerId = `${prefix}hit-fill`;
  const selectionLayerId = `${prefix}selection-line`;
  expectedIds.add(hitSourceId);
  expectedIds.add(hitLayerId);
  expectedIds.add(selectionLayerId);
  const hitData = {
    type: "FeatureCollection" as const,
    features: images.map((image) => ({
      type: "Feature" as const,
      id: image.id,
      geometry: {
        type: "Polygon" as const,
        coordinates: [[...image.bounds, image.bounds[0]]]
      },
      properties: {
        layerId: layer.id,
        objectTypeId: image.objectTypeId,
        objectId: image.objectId,
        displayName: image.displayName,
        bindingId: image.shapeBindingId,
        selected: selectedKeys.has(
          `${image.objectTypeId}:${image.objectId}:${image.shapeBindingId}`
        ),
        filtered: filteredObjectKeys.has(`${image.objectTypeId}:${image.objectId}`)
      }
    }))
  };
  const hitSource = map.getSource(hitSourceId) as maplibregl.GeoJSONSource | undefined;
  if (hitSource) hitSource.setData(hitData);
  else map.addSource(hitSourceId, { type: "geojson", data: hitData });
  if (!map.getLayer(hitLayerId)) {
    map.addLayer({
      id: hitLayerId,
      type: "fill",
      source: hitSourceId,
      metadata: { platformMapLayerId: layer.id, platformObjectImage: true },
      paint: {
        "fill-color": layer.color,
        "fill-opacity": 0.001
      }
    });
  }
  if (!map.getLayer(selectionLayerId)) {
    map.addLayer({
      id: selectionLayerId,
      type: "line",
      source: hitSourceId,
      paint: {
        "line-color": layer.color,
        "line-width": 3,
        "line-opacity": ["case", ["boolean", ["get", "selected"], false], 1, 0]
      }
    });
  }
  for (const runtimeLayerId of [hitLayerId, selectionLayerId]) {
    map.setLayerZoomRange(runtimeLayerId, display.zoom.min, display.zoom.max);
    map.setLayoutProperty(
      runtimeLayerId,
      "visibility",
      layer.visible && display.visible ? "visible" : "none"
    );
  }
  map.setPaintProperty(hitLayerId, "fill-color", layer.color);
  map.setPaintProperty(selectionLayerId, "line-color", layer.color);
  return { expectedIds, hitLayerId };
}

function imageRuntimeIds(prefix: string, image: MapObjectGeorectifiedImage) {
  const objectPart = `${runtimePart(image.objectId)}-${stableHash(image.objectId)}`;
  return {
    source: `${prefix}${objectPart}-source`,
    raster: `${prefix}${objectPart}-raster`
  };
}

function mapLibreImageCoordinates(
  image: MapObjectGeorectifiedImage
): [[number, number], [number, number], [number, number], [number, number]] {
  const [bottomLeft, topLeft, topRight, bottomRight] = image.bounds;
  return [topLeft, topRight, bottomRight, bottomLeft];
}

function imageOpacity(
  image: MapObjectGeorectifiedImage,
  opacity: number,
  filteredObjectKeys: ReadonlySet<string>,
  objectOpacityById: ReadonlyMap<string, number>
): number {
  const resolved = objectOpacityById.get(image.objectId) ?? opacity;
  return filteredObjectKeys.has(`${image.objectTypeId}:${image.objectId}`)
    ? Math.min(resolved, 0.14)
    : resolved;
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "display";
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
