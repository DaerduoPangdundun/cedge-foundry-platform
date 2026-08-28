import maplibregl from "maplibre-gl";
import { useEffect, type MutableRefObject } from "react";
import { isMapPointDisplay } from "../../model/displays/mapDisplays";
import {
  mapFixedMediaIconReference,
  mapMediaIconImageName,
  mapMediaIconReference,
  type MapMediaIconReference
} from "../../model/media/mapMediaIcons";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type { MapLayerState, MapLoadState } from "../../model/shared/mapTypes";
import { loadMapMediaImage } from "../services/mapMediaService";
import { mapMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

const MAP_MEDIA_IMAGE_PREFIX = "map-media-";

export function useMapMediaIconRuntime(options: {
  layers: MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  projectId?: string;
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map || options.loadState !== "ready" || !options.projectId) return;
    const references = mapMediaIconReferences(options.layers);
    const expected = new Set(references.map(mapMediaIconImageName));
    for (const imageName of map.listImages()) {
      if (
        imageName.startsWith(MAP_MEDIA_IMAGE_PREFIX)
        && !expected.has(imageName)
        && map.hasImage(imageName)
      ) {
        map.removeImage(imageName);
      }
    }
    const controller = new AbortController();
    void mapMapRuntimeQueries(references, async (reference) => {
      const imageName = mapMediaIconImageName(reference);
      if (map.hasImage(imageName)) return;
      const blob = await loadMapMediaImage(
        reference.mediaSourceRid,
        reference.mediaId,
        options.projectId!,
        controller.signal
      );
      const bitmap = await createImageBitmap(blob, {
        resizeWidth: 64,
        resizeHeight: 64,
        resizeQuality: "high"
      });
      if (controller.signal.aborted || map.hasImage(imageName)) {
        bitmap.close();
        return;
      }
      map.addImage(imageName, bitmap, { pixelRatio: 2 });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        console.warn("Map media icon loading failed", error);
      }
    });
    return () => controller.abort();
  }, [options.layers, options.loadState, options.mapRef, options.projectId]);
}

export function mapMediaIconReferences(
  layers: readonly MapLayerState[]
): MapMediaIconReference[] {
  const references = new Map<string, MapMediaIconReference>();
  for (const layer of layers) {
    for (const display of resolvedMapLayerStyle(layer.style).displays.filter(isMapPointDisplay)) {
      const fixed = mapFixedMediaIconReference(display.iconSource);
      if (fixed) references.set(mapMediaIconImageName(fixed), fixed);
      if (display.iconSource.type !== "property") continue;
      const propertyId = display.iconSource.propertyId;
      const property = layer.objectType.properties.find(
        (candidate) => candidate.id === propertyId
      );
      if (property?.type !== "media_reference") continue;
      for (const record of layer.records) {
        const reference = mapMediaIconReference(
          record.properties[property.id],
          property.mediaSourceRid
        );
        if (reference) references.set(mapMediaIconImageName(reference), reference);
      }
    }
  }
  return [...references.values()];
}
