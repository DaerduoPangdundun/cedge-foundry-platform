import type { PlatformObjectFilterExpression } from "#shared/objects";
import { useEffect, useMemo, useState } from "react";
import { mapLayerObjectSetFilterExpression } from "../../model/layers/mapLayers";
import type { MapLayerState } from "../../model/shared/mapTypes";
import type {
  MapTimeBinding,
  MapTimeExtent,
  MapTimelineEntry
} from "../../model/time/mapTime";
import { mapTimeExtent } from "../../model/time/mapTime";
import {
  loadMapTemporalPropertyDomain
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

type MapTemporalValueType = "date" | "timestamp";

export type MapTimeDomainSource = {
  layerId: string;
  objectTypeId: string;
  propertyId: string;
  valueType: MapTemporalValueType;
  filterExpression?: PlatformObjectFilterExpression;
};

export type MapTimeDomainState = {
  extent: MapTimeExtent | null;
  error: string | null;
  loading: boolean;
};

export function useMapTimeExtentRuntime(
  bindings: MapTimeBinding[],
  entries: MapTimelineEntry[],
  layers: MapLayerState[],
  scope: MapProjectScope
): MapTimeDomainState {
  const sources = useMemo(() => mapTimeDomainSources(bindings, layers), [bindings, layers]);
  const trackExtent = useMemo(() => {
    const trackBindingIds = new Set(bindings.filter(
      (binding) => binding.shape === "track"
    ).map((binding) => binding.id));
    return mapTimeExtent(entries.filter((entry) => trackBindingIds.has(entry.bindingId)));
  }, [bindings, entries]);
  const dependencyKey = JSON.stringify({
    projectId: scope.projectId,
    sources,
    trackExtent
  });
  const [state, setState] = useState<MapTimeDomainState>({
    extent: trackExtent,
    error: null,
    loading: false
  });

  useEffect(() => {
    if (!sources.length) {
      setState({ extent: trackExtent, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState({ extent: null, error: null, loading: true });
    void settleMapRuntimeQueries(sources, async (source) => ({
      source,
      domain: await loadMapTemporalPropertyDomain(
        source.objectTypeId,
        source.propertyId,
        source.valueType,
        scope,
        source.filterExpression,
        controller.signal
      )
    })).then((settled) => {
      if (!active) return;
      const resolved = settled.flatMap((result) => (
        result.status === "fulfilled" ? [result.value] : []
      ));
      const domains = new Map(resolved.flatMap(({ domain, source }) => (
        domain ? [[mapTimeDomainKey(source), domain] as const] : []
      )));
      setState({
        extent: mapTimeExtentFromSystemDomains(bindings, domains, trackExtent),
        error: joinRejectedErrors(settled),
        loading: false
      });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dependencyKey]);

  return state;
}

function joinRejectedErrors(
  results: readonly PromiseSettledResult<unknown>[]
): string | null {
  const messages = results.flatMap((result) => (
    result.status === "rejected"
      ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
      : []
  ));
  return [...new Set(messages)].join("; ") || null;
}

export function mapTimeDomainSources(
  bindings: MapTimeBinding[],
  layers: MapLayerState[]
): MapTimeDomainSource[] {
  const layersById = new Map(layers.map((layer) => [layer.id, layer]));
  const sources = bindings.flatMap<MapTimeDomainSource>((binding) => {
    if (binding.shape === "track") return [];
    const layer = layersById.get(binding.layerId);
    if (!layer) return [];
    const filterExpression = mapLayerObjectSetFilterExpression(layer);
    if (binding.shape === "diamond") {
      return [{
        layerId: binding.layerId,
        objectTypeId: binding.objectTypeId,
        propertyId: binding.timeProperty.id,
        valueType: temporalValueType(binding.timeProperty.type),
        ...(filterExpression ? { filterExpression } : {})
      }];
    }
    return [
      {
        layerId: binding.layerId,
        objectTypeId: binding.objectTypeId,
        propertyId: binding.startProperty.id,
        valueType: temporalValueType(binding.startProperty.type),
        ...(filterExpression ? { filterExpression } : {})
      },
      {
        layerId: binding.layerId,
        objectTypeId: binding.objectTypeId,
        propertyId: binding.endProperty.id,
        valueType: temporalValueType(binding.endProperty.type),
        ...(filterExpression ? { filterExpression } : {})
      }
    ];
  });
  return [...new Map(sources.map((source) => [mapTimeDomainKey(source), source])).values()];
}

export function mapTimeExtentFromSystemDomains(
  bindings: MapTimeBinding[],
  domains: ReadonlyMap<string, readonly [string, string]>,
  trackExtent: MapTimeExtent | null
): MapTimeExtent | null {
  const extents = bindings.flatMap<MapTimeExtent>((binding) => {
    if (binding.shape === "track") return [];
    const startSource = binding.shape === "diamond"
      ? {
          layerId: binding.layerId,
          objectTypeId: binding.objectTypeId,
          propertyId: binding.timeProperty.id,
          valueType: temporalValueType(binding.timeProperty.type)
        }
      : {
          layerId: binding.layerId,
          objectTypeId: binding.objectTypeId,
          propertyId: binding.startProperty.id,
          valueType: temporalValueType(binding.startProperty.type)
        };
    const endSource = binding.shape === "diamond"
      ? startSource
      : {
          layerId: binding.layerId,
          objectTypeId: binding.objectTypeId,
          propertyId: binding.endProperty.id,
          valueType: temporalValueType(binding.endProperty.type)
        };
    const start = domains.get(mapTimeDomainKey(startSource))?.[0];
    const end = domains.get(mapTimeDomainKey(endSource))?.[1];
    if (!start || !end) return [];
    const startTimestamp = Date.parse(start);
    const endTimestamp = Date.parse(end);
    return Number.isFinite(startTimestamp)
      && Number.isFinite(endTimestamp)
      && startTimestamp <= endTimestamp
      ? [{ start: startTimestamp, end: endTimestamp }]
      : [];
  });
  if (trackExtent) extents.push(trackExtent);
  if (!extents.length) return null;
  return {
    start: Math.min(...extents.map((extent) => extent.start)),
    end: Math.max(...extents.map((extent) => extent.end))
  };
}

export function mapTimeDomainKey(source: MapTimeDomainSource): string {
  return `${source.layerId}\u0000${source.objectTypeId}\u0000${source.propertyId}\u0000${source.valueType}`;
}

function temporalValueType(propertyType: string): MapTemporalValueType {
  return propertyType.trim().toLowerCase() === "date" ? "date" : "timestamp";
}
