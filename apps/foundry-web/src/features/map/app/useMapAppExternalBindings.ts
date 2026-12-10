import maplibregl from "maplibre-gl";
import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { MapLoadState } from "../model/shared/mapTypes";
import type { MapTimeExtent, MapViewportBounds } from "../model/time/mapTime";
import { mapDrawingGeometry, type MapDrawing } from "../model/tools/mapTools";
import { parseMapGeoJson } from "../model/tools/mapGeoJson";

type ExternalMapTools = {
  activeDrawing: MapDrawing | null;
  drawings: MapDrawing[];
  replaceDrawings: (drawings: MapDrawing[]) => void;
  selectDrawing: (drawingId: string | null) => void;
};

export function useMapAppExternalBindings({
  drawingShapesInput,
  loadState,
  mapRef,
  mapTools,
  onDrawingsChange,
  onPlaybackStateChange,
  onSelectedDrawingChange,
  playbackStateInput,
  resourceLoading,
  selectedDrawingInput,
  selectedDrawingIdInput,
  selectedTime,
  selectedTimeInput,
  setLatestTime,
  setSelectedTime,
  setTimeRange,
  setTimelinePlaying,
  suppressMoveDirtyRef,
  timeExtent,
  timeRange,
  timeWindowInput,
  timelinePlaying,
  viewportBoundsInput
}: {
  drawingShapesInput?: string;
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  mapTools: ExternalMapTools;
  onDrawingsChange?: (drawings: MapDrawing[]) => void;
  onPlaybackStateChange?: (playing: boolean) => void;
  onSelectedDrawingChange?: (drawing: MapDrawing | null) => void;
  playbackStateInput?: boolean;
  resourceLoading: boolean;
  selectedDrawingInput?: string;
  selectedDrawingIdInput?: string | null;
  selectedTime: number | null;
  selectedTimeInput?: number | null;
  setLatestTime: Dispatch<SetStateAction<boolean>>;
  setSelectedTime: Dispatch<SetStateAction<number | null>>;
  setTimeRange: Dispatch<SetStateAction<MapTimeExtent | null>>;
  setTimelinePlaying: Dispatch<SetStateAction<boolean>>;
  suppressMoveDirtyRef: MutableRefObject<boolean>;
  timeExtent: MapTimeExtent | null;
  timeRange: MapTimeExtent | null;
  timeWindowInput?: MapTimeExtent | null;
  timelinePlaying: boolean;
  viewportBoundsInput?: MapViewportBounds | null;
}) {
  const selectedDrawingCallbackRef = useRef(onSelectedDrawingChange);
  const drawingsCallbackRef = useRef(onDrawingsChange);
  const playbackCallbackRef = useRef(onPlaybackStateChange);
  selectedDrawingCallbackRef.current = onSelectedDrawingChange;
  drawingsCallbackRef.current = onDrawingsChange;
  playbackCallbackRef.current = onPlaybackStateChange;
  const previousSelectedDrawingIdRef = useRef<string | null | undefined>(undefined);
  const drawingsOutputKeyRef = useRef<string>();
  const drawingInputKeyRef = useRef<string>();
  const selectedDrawingInputKeyRef = useRef<string>();

  useEffect(() => {
    const drawing = mapTools.activeDrawing;
    if (previousSelectedDrawingIdRef.current !== undefined) {
      selectedDrawingCallbackRef.current?.(drawing);
    }
    previousSelectedDrawingIdRef.current = drawing?.id ?? null;
  }, [mapTools.activeDrawing]);

  useEffect(() => {
    if (resourceLoading) return;
    const key = JSON.stringify(mapTools.drawings);
    if (key === drawingsOutputKeyRef.current) return;
    drawingsOutputKeyRef.current = key;
    drawingsCallbackRef.current?.(mapTools.drawings);
  }, [mapTools.drawings, resourceLoading]);

  useEffect(() => {
    if (drawingShapesInput === undefined || drawingShapesInput === drawingInputKeyRef.current) return;
    drawingInputKeyRef.current = drawingShapesInput;
    if (!drawingShapesInput.trim()) {
      mapTools.replaceDrawings([]);
      return;
    }
    if (isEmptyMapGeoJson(drawingShapesInput)) {
      mapTools.replaceDrawings([]);
      return;
    }
    const parsed = parseMapGeoJson(drawingShapesInput, "workshop-input");
    if (parsed.ok) mapTools.replaceDrawings(parsed.drawings);
  }, [drawingShapesInput, mapTools.replaceDrawings]);

  useEffect(() => {
    if (selectedDrawingInput === undefined && selectedDrawingIdInput === undefined) return;
    const selectionKey = `${JSON.stringify([selectedDrawingInput,selectedDrawingIdInput])}\u0000${JSON.stringify(mapTools.drawings)}`;
    if (selectionKey === selectedDrawingInputKeyRef.current) return;
    selectedDrawingInputKeyRef.current = selectionKey;
    mapTools.selectDrawing(resolveExternalMapDrawingSelection(mapTools.drawings,selectedDrawingInput,selectedDrawingIdInput));
  }, [mapTools.drawings, mapTools.selectDrawing, selectedDrawingInput,selectedDrawingIdInput]);

  useEffect(() => {
    if (selectedTimeInput === undefined || !timeExtent) return;
    const next = selectedTimeInput === null
      ? null
      : clampSelectedTime(selectedTimeInput, timeRange ?? timeExtent);
    if (next !== selectedTime) {
      setSelectedTime(next);
      setLatestTime(false);
    }
  }, [selectedTime, selectedTimeInput, setLatestTime, setSelectedTime, timeExtent, timeRange]);

  useEffect(() => {
    if (timeWindowInput === undefined || !timeExtent) return;
    const next = timeWindowInput ? clampTimeExtent(timeWindowInput, timeExtent) : null;
    if (!sameMapTimeExtent(next, timeRange)) {
      setTimeRange(next);
      setLatestTime(false);
    }
  }, [setLatestTime, setTimeRange, timeExtent, timeRange, timeWindowInput]);

  useEffect(() => {
    if (playbackStateInput !== undefined && playbackStateInput !== timelinePlaying) {
      setTimelinePlaying(playbackStateInput);
    }
  }, [playbackStateInput, setTimelinePlaying, timelinePlaying]);

  useEffect(() => {
    if (!viewportBoundsInput || loadState !== "ready") return;
    if (!validViewportBounds(viewportBoundsInput)) return;
    const map = mapRef.current;
    if (!map) return;
    const current = map.getBounds();
    if (sameViewportBounds(current, viewportBoundsInput)) return;
    suppressMoveDirtyRef.current = true;
    map.fitBounds([
      [viewportBoundsInput.west, viewportBoundsInput.south],
      [viewportBoundsInput.east, viewportBoundsInput.north]
    ], { duration: 0, padding: 24 });
    map.once("idle", () => {
      suppressMoveDirtyRef.current = false;
    });
  }, [loadState, mapRef, suppressMoveDirtyRef, viewportBoundsInput]);

  return {
    changeTimelinePlaying: (playing: boolean) => {
      setTimelinePlaying(playing);
      playbackCallbackRef.current?.(playing);
    }
  };
}

