import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import {
  mergeMapSelectionBatch,
  selectMapItemsIntersectingDrawings
} from "../../model/selection/mapSelection";
import type {
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";
import type { MapDrawing } from "../../model/tools/mapTools";
import type { MapProjectScope } from "../services/mapObjectRecordService";
import { loadMapTileShapeSelections } from "../services/mapShapeSelectionService";

export type MapShapeSelectionRuntime = {
  error: string | null;
  loading: boolean;
  selectIntersecting: () => Promise<void>;
};

export function useMapShapeSelectionRuntime(options: {
  drawing: MapDrawing | null;
  excludedKeys: ReadonlySet<string>;
  fallbackError: string;
  layers: MapLayerState[];
  scope: MapProjectScope;
  setSelections: Dispatch<SetStateAction<MapSelection[]>>;
}): MapShapeSelectionRuntime {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    requestRef.current?.abort();
    setError(null);
    setLoading(false);
  }, [options.drawing?.id]);

  const selectIntersecting = useCallback(async () => {
    const drawing = options.drawing;
    if (!drawing) return;
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setError(null);
    setLoading(true);
    try {
      const localSelections = selectMapItemsIntersectingDrawings(
        options.layers,
        [drawing],
        options.excludedKeys
      );
      const tileSelections = await loadMapTileShapeSelections(
        options.layers,
        drawing,
        options.scope,
        request.signal
      );
      if (request.signal.aborted) return;
      options.setSelections(mergeMapSelectionBatch(
        localSelections,
        tileSelections,
        true
      ));
    } catch (cause) {
      if (request.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : options.fallbackError);
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }, [
    options.drawing,
    options.excludedKeys,
    options.fallbackError,
    options.layers,
    options.scope,
    options.setSelections
  ]);

  return { error, loading, selectIntersecting };
}
