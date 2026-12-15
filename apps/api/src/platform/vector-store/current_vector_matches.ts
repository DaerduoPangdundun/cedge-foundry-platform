import type { PlatformVectorStoreRecord, PlatformVectorStoreSearchResult } from "#shared/vector-store";

export const VECTOR_TEXT_LIMIT = 4000;

// Only for searches that materialize the authorized records in this request.
// The vector store supplies a ranking, never authority to expose a payload.
export function currentVectorMatches(
  records: PlatformVectorStoreRecord[],
  hits: PlatformVectorStoreSearchResult[]
): PlatformVectorStoreSearchResult[] {
  const current = new Map(records.map(record => [record.id, record]));
  const results: PlatformVectorStoreSearchResult[] = [];
  for (const hit of hits) {
    const record = current.get(hit.id);
    if (!record || !Number.isFinite(hit.score)
      || hit.organizationId !== record.organizationId || hit.spaceId !== record.spaceId
      || hit.projectId !== record.projectId || hit.resourceId !== record.resourceId
      || hit.resourceType !== record.resourceType || hit.indexId !== record.indexId
      || hit.datasetId !== record.datasetId || hit.documentId !== record.documentId
      || hit.chunkId !== record.chunkId || hit.text !== record.text?.slice(0, VECTOR_TEXT_LIMIT)) continue;
    const { vector: _vector, ...authorized } = record;
    results.push({ ...authorized, score: hit.score });
    current.delete(hit.id);
  }
  return results;
}
