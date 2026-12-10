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
import { isLoadedMapOverlay, restoreMapOverlayEntries, type MapOverlayEntry, type UnavailableMapOverlay } from "../overlays/mapOverlayRestoration";
import { useMapOverlayRuntime } from "./useMapOverlayRuntime";

const mapOverlayDefinitionFlights = new AbortableSingleFlight<
  MapOverlayDefinition[]
>();
const EMPTY_OVERLAY_ENTRIES: MapOverlayEntry[] = [];
const EMPTY_OVERLAY_DEFINITIONS: MapOverlayDefinition[] = [];

export type MapOverlayController = {
  available: MapOverlayDefinition[];
  error: string | null;
  loading: boolean;
  overlays: MapOverlayState[];
  savedOverlays: SavedMapOverlay[];
  unavailableOverlays: UnavailableMapOverlay[];
  add: (resourceIds: string[]) => void;
  remove: (resourceId: string, overlayProjectId?: string) => void;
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
  const [catalog, setCatalog] = useState<{ projectId: string; definitions: MapOverlayDefinition[] } | null>(null);
  const availableRef = useRef<{
    projectId: string;
    definitions: MapOverlayDefinition[];
  } | null>(null);
  const [overlayScope, setOverlayScope] = useState<{ projectId?: string; entries: MapOverlayEntry[] }>({ entries: [] });
  const scope = useMemo(() => ({ projectId }), [projectId]);
  const currentScopeRef = useRef(scope);
  currentScopeRef.current = scope;
  const available = catalog && catalog.projectId === projectId ? catalog.definitions : EMPTY_OVERLAY_DEFINITIONS;
  const entries = overlayScope.projectId === projectId ? overlayScope.entries : EMPTY_OVERLAY_ENTRIES;
  const overlays = useMemo(() => entries.filter(isLoadedMapOverlay), [entries]);
  const unavailableOverlays = useMemo(() => entries.filter((entry): entry is UnavailableMapOverlay => !isLoadedMapOverlay(entry)), [entries]);
  const savedOverlays = useMemo(() => entries.map(({ projectId, resourceId, visible, opacity }) => ({
    projectId, resourceId, visible, opacity
  })), [entries]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!projectId) {
      setCatalog(null);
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
    if (!signal?.aborted && currentScopeRef.current === scope) {
      const loaded = { projectId, definitions };
      availableRef.current = loaded;
      setCatalog(loaded);
    }
    return definitions;
  }, [projectId, scope]);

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
    const catalog = availableRef.current;
    if (!catalog || catalog.projectId !== projectId) return;
    const existing = new Set(overlays.map((overlay) => overlay.resourceId));
    const additions = catalog.definitions.filter(
      (overlay) => resourceIds.includes(overlay.resourceId) && !existing.has(overlay.resourceId)
    );
    if (!additions.length) return;
    setLoading(true);
    setError(null);
    void mapMapRuntimeQueries(additions, (overlay) => resolveMapObjectOverlay(overlay))
      .then((resolved) => {
        if (currentScopeRef.current !== scope) return;
        setOverlayScope((current) => {
          const currentEntries = current.projectId === projectId ? current.entries : EMPTY_OVERLAY_ENTRIES;
          const byId = new Map(resolved.map((overlay) => [overlay.resourceId, overlay]));
          const nextEntries = currentEntries.map((entry) => {
            const overlay = entry.projectId === projectId ? byId.get(entry.resourceId) : undefined;
            if (!overlay) return entry;
            byId.delete(entry.resourceId);
            return isLoadedMapOverlay(entry) ? entry : mapOverlayState(overlay, entry);
          });
          const newEntries = Array.from(byId.values(), (overlay) => mapOverlayState(overlay));
          return { projectId, entries: [...nextEntries, ...newEntries] };
        });
        onDirty();
      })
      .catch((reason: unknown) => {
        if (currentScopeRef.current === scope) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (currentScopeRef.current === scope) setLoading(false);
      });
  }, [onDirty, overlays, projectId, scope]);

  const remove = useCallback((resourceId: string, overlayProjectId = projectId) => {
    setOverlayScope((current) => current.projectId === projectId ? {
      ...current,
      entries: current.entries.filter((entry) => entry.resourceId !== resourceId || entry.projectId !== overlayProjectId)
    } : current);
    onDirty();
  }, [onDirty, projectId]);

  const toggle = useCallback((resourceId: string) => {
    setOverlayScope((current) => current.projectId === projectId ? { ...current, entries: current.entries.map((overlay) => (
      overlay.projectId === projectId && overlay.resourceId === resourceId
        ? { ...overlay, visible: !overlay.visible }
        : overlay
    )) } : current);
    onDirty();
  }, [onDirty, projectId]);

  const setOpacity = useCallback((resourceId: string, opacity: number) => {
    setOverlayScope((current) => current.projectId === projectId ? { ...current, entries: current.entries.map((overlay) => (
      overlay.projectId === projectId && overlay.resourceId === resourceId
        ? { ...overlay, opacity: Math.min(1, Math.max(0, opacity)) }
        : overlay
    )) } : current);
    onDirty();
  }, [onDirty, projectId]);

  const restore = useCallback(async (
    saved: SavedMapOverlay[],
    signal?: AbortSignal
  ) => {
    if (signal?.aborted) return;
    const cached = availableRef.current;
    const restored = await restoreMapOverlayEntries({
      saved,
      projectId,
      loadDefinitions: () => cached && cached.projectId === projectId ? Promise.resolve(cached.definitions) : load(signal),
      signal
    });
    if (signal?.aborted || currentScopeRef.current !== scope) return;
    setOverlayScope({ projectId, entries: restored });
  }, [load, projectId, scope]);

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
    savedOverlays,
    unavailableOverlays,
    add,
    remove,
    restore,
    setOpacity,
    toggle
  }), [add, available, error, loading, overlays, remove, restore, savedOverlays, setOpacity, toggle, unavailableOverlays]);
}
