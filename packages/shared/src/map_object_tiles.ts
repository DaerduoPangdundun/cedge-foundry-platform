import type { PlatformObjectQueryRequest } from "./objects.js";

export const PLATFORM_MAP_OBJECT_TILE_SOURCE_LAYER = "objects";
export const PLATFORM_MAP_OBJECT_TILE_MIN_ZOOM = 0;
export const PLATFORM_MAP_OBJECT_TILE_MAX_ZOOM = 22;
export const PLATFORM_MAP_OBJECT_TILE_FEATURE_LIMIT = 20_000;

export interface PlatformMapObjectTileProviderRequest {
  query: PlatformObjectQueryRequest;
  bindingIds: string[];
}

/** Reads an already materialized snapshot; never triggers materialization. */
export interface PlatformMapExistingObjectTileProviderRequest {
  objectSetId:string;
  objectSetGeneratedAt:string;
  bindingIds:string[];
}

export interface PlatformMapObjectTileCoverage {
  objectSetMembers: number;
  indexedObjects: number;
  spatialObjects: number;
  spatialFeatures: number;
  state: "available" | "partial" | "unavailable";
}

export interface PlatformMapObjectTileProvider {
  providerId: string;
  objectSetId: string;
  objectSetGeneratedAt: string;
  objectTypeId: string;
  bindingIds: string[];
  sourceId: string;
  sourceLayer: typeof PLATFORM_MAP_OBJECT_TILE_SOURCE_LAYER;
  urlTemplate: string;
  minZoom: number;
  maxZoom: number;
  featureLimit: number;
  refreshAfterSeconds: number;
  coverage: PlatformMapObjectTileCoverage;
}

export interface PlatformMapObjectTileProviderResponse {
  ok: true;
  kind: "map_object_tile_provider";
  generatedAt: string;
  provider: PlatformMapObjectTileProvider;
}

export interface PlatformMapObjectTileReadRequest {
  objectSetId: string;
  objectSetGeneratedAt?: string;
  bindingIds: string[];
  z: number;
  x: number;
  y: number;
}

export interface PlatformMapObjectTileReadResult {
  content: Uint8Array;
  objectSetGeneratedAt: string;
  etag?: string;
}
