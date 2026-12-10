export const MEMORY_OPERATIONS = {catalog: "memory.catalog", inspect: "memory.dataset.inspect", chunks: "memory.chunks.list", search: "memory.search"} as const;
export type MemoryReadAction = keyof typeof MEMORY_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 256}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", properties, required, additionalProperties: false});
export function memoryInput(action: MemoryReadAction) {
  const properties: Record<string, unknown> = {sourceResourceId: id, revision: sha};
  if (action !== "catalog") properties.datasetId = id;
  if (action === "catalog" || action === "chunks") {properties.limit = {type: "integer", minimum: 1, maximum: 50}; properties.cursor = {type: "string", maxLength: 8192};}
  if (action === "search") {properties.query = {type: "string", minLength: 1, maxLength: 300}; properties.limit = {type: "integer", minimum: 1, maximum: 50}; properties.retrievalMode = {enum: ["keyword", "hybrid"]};}
  return object(properties, action === "inspect" || action === "chunks" ? ["datasetId"] : action === "search" ? ["query"] : []);
}
export function memoryOutput(action: MemoryReadAction) {
  const text = {type: "string", maxLength: 10000}, count = {type: "integer", minimum: 0}, timestamp = {type: "string", maxLength: 100};
  const source = object({kind: {enum: ["project_file", "notepad", "authored_text", "agent_session_file"]}, sourceResourceId: id, fileId: id, revision: sha}, ["kind", "revision"]);
  const chunk = object({chunkId: id, datasetId: id, documentId: id, title: text, text, chunkIndex: count, source, score: {type: "number"}}, ["chunkId", "datasetId", "documentId", "title", "text", "chunkIndex", "source"]);
  const summary = object({datasetId: id, title: text, documents: count, chunks: count, updatedAt: timestamp});
  const page = object({limit: count, nextCursor: {type: ["string", "null"], maxLength: 8192}});
  const items = (schema: unknown) => ({type: "array", items: schema, maxItems: 50});
  const value = action === "catalog" ? object({items: items(summary), page}) : action === "inspect" ? summary : action === "chunks" ? object({items: items(chunk), page})
    : object({items: items(chunk), retrieval: {enum: ["keyword", "vector"]}});
  return object({authorityFingerprint: sha, revision: sha, value});
}
