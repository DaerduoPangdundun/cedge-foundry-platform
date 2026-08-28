import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlatformObjectFilterExpression } from "#shared/objects";
import {
  isMapGeoshapeDisplay,
  isMapH3HexagonDisplay,
  isMapHeatmapDisplay,
  isMapLineSegmentDisplay,
  isMapPointDisplay,
  isMapTimelineEventDisplay
} from "../../model/displays/mapDisplays";
import { mapLayerObjectSetFilterExpression } from "../../model/layers/mapLayers";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  loadMapNumericPropertyDomain
} from "../services/mapService";
import type { MapProjectScope } from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export type MapPropertyDomains = Readonly<Record<string, readonly [number, number]>>;
export type MapPropertyDomainSource = {
  layerId: string;
  objectTypeId: string;
  propertyId: string;
  filterExpression?: PlatformObjectFilterExpression;
};

export type MapPropertyDomainState = {
  domains: MapPropertyDomains;
  error: string | null;
  loading: boolean;
  resolveDomain: MapPropertyDomainResolver;
};

type MapPropertyDomainSnapshot = Omit<MapPropertyDomainState, "resolveDomain">;

export type MapPropertyDomainResolver = (
  layerId: string,
  propertyId: string
) => Promise<readonly [number, number] | null>;

export function mapPropertyDomainKey(layerId: string, propertyId: string): string {
  return `${layerId}\u0000${propertyId}`;
}

export function mapNumericPropertyDomainSources(
  layers: readonly MapLayerState[]
): MapPropertyDomainSource[] {
  return layers.flatMap((layer) => {
    if (layer.status !== "ready") return [];
    const filterExpression = mapLayerObjectSetFilterExpression(layer);
    const style = resolvedMapLayerStyle(layer.style);
    const requestedPropertyIds = new Set<string>();
    if (
      style.color.mode === "continuous"
      && style.color.valueSource.type === "property"
    ) requestedPropertyIds.add(style.color.valueSource.propertyId);
    for (const display of style.displays) {
      if (!display.visible) continue;
      if (isMapHeatmapDisplay(display) && display.weightPropertyId) {
        requestedPropertyIds.add(display.weightPropertyId);
      }
      if (
        isMapPointDisplay(display)
        && display.radiusStyle?.mode === "value"
        && display.radiusStyle.mapping === "scaled"
        && display.radiusStyle.valueSource.type === "property"
      ) requestedPropertyIds.add(display.radiusStyle.valueSource.propertyId);
      if (
        (isMapLineSegmentDisplay(display)
          || isMapGeoshapeDisplay(display)
          || isMapH3HexagonDisplay(display))
        && display.widthStyle?.mode === "value"
        && display.widthStyle.mapping === "scaled"
        && display.widthStyle.valueSource.type === "property"
      ) requestedPropertyIds.add(display.widthStyle.valueSource.propertyId);
      if (
        isMapTimelineEventDisplay(display)
        && display.color?.mode === "continuous"
      ) requestedPropertyIds.add(display.color.propertyId);
    }
    return layer.objectType.properties.flatMap((property) => (
      requestedPropertyIds.has(property.id)
      && (
        property.type === "integer"
      || property.type === "long"
      || property.type === "double"
      || property.type === "float"
      )
        ? [{
            layerId: layer.id,
            objectTypeId: layer.objectType.id,
            propertyId: property.id,
            ...(filterExpression ? { filterExpression } : {})
          }]
        : []
    ));
  });
}

export function useMapPropertyDomains(
  layers: MapLayerState[],
  scope: MapProjectScope
): MapPropertyDomainState {
  const sources = useMemo(() => mapNumericPropertyDomainSources(layers), [layers]);
  const sourcesKey = JSON.stringify({ projectId: scope.projectId, sources });
  const [state, setState] = useState<MapPropertyDomainSnapshot>({
    domains: {},
    error: null,
    loading: false
  });
  const requestsRef = useRef(new Map<string, Promise<readonly [number, number] | null>>());
  const resolveDomain = useCallback<MapPropertyDomainResolver>(async (layerId, propertyId) => {
    const existing = state.domains[mapPropertyDomainKey(layerId, propertyId)];
    if (existing) return existing;
    const layer = layers.find((candidate) => candidate.id === layerId);
    const property = layer?.objectType.properties.find(
      (candidate) => candidate.id === propertyId
    );
    if (
      !layer
      || !property
      || !["integer", "long", "double", "float"].includes(property.type)
    ) return null;
    const source: MapPropertyDomainSource = {
      layerId,
      objectTypeId: layer.objectType.id,
      propertyId,
      ...(mapLayerObjectSetFilterExpression(layer)
        ? { filterExpression: mapLayerObjectSetFilterExpression(layer) }
        : {})
    };
    const requestKey = propertyDomainRequestKey(source);
    let request = requestsRef.current.get(requestKey);
    if (!request) {
      request = loadMapNumericPropertyDomain(
        source.objectTypeId,
        source.propertyId,
        scope,
        source.filterExpression
      );
      requestsRef.current.set(requestKey, request);
    }
    try {
      const domain = await request;
      if (domain) {
        setState((current) => ({
          ...current,
          domains: {
            ...current.domains,
            [mapPropertyDomainKey(layerId, propertyId)]: domain
          }
        }));
      }
      return domain;
    } finally {
      requestsRef.current.delete(requestKey);
    }
  }, [layers, scope, state.domains]);

  useEffect(() => {
    if (!sources.length) {
      setState((current) => ({
        ...current,
        domains: {},
        error: null,
        loading: false
      }));
      return;
    }
    const controller = new AbortController();
    let active = true;
    setState((current) => ({ ...current, error: null, loading: true }));
    const requestSources = [...new Map(sources.map((source) => [
      propertyDomainRequestKey(source),
      source
    ])).values()];
    void settleMapRuntimeQueries(requestSources, async (source) => ({
      requestKey: propertyDomainRequestKey(source),
      domain: await loadMapNumericPropertyDomain(
          source.objectTypeId,
          source.propertyId,
          scope,
          source.filterExpression,
          controller.signal
      )
    })).then((settled) => {
      if (!active) return;
      const resolved = settled.flatMap((result) => (
        result.status === "fulfilled" ? [result.value] : []
      ));
      const domainsByRequestKey = new Map(resolved.map(({ domain, requestKey }) => (
        [requestKey, domain] as const
      )));
      setState({
        domains: Object.fromEntries(sources.flatMap((source) => {
          const domain = domainsByRequestKey.get(propertyDomainRequestKey(source));
          return domain
            ? [[mapPropertyDomainKey(source.layerId, source.propertyId), domain]]
            : [];
        })),
        error: joinRejectedErrors(settled),
        loading: false
      });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [sourcesKey]);

  return { ...state, resolveDomain };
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

function propertyDomainRequestKey(source: MapPropertyDomainSource): string {
  return [
    source.objectTypeId,
    source.propertyId,
    JSON.stringify(source.filterExpression ?? null)
  ].join("\u0000");
}
