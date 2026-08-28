import type {
  PlatformMapBasemapCatalogResponse,
  PlatformMapBasemapDefinition
} from "#shared/map-basemaps";
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { MapBasemap, MapSettings } from "../../model/settings/mapSettings";
import { loadMapBasemapCatalog } from "../services/mapPlatformService";

export interface MapBasemapCatalogState {
  catalog: PlatformMapBasemapCatalogResponse | null;
  definition: PlatformMapBasemapDefinition | null;
  error: string | null;
  loading: boolean;
}

export function useMapBasemapCatalog(
  basemap: MapBasemap,
  applyDefault: boolean,
  enabled: boolean,
  setMapSettings: Dispatch<SetStateAction<MapSettings>>
): MapBasemapCatalogState {
  const [catalog, setCatalog] = useState<PlatformMapBasemapCatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const defaultAppliedRef = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void loadMapBasemapCatalog(controller.signal).then((response) => {
      if (controller.signal.aborted) return;
      setCatalog(response);
      setError(null);
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setCatalog(null);
      setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (defaultAppliedRef.current || !applyDefault || !catalog) return;
    defaultAppliedRef.current = true;
    setMapSettings((current) => ({
      ...current,
      basemap: enabled ? catalog.defaultId : "none"
    }));
  }, [applyDefault, catalog, enabled, setMapSettings]);
  const definition = useMemo(
    () => basemap === "none"
      ? null
      : catalog?.basemaps.find(({ id }) => id === basemap) ?? null,
    [basemap, catalog]
  );
  return { catalog, definition, error, loading: !catalog && !error };
}
