import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType, OntologyCatalogResponse } from "../../../shared/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  mapFindResults,
  type MapFindResult
} from "../../map/model/data/mapData";
import {
  mapSearchAroundRelationships,
  type MapSearchAroundRelationship
} from "../../map/model/data/mapLinkMerge";
import type { MapSelection } from "../../map/model/shared/mapTypes";
import {
  mapSearchAroundFunctionCandidatesForSelections,
  type MapSearchAroundFunctionResults,
  type MapSearchAroundObjectIdentity,
  type MapSearchAroundFunctionCandidate,
  type MapSearchAroundScalarValues
} from "../../map/model/templates/mapSearchAroundFunction";
import { mapSearchAroundFunctionEdgeDrawings } from "../../map/model/templates/mapTemplateSearchAroundDisplay";
import type { MapSearchAroundMeasureBinding } from "../../map/model/templates/mapSearchAroundMeasures";
import type { MapDrawing } from "../../map/model/tools/mapTools";
import { useMapSearchAroundFunctions } from "../../map/runtime/hooks/useMapSearchAroundFunctions";
import {
  loadMapOntologyCatalog,
  resolveMapObjectRidRecords,
  runMapSearchAroundCandidate
} from "../../map/runtime/services/mapService";
import { loadMapSearchAroundRelationship } from "../../map/runtime/services/mapSearchAroundService";

export type WorkshopMapSearchAroundRuntime = {
  catalog: OntologyCatalogResponse | null;
  catalogLoading: boolean;
  error: string | null;
  functionCandidates: MapSearchAroundFunctionCandidate[];
  functionsLoading: boolean;
  loading: boolean;
  relationships: MapSearchAroundRelationship[];
  results: MapFindResult[];
  runFunction: (
    candidate: MapSearchAroundFunctionCandidate,
    values: MapSearchAroundScalarValues
  ) => Promise<void>;
  runRelationship: (relationship: MapSearchAroundRelationship) => Promise<void>;
};

export type WorkshopMapSearchAroundCompletion = {
  drawings: MapDrawing[];
  measures: MapSearchAroundMeasureBinding[];
  objectTypes: ObjectType[];
  records: PlatformObjectRecord[];
  results: MapFindResult[];
};

export function useWorkshopMapSearchAround({
  enabled,
  limit = 500,
  onResults,
  projectId,
  searchEnabled = enabled,
  selections
}: {
  enabled: boolean;
  limit?: number;
  onResults: (completion: WorkshopMapSearchAroundCompletion) => void;
  projectId?: string;
  searchEnabled?: boolean;
  selections: readonly MapSelection[];
}): WorkshopMapSearchAroundRuntime {
  const [catalog, setCatalog] = useState<OntologyCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [results, setResults] = useState<MapFindResult[]>([]);
  const operationRef = useRef<AbortController | null>(null);
  const onResultsRef = useRef(onResults);
  onResultsRef.current = onResults;
  const functions = useMapSearchAroundFunctions(searchEnabled ? projectId : undefined);

  useEffect(() => {
    const controller = new AbortController();
    setCatalog(null);
    setCatalogError(null);
    setResults([]);
    if (!enabled || !projectId) {
      setCatalogLoading(false);
      return () => controller.abort();
    }
    setCatalogLoading(true);
    void loadMapOntologyCatalog({ projectId }, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setCatalog(next);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setCatalogError(reason instanceof Error ? reason.message : String(reason));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setCatalogLoading(false);
      });
    return () => controller.abort();
  }, [enabled, projectId]);

  useEffect(() => () => operationRef.current?.abort(), []);

  const relationships = useMemo(() => (
    searchEnabled && selections.length === 1 && catalog
      ? mapSearchAroundRelationships(catalog, selections[0]!.objectTypeId)
      : []
  ), [catalog, searchEnabled, selections]);
  const functionCandidates = useMemo(() => (
    searchEnabled
      ? mapSearchAroundFunctionCandidatesForSelections(functions.candidates, selections)
      : []
  ), [functions.candidates, searchEnabled, selections]);

  const run = useCallback(async (
    execute: (signal: AbortSignal) => Promise<WorkshopMapSearchAroundCompletion>
  ) => {
    operationRef.current?.abort();
    const controller = new AbortController();
    operationRef.current = controller;
    setLoading(true);
    setRunError(null);
    setResults([]);
    try {
      const completion = await execute(controller.signal);
      if (controller.signal.aborted) return;
      setResults(completion.results);
      if (!completion.results.length && !completion.measures.length) {
        setRunError("Search Around returned no mappable related objects");
        return;
      }
      onResultsRef.current(completion);
      if (!completion.results.length) {
        setRunError("Search Around returned timeline measures but no mappable related objects");
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setRunError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      if (operationRef.current === controller) operationRef.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  const runRelationship = useCallback(async (relationship: MapSearchAroundRelationship) => {
    const selection = selections.length === 1 ? selections[0] : undefined;
    if (!selection || !catalog || !projectId || !relationships.includes(relationship)) return;
    await run(async (signal) => {
      const response = await loadMapSearchAroundRelationship({
        relationship,
        selection,
        limit: Math.max(1, Math.min(5_000, Math.round(limit))),
        catalog,
        scope: { projectId },
        signal
      });
      return {
        drawings: response.kind === "merged" ? response.drawings : [],
        measures: [],
        objectTypes: catalog.canonicalObjectTypes,
        records: response.results.map((result) => result.record),
        results: response.results
      };
    });
  }, [catalog, limit, projectId, relationships, run, selections]);

  const runFunction = useCallback(async (
    candidate: MapSearchAroundFunctionCandidate,
    values: MapSearchAroundScalarValues
  ) => {
    if (!catalog || !projectId || !functionCandidates.includes(candidate) || !selections.length) return;
    await run(async (signal) => {
      const response = await runMapSearchAroundCandidate(
        candidate,
        selections.map((selection) => selection.objectId),
        values,
        { projectId },
        signal
      );
      const resolved = await resolveMapObjectRidRecords(
        response.objectRids,
        catalog.canonicalObjectTypes.map((objectType) => objectType.id),
        { projectId },
        signal
      );
      if (resolved.identities.length !== response.objectRids.length) {
        throw new Error(
          `Search Around returned ${response.objectRids.length - resolved.identities.length} unresolved object RID(s)`
        );
      }
      const results = mapFindResults(resolved.records, catalog);
      return {
        drawings: mapSearchAroundFunctionEdgeDrawings(
          candidate.definition.id,
          response,
          resolved.identities,
          results.map((result) => result.point)
        ),
        measures: mapFunctionMeasureBindings(response, resolved.identities),
        objectTypes: catalog.canonicalObjectTypes,
        records: resolved.records,
        results
      };
    });
  }, [catalog, functionCandidates, projectId, run, selections]);

  return {
    catalog,
    catalogLoading,
    error: runError ?? catalogError ?? functions.error,
    functionCandidates,
    functionsLoading: functions.loading,
    loading,
    relationships,
    results,
    runFunction,
    runRelationship
  };
}

function mapFunctionMeasureBindings(
  response: MapSearchAroundFunctionResults,
  identities: readonly MapSearchAroundObjectIdentity[]
): MapSearchAroundMeasureBinding[] {
  const identitiesByRid = new Map(identities.map((identity) => [identity.rid, identity]));
  return response.measures.map((measure) => ({
    measureId: measure.measureId,
    objects: measure.objectRids.flatMap((rid) => {
      const identity = identitiesByRid.get(rid);
      return identity ? [{
        objectTypeId: identity.objectTypeId,
        objectId: identity.objectId
      }] : [];
    })
  }));
}
