import maplibregl from "maplibre-gl";
import {
  useEffect,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction
} from "react";
import type { PlacedWidget } from "../workshopTypes";
import type { WorkshopRuntimeMapPresentation } from "../model/externalRuntimeObjectSet";
import {
  WORKSHOP_MAP_TILE_CACHE_ZOOM_LEVELS,
  WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS,
  WORKSHOP_MAP_ZOOM_DURATION_MS,
  WORKSHOP_MARTIN_STYLE_REVISION,
  workshopMapInitialViewport,
  workshopMapPixelRatio,
  workshopMapStoredViewport,
  workshopMapStyle,
  workshopMapViewport,
  workshopMapWheelZoomDelta,
  workshopPlatformManagedMapStyle
} from "../model/mapRuntime";

export type WorkshopMapLoadState = "loading" | "ready" | "unsupported" | "error";
export type WorkshopMapBasemapState = "loading" | "ready" | "degraded";

export function useWorkshopMapRuntimeInitialization(options: {
  autoZoomEvaluationKeyRef: MutableRefObject<string | undefined>;
  containerRef: RefObject<HTMLDivElement | null>;
  mapPresentation?: WorkshopRuntimeMapPresentation;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  markersRef: MutableRefObject<maplibregl.Marker[]>;
  setBasemapState: Dispatch<SetStateAction<WorkshopMapBasemapState>>;
  setMapState: Dispatch<SetStateAction<WorkshopMapLoadState>>;
  setViewportRevision: Dispatch<SetStateAction<number>>;
  viewportStorageKey?: string;
  widget: PlacedWidget;
}): void {
  const viewport = workshopMapViewport(options.widget);
  useEffect(() => {
    const container = options.containerRef.current;
    if (!container) return undefined;
    if (!supportsWebGl2()) {
      options.setMapState("unsupported");
      return undefined;
    }

    let map: maplibregl.Map;
    try {
      let restoredViewport: ReturnType<typeof workshopMapStoredViewport>;
      try {
        restoredViewport = options.viewportStorageKey
          ? workshopMapStoredViewport(
            window.localStorage.getItem(options.viewportStorageKey),
            options.mapPresentation?.viewportRevision
          )
          : undefined;
      } catch {
        restoredViewport = undefined;
      }
      const initialViewport = workshopMapInitialViewport(options.widget, restoredViewport);
      options.autoZoomEvaluationKeyRef.current = undefined;
      options.setMapState("loading");
      options.setBasemapState("loading");
      map = new maplibregl.Map({
        container,
        style: workshopMapStyle(options.widget, options.mapPresentation, window.location.origin),
        center: workshopMapLngLat(initialViewport.center),
        zoom: initialViewport.zoom,
        attributionControl: false,
        cancelPendingTileRequestsWhileZooming: false,
        fadeDuration: 0,
        maxTileCacheZoomLevels: WORKSHOP_MAP_TILE_CACHE_ZOOM_LEVELS,
        pixelRatio: workshopMapPixelRatio(window.devicePixelRatio),
        pitchWithRotate: false,
        refreshExpiredTiles: false,
        scrollZoom: false
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
      map.touchZoomRotate.setZoomRate(0.7);
      map.touchZoomRotate.disableRotation();
      const preview = container.closest<HTMLElement>(".workshop-map-preview");
      preview?.removeAttribute("data-map-basemap-fallback");
      preview?.setAttribute("data-map-pixel-ratio", String(workshopMapPixelRatio(window.devicePixelRatio)));
      preview?.setAttribute("data-map-zoom", map.getZoom().toFixed(2));
      preview?.setAttribute("data-map-focus-source", restoredViewport ? "restored" : "pending-markers");
      preview?.setAttribute("data-map-tile-loading", "retain-parent");
      preview?.setAttribute("data-map-wheel-zoom-duration-ms", String(WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS));
      options.mapRef.current = map;
    } catch {
      options.setMapState("error");
      options.setBasemapState("degraded");
      return undefined;
    }

    const resizeFrame = window.requestAnimationFrame(() => {
      map.resize();
      if (options.mapRef.current === map) options.setMapState("ready");
    });
    const resizeObserver = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => map.resize());
    resizeObserver?.observe(container);
    const preview = container.closest<HTMLElement>(".workshop-map-preview");
    const canvas = map.getCanvas();
    let basemapDeadline = window.setTimeout(() => {
      if (options.mapRef.current === map) {
        options.setBasemapState((current) => current === "loading" ? "degraded" : current);
      }
    }, 10_000);
    let platformFallbackActive = false;
    const handleBasemapLoad = () => {
      window.clearTimeout(basemapDeadline);
      preview?.removeAttribute("data-map-basemap-error");
      preview?.setAttribute("data-map-basemap-state", "ready");
      if (options.mapRef.current === map) options.setBasemapState("ready");
    };
    const handleBasemapError = (event: unknown) => {
      if (!platformFallbackActive && !options.mapPresentation && options.widget.mapBasemap === "custom_raster") {
        platformFallbackActive = true;
        window.clearTimeout(basemapDeadline);
        basemapDeadline = window.setTimeout(() => {
          if (options.mapRef.current === map) options.setBasemapState("degraded");
        }, 10_000);
        preview?.removeAttribute("data-map-basemap-error");
        preview?.setAttribute("data-map-basemap-state", "loading");
        preview?.setAttribute("data-map-basemap-fallback", "platform-managed-vector");
        if (options.mapRef.current === map) options.setBasemapState("loading");
        try {
          map.setStyle(workshopPlatformManagedMapStyle(window.location.origin));
          return;
        } catch {
          // Continue into the fail-closed degraded state below.
        }
      }
      preview?.setAttribute("data-map-basemap-state", "degraded");
      preview?.setAttribute("data-map-basemap-error", workshopMapErrorDiagnostic(event));
      if (options.mapRef.current === map) options.setBasemapState("degraded");
    };
    preview?.setAttribute("data-map-basemap-state", "loading");
    map.once("load", handleBasemapLoad);
    map.on("style.load", handleBasemapLoad);
    map.on("error", handleBasemapError);
    let wheelTargetZoom = map.getZoom();
    let wheelTargetReset: number | undefined;
    const handleFastWheelZoom = (event: WheelEvent) => {
      const zoomDelta = workshopMapWheelZoomDelta(event.deltaY, event.deltaMode, event.shiftKey);
      if (!zoomDelta) return;
      event.preventDefault();
      const canvasBounds = canvas.getBoundingClientRect();
      const around = map.unproject([event.clientX - canvasBounds.left, event.clientY - canvasBounds.top]);
      if (Math.abs(wheelTargetZoom - map.getZoom()) > 2) wheelTargetZoom = map.getZoom();
      wheelTargetZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), wheelTargetZoom + zoomDelta));
      const isTrackpad = Math.abs(event.deltaY) < 4 && event.deltaMode === 0;
      map.zoomTo(wheelTargetZoom, {
        around,
        duration: isTrackpad ? 0 : WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS,
        easing: (progress) => 1 - ((1 - progress) ** 3)
      }, { originalEvent: event });
      window.clearTimeout(wheelTargetReset);
      wheelTargetReset = window.setTimeout(() => {
        wheelTargetZoom = map.getZoom();
      }, WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS + 30);
    };
    canvas.addEventListener("wheel", handleFastWheelZoom, { passive: false });
    let zoomStartedAt = 0;
    const handleZoomStart = () => { zoomStartedAt = Date.now(); };
    const handleZoomEnd = () => {
      preview?.setAttribute("data-map-zoom", map.getZoom().toFixed(2));
      preview?.setAttribute("data-map-zoom-duration-ms", String(Math.max(0, Date.now() - zoomStartedAt)));
    };
    map.on("zoomstart", handleZoomStart);
    map.on("zoomend", handleZoomEnd);
    const persistViewport = () => {
      options.setViewportRevision((current) => current + 1);
      if (!options.viewportStorageKey) return;
      const center = map.getCenter();
      try {
        window.localStorage.setItem(options.viewportStorageKey, JSON.stringify({
          center: [center.lng, center.lat],
          zoom: map.getZoom(),
          ...(options.mapPresentation?.viewportRevision ? { revision: options.mapPresentation.viewportRevision } : {})
        }));
      } catch {
        // Storage can be unavailable in privacy-constrained browser contexts.
      }
    };
    map.on("moveend", persistViewport);
    const handleFastNavigationClick = (event: MouseEvent) => {
      const target = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>(".maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out")
        : null;
      if (!target || !container.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const animation = { duration: WORKSHOP_MAP_ZOOM_DURATION_MS };
      if (target.classList.contains("maplibregl-ctrl-zoom-in")) map.zoomIn(animation, { originalEvent: event });
      else map.zoomOut(animation, { originalEvent: event });
    };
    container.addEventListener("click", handleFastNavigationClick, true);

    return () => {
      window.cancelAnimationFrame(resizeFrame);
      window.clearTimeout(basemapDeadline);
      resizeObserver?.disconnect();
      window.clearTimeout(wheelTargetReset);
      canvas.removeEventListener("wheel", handleFastWheelZoom);
      container.removeEventListener("click", handleFastNavigationClick, true);
      map.off("zoomstart", handleZoomStart);
      map.off("zoomend", handleZoomEnd);
      map.off("moveend", persistViewport);
      map.off("load", handleBasemapLoad);
      map.off("style.load", handleBasemapLoad);
      map.off("error", handleBasemapError);
      options.markersRef.current.forEach((marker) => marker.remove());
      options.markersRef.current = [];
      options.mapRef.current = null;
      map.remove();
    };
  }, [
    options.autoZoomEvaluationKeyRef,
    options.containerRef,
    options.mapPresentation?.basemap,
    options.mapPresentation?.tileBaseUrl,
    options.mapPresentation?.viewportRevision,
    options.mapRef,
    options.markersRef,
    options.setBasemapState,
    options.setMapState,
    options.setViewportRevision,
    options.viewportStorageKey,
    options.widget.mapAttribution,
    options.widget.mapBasemap,
    options.widget.mapTileUrlTemplate,
    viewport.center[0],
    viewport.center[1],
    viewport.zoom,
    WORKSHOP_MARTIN_STYLE_REVISION
  ]);
}

function workshopMapLngLat(position: readonly [number, number, number?]): [number, number] {
  return [position[0], position[1]];
}

function supportsWebGl2(): boolean {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

function workshopMapErrorDiagnostic(event: unknown): string {
  const candidate = event && typeof event === "object" && "error" in event
    ? (event as { error?: unknown }).error
    : event;
  const message = candidate instanceof Error
    ? messageWithCause(candidate)
    : typeof candidate === "string"
      ? candidate
      : "unknown_map_error";
  return message.replace(/\s+/g, " ").trim().slice(0, 500) || "unknown_map_error";
}

function messageWithCause(error: Error): string {
  const cause = error.cause;
  if (!cause) return error.message || error.name;
  const causeMessage = cause instanceof Error ? cause.message : String(cause);
  return `${error.message || error.name}: ${causeMessage}`;
}
