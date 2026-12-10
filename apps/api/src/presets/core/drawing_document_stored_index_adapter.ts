import {
  readDrawingDocumentStoredIndexManifest, readDrawingDocumentStoredIndexChunk,
  readDrawingDocumentStoredIndexChunkProjection, closeDrawingDocumentStoredIndex,
  DrawingDocumentCapacityError as SharedCapacityError,
  type DrawingDocumentBlobStore, type DrawingDocumentStoredIndexManifest,
  type DrawingDocumentStoredIndexSnapshot, type DrawingDocumentStoredIndexChunk,
  type DrawingDocumentStoredIndexProjection,
} from "@foundry-platform/drawing-document-engine";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {DrawingDocumentIndexHeader, DrawingDocumentIndexSummary, CadReviewCoordinateFrame,
  DrawingDocumentIndexRecord} from "#shared/applications";
import {DrawingDocumentCapacityError} from "./platform_core_runtime_drawing_document_worker.js";

/** Metadata only. Reader authority stays in the module-private request entry. */
export interface FoundryDrawingDocumentStoredIndex {
  readonly storageKind: "legacy-v1" | "clip-pool-v2";
  readonly manifest: DrawingDocumentStoredIndexManifest;
  readonly manifestSha256: string;
  readonly header: DrawingDocumentIndexHeader;
  readonly coordinateFrame: CadReviewCoordinateFrame;
  readonly summary: DrawingDocumentIndexSummary;
  readonly chunks: readonly DrawingDocumentStoredIndexChunk[];
}
type Entry = {store: DrawingDocumentBlobStore; snapshot: DrawingDocumentStoredIndexSnapshot; signal?: AbortSignal;
  abort: AbortController; active: boolean; drained: Promise<void>; closing: boolean; closePromise?: Promise<void>};
const entries = new WeakMap<FoundryDrawingDocumentStoredIndex, Entry>();
export function assertFoundryDrawingDocumentStoredIndex(index: FoundryDrawingDocumentStoredIndex): void {
  const entry = entries.get(index);
  if (!entry || entry.closing) throw new Error("The Foundry index reader is forged, closed or belongs to another request.");
  entry.signal?.throwIfAborted();
}
const pattern = /^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([a-f0-9]{64})$/u;
function immutable<T>(value: T): T {
  if (value && typeof value === "object") {for (const child of Object.values(value)) immutable(child); Object.freeze(value);} return value;
}
function capacity(error: unknown): never {
  // Only fixed shared typed errors map to the existing Foundry capability code.
  if (error instanceof SharedCapacityError || error instanceof Error
    && ["DrawingDocumentClipPoolStorageError", "DrawingDocumentClipPathPoolError"].includes(error.name)
    && "code" in error && error.code === "capacity") throw new DrawingDocumentCapacityError(error.message);
  throw error;
}

/** The caller has already checked the sealed tool result and current project
 * source. Namespace is operator/server configuration, never client authority.
 * The facade is read-only; only the shared parser chooses nested sealed refs. */
export async function openFoundryDrawingDocumentStoredIndex(options: {
  store: PlatformBlobStore; payload: unknown; sourceSha256: string; pageNumber: number;
  blobNamespace?: string; signal?: AbortSignal;
}): Promise<FoundryDrawingDocumentStoredIndex> {
  const signal = options.signal, sourceSha256 = options.sourceSha256, pageNumber = options.pageNumber;
  signal?.throwIfAborted();
  const namespace = options.blobNamespace ?? process.env.PLATFORM_PRESET_ID ?? "foundry-platform";
  if (!/^[A-Za-z0-9_.-]+$/u.test(namespace) || namespace === "." || namespace === "..") throw new Error("Invalid server PDF index blob namespace.");
  if (!/^[a-f0-9]{64}$/u.test(sourceSha256) || !Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 500)
    throw new Error("Invalid authorized PDF index source or page.");
  const input = options.payload as Record<string, unknown> | null;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Missing sealed PDF index payload.");
  const payload = {kind: input.kind, blobRef: input.blobRef, sha256: input.sha256, sizeBytes: input.sizeBytes, mediaType: input.mediaType};
  const authorize = (ref: string) => {const match = pattern.exec(ref);
    if (!match || match[2] !== namespace || match[3] === "." || match[3] === "..") throw new Error("A sealed PDF index blob is outside its configured server namespace."); return match;};
  const root = typeof payload.blobRef === "string" ? authorize(payload.blobRef) : undefined;
  if (!root || root[3] !== "tool-result-artifacts" || payload.kind !== "tool_result_artifact" || payload.mediaType !== "application/json"
    || payload.sha256 !== root[4] || !Number.isSafeInteger(payload.sizeBytes) || Number(payload.sizeBytes) < 1 || Number(payload.sizeBytes) > 2 * 1024 * 1024)
    throw new Error("The native index root differs from its sealed manifest artifact.");
  const sourceStore = options.store, originalStream = sourceStore?.stream;
  if (typeof originalStream !== "function") throw new Error("An authorized PDF index blob stream is required.");
  const stream = originalStream.bind(sourceStore);
  const port: DrawingDocumentBlobStore = Object.freeze({
    write: async () => {throw new Error("A Foundry query reader cannot write index blobs.");},
    async *stream(ref: string) {authorize(ref); signal?.throwIfAborted(); for await (const block of stream(ref)) {signal?.throwIfAborted(); yield block;}},
  });
  let snapshot: DrawingDocumentStoredIndexSnapshot | undefined;
  try {
    snapshot = await readDrawingDocumentStoredIndexManifest(port, payload, sourceSha256, pageNumber, signal); signal?.throwIfAborted();
    const view: FoundryDrawingDocumentStoredIndex = immutable({storageKind: snapshot.storageKind,
      manifest: structuredClone(snapshot.manifest), manifestSha256: String(payload.sha256), header: structuredClone(snapshot.header),
      coordinateFrame: structuredClone(snapshot.coordinateFrame), summary: structuredClone(snapshot.summary), chunks: structuredClone(snapshot.chunks)});
    entries.set(view, {store: port, snapshot, signal, abort: new AbortController(), active: false, drained: Promise.resolve(), closing: false}); return view;
  } catch (error) {if (snapshot) await closeDrawingDocumentStoredIndex(snapshot); return capacity(error);}
}

