export type PlatformMapBasemapDefinition =
  | {
      id: string;
      label: string;
      labels?: Record<string, string>;
      kind: "platform-vector";
      theme: "light" | "dark";
    }
  | {
      id: string;
      label: string;
      labels?: Record<string, string>;
      kind: "raster";
      source: string;
      tileSize: 256 | 512;
      minZoom: number;
      maxZoom: number;
      attribution?: string;
    };

export interface PlatformMapBasemapCatalogResponse {
  schemaVersion: "platform.map-basemap-catalog/v1";
  defaultId: string;
  basemaps: PlatformMapBasemapDefinition[];
}
