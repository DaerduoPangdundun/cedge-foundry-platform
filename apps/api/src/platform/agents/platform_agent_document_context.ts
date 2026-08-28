import type {
  PlatformLongTurnMemoryDatasetResponse
} from "#shared";
import type {
  PlatformAgentRetrievalContextBinding
} from "#shared/agents";

function mergeDocumentChunks(chunks: PlatformLongTurnMemoryDatasetResponse["chunks"]): string {
  let merged = "";
  for (const chunk of chunks) {
    const text = chunk.text.trim();
    if (!text) continue;
    if (!merged) {
      merged = text;
      continue;
    }
    const maxOverlap = Math.min(merged.length, text.length, 2_000);
    let overlap = maxOverlap;
    while (overlap > 0 && merged.slice(-overlap) !== text.slice(0, overlap)) {
      overlap -= 1;
    }
    merged += overlap ? text.slice(overlap) : `\n${text}`;
  }
  return merged;
}

export function renderFullDocumentContext(
  context: PlatformAgentRetrievalContextBinding,
  response: PlatformLongTurnMemoryDatasetResponse,
  maxContextChars: number
): { text: string; documentCount: number; chunkCount: number; truncated: boolean } {
  const documents = new Map<string, PlatformLongTurnMemoryDatasetResponse["chunks"]>();
  for (const chunk of response.chunks) {
    const chunks = documents.get(chunk.documentId) ?? [];
    chunks.push(chunk);
    documents.set(chunk.documentId, chunks);
  }
  const sections = Array.from(documents.values()).map((chunks) => {
    chunks.sort((left, right) => left.chunkIndex - right.chunkIndex || left.chunkId.localeCompare(right.chunkId));
    const first = chunks[0]!;
    const source = first.sourceUri ? `\nsource: ${first.sourceUri}` : "";
    return `#### ${first.documentTitle || first.title || first.documentId}${source}\n${mergeDocumentChunks(chunks)}`;
  });
  const rendered = [
    `### ${context.title}`,
    `Document context mode: full document text; dataset: ${response.datasetId}.`,
    ...sections
  ].join("\n\n");
  const truncated = rendered.length > maxContextChars;
  return {
    text: truncated ? `${rendered.slice(0, maxContextChars)}...` : rendered,
    documentCount: documents.size,
    chunkCount: response.chunks.length,
    truncated
  };
}
