import { useCallback, useEffect, useMemo, useState } from "react";
import {
  mapFunctionOutputRenderDomain,
  mapFunctionStyleCandidateForSource,
  mapFunctionStyleCandidates,
  mapFunctionValueSourceKey,
  workshopMapFunctionStyleCandidate,
  type MapFunctionStyleCandidate
} from "../../model/functions/mapFunctionStyle";
import type {
  PlatformObjectRecord
} from "#shared/objects";
import type { LogicFunctionDefinition } from "#shared/logic";
import type {
  MapFunctionValueMap,
  MapFunctionValueSource,
  MapFunctionValuesBySource,
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";
import { mapSelectionLayer } from "../../model/selection/mapSelectionDetails";
import {
  loadMapLogicRegistry,
  runMapFunctionStyle
} from "../services/mapFunctionService";

export type MapFunctionStyleRuntime = {
  candidates: MapFunctionStyleCandidate[];
  definitions: LogicFunctionDefinition[];
  valuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>>;
  errorsByLayerId: Readonly<Record<string, Readonly<Record<string, string>>>>;
  pendingRequestCount: number;
  resolveNumericDomain: MapFunctionNumericDomainResolver;
};

export type MapFunctionNumericDomainResolver = (
  candidate: MapFunctionStyleCandidate,
  records: readonly PlatformObjectRecord[],
  signal?: AbortSignal
) => Promise<readonly [number, number] | null>;

type MapFunctionRuntimeRequest = {
  layerId: string;
  records: readonly PlatformObjectRecord[];
  source: MapFunctionValueSource;
  candidate: MapFunctionStyleCandidate | null;
  additionalInput: Readonly<Record<string, unknown>>;
};

type MapFunctionRuntimeResult = {
  valuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>>;
  errorsByLayerId: Readonly<Record<string, Readonly<Record<string, string>>>>;
  pendingRequestCount: number;
};

export function useMapFunctionStyleRuntime(
  layers: readonly MapLayerState[],
  projectId?: string,
  selections: readonly MapSelection[] = [],
  options?: {
    allowAdditionalInputs?: boolean;
    additionalInputValuesBySource?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  }
): MapFunctionStyleRuntime {
  const allowAdditionalInputs = options?.allowAdditionalInputs === true;
  const additionalInputValuesBySource = options?.additionalInputValuesBySource ?? {};
  const [candidates, setCandidates] = useState<MapFunctionStyleCandidate[]>([]);
  const [definitions, setDefinitions] = useState<LogicFunctionDefinition[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    setCandidates([]);
    setDefinitions([]);
    if (!projectId) return () => controller.abort();
    loadMapLogicRegistry({ projectId }, controller.signal)
      .then((registry) => {
        if (!controller.signal.aborted) {
          setDefinitions(registry.functions);
          setCandidates(allowAdditionalInputs
            ? registry.functions.flatMap((definition) => {
                const candidate = workshopMapFunctionStyleCandidate(definition, projectId);
                return candidate ? [candidate] : [];
              })
            : mapFunctionStyleCandidates(registry.functions, projectId));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCandidates([]);
      });
    return () => controller.abort();
  }, [allowAdditionalInputs, projectId]);

  const layerStyleRequests = useMemo(
    () => mapFunctionRuntimeRequests(
      layers,
      candidates,
      projectId,
      (layer) => mapFunctionLayerStyleSourcesForLayer(layer),
      (layer) => layer.records,
      additionalInputValuesBySource
    ),
    [additionalInputValuesBySource, candidates, layers, projectId]
  );
  const selectedFieldRequests = useMemo(
    () => mapFunctionRuntimeRequests(
      layers,
      candidates,
      projectId,
      (layer) => mapFunctionSelectedFieldSourcesForLayer(layer),
      (layer, source) => mapFunctionRecordsForSource(layer, source, layers, selections),
      additionalInputValuesBySource
    ),
    [additionalInputValuesBySource, candidates, layers, projectId, selections]
  );
  const layerStyleRuntime = useMapFunctionRequestRuntime(layerStyleRequests, projectId);
  const selectedFieldRuntime = useMapFunctionRequestRuntime(selectedFieldRequests, projectId);
  const valuesByLayerId = useMemo(
    () => mergeMapFunctionRuntimeValues(
      layerStyleRuntime.valuesByLayerId,
      selectedFieldRuntime.valuesByLayerId
    ),
    [layerStyleRuntime.valuesByLayerId, selectedFieldRuntime.valuesByLayerId]
  );
  const errorsByLayerId = useMemo(
    () => mergeMapFunctionRuntimeErrors(
      layerStyleRuntime.errorsByLayerId,
      selectedFieldRuntime.errorsByLayerId
    ),
    [layerStyleRuntime.errorsByLayerId, selectedFieldRuntime.errorsByLayerId]
  );

  const resolveNumericDomain = useCallback<MapFunctionNumericDomainResolver>(
    async (candidate, records, signal) => {
      if (!projectId) return null;
      const values = await runMapFunctionStyle(
        candidate,
        records,
        { projectId },
        signal
      );
      return mapFunctionOutputRenderDomain(values);
    },
    [projectId]
  );

  return {
    candidates,
    definitions,
    valuesByLayerId,
    errorsByLayerId,
    pendingRequestCount:
      layerStyleRuntime.pendingRequestCount
      + selectedFieldRuntime.pendingRequestCount,
    resolveNumericDomain
  };
}

function useMapFunctionRequestRuntime(
  requests: readonly MapFunctionRuntimeRequest[],
  projectId?: string
): MapFunctionRuntimeResult {
  const [valuesByLayerId, setValuesByLayerId] = useState<
    Record<string, MapFunctionValuesBySource>
  >({});
  const [errorsByLayerId, setErrorsByLayerId] = useState<
    Record<string, Readonly<Record<string, string>>>
  >({});
  const [pendingRequestCount, setPendingRequestCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (!requests.length || !projectId) {
      // Empty request arrays are common for a newly-added, unbound Map.  The
      // caller may still materialize a new empty array while its surrounding
      // preview settles; avoid turning that harmless identity churn into a
      // state-update loop.
      setValuesByLayerId((current) => (
        Object.keys(current).length ? {} : current
      ));
      setErrorsByLayerId((current) => (
        Object.keys(current).length ? {} : current
      ));
      setPendingRequestCount((current) => current === 0 ? current : 0);
      return () => controller.abort();
    }
    setPendingRequestCount(requests.length);
    Promise.all(requests.map(async ({ additionalInput, candidate, layerId, records, source }) => {
      if (!candidate) {
        return {
          layerId,
          source,
          error: "Configured Map Function is unavailable or its contract changed"
        } as const;
      }
      try {
        const values = await runMapFunctionStyle(
          candidate,
          records,
          { projectId },
          controller.signal,
          additionalInput
        );
        return { layerId, source, values } as const;
      } catch (error) {
        return {
          layerId,
          source,
          error: error instanceof Error ? error.message : "Map Function execution failed"
        } as const;
      }
    })).then((results) => {
      if (controller.signal.aborted) return;
      const nextValues: Record<string, Record<string, MapFunctionValueMap>> = {};
      const nextErrors: Record<string, Record<string, string>> = {};
      for (const result of results) {
        const sourceKey = mapFunctionValueSourceKey(result.source);
        if ("values" in result && result.values) {
          nextValues[result.layerId] = {
            ...(nextValues[result.layerId] ?? {}),
            [sourceKey]: result.values
          };
        } else if ("error" in result && result.error) {
          nextErrors[result.layerId] = {
            ...(nextErrors[result.layerId] ?? {}),
            [sourceKey]: result.error
          };
        }
      }
      setValuesByLayerId(nextValues);
      setErrorsByLayerId(nextErrors);
      setPendingRequestCount(0);
    });
    return () => controller.abort();
  }, [projectId, requests]);

  return { valuesByLayerId, errorsByLayerId, pendingRequestCount };
}

