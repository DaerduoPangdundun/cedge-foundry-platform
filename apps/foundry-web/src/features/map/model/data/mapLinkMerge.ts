import type { OntologyCatalogResponse, ObjectType } from "../../../../shared/types";
import { mapRelatedLinks, spatialMapObjectTypes, type MapRelatedLink } from "./mapData";

export type MapDirectSearchAroundRelationship = MapRelatedLink & { kind: "direct" };

export type MapMergedSearchAroundRelationship = {
  kind: "merged";
  incoming: MapRelatedLink;
  intermediaryObjectType: ObjectType;
  outgoing: MapRelatedLink;
  targetObjectType: ObjectType;
};

export type MapSearchAroundRelationship =
  | MapDirectSearchAroundRelationship
  | MapMergedSearchAroundRelationship;

export function mapSearchAroundRelationships(
  catalog: OntologyCatalogResponse | null,
  sourceObjectTypeId: string
): MapSearchAroundRelationship[] {
  if (!catalog) return [];
  const spatialTypeIds = new Set(spatialMapObjectTypes(catalog).map((objectType) => objectType.id));
  const direct = mapRelatedLinks(catalog, sourceObjectTypeId);
  const merged = direct.flatMap((incoming): MapMergedSearchAroundRelationship[] => {
    const intermediary = incoming.targetObjectType;
    const capability = intermediary.searchAround;
    if (!capability?.linkMergeAlways && !eligibleIncoming(capability, incoming.link.id)) return [];
    return mapRelatedLinks(catalog, intermediary.id).flatMap((outgoing) => {
      if (outgoing.link.id === incoming.link.id) return [];
      if (!capability?.linkMergeAlways && !eligibleOutgoing(capability, outgoing.link.id)) return [];
      if (!spatialTypeIds.has(outgoing.targetObjectType.id)) return [];
      return [{
        kind: "merged",
        incoming,
        intermediaryObjectType: intermediary,
        outgoing,
        targetObjectType: outgoing.targetObjectType
      }];
    });
  });
  const mergedIncomingKeys = new Set([
    ...direct.filter((related) => related.targetObjectType.searchAround?.linkMergeAlways === true)
      .map(directKey),
    ...merged.map((relationship) => directKey(relationship.incoming))
  ]);
  return [
    ...direct.flatMap((related): MapDirectSearchAroundRelationship[] => (
      mergedIncomingKeys.has(directKey(related)) ? [] : [{ kind: "direct", ...related }]
    )),
    ...dedupeMerged(merged)
  ];
}

export function mapSearchAroundRelationshipKey(relationship: MapSearchAroundRelationship): string {
  return relationship.kind === "direct"
    ? `direct:${directKey(relationship)}`
    : `merged:${directKey(relationship.incoming)}:${directKey(relationship.outgoing)}`;
}

function eligibleIncoming(
  capability: ObjectType["searchAround"],
  linkTypeId: string
): boolean {
  return capability?.incomingLinkTypeIdsToMerge?.includes(linkTypeId) === true;
}

function eligibleOutgoing(
  capability: ObjectType["searchAround"],
  linkTypeId: string
): boolean {
  return capability?.outgoingLinkTypeIdsToMerge?.includes(linkTypeId) === true;
}

function directKey(related: MapRelatedLink): string {
  return `${related.link.id}:${related.direction}:${related.targetObjectType.id}`;
}

function dedupeMerged(
  relationships: readonly MapMergedSearchAroundRelationship[]
): MapMergedSearchAroundRelationship[] {
  const seen = new Set<string>();
  return relationships.filter((relationship) => {
    const key = mapSearchAroundRelationshipKey(relationship);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
