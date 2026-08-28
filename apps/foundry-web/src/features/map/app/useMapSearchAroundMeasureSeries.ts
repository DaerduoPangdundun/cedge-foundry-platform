import type { PlatformObjectRecord } from "#shared/objects";
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n/core";
import type { ObjectType } from "../../../shared/types";
import type { SavedMapSearchAroundState } from "../model/resource/mapResource";
import type { MapLayerState } from "../model/shared/mapTypes";
import type {
  MapSearchAroundFunctionResults,
  MapSearchAroundObjectIdentity
} from "../model/templates/mapSearchAroundFunction";
import {
  mapSearchAroundMeasureSeries,
  type MapSearchAroundMeasureBinding
} from "../model/templates/mapSearchAroundMeasures";
import {
  combineMapTimeExtents,
  mapTimeSeriesExtent,
  type MapResolvedTimeSeries
} from "../model/time/mapTimeSeries";

type PinnedTimeSeriesRuntime = {
  extent: ReturnType<typeof mapTimeSeriesExtent>;
  series: MapResolvedTimeSeries[];
  remove: (id: string) => void;
  toggleVisibility: (id: string) => void;
};

export function useMapSearchAroundMeasureSeries({
  active,
  i18n,
  objectTypes,
  pinned,
  setDirty
}: {
  active: boolean;
  i18n: I18nApi;
  objectTypes: readonly ObjectType[];
  pinned: PinnedTimeSeriesRuntime;
  setDirty: Dispatch<SetStateAction<boolean>>;
}) {
  const [returned, setReturned] = useState<MapResolvedTimeSeries[]>([]);
  useEffect(() => {
    if (!active) setReturned([]);
  }, [active]);

  const materialize = useCallback((
    measures: readonly MapSearchAroundMeasureBinding[],
    records: readonly PlatformObjectRecord[]
  ) => mapSearchAroundMeasureSeries(measures, records, objectTypes, i18n), [i18n, objectTypes]);

  const apply = useCallback((
    response: MapSearchAroundFunctionResults,
    identities: readonly MapSearchAroundObjectIdentity[],
    records: readonly PlatformObjectRecord[]
  ) => {
    const identitiesByRid = new Map(identities.map((identity) => [identity.rid, identity]));
    const series = materialize(response.measures.map((measure) => ({
      measureId: measure.measureId,
      objects: measure.objectRids.flatMap((rid) => {
        const identity = identitiesByRid.get(rid);
        return identity ? [{ objectTypeId: identity.objectTypeId, objectId: identity.objectId }] : [];
      })
    })), records);
    setReturned(series);
    return series;
  }, [materialize]);

  const restore = useCallback((
    measures: SavedMapSearchAroundState["measures"] | undefined,
    layers: readonly MapLayerState[]
  ) => setReturned(materialize(measures ?? [], layers.flatMap((layer) => layer.records))), [materialize]);

  const remove = useCallback((id: string) => {
    if (!returned.some((series) => series.id === id)) return pinned.remove(id);
    setReturned((current) => current.filter((series) => series.id !== id));
    setDirty(true);
  }, [pinned, returned, setDirty]);

  const toggleVisibility = useCallback((id: string) => {
    if (!returned.some((series) => series.id === id)) return pinned.toggleVisibility(id);
    setReturned((current) => current.map((series) => series.id === id
      ? { ...series, visible: !series.visible }
      : series));
    setDirty(true);
  }, [pinned, returned, setDirty]);

  return {
    apply,
    clear: useCallback(() => setReturned([]), []),
    extent: combineMapTimeExtents(pinned.extent, mapTimeSeriesExtent(returned)),
    remove,
    restore,
    series: useMemo(() => [...pinned.series, ...returned], [pinned.series, returned]),
    toggleVisibility
  };
}
