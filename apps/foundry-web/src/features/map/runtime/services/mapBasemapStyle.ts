import type { PlatformMapBasemapDefinition } from "#shared/map-basemaps";
import type { StyleSpecification } from "maplibre-gl";
import { platformApiPath } from "../../../../shared/api";
import { workshopPlatformManagedMapStyle } from "../../../workshop/model/mapRuntime";

const emptyStyle = (): StyleSpecification => ({ version: 8, sources: {}, layers: [] });

export function mapBasemapStyle(
  runtimeOrigin: string,
  definition: PlatformMapBasemapDefinition | null
): StyleSpecification {
  if (!definition) return emptyStyle();
  if (definition.kind === "platform-vector") {
    return workshopPlatformManagedMapStyle(runtimeOrigin, definition.theme);
  }
  const tileBaseUrl = new URL(platformApiPath("/api/map/"), runtimeOrigin).toString().replace(/\/$/u, "");
  return {
    version: 8,
    sources: {
      basemap: {
        type: "raster",
        tiles: [`${tileBaseUrl}/${definition.source}/{z}/{x}/{y}`],
        tileSize: definition.tileSize,
        minzoom: definition.minZoom,
        maxzoom: definition.maxZoom,
        ...(definition.attribution ? { attribution: definition.attribution } : {})
      }
    },
    layers: [{
      id: "basemap",
      type: "raster",
      source: "basemap",
      paint: { "raster-fade-duration": 0 }
    }]
  };
}
