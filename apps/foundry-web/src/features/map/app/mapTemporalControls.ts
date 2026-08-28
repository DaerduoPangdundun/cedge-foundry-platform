import type { Dispatch, SetStateAction } from "react";
import {
  clampMapSelectedTime,
  clampMapTimeExtent,
  mapTimeSelectionForRange,
  type MapTimeExtent
} from "../model/time/mapTime";

export function mapTemporalControls({
  onSelectedTimeChange,
  onTimeWindowChange,
  selectedTime,
  setDirty,
  setLatestTime,
  setSelectedTime,
  setTimeFilter,
  setTimeRange,
  timeExtent,
  timeFilter,
  timeRange
}: {
  onSelectedTimeChange?: (timestamp: number) => void;
  onTimeWindowChange?: (range: MapTimeExtent) => void;
  selectedTime: number | null;
  setDirty: (dirty: boolean) => void;
  setLatestTime: Dispatch<SetStateAction<boolean>>;
  setSelectedTime: Dispatch<SetStateAction<number | null>>;
  setTimeFilter: Dispatch<SetStateAction<MapTimeExtent | null>>;
  setTimeRange: Dispatch<SetStateAction<MapTimeExtent | null>>;
  timeExtent: MapTimeExtent | null;
  timeFilter: MapTimeExtent | null;
  timeRange: MapTimeExtent | null;
}) {
  function changeSelectedTime(timestamp: number) {
    if (!timeExtent) return;
    const next = clampMapSelectedTime(timestamp, timeRange ?? timeExtent);
    setSelectedTime(next);
    setLatestTime(false);
    setDirty(true);
    onSelectedTimeChange?.(next);
  }

  function viewLatestTime() {
    if (!timeExtent) return;
    setSelectedTime(timeExtent.end);
    setLatestTime(true);
    setDirty(true);
    onSelectedTimeChange?.(timeExtent.end);
  }

  function changeTimeRange(range: MapTimeExtent) {
    if (!timeExtent) return;
    const next = mapTimeSelectionForRange(range, timeExtent, selectedTime);
    setTimeRange(next.range);
    setSelectedTime(next.selectedTime);
    setLatestTime(false);
    setDirty(true);
    onTimeWindowChange?.(next.range);
  }

  function changeTimeFilter(filter: MapTimeExtent | null) {
    if (!timeExtent || !filter) setTimeFilter(null);
    else setTimeFilter(clampMapTimeExtent(filter, timeExtent));
    setDirty(true);
  }

  return { changeSelectedTime, changeTimeFilter, changeTimeRange, viewLatestTime };
}