function mapFunctionRuntimeRequests(
  layers: readonly MapLayerState[],
  candidates: readonly MapFunctionStyleCandidate[],
  projectId: string | undefined,
  sourcesForLayer: (layer: MapLayerState) => readonly MapFunctionValueSource[],
  recordsForSource: (
    layer: MapLayerState,
    source: MapFunctionValueSource
  ) => readonly PlatformObjectRecord[],
  additionalInputValuesBySource: Readonly<Record<string, Readonly<Record<string, unknown>>>>
): MapFunctionRuntimeRequest[] {
  if (!projectId) return [];
  return layers.flatMap((layer) => {
    const sources = sourcesForLayer(layer);
    if (
      sources.length
      && layer.membershipMode === "all"
      && layer.objectRecordsStatus !== "ready"
      && !layer.records.length
    ) return [];
    return sources.flatMap((source) => {
      const records = recordsForSource(layer, source);
      if (!records.length) return [];
      return [{
        layerId: layer.id,
        records,
        source,
        candidate: mapFunctionStyleCandidateForSource(
          candidates,
          source,
          layer.objectType.id
        ),
        additionalInput: additionalInputValuesBySource[mapFunctionValueSourceKey(source)] ?? {}
      }];
    });
  });
}

function mergeMapFunctionRuntimeValues(
  ...groups: Readonly<Record<string, MapFunctionValuesBySource>>[]
): Record<string, MapFunctionValuesBySource> {
  const merged: Record<string, MapFunctionValuesBySource> = {};
  for (const group of groups) {
    for (const [layerId, values] of Object.entries(group)) {
      merged[layerId] = { ...(merged[layerId] ?? {}), ...values };
    }
  }
  return merged;
}

