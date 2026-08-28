import maplibregl from "maplibre-gl";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject
} from "react";
import { AbortableSingleFlight } from "../../../../shared/abortableSingleFlight";
import {
  mapOverlayFromResource,
  mapOverlayState,
  type MapOverlayDefinition,
  type MapOverlayState
} from "../../model/overlays/mapOverlays";
import type { SavedMapOverlay } from "../../model/resource/mapResource";
import type { MapLoadState } from "../../model/shared/mapTypes";
import type { MapSelection } from "../../model/shared/mapTypes";
import { loadMapOverlayResources } from "../services/mapResourceService";
import { mapMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";
import { resolveMapObjectOverlay } from "../overlays/mapObjectOverlayResolver";
import { useMapOverlayRuntime } from "./useMapOverlayRuntime";

const mapOverlayDefinitionFlights = new AbortableSingleFlight<
  MapOverlayDefinition[]
>();

export type MapOverlayController = {
  available: MapOverlayDefinition[];
  error: string | null;
  loading: boolean;
  overlays: MapOverlayState[];
  add: (resourceIds: string[]) => void;
  remove: (resourceId: string) => void;
  restore: (saved: SavedMapOverlay[], signal?: AbortSignal) => Promise<void>;
  setOpacity: (resourceId: string, opacity: number) => void;
  toggle: (resourceId: string) => void;
};

export function useMapOverlays({
  loadState,
  mapRef,
  onDirty,
  onSelect,
  selectionEnabled,
  projectId
}: {
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  onDirty: () => void;
  onSelect: (selection: MapSelection, additive: boolean) => void;
  selectionEnabled: boolean;
  projectId?: string;
}): MapOverlayController {
  const [available, setAvailable] = useState<MapOverlayDefinition[]>([]);
  const availableRef = useRef<{
    projectId: string;
    definitions: MapOverlayDefinition[];
  } | null>(null);
  const [overlays, setOverlays] = useState<MapOverlayState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!projectId) {
      setAvailable([]);
      availableRef.current = null;
      return [];
    }
    const definitions = await mapOverlayDefinitionFlights.run(
      projectId,
      async (sharedSignal) => (
        await loadMapOverlayResources(projectId, sharedSignal)
      ).flatMap((resource) => {
        if (resource.projectId !== projectId) return [];
        const overlay = mapOverlayFromResource(resource);
        return overlay ? [overlay] : [];
      }),
      signal
    );
    setAvailable(definitions);
    availableRef.current = { projectId, definitions };
    return definitions;
  }, [projectId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(Boolean(projectId));
    setError(null);
    void load(controller.signal)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load, projectId]);

  const add = useCallback((resourceIds: string[]) => {
    const existing = new Set(overlays.map((overlay) => overlay.resourceId));
    const additions = available.filter(
      (overlay) => resourceIds.includes(overlay.resourceId) && !existing.has(overlay.resourceId)
    );
    if (!additions.length) return;
    setLoading(true);
    setError(null);
    void mapMapRuntimeQueries(additions, (overlay) => resolveMapObjectOverlay(overlay))
      .then((resolved) => {
        setOverlays((current) => {
          const currentIds = new Set(current.map((overlay) => overlay.resourceId));
          return [
            ...current,
            ...resolved
              .filter((overlay) => !currentIds.has(overlay.resourceId))
              .map((overlay) => mapOverlayState(overlay))
          ];
        });
        onDirty();
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => setLoading(false));
  }, [available, onDirty, overlays]);

  const remove = useCallback((resourceId: string) => {
    setOverlays((current) => current.filter((overlay) => overlay.resourceId !== resourceId));
    onDirty();
  }, [onDirty]);

  const toggle = useCallback((resourceId: string) => {
    setOverlays((current) => current.map((overlay) => (
      overlay.resourceId === resourceId
        ? { ...overlay, visible: !overlay.visible }
        : overlay
    )));
    onDirty();
  }, [onDirty]);

  const setOpacity = useCallback((resourceId: string, opacity: number) => {
    setOverlays((current) => current.map((overlay) => (
      overlay.resourceId === resourceId
        ? { ...overlay, opacity: Math.min(1, Math.max(0, opacity)) }
        : overlay
    )));
    onDirty();
  }, [onDirty]);

  const restore = useCallback(async (
    saved: SavedMapOverlay[],
    signal?: AbortSignal
  ) => {
    const cached = availableRef.current;
    const definitions = cached && cached.projectId === projectId
      ? cached.definitions
      : await load(signal);
    const byId = new Map(definitions.map((overlay) => [overlay.resourceId, overlay]));
    const selected = saved.flatMap((item) => {
      if (item.projectId !== projectId) return [];
      const definition = byId.get(item.resourceId);
      return definition ? [{ definition, item }] : [];
    });
    const resolved = await mapMapRuntimeQueries(
      selected,
      ({ definition }) => resolveMapObjectOverlay(definition, signal)
    );
    setOverlays(resolved.map((definition, index) => (
      mapOverlayState(definition, selected[index]!.item)
    )));
  }, [load, projectId]);

  useMapOverlayRuntime({
    loadState,
    mapRef,
    onSelect,
    overlays,
    selectionEnabled
  });

  return useMemo(() => ({
    available,
    error,
    loading,
    overlays,
    add,
    remove,
    restore,
    setOpacity,
    toggle
  }), [add, available, error, loading, overlays, remove, restore, setOpacity, toggle]);
}