export async function readFoundryDrawingDocumentStoredIndexChunk(index: FoundryDrawingDocumentStoredIndex, ordinal: number,
  projection?: DrawingDocumentStoredIndexProjection, signal?: AbortSignal) {
  signal?.throwIfAborted(); const entry = entries.get(index);
  if (!entry || entry.closing) throw new Error("The Foundry index reader is forged, closed or belongs to another request.");
  const chunk = index.chunks[ordinal];
  if (!Number.isSafeInteger(ordinal) || !chunk || chunk.ordinal !== ordinal) throw new Error("Invalid authorized PDF index chunk ordinal.");
  if (projection !== undefined && (projection !== "exclude-clip-context.v1" || index.storageKind !== "clip-pool-v2"))
    throw new Error("Explicit PDF record projection is available only for a pooled v2 reader.");
  const combined = AbortSignal.any([entry.abort.signal, ...(entry.signal ? [entry.signal] : []), ...(signal ? [signal] : [])]);
  combined.throwIfAborted();
  if (entry.active) throw new Error("The Foundry index reader already has an active chunk read.");
  entry.active = true; let resolveDrain!: () => void; entry.drained = new Promise<void>(resolve => {resolveDrain = resolve;});
  try {
    const result = projection
      ? await readDrawingDocumentStoredIndexChunkProjection(entry.store, entry.snapshot, ordinal, projection, combined)
      : await readDrawingDocumentStoredIndexChunk(entry.store, entry.snapshot, ordinal, combined);
    combined.throwIfAborted(); if (entries.get(index) !== entry || entry.closing) throw new Error("The Foundry index reader was closed during its bounded read.");
    const slots: (DrawingDocumentIndexRecord | null)[] = "slots" in result ? result.slots : result.records;
    if (slots.length !== chunk.recordCount || result.usage.expandedRecords !== chunk.recordCount || result.usage.expandedBytes !== chunk.decodedBytes
      || slots.some((row, i) => row !== null && row.ordinal !== chunk.firstRecord + i)) throw new Error("The stored PDF query chunk changed its full logical slots or bytes.");
    return {slots, usage: result.usage};
  } catch (error) {return capacity(error);} finally {entry.active = false; resolveDrain();}
}

/** Wait for a held storage read/cancel to drain before the host releases scope. */
export async function closeFoundryDrawingDocumentStoredIndex(index: FoundryDrawingDocumentStoredIndex): Promise<void> {
  const entry = entries.get(index); if (!entry) return;
  if (entry.closePromise) return entry.closePromise;
  entry.closing = true; entry.abort.abort(new Error("The Foundry index reader was closed."));
  entry.closePromise = (async () => {
    const results = await Promise.allSettled([closeDrawingDocumentStoredIndex(entry.snapshot), entry.drained]);
    entries.delete(index); const errors = results.filter((value): value is PromiseRejectedResult => value.status === "rejected").map(value => value.reason);
    if (errors.length) throw new AggregateError(errors, "The Foundry stored index reader did not close cleanly.");
  })();
  return entry.closePromise;
}
