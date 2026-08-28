import {
  useCallback,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { I18nApi } from "../../../i18n/core";
import type { MapLayerState, MapSelection } from "../model/shared/mapTypes";
import {
  MAP_PINNED_TIME_SERIES_LIMIT,
  mapPinnedTimeSeriesForSelection,
  mapPinnedTimeSeriesId,
  mapTimeSeriesExtent,
  resolveMapPinnedTimeSeries,
  type MapPinnedTimeSeries
} from "../model/time/mapTimeSeries";

export function useMapPinnedTimeSeries({
  i18n,
  layers,
  setDirty,
  setSelectedTime,
  setTimelineOpen
}: {
  i18n: I18nApi;
  layers: readonly MapLayerState[];
  setDirty: Dispatch<SetStateAction<boolean>>;
  setSelectedTime: Dispatch<SetStateAction<number | null>>;
  setTimelineOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const [pins, setPins] = useState<MapPinnedTimeSeries[]>([]);
  const series = useMemo(
    () => resolveMapPinnedTimeSeries(pins, layers, i18n),
    [i18n, layers, pins]
  );
  const ids = useMemo(() => new Set(pins.map(mapPinnedTimeSeriesId)), [pins]);
  const extent = useMemo(() => mapTimeSeriesExtent(series), [series]);
  const persisted = useMemo(() => series.map((item): MapPinnedTimeSeries => ({
    layerId: item.layerId,
    objectTypeId: item.objectTypeId,
    objectId: item.objectId,
    propertyId: item.propertyId,
    color: item.color,
    visible: item.visible
  })), [series]);

  const toggle = useCallback((selection: MapSelection, propertyId: string) => {
    const candidate = mapPinnedTimeSeriesForSelection(selection, propertyId, layers);
    if (!candidate) return;
    const id = mapPinnedTimeSeriesId(candidate);
    const exists = pins.some((pin) => mapPinnedTimeSeriesId(pin) === id);
    if (exists) {
      setPins((current) => current.filter((pin) => mapPinnedTimeSeriesId(pin) !== id));
      setDirty(true);
      return;
    }
    if (pins.length >= MAP_PINNED_TIME_SERIES_LIMIT) return;
    setPins((current) => [...current, candidate]);
    const samples = selection.record?.timeSeries?.properties[propertyId] ?? [];
    const lastTimestamp = samples.reduce<number | null>((latest, sample) => {
      const timestamp = Date.parse(sample.timestamp);
      return Number.isFinite(timestamp) && (latest === null || timestamp > latest)
        ? timestamp
        : latest;
    }, null);
    if (lastTimestamp !== null) setSelectedTime((current) => current ?? lastTimestamp);
    setTimelineOpen(true);
    setDirty(true);
  }, [layers, pins, setDirty, setSelectedTime, setTimelineOpen]);

  const remove = useCallback((id: string) => {
    setPins((current) => current.filter((pin) => mapPinnedTimeSeriesId(pin) !== id));
    setDirty(true);
  }, [setDirty]);

  const toggleVisibility = useCallback((id: string) => {
    setPins((current) => current.map((pin) => mapPinnedTimeSeriesId(pin) === id
      ? { ...pin, visible: !pin.visible }
      : pin));
    setDirty(true);
  }, [setDirty]);

  return {
    extent,
    ids,
    pins,
    persisted,
    remove,
    restore: setPins,
    series,
    toggle,
    toggleVisibility
  };
}
