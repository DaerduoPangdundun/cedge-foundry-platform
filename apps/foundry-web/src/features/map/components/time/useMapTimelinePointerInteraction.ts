import { useRef, type MouseEvent, type PointerEvent } from "react";
import {
  mapTimeAtPosition,
  mapTimeExtentFromPositions,
  type MapTimeExtent
} from "../../model/time/mapTime";

type TimelineDrag = {
  kind: "cursor" | "filter";
  pointerId: number;
  startPosition: number;
};

type MapTimelinePointerInteractionOptions = {
  extent: MapTimeExtent | null;
  onFilterChange: (filter: MapTimeExtent | null) => void;
  onInteractionStart: () => void;
  onSelectedTimeChange: (timestamp: number) => void;
};

export function useMapTimelinePointerInteraction({
  extent,
  onFilterChange,
  onInteractionStart,
  onSelectedTimeChange
}: MapTimelinePointerInteractionOptions) {
  const dragRef = useRef<TimelineDrag | null>(null);

  function trackPosition(
    clientX: number,
    track: HTMLElement
  ): { position: number; width: number } {
    const bounds = track.getBoundingClientRect();
    return {
      position: clientX - bounds.left,
      width: bounds.width
    };
  }

  function onTrackContextMenu(event: MouseEvent<HTMLDivElement>) {
    if (!extent) return;
    event.preventDefault();
    const { position, width } = trackPosition(event.clientX, event.currentTarget);
    onInteractionStart();
    onSelectedTimeChange(mapTimeAtPosition(position, width, extent));
  }

  function onTrackPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!extent || event.button !== 0 || !event.shiftKey) return;
    event.preventDefault();
    const { position, width } = trackPosition(event.clientX, event.currentTarget);
    dragRef.current = {
      kind: "filter",
      pointerId: event.pointerId,
      startPosition: position
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onInteractionStart();
    onFilterChange(mapTimeExtentFromPositions(position, position, width, extent));
  }

  function onTrackPointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (
      !extent
      || !drag
      || drag.kind !== "filter"
      || drag.pointerId !== event.pointerId
    ) return;
    const { position, width } = trackPosition(event.clientX, event.currentTarget);
    onFilterChange(mapTimeExtentFromPositions(
      drag.startPosition,
      position,
      width,
      extent
    ));
  }

  function finishTrackPointer(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.kind !== "filter" || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onCursorPointerDown(event: PointerEvent<HTMLSpanElement>) {
    if (!extent || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      kind: "cursor",
      pointerId: event.pointerId,
      startPosition: 0
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onInteractionStart();
  }

  function onCursorPointerMove(event: PointerEvent<HTMLSpanElement>) {
    const drag = dragRef.current;
    const track = event.currentTarget.parentElement;
    if (
      !extent
      || !track
      || !drag
      || drag.kind !== "cursor"
      || drag.pointerId !== event.pointerId
    ) return;
    const { position, width } = trackPosition(event.clientX, track);
    onSelectedTimeChange(mapTimeAtPosition(position, width, extent));
  }

  function finishCursorPointer(event: PointerEvent<HTMLSpanElement>) {
    const drag = dragRef.current;
    if (!drag || drag.kind !== "cursor" || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return {
    finishCursorPointer,
    finishTrackPointer,
    onCursorPointerDown,
    onCursorPointerMove,
    onTrackContextMenu,
    onTrackPointerDown,
    onTrackPointerMove
  };
}
