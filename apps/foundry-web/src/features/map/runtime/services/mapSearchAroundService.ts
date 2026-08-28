import type { OntologyCatalogResponse } from "../../../../shared/types";
import { mapFindResults, type MapFindResult } from "../../model/data/mapData";
import {
  mapLinkMergeDrawings,
  mapLinkMergeEventMarkers,
  type MapLinkMergeEventMarker
} from "../../model/data/mapLinkMergeDisplay";
import type { MapSearchAroundRelationship } from "../../model/data/mapLinkMerge";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapDrawing } from "../../model/tools/mapTools";
import { loadMapLinkMergedObjects } from "./mapLinkMergeService";
import { loadMapLinkedObjects } from "./mapService";
import type { MapProjectScope } from "./mapObjectRecordService";

export type MapSearchAroundLoadResult =
  | { kind: "direct"; results: MapFindResult[]; recordCount: number }
  | {
      kind: "merged";
      results: MapFindResult[];
      recordCount: number;
      drawings: MapDrawing[];
      eventMarkers: MapLinkMergeEventMarker[];
      truncated: boolean;
    };

export async function loadMapSearchAroundRelationship({
  relationship,
  selection,
  limit,
  catalog,
  scope,
  signal
}: {
  relationship: MapSearchAroundRelationship;
  selection: MapSelection;
  limit: number;
  catalog: OntologyCatalogResponse;
  scope: MapProjectScope;
  signal?: AbortSignal;
}): Promise<MapSearchAroundLoadResult> {
  if (relationship.kind === "direct") {
    const response = await loadMapLinkedObjects({
      objectTypeId: selection.objectTypeId,
      objectId: selection.objectId,
      linkTypeId: relationship.link.id,
      direction: relationship.direction,
      ...(relationship.draftPreview ? { includeDrafts: true } : {}),
      limit
    }, scope, signal);
    return {
      kind: "direct",
      results: mapFindResults(response.records, catalog),
      recordCount: response.records.length
    };
  }
  const response = await loadMapLinkMergedObjects({
    sourceObjectTypeId: selection.objectTypeId,
    sourceObjectId: selection.objectId,
    relationship,
    limit,
    loadLinkedObjects: (request) => loadMapLinkedObjects(request, scope, signal)
  });
  const results = mapFindResults(response.records, catalog);
  return {
    kind: "merged",
    results,
    recordCount: response.records.length,
    drawings: mapLinkMergeDrawings(relationship, selection.point, response, results),
    eventMarkers: mapLinkMergeEventMarkers(relationship, selection.point, response, results),
    truncated: response.truncated
  };
}