function mergeMapFunctionRuntimeErrors(
  ...groups: Readonly<Record<string, Readonly<Record<string, string>>>>[]
): Record<string, Readonly<Record<string, string>>> {
  const merged: Record<string, Readonly<Record<string, string>>> = {};
  for (const group of groups) {
    for (const [layerId, errors] of Object.entries(group)) {
      merged[layerId] = { ...(merged[layerId] ?? {}), ...errors };
    }
  }
  return merged;
}

export function mapFunctionStyleSourcesForLayer(
  layer: MapLayerState
): MapFunctionValueSource[] {
  const sources = [
    ...mapFunctionComputedFieldSourcesForLayer(layer),
    ...mapFunctionLayerStyleSourcesForLayer(layer)
  ];
  return distinctMapFunctionSources(sources);
}

export function mapFunctionComputedFieldSourcesForLayer(
  layer: MapLayerState
): MapFunctionValueSource[] {
  return distinctMapFunctionSources(
    (layer.style.computedFields ?? []).map((field) => field.valueSource)
  );
}

export function mapFunctionLayerStyleSourcesForLayer(
  layer: MapLayerState
): MapFunctionValueSource[] {
  const color = layer.style.color;
  return distinctMapFunctionSources([
    ...(color && color.mode !== "fixed" && color.valueSource.type === "function"
      ? [color.valueSource]
      : []),
    ...layer.style.displays.flatMap((display) => (
      (display.type === "circle" || display.type === "icon")
      && display.radiusStyle?.mode === "value"
      && display.radiusStyle.valueSource.type === "function"
        ? [display.radiusStyle.valueSource]
        : []
    )),
    ...layer.style.displays.flatMap((display) => (
      (display.type === "line-segment" || display.type === "geoshape" || display.type === "h3-hexagon")
      && display.widthStyle?.mode === "value"
      && display.widthStyle.valueSource.type === "function"
        ? [display.widthStyle.valueSource]
        : []
    )),
    ...layer.style.displays.flatMap((display) => (
      display.type === "icon"
      && display.rotation?.mode === "value"
      && display.rotation.valueSource.type === "function"
        ? [display.rotation.valueSource]
        : []
    )),
    ...layer.style.displays.flatMap((display) => (
      (display.type === "circle" || display.type === "icon")
        ? (display.label?.rows ?? []).flatMap((row) => (
            row.type === "function" ? [row.valueSource] : []
          ))
        : []
    ))
  ]);
}

export function mapFunctionSelectedFieldSourcesForLayer(
  layer: MapLayerState
): MapFunctionValueSource[] {
  const layerStyleKeys = new Set(
    mapFunctionLayerStyleSourcesForLayer(layer).map(mapFunctionValueSourceKey)
  );
  return mapFunctionComputedFieldSourcesForLayer(layer).filter(
    (source) => !layerStyleKeys.has(mapFunctionValueSourceKey(source))
  );
}

export function mapFunctionRecordsForSource(
  layer: MapLayerState,
  source: MapFunctionValueSource,
  layers: readonly MapLayerState[],
  selections: readonly MapSelection[]
): PlatformObjectRecord[] {
  const sourceKey = mapFunctionValueSourceKey(source);
  const usedByLayerStyle = mapFunctionLayerStyleSourcesForLayer(layer).some(
    (candidate) => mapFunctionValueSourceKey(candidate) === sourceKey
  );
  if (usedByLayerStyle) return layer.records;

  const selectedRecords = selections.flatMap((selection) => {
    if (!selection.record || mapSelectionLayer(selection, layers)?.id !== layer.id) return [];
    return [selection.record];
  });
  return [...new Map(
    selectedRecords.map((record) => [record.objectId, record])
  ).values()];
}

function distinctMapFunctionSources(
  sources: readonly MapFunctionValueSource[]
): MapFunctionValueSource[] {
  return [...new Map(
    sources.map((source) => [mapFunctionValueSourceKey(source), source])
  ).values()];
}