export function resolveExternalMapDrawingSelection(drawings:MapDrawing[],geometryInput?:string,idInput?:string|null):string|null{
  if(idInput!==undefined)return drawings.find(drawing=>drawing.id===idInput)?.id??null;
  if(!geometryInput?.trim())return null;
  const parsed=parseMapGeoJson(geometryInput,'workshop-selected-input'),selected=parsed.ok?parsed.drawings[0]:undefined;
  return selected?drawings.find(drawing=>sameMapDrawingGeometry(drawing,selected))?.id??null:null;
}
function sameMapDrawingGeometry(left: MapDrawing, right: MapDrawing): boolean {
  return JSON.stringify(mapDrawingGeometry(left)) === JSON.stringify(mapDrawingGeometry(right));
}

function sameMapTimeExtent(left: MapTimeExtent | null, right: MapTimeExtent | null): boolean {
  return left?.start === right?.start && left?.end === right?.end;
}

function clampSelectedTime(timestamp: number, extent: MapTimeExtent): number {
  return Math.min(extent.end, Math.max(extent.start, timestamp));
}

function clampTimeExtent(range: MapTimeExtent, extent: MapTimeExtent): MapTimeExtent {
  return {
    start: Math.max(extent.start, Math.min(extent.end, range.start)),
    end: Math.max(extent.start, Math.min(extent.end, range.end))
  };
}

function validViewportBounds(bounds: MapViewportBounds): boolean {
  return [bounds.west, bounds.south, bounds.east, bounds.north].every(Number.isFinite)
    && bounds.west < bounds.east
    && bounds.south < bounds.north;
}

function sameViewportBounds(
  current: maplibregl.LngLatBounds,
  target: MapViewportBounds
): boolean {
  return Math.abs(current.getWest() - target.west) < 1e-6
    && Math.abs(current.getSouth() - target.south) < 1e-6
    && Math.abs(current.getEast() - target.east) < 1e-6
    && Math.abs(current.getNorth() - target.north) < 1e-6;
}

function isEmptyMapGeoJson(value: string): boolean {
  try {
    const parsed = JSON.parse(value) as { type?: unknown; features?: unknown };
    return parsed?.type === "FeatureCollection"
      && Array.isArray(parsed.features)
      && parsed.features.length === 0;
  } catch {
    return false;
  }
}
