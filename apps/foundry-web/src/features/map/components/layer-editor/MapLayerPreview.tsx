import maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { workshopPlatformManagedMapStyle } from "../../../workshop/model/mapRuntime";
import type { MapOverlayConfiguration, MapOverlayState } from "../../model/overlays/mapOverlays";
import {
  reconcileMapOverlay,
  removeMapOverlayRuntime
} from "../../runtime/overlays/mapOverlayRuntime";
import { resolveMapObjectOverlay } from "../../runtime/overlays/mapObjectOverlayResolver";

export function MapLayerPreview({
  configuration,
  projectId,
  resourceId,
  name
}: {
  configuration: MapOverlayConfiguration | null;
  projectId: string;
  resourceId: string;
  name: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const renderedRef = useRef<MapOverlayState | null>(null);
  const [ready, setReady] = useState(false);
  const [resolvedOverlay, setResolvedOverlay] = useState<MapOverlayState | null>(null);
  const overlayDefinition = useMemo(() => configuration ? {
    projectId,
    resourceId,
    name,
    tags: [],
    ...configuration
  } : null, [configuration, name, projectId, resourceId]);

  useEffect(() => {
    const controller = new AbortController();
    if (!overlayDefinition) {
      setResolvedOverlay(null);
      return () => controller.abort();
    }
    void resolveMapObjectOverlay(overlayDefinition, controller.signal)
      .then((definition) => {
        if (!controller.signal.aborted) {
          setResolvedOverlay({ ...definition, visible: true, opacity: 1 });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setResolvedOverlay(null);
      });
    return () => controller.abort();
  }, [overlayDefinition]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: workshopPlatformManagedMapStyle(window.location.origin),
      center: [0, 0],
      zoom: 1,
      attributionControl: false,
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-left");
    map.once("load", () => setReady(true));
    return () => {
      map.remove();
      mapRef.current = null;
      renderedRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (renderedRef.current) removeMapOverlayRuntime(map, renderedRef.current);
    renderedRef.current = resolvedOverlay;
    if (resolvedOverlay) reconcileMapOverlay(map, resolvedOverlay);
  }, [ready, resolvedOverlay]);

  return <div className="map-layer-editor__preview-map" ref={containerRef} />;
}
