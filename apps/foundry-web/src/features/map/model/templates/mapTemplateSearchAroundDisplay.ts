import type { SavedMapSearchAroundState } from "../resource/mapResource";
import type { MapObjectPoint } from "../data/mapData";
import type { MapLayerState } from "../shared/mapTypes";
import type { MapDrawing } from "../tools/mapTools";
import type {
  MapSearchAroundFunctionResults,
  MapSearchAroundObjectIdentity
} from "./mapSearchAroundFunction";

export function mapTemplateSearchAroundEdgeDrawings(
  searchAround: SavedMapSearchAroundState | undefined,
  layers: readonly MapLayerState[]
): MapDrawing[] {
  if (!searchAround?.edges.length) return [];
  const points = new Map(layers.flatMap((layer) => layer.points.map((point) => [
    objectKey(point.objectTypeId, point.objectId),
    point
  ] as const)));
  return searchAround.edges.flatMap((edge) => {
    const source = points.get(objectKey(edge.source.objectTypeId, edge.source.objectId));
    const target = points.get(objectKey(edge.target.objectTypeId, edge.target.objectId));
    return source && target ? [{
      id: `template-search-around-${edge.id}`,
      shape: "line" as const,
      coordinates: [
        [source.longitude, source.latitude],
        [target.longitude, target.latitude]
      ],
      searchAroundEdge: {
        source: edge.source,
        target: edge.target,
        intermediaries: edge.intermediaries
      }
    }] : [];
  });
}

export function mapTemplateSearchAroundMeasureIds(
  searchAround: SavedMapSearchAroundState | undefined
): string[] {
  return [...new Set(
    (searchAround?.measures ?? []).map((measure) => measure.measureId.trim()).filter(Boolean)
  )];
}

export function mapSearchAroundFunctionEdgeDrawings(
  functionId: string,
  searchAround: MapSearchAroundFunctionResults,
  identities: readonly MapSearchAroundObjectIdentity[],
  points: readonly MapObjectPoint[]
): MapDrawing[] {
  const identityByRid = new Map(identities.map((identity) => [identity.rid, identity]));
  const pointByObject = new Map(points.map((point) => [
    objectKey(point.objectTypeId, point.objectId),
    point
  ]));
  return searchAround.edges.flatMap((edge, index) => {
    const sourceIdentity = identityByRid.get(edge.sourceObjectRid);
    const targetIdentity = identityByRid.get(edge.targetObjectRid);
    if (!sourceIdentity || !targetIdentity) return [];
    const source = pointByObject.get(objectKey(
      sourceIdentity.objectTypeId,
      sourceIdentity.objectId
    ));
    const target = pointByObject.get(objectKey(
      targetIdentity.objectTypeId,
      targetIdentity.objectId
    ));
    if (!source || !target) return [];
    return [{
      id: `function-search-around-${safeId(functionId)}-${index}`,
      shape: "line" as const,
      coordinates: [
        [source.longitude, source.latitude],
        [target.longitude, target.latitude]
      ],
      searchAroundEdge: {
        source: objectIdentity(sourceIdentity),
        target: objectIdentity(targetIdentity),
        intermediaries: edge.intermediaryObjectRids.flatMap((rid) => {
          const identity = identityByRid.get(rid);
          return identity ? [objectIdentity(identity)] : [];
        })
      }
    }];
  });
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}

function objectIdentity(identity: MapSearchAroundObjectIdentity) {
  return {
    objectTypeId: identity.objectTypeId,
    objectId: identity.objectId
  };
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]+/g, "-");
}
