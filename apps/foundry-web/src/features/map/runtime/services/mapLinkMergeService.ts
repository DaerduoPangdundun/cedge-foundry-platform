import type {
  PlatformObjectLinkTraversalResponse,
  PlatformObjectRecord
} from "#shared/objects";
import type { MapMergedSearchAroundRelationship } from "../../model/data/mapLinkMerge";

export type MapLinkMergeEdge = {
  source: { objectTypeId: string; objectId: string };
  target: { objectTypeId: string; objectId: string };
  intermediary: { objectTypeId: string; objectId: string };
};

export type MapLinkMergeResult = {
  records: PlatformObjectRecord[];
  intermediaryRecords: PlatformObjectRecord[];
  edges: MapLinkMergeEdge[];
  truncated: boolean;
};

type LoadLinkedObjects = (request: {
  objectTypeId: string;
  objectId: string;
  linkTypeId: string;
  direction: "incoming" | "outgoing";
  includeDrafts?: boolean;
  limit: number;
}) => Promise<PlatformObjectLinkTraversalResponse>;

export async function loadMapLinkMergedObjects({
  sourceObjectTypeId,
  sourceObjectId,
  relationship,
  limit,
  loadLinkedObjects
}: {
  sourceObjectTypeId: string;
  sourceObjectId: string;
  relationship: MapMergedSearchAroundRelationship;
  limit: number;
  loadLinkedObjects: LoadLinkedObjects;
}): Promise<MapLinkMergeResult> {
  if (!Number.isInteger(limit) || limit < 1) throw new Error("Map link merge limit must be positive");
  const first = await loadLinkedObjects({
    objectTypeId: sourceObjectTypeId,
    objectId: sourceObjectId,
    linkTypeId: relationship.incoming.link.id,
    direction: relationship.incoming.direction,
    ...(relationship.incoming.draftPreview ? { includeDrafts: true } : {}),
    limit
  });
  const intermediaries = first.records.filter((record) => (
    record.objectTypeId === relationship.intermediaryObjectType.id
  ));
  const targets = new Map<string, PlatformObjectRecord>();
  const edges: MapLinkMergeEdge[] = [];
  let truncated = first.total > intermediaries.length;

  for (let offset = 0; offset < intermediaries.length && targets.size < limit; offset += 8) {
    const batch = intermediaries.slice(offset, offset + 8);
    const perTraversalLimit = Math.max(1, Math.ceil((limit - targets.size) / batch.length));
    const traversals = await Promise.all(batch.map(async (intermediary) => ({
      intermediary,
      response: await loadLinkedObjects({
        objectTypeId: intermediary.objectTypeId,
        objectId: intermediary.objectId,
        linkTypeId: relationship.outgoing.link.id,
        direction: relationship.outgoing.direction,
        ...(relationship.outgoing.draftPreview ? { includeDrafts: true } : {}),
        limit: perTraversalLimit
      })
    })));
    for (const { intermediary, response } of traversals) {
      if (response.total > response.records.length) truncated = true;
      for (const target of response.records) {
        if (target.objectTypeId !== relationship.targetObjectType.id) continue;
        const key = objectKey(target.objectTypeId, target.objectId);
        if (!targets.has(key) && targets.size >= limit) {
          truncated = true;
          continue;
        }
        targets.set(key, target);
        edges.push({
          source: { objectTypeId: sourceObjectTypeId, objectId: sourceObjectId },
          target: { objectTypeId: target.objectTypeId, objectId: target.objectId },
          intermediary: {
            objectTypeId: intermediary.objectTypeId,
            objectId: intermediary.objectId
          }
        });
      }
    }
  }
  return {
    records: [...targets.values()],
    intermediaryRecords: intermediaries,
    edges,
    truncated
  };
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}
