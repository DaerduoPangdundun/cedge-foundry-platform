import maplibregl from "maplibre-gl";
import type { PlatformMapBasemapDefinition } from "#shared/map-basemaps";
import { useEffect, useRef, type MutableRefObject, type RefObject } from "react";
import type { MapLoadState } from "../../model/shared/mapTypes";
import type { MapBasemap } from "../../model/settings/mapSettings";
import type { MapViewportBounds } from "../../model/time/mapTime";
import { mapBasemapStyle } from "../services/mapBasemapStyle";
import {
  mapViewStateStorageKey,
  readMapViewState,
  writeMapViewState,
  type MapViewState
} from "../../model/view/mapViewState";

type UseMapCanvasRuntimeOptions = {
  basemap: MapBasemap;
  basemapDefinition: PlatformMapBasemapDefinition | null;
  enabled?: boolean;
  initialViewport?: MapViewState;
  mapContainerRef: RefObject<HTMLDivElement | null>;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  suppressMoveDirtyRef: MutableRefObject<boolean>;
  onDirty: () => void;
  onLoadStateChange: (state: MapLoadState) => void;
  onViewportBoundsChange: (bounds: MapViewportBounds) => void;
  onZoomChange: (zoom: number) => void;
};

export function useMapCanvasRuntime({
  basemap,
  basemapDefinition,
  enabled = true,
  initialViewport = { latitude: 20, longitude: 0, zoom: 1 },
  mapContainerRef,
  mapRef,
  suppressMoveDirtyRef,
  onDirty,
  onLoadStateChange,
  onViewportBoundsChange,
  onZoomChange
}: UseMapCanvasRuntimeOptions): void {
  const styleLoadedRef = useRef(false);
  const basemapRef = useRef(`${basemap}:${JSON.stringify(basemapDefinition)}`);
  const callbacksRef = useRef({
    onDirty,
    onLoadStateChange,
    onViewportBoundsChange,
    onZoomChange
  });
  callbacksRef.current = {
    onDirty,
    onLoadStateChange,
    onViewportBoundsChange,
    onZoomChange
  };

  useEffect(() => {
    if (!enabled) return undefined;
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return undefined;
    const viewportStorageKey = mapViewStateStorageKey(window.location.search);
    const savedViewport = readMapViewState(window.localStorage, viewportStorageKey);
    callbacksRef.current.onZoomChange(savedViewport?.zoom ?? initialViewport.zoom);
    const map = new maplibregl.Map({
      container,
      style: mapBasemapStyle(window.location.origin, basemap === "none" ? null : basemapDefinition),
      center: savedViewport
        ? [savedViewport.longitude, savedViewport.latitude]
        : [initialViewport.longitude, initialViewport.latitude],
      zoom: savedViewport?.zoom ?? initialViewport.zoom,
      bearing: savedViewport?.bearing ?? initialViewport.bearing ?? 0,
      pitch: savedViewport?.pitch ?? initialViewport.pitch ?? 0,
      attributionControl: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      maxPitch: 60,
      pitchWithRotate: true,
      dragRotate: true
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-left");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    const reportViewportBounds = () => {
      const bounds = map.getBounds();
      callbacksRef.current.onViewportBoundsChange({
        west: bounds.getWest(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        north: bounds.getNorth()
      });
    };
    const handleLoad = () => {
      styleLoadedRef.current = true;
      callbacksRef.current.onLoadStateChange("ready");
      reportViewportBounds();
    };
    const handleError = () => {
      if (!styleLoadedRef.current) callbacksRef.current.onLoadStateChange("degraded");
    };
    const handleMoveEnd = () => {
      const center = map.getCenter();
      callbacksRef.current.onZoomChange(map.getZoom());
      reportViewportBounds();
      writeMapViewState(window.localStorage, viewportStorageKey, {
        latitude: center.lat,
        longitude: center.lng,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch()
      });
      if (!suppressMoveDirtyRef.current) callbacksRef.current.onDirty();
    };
    map.once("load", handleLoad);
    map.on("style.load", handleLoad);
    map.on("error", handleError);
    map.on("moveend", handleMoveEnd);
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(container);
    return () => {
      resizeObserver.disconnect();
      map.off("error", handleError);
      map.off("style.load", handleLoad);
      map.off("moveend", handleMoveEnd);
      map.remove();
      mapRef.current = null;
      styleLoadedRef.current = false;
    };
  }, [
    enabled,
    initialViewport.bearing,
    initialViewport.latitude,
    initialViewport.longitude,
    initialViewport.pitch,
    initialViewport.zoom,
    mapContainerRef,
    mapRef,
    suppressMoveDirtyRef
  ]);

  useEffect(() => {
    const signature = `${basemap}:${JSON.stringify(basemapDefinition)}`;
    if (basemapRef.current === signature) return;
    basemapRef.current = signature;
    const map = mapRef.current;
    if (!map) return;
    styleLoadedRef.current = false;
    callbacksRef.current.onLoadStateChange("loading");
    map.setStyle(mapBasemapStyle(
      window.location.origin,
      basemap === "none" ? null : basemapDefinition
    ));
  }, [basemap, basemapDefinition, mapRef]);
}
