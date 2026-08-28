import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { ObjectType, OntologyCatalogResponse } from "../../../shared/types";
import { mapLoadingMethodCapability } from "../../map/model/layers/mapLoadingMethod";
import type { MapLayerState } from "../../map/model/shared/mapTypes";
import { useMapObjectTileProviders } from "../../map/runtime/hooks/useMapObjectTileProviders";
import { loadMapOntologyCatalog } from "../../map/runtime/services/mapService";
import {
  workshopLocalMapStyleLayerCandidates,
  workshopLocalMapTileLayerCandidates
} from "../model/localMapLoadingMethod";
import type { WorkshopLocalMapLayerRuntime } from "../model/localMapRuntime";

const WORKSHOP_MAP_OBJECT_TILE_AUTO_THRESHOLD = 1_500;
const EMPTY_OBJECT_TYPES: ObjectType[] = [];

export function useWorkshopLocalMapObjectTiles(options: {
  layers: readonly WorkshopLocalMapLayerRuntime[];
  projectId?: string;
  loadCatalog?: boolean;
}): {
  canonicalObjectTypes: ObjectType[];
  catalog: OntologyCatalogResponse | null;
  layers: MapLayerState[];
  styleLayers: MapLayerState[];
  explicitTileUnavailable: boolean;
  rendersTiles: boolean;
} {
  const projectId = options.projectId?.trim() || undefined;
  const [catalog, setCatalog] = useState<OntologyCatalogResponse | null>(null);
  const canonicalObjectTypes = catalog?.canonicalObjectTypes ?? EMPTY_OBJECT_TYPES;
  const [tileLayers, setTileLayers] = useState<MapLayerState[]>([]);

  useEffect(() => {
    setCatalog(null);
    if (!projectId || (options.layers.length === 0 && options.loadCatalog !== true)) {
      return undefined;
    }
    const controller = new AbortController();
    void loadMapOntologyCatalog({ projectId }, controller.signal)
      .then((catalog) => {
        if (!controller.signal.aborted) setCatalog(catalog);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalog(null);
      });
    return () => controller.abort();
  }, [options.layers.length, options.loadCatalog, projectId]);

  const desiredLayers = useMemo(() => workshopLocalMapTileLayerCandidates(
    options.layers,
    canonicalObjectTypes,
    projectId
  ), [canonicalObjectTypes, options.layers, projectId]);
  const styleLayers = useMemo(() => workshopLocalMapStyleLayerCandidates(
    options.layers,
    canonicalObjectTypes,
    projectId
  ), [canonicalObjectTypes, options.layers, projectId]);
  const desiredKey = JSON.stringify(desiredLayers.map((layer) => ({
    id: layer.id,
    objectTypeId: layer.objectType.id,
    objectIds: layer.records.map((record) => record.objectId),
    displays: layer.style.displays
  })));

  useEffect(() => {
    setTileLayers((current) => desiredLayers.map((desired) => {
      const previous = current.find((layer) => layer.id === desired.id);
      if (!previous || tileLayerIdentity(previous) !== tileLayerIdentity(desired)) return desired;
      return {
        ...desired,
        ...(previous.objectTileProvider ? { objectTileProvider: previous.objectTileProvider } : {}),
        ...(previous.objectTileProviderStatus
          ? { objectTileProviderStatus: previous.objectTileProviderStatus }
          : {}),
        ...(previous.objectTileProviderError
          ? { objectTileProviderError: previous.objectTileProviderError }
          : {}),
        ...(previous.objectTileProviderRequestKey
          ? { objectTileProviderRequestKey: previous.objectTileProviderRequestKey }
          : {}),
        ...(previous.objectTileAutoThreshold !== undefined
          ? { objectTileAutoThreshold: previous.objectTileAutoThreshold }
          : {})
      };
    }));
  }, [desiredKey]);

  useMapObjectTileProviders({
    autoThreshold: WORKSHOP_MAP_OBJECT_TILE_AUTO_THRESHOLD,
    layers: projectId ? tileLayers : [],
    scope: { projectId },
    setLayers: setTileLayers as Dispatch<SetStateAction<MapLayerState[]>>
  });

  const explicitTileUnavailable = options.layers.some((layer) => (
    layer.displays.some((display) => {
      if (display.loadingMethod !== "tile") return false;
      const tileLayer = tileLayers.find((candidate) => candidate.id === layer.id);
      if (tileLayer?.objectTileProviderStatus === "loading") return false;
      const tileDisplay = tileLayer?.style.displays.find(
        (candidate) => candidate.id === display.id
      );
      return !tileLayer
        || !tileDisplay
        || (tileDisplay.type !== "circle"
          && tileDisplay.type !== "icon"
          && tileDisplay.type !== "geoshape")
        || mapLoadingMethodCapability(tileLayer, "tile", tileDisplay).effective !== "tile";
    })
  ));

  const rendersTiles = tileLayers.some((tileLayer) => (
    tileLayer.objectTileProviderStatus === "ready"
    && tileLayer.style.displays.some((display) => (
      (display.type === "circle" || display.type === "icon" || display.type === "geoshape")
      && mapLoadingMethodCapability(
        tileLayer,
        display.loadingMethod ?? "auto",
        display
      ).effective === "tile"
    ))
  ));

  return {
    canonicalObjectTypes,
    catalog,
    layers: tileLayers,
    styleLayers,
    explicitTileUnavailable,
    rendersTiles
  };
}

function tileLayerIdentity(layer: MapLayerState): string {
  return JSON.stringify({
    id: layer.id,
    objectTypeId: layer.objectType.id,
    objectIds: layer.records.map((record) => record.objectId),
    displays: layer.style.displays
  });
}

export function workshopObjectRenderedLocalLayers(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  tileLayers: readonly MapLayerState[]
): WorkshopLocalMapLayerRuntime[] {
  return layers.map((layer) => {
    const tileLayer = tileLayers.find((candidate) => candidate.id === layer.id);
    if (!tileLayer) return layer;
    return {
      ...layer,
      displays: layer.displays.map((display) => {
        if (display.loadingMethod !== "auto") return display;
        const tileDisplay = tileLayer.style.displays.find(
          (candidate) => candidate.id === display.id
        );
        return tileDisplay
          && mapLoadingMethodCapability(tileLayer, "auto", tileDisplay).effective === "tile"
          ? { ...display, loadingMethod: "tile" }
          : display;
      })
    };
  });
}
