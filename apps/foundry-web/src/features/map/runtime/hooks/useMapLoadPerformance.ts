import { useEffect, useRef } from "react";
import type {
  MapCatalogState,
  MapLayerState,
  MapLoadState
} from "../../model/shared/mapTypes";
import {
  mapPerformanceNow,
  recordMapPerformance
} from "../services/mapPerformance";

type MapLoadPerformanceState = {
  key: string;
  startedAt: number;
  reported: boolean;
};

export function useMapLoadPerformance(options: {
  catalogStatus: MapCatalogState["status"];
  functionPendingRequestCount: number;
  layers: readonly MapLayerState[];
  loadState: MapLoadState;
  overlayLoading: boolean;
  projectId?: string;
  resourceId?: string;
  resourceLoading: boolean;
}): void {
  const key = `${options.projectId ?? ""}\u0000${options.resourceId ?? ""}`;
  const stateRef = useRef<MapLoadPerformanceState>({
    key,
    startedAt: mapPerformanceNow(),
    reported: false
  });
  if (stateRef.current.key !== key) {
    stateRef.current = {
      key,
      startedAt: mapPerformanceNow(),
      reported: false
    };
  }

  const pendingLayers = options.layers.filter((layer) => (
    layer.status === "loading"
    || layer.objectRecordsStatus === "loading"
    || layer.objectTileProviderStatus === "loading"
  )).length;
  const ready = (
    options.loadState !== "loading"
    && options.catalogStatus === "ready"
    && !options.resourceLoading
    && !options.overlayLoading
    && options.functionPendingRequestCount === 0
    && pendingLayers === 0
  );

  useEffect(() => {
    if (!ready || stateRef.current.reported) return;
    stateRef.current.reported = true;
    recordMapPerformance(
      "interactive",
      stateRef.current.startedAt,
      "completed",
      {
        operation: "initial_ready",
        layerCount: options.layers.length,
        degradedLayerCount: options.layers.filter(
          (layer) => layer.status === "error"
        ).length
      }
    );
  }, [key, options.layers, ready]);
}
