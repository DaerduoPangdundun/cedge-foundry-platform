import { useCallback, useRef, useState } from "react";
import type { MapLayerState } from "../model/shared/mapTypes";

export function useSynchronizedMapLayers() {
  const layersRef = useRef<MapLayerState[]>([]);
  const [layers, setLayersState] = useState<MapLayerState[]>([]);
  const setLayers = useCallback<typeof setLayersState>((next) => {
    const value = typeof next === "function" ? next(layersRef.current) : next;
    layersRef.current = value;
    setLayersState(value);
  }, []);
  return { layers, layersRef, setLayers };
}
