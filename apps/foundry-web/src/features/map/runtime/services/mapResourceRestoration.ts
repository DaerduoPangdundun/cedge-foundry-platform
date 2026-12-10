import type { ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { Map as MapLibreMap } from "maplibre-gl";
import { mapObjectPoints } from "../../model/data/mapData";
import { mapOntologyGeopointBindings } from "../../model/data/mapOntologyGeopoints";
import { defaultMapLayerStyleForObjectType } from "../../model/layers/mapLayerStyle";
import {
  mapLayerRequiresObjectRecords,
  mapLayerWaitsForObjectTileDecision
} from "../../model/layers/mapLoadingMethod";
import { isMapResource, savedMapState, savedMapStateNeedsMigration, type SavedMapState, type UnavailableSavedMapLayer } from "../../model/resource/mapResource";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { isMapTemplateResource, savedMapTemplateState } from "../../model/templates/mapTemplate";
import { mapWithConcurrency } from "../../../../shared/mapWithConcurrency";
import {
  loadMapObjectRecord,
  loadAllMapObjectRecords,
  type MapProjectScope
} from "./mapObjectRecordService";
import { settleMapRuntimeQueries } from "./mapRuntimeQueryScheduler";

export const MAP_RESOURCE_RESTORATION_CONCURRENCY = 4;

export function readRestorableMapResource(resource: PlatformProjectResourceRecord) {
  if (isMapTemplateResource(resource)) {
    const template = savedMapTemplateState(resource.metadata);
    return template ? { template, state: template.mapState, migratedLegacyMap: false } : null;
  }
  if (!isMapResource(resource)) return null;
  const state = savedMapState(resource.metadata);
  return state ? { template: null, state, migratedLegacyMap: savedMapStateNeedsMigration(resource.metadata) } : null;
}

export async function restoreMapResourceLayers({
  catalog,
  fallbackError,
  layerName,
  persisted,
  projectScope,
  signal
}: {
  catalog: OntologyCatalogResponse;
  fallbackError: string;
  layerName: (objectType: ObjectType) => string;
  persisted: SavedMapState;
  projectScope: MapProjectScope;
  signal: AbortSignal;
}): Promise<{ layers: MapLayerState[]; unavailableLayers: UnavailableSavedMapLayer[] }> {
  const layers = await mapWithConcurrency(
    persisted.layers,
    MAP_RESOURCE_RESTORATION_CONCURRENCY,
    async (savedLayer): Promise<MapLayerState | null> => {
      const canonicalObjectType = catalog.canonicalObjectTypes.find(
        (candidate) => candidate.id === savedLayer.objectTypeId
      );
      const draftObjectType = (catalog.draftObjectTypes ?? []).find(
        (candidate) => candidate.id === savedLayer.objectTypeId
      );
      const objectType = canonicalObjectType ?? draftObjectType;
      if (!objectType || !hasSpatialBinding(objectType)) return null;
      const draftPreview = !canonicalObjectType && Boolean(draftObjectType);
      const excludedObjectIds = savedLayer.excludedObjectIds ?? [];
      const includedObjectIds = savedLayer.includedObjectIds !== undefined
        ? [...new Set(savedLayer.includedObjectIds)]
        : null;
      const emptyLayer = restoredLayer(
        savedLayer,
        objectType,
        [],
        excludedObjectIds,
        layerName(objectType),
        includedObjectIds === null ? "all" : "explicit",
        draftPreview
      );
      if (
        includedObjectIds === null
        && (
          mapLayerWaitsForObjectTileDecision(emptyLayer)
          || !mapLayerRequiresObjectRecords(emptyLayer)
        )
      ) {
        const waitsForTileDecision = mapLayerWaitsForObjectTileDecision(emptyLayer);
        return {
          ...emptyLayer,
          objectRecordsStatus: waitsForTileDecision ? "idle" : "deferred",
          status: waitsForTileDecision ? "loading" : "ready"
        };
      }
      if (draftPreview && includedObjectIds === null) {
        return {
          ...emptyLayer,
          objectRecordsStatus: "idle",
          status: "loading"
        };
      }
      const excluded = new Set(excludedObjectIds);
      if (includedObjectIds !== null) {
        const visibleObjectIds = includedObjectIds.filter((id) => !excluded.has(id));
        const results = await settleMapRuntimeQueries(visibleObjectIds, async (objectId) => {
          signal.throwIfAborted();
          return (await loadMapObjectRecord(objectType.id, objectId, projectScope, signal)).record;
        });
        if (signal.aborted) return null;
        const records: MapLayerState["records"] = [];
        const unloadedObjectIds: string[] = [];
        let message: string | undefined;
        results.forEach((result, index) => {
          if (result.status === "fulfilled") {
            if (!excluded.has(result.value.objectId)) records.push(result.value);
          } else {
            unloadedObjectIds.push(visibleObjectIds[index]!);
            message ??= result.reason instanceof Error ? result.reason.message : fallbackError;
          }
        });
        return {
          ...emptyLayer,
          records,
          points: mapObjectPoints(records, objectType),
          ...(unloadedObjectIds.length ? {
            unloadedObjectIds,
            status: records.length ? "ready" : "error",
            objectRecordsStatus: "error",
            message
          } : { objectRecordsStatus: "ready" })
        };
      }
      try {
        const records = await loadAllMapObjectRecords(objectType.id, projectScope, signal);
        const visibleRecords = records.filter((record) => !excluded.has(record.objectId));
        return {
          ...restoredLayer(
            savedLayer,
            objectType,
            visibleRecords,
            excludedObjectIds,
            layerName(objectType),
            "all",
            draftPreview
          ),
          objectRecordsStatus: "ready"
        };
      } catch (error) {
        if (signal.aborted) return null;
        return {
          ...restoredLayer(
            savedLayer,
            objectType,
            [],
            excludedObjectIds,
            layerName(objectType),
            "all",
            draftPreview
          ),
          status: "error",
          objectRecordsStatus: "error",
          message: error instanceof Error ? error.message : fallbackError
        };
      }
    }
  );
  signal.throwIfAborted();
  return {
    layers: layers.filter((layer): layer is MapLayerState => layer !== null),
    unavailableLayers: persisted.layers.flatMap((layer, index) => layers[index] === null ? [{ index, layer }] : [])
  };
}

export function moveMapToRestoredState(
  map: MapLibreMap,
  viewport: SavedMapState["viewport"],
  layers: readonly MapLayerState[],
  flyToObjects: boolean
): void {
  const points = layers.flatMap((layer) => layer.points);
  if (flyToObjects && points.length) {
    const longitudes = points.map((point) => point.longitude);
    const latitudes = points.map((point) => point.latitude);
    map.fitBounds([
      [Math.min(...longitudes), Math.min(...latitudes)],
      [Math.max(...longitudes), Math.max(...latitudes)]
    ], { padding: 48, maxZoom: 15 });
    return;
  }
  map.jumpTo({
    center: [viewport.longitude, viewport.latitude],
    zoom: viewport.zoom,
    ...(viewport.bearing === undefined ? {} : { bearing: viewport.bearing }),
    ...(viewport.pitch === undefined ? {} : { pitch: viewport.pitch })
  });
}

function restoredLayer(
  savedLayer: SavedMapState["layers"][number],
  objectType: ObjectType,
  records: MapLayerState["records"],
  excludedObjectIds: string[],
  fallbackName: string,
  membershipMode: MapLayerState["membershipMode"],
  draftPreview = false
): MapLayerState {
  return {
    id: savedLayer.id,
    name: savedLayer.name ?? fallbackName,
    objectType,
    records,
    points: mapObjectPoints(records, objectType),
    excludedObjectIds,
    membershipMode,
    ...(draftPreview ? { previewMode: "validated_draft" as const } : {}),
    status: "ready",
    visible: savedLayer.visible,
    locked: savedLayer.locked,
    color: savedLayer.color,
    style: draftPreviewLayerStyle(
      savedLayer.style ?? defaultMapLayerStyleForObjectType(objectType),
      draftPreview
    )
  };
}

function draftPreviewLayerStyle(
  style: MapLayerState["style"],
  draftPreview: boolean
): MapLayerState["style"] {
  if (!draftPreview) return style;
  return {
    ...style,
    displays: style.displays.map((display) => ({
      ...display,
      loadingMethod: "object"
    }))
  };
}

function hasSpatialBinding(objectType: ObjectType): boolean {
  return Boolean(
    objectType.spatial?.pointBindings.length
    || objectType.spatial?.trackBindings?.length
    || objectType.spatial?.shapeBindings?.length
    || objectType.spatial?.h3Bindings?.length
    || mapOntologyGeopointBindings(objectType).length
  );
}
