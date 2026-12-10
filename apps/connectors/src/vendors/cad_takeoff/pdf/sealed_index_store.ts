import {createHash, createHmac, randomBytes, randomUUID, timingSafeEqual} from "node:crypto";
import {mkdir, realpath, open, lstat, unlink, statfs} from "node:fs/promises";
import {join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {
  PDF_INDEX_LIMITS, readDrawingDocumentStoredIndexManifest, readDrawingDocumentStoredIndexChunk, readDrawingDocumentStoredIndexChunkProjection, closeDrawingDocumentStoredIndex,
  type DrawingDocumentBlobStore, type DrawingDocumentBounds, type DrawingDocumentStoredIndexManifest,
  type DrawingDocumentStoredIndexSnapshot, type DrawingDocumentStoredIndexPayload, type DrawingDocumentStoredIndexProjection,
  readDrawingDocumentNativeTextInventory, DrawingDocumentNativeTextInventoryError,
  type DrawingDocumentNativeTextInventoryDescriptor, type DrawingDocumentNativeTextInventoryQualification,
  type DrawingDocumentPooledIndexManifest,
  type DrawingDocumentIndexRecord, type DrawingDocumentIndexSummary, type DrawingDocumentRecordKind, type DrawingDocumentTextRecord,
  type CadReviewCoordinateFrame
} from "#drawing-document-engine";
import {PdfServiceError, isId, isSha} from "./types.js";

export const PDF_SEALED_QUERY_LIMITS = Object.freeze({records: 512, responseBytes: 128 * 1024,
  scannedRecords: 5000, chunks: 8, decodedBytes: 2 * 1024 * 1024, softDeadlineMs: 2000, simultaneousQueries: 8});
export const PDF_SEALED_NATIVE_TEXT_LIMITS = Object.freeze({chunks: 128, decodedBytes: 32 * 1024 * 1024,
  validatedRecords: 50000, textRecords: 512, textRecordBytes: 2 * 1024 * 1024, softDeadlineMs: 5000});
// Physical v2 pages contain at most 256 logical rows. A separate page budget
// preserves the same logical work limits when the storage layout changes.
export const PDF_SEALED_POOL_READ_LIMITS = Object.freeze({inventoryChunks: 512, queryChunks: 64,
  inventoryPhysicalBytes: 64 * 1024 * 1024, queryPhysicalBytes: 32 * 1024 * 1024});
export interface PdfSealedIndexDescriptor {
  schemaVersion: "cad-pdf-sealed-index.v1";
  manifestSha256: string; sourceSha256: string; pageNumber: number; parserProfile: string;
  coordinateFrame: CadReviewCoordinateFrame; summary: DrawingDocumentIndexSummary;
  chunkCount: number; quantityEligible: false;
}
export interface PdfSealedIndexQueryRequest {
  bounds?: DrawingDocumentBounds; kinds?: DrawingDocumentRecordKind[]; text?: string; cursor?: string; limit?: number;
}
export interface PdfSealedNativeTextInventory {
  index: PdfSealedIndexDescriptor;
  records: DrawingDocumentTextRecord[];
  coverage: {validatedRecords: number; scannedChunks: number; decodedBytes: number; inventoryComplete: true; mode?: never}
    | (Awaited<ReturnType<typeof readDrawingDocumentNativeTextInventory>>["coverage"] & {
      validatedRecords?: never; scannedChunks?: never; decodedBytes?: never});
}
type StopReason = "index_end" | "record_limit" | "byte_limit" | "scan_limit" | "chunk_limit" | "decoded_limit" | "time_limit";
export interface PdfSealedIndexQueryPage {
  schemaVersion: "cad-pdf-sealed-index-query.v1";
  index: PdfSealedIndexDescriptor;
  filters: {bounds?: DrawingDocumentBounds; kinds?: DrawingDocumentRecordKind[]; text?: string; limit: number};
  records: DrawingDocumentIndexRecord[]; nextCursor: string | null; pageComplete: boolean; hasMore: boolean;
  coverage: {indexComplete: boolean; loadedRecordCount: number; totalRecordCount: number; scannedRecords: number;
    validatedRecords: number; scanStartOrdinal: number; nextRecordOrdinal: number; scannedChunks: number; decodedBytes: number;
    stopReason: StopReason; semanticCoverage: "unavailable"};
  quantityEligible: false;
}
export interface PdfSealedIndexSession {
  blobStore: DrawingDocumentBlobStore;
  revalidate(): Promise<void>;
  commit(manifest: DrawingDocumentStoredIndexManifest, nativeTextInventory?: DrawingDocumentNativeTextInventoryDescriptor): Promise<PdfSealedIndexDescriptor>;
  abort(): Promise<void>;
}
type Payload = DrawingDocumentStoredIndexPayload;
interface OwnedBlob {
  file: string; id: string; collection: string; ref: string; sha256: string; sizeBytes: number;
  mediaType: string; ino: bigint; mtimeNs?: bigint; complete: boolean;
}
interface Owner {
  id: string; namespace: string; state: "building" | "committing" | "committed" | "disposing";
  files: Map<string, OwnedBlob>; blobs: Map<string, OwnedBlob>; readers: number; writers: number;
  drained: Promise<void>; resolveDrain?: () => void; disposal?: Promise<void>;
  payload?: Payload; descriptor?: PdfSealedIndexDescriptor; blobStore: DrawingDocumentBlobStore;
  nativeTextInventory?: DrawingDocumentNativeTextInventoryDescriptor;
  inventoryManifest?: DrawingDocumentPooledIndexManifest;
}
const kinds: readonly DrawingDocumentRecordKind[] = ["clip", "context", "image", "text", "vector"];
const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
function unavailable(): never {throw new PdfServiceError("index_not_found", 404, "The sealed PDF index is unavailable.");}
function changed(): never {throw new PdfServiceError("index_changed", 409, "The sealed PDF index or its owned file changed.");}
function invalid(message: string): never {throw new PdfServiceError("invalid_request", 400, message);}
function cursorInvalid(): never {throw new PdfServiceError("cursor_invalid", 400, "The PDF query cursor does not match this index and request.");}
function capacity(message: string): never {throw new PdfServiceError("requires_capacity", 503, message);}
const normalize = (text: string) => text.normalize("NFKC").toLocaleLowerCase("en-US");
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : invalid("A PDF index query object is required.");
const exact = (value: Record<string, unknown>, names: readonly string[]) => {if (Object.keys(value).some(k => !names.includes(k))) invalid("The PDF index query contains an unsupported field.");};
/** Request-local sealed directory costs, charged before opening a chunk. */
function physicalReadCost(snapshot: DrawingDocumentStoredIndexSnapshot, ordinal: number): number {
  if (snapshot.manifest.schemaVersion === "drawing-document-index.v1") {
    const chunk = snapshot.manifest.chunks[ordinal]!;
    return chunk.decodedBytes + chunk.payload.sizeBytes;
  }
  const storage = snapshot.pooledStorage!, chunk = storage.chunks[ordinal]!;
  const bodies = chunk.bodyRefs.map(id => storage.bodyPages.find(body => body.id === id)!);
  return chunk.decodedBytes + chunk.payload.sizeBytes
    + bodies.reduce((n, body) => n + body.decodedBytes + body.payload.sizeBytes, 0);
}

/** Job authorization belongs to the host. ownerId is an already authorized
 * internal job identity, never a bearer token, caller path or public blob ref. */
export async function createPdfSealedIndexStore(directory: string, options: {maximumBytes?: number;
  nativeTextInventoryQualifications?: readonly DrawingDocumentNativeTextInventoryQualification[]} = {}) {
  const maximumBytes = options.maximumBytes ?? 2 * 1024 * 1024 * 1024;
  const inventoryQualifications = structuredClone(options.nativeTextInventoryQualifications ?? []);
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) invalid("The sealed index byte quota must be a positive safe integer.");
  await mkdir(directory, {recursive: true}); const root = await realpath(directory);
  const owners = new Map<string, Owner>(), cursorKey = randomBytes(32);
  let bytes = 0, reservedBytes = 0, closed = false, activeQueries = 0;
  const checkOpen = () => {if (closed) throw new PdfServiceError("service_closing", 503, "The PDF index store is stopping.");};
  function live(owner: Owner, states: readonly Owner["state"][] = ["building", "committing", "committed"]) {
    checkOpen(); if (owners.get(owner.id) !== owner || !states.includes(owner.state)) unavailable();
  }
  function enter(owner: Owner, key: "readers" | "writers") {
    if (!owner.readers && !owner.writers) owner.drained = new Promise<void>(resolve => {owner.resolveDrain = resolve;});
    owner[key]++;
  }
  function leave(owner: Owner, key: "readers" | "writers") {
    owner[key]--; if (!owner.readers && !owner.writers) owner.resolveDrain?.();
  }
  function find(ownerId: string, committed = false) {
    checkOpen(); const owner = isId(ownerId) ? owners.get(ownerId) : undefined;
    if (!owner || owner.state === "disposing" || committed && owner.state !== "committed") unavailable();
    return owner;
  }
  async function stamp(blob: OwnedBlob) {
    const s = await lstat(blob.file, {bigint: true});
    if (!s.isFile() || s.isSymbolicLink() || s.ino !== blob.ino || blob.complete && (s.size !== BigInt(blob.sizeBytes) || s.mtimeNs !== blob.mtimeNs)) changed();
    return s;
  }
  async function removeBlob(owner: Owner, blob: OwnedBlob) {
    await stamp(blob); await unlink(blob.file); owner.files.delete(blob.id); owner.blobs.delete(blob.ref); bytes -= blob.sizeBytes;
  }
  async function cleanup(owner: Owner) {
    for (const blob of [...owner.files.values()]) await removeBlob(owner, blob);
    owners.delete(owner.id);
  }
  async function dispose(owner: Owner) {
    if (owner.disposal) return owner.disposal;
    owner.state = "disposing";
    owner.disposal = (async () => {await owner.drained; await cleanup(owner);})();
    try {await owner.disposal;} catch (error) {owner.disposal = undefined; throw error;}
  }
  function makeBlobStore(owner: Owner): DrawingDocumentBlobStore {
    return {
      async write(input) {
        live(owner, ["building"]);
        if (owner.writers) throw new PdfServiceError("index_busy", 409, "The sealed index writer already has an active operation.");
        if (!input || typeof input.collection !== "string" || !/^[A-Za-z0-9_-]{1,160}$/u.test(input.collection)
          || !["application/gzip", "application/json"].includes(input.mediaType) || !Buffer.isBuffer(input.content)
          || input.content.length < 1 || input.content.length > (input.mediaType === "application/gzip" ? PDF_INDEX_LIMITS.chunkBytes + 1024 : PDF_INDEX_LIMITS.manifestBytes))
          invalid("Invalid bounded sealed-index blob write.");
        const content = Buffer.from(input.content), sha256 = digest(content), ref = `local://platform-blobs/${owner.namespace}/${input.collection}/${sha256}`;
        enter(owner, "writers"); let reserved = false, blob: OwnedBlob | undefined;
        try {
          const existing = owner.blobs.get(ref);
          if (existing) {
            await stamp(existing); live(owner, ["building"]);
            if (existing.sizeBytes !== content.length || existing.mediaType !== input.mediaType) changed();
            let offset = 0;
            for await (const piece of owner.blobStore.stream(ref)) {
              if (!piece.equals(content.subarray(offset, offset + piece.length))) changed(); offset += piece.length;
            }
            if (offset !== content.length) changed();
            return {blobRef: existing.ref, sha256: existing.sha256, sizeBytes: existing.sizeBytes};
          }
          if (owner.files.size >= PDF_INDEX_LIMITS.chunks + 2) capacity("The sealed PDF index exceeds its fixed chunk and manifest file budget.");
          if (bytes + reservedBytes + content.length > maximumBytes) capacity("The sealed PDF index store byte quota was reached.");
          reservedBytes += content.length; reserved = true;
          const space = await statfs(root, {bigint: true}); live(owner, ["building"]);
          if (space.bavail * space.bsize < BigInt(content.length) + 512n * 1024n * 1024n) capacity("The sealed PDF index store needs more free disk space.");
          const id = randomUUID(), file = join(root, id + ".blob"), handle = await open(file, "wx", 0o600);
          try {
            const s = await handle.stat({bigint: true});
            blob = {file, id, collection: input.collection, ref, sha256, sizeBytes: content.length, mediaType: input.mediaType, ino: s.ino, complete: false};
            owner.files.set(id, blob); bytes += content.length; reservedBytes -= content.length; reserved = false;
            live(owner, ["building"]); await handle.writeFile(content);
          } finally {await handle.close();}
          const s = await stamp(blob!); live(owner, ["building"]);
          if (s.size !== BigInt(content.length)) changed();
          blob!.mtimeNs = s.mtimeNs; blob!.complete = true; owner.blobs.set(ref, blob!);
          return {blobRef: ref, sha256, sizeBytes: content.length};
        } catch (error) {
          // Failed private writes remain accounted until their own inode is
          // actually removed. Never unlink a replacement or a symlink.
          if (blob && owner.files.has(blob.id)) await removeBlob(owner, blob);
          throw error;
        } finally {if (reserved) reservedBytes -= content.length; leave(owner, "writers");}
      },
      async *stream(ref) {
        live(owner); const blob = owner.blobs.get(ref); if (!blob || !blob.complete) unavailable();
        enter(owner, "readers"); let handle: Awaited<ReturnType<typeof open>> | undefined;
        try {
          await stamp(blob); live(owner);
          handle = await open(blob.file, "r");
          const opened = await handle.stat({bigint: true});
          if (!opened.isFile() || opened.ino !== blob.ino || opened.size !== BigInt(blob.sizeBytes) || opened.mtimeNs !== blob.mtimeNs) changed();
          const buffer = Buffer.alloc(Math.min(64 * 1024, blob.sizeBytes)); let offset = 0; const hash = createHash("sha256");
          while (offset < blob.sizeBytes) {
            live(owner); const {bytesRead} = await handle.read(buffer, 0, Math.min(buffer.length, blob.sizeBytes - offset), offset);
            if (!bytesRead) changed(); offset += bytesRead; const piece = Buffer.from(buffer.subarray(0, bytesRead)); hash.update(piece); yield piece;
          }
          await stamp(blob); live(owner); if (hash.digest("hex") !== blob.sha256) changed();
        } finally {try {await handle?.close();} finally {leave(owner, "readers");}}
      }
    };
  }
  function filtersFor(value: PdfSealedIndexQueryRequest, frame: CadReviewCoordinateFrame) {
    const raw = object(value); exact(raw, ["bounds", "kinds", "text", "cursor", "limit"]);
    const limit = raw.limit ?? 64;
    if (!Number.isSafeInteger(limit) || Number(limit) < 1 || Number(limit) > PDF_SEALED_QUERY_LIMITS.records) invalid("PDF query limit must be between 1 and 512.");
    const filters: PdfSealedIndexQueryPage["filters"] = {limit: Number(limit)};
    if (raw.bounds !== undefined) {
      const b = raw.bounds;
      if (!Array.isArray(b) || b.length !== 4 || Array.from({length: 4}, (_, i) => i).some(i => !Object.hasOwn(b, i) || typeof b[i] !== "number" || !Number.isFinite(b[i]))
        || Number(b[0]) < 0 || Number(b[1]) < 0 || Number(b[0]) >= Number(b[2]) || Number(b[1]) >= Number(b[3])
        || Number(b[2]) > frame.width || Number(b[3]) > frame.height) invalid("PDF query bounds must be inside the indexed canonical page.");
      filters.bounds = [...b] as DrawingDocumentBounds;
    }
    if (raw.kinds !== undefined) {
      if (!Array.isArray(raw.kinds) || raw.kinds.length < 1 || raw.kinds.length > 5
        || Array.from({length: raw.kinds.length}, (_, i) => i).some(i => !Object.hasOwn(raw.kinds as unknown[], i) || !kinds.includes((raw.kinds as DrawingDocumentRecordKind[])[i]!)))
        invalid("PDF query kinds must be supported native record kinds.");
      filters.kinds = [...new Set(raw.kinds as DrawingDocumentRecordKind[])].sort();
    }
    if (raw.text !== undefined) {
      if (typeof raw.text !== "string" || raw.text.length < 1 || raw.text.length > 1024) invalid("PDF query text must contain between 1 and 1024 UTF-16 units.");
      filters.text = raw.text;
    }
    if (raw.cursor !== undefined && (typeof raw.cursor !== "string" || raw.cursor.length > 2048)) cursorInvalid();
    return {filters, cursor: raw.cursor as string | undefined};
  }
  function cursorFor(owner: Owner, manifest: DrawingDocumentStoredIndexSnapshot, filterSha: string, ordinal: number): string | null {
    if (ordinal === manifest.summary.recordCount) return null;
    const chunk = manifest.chunks.find(c => c.firstRecord <= ordinal && c.firstRecord + c.recordCount > ordinal); if (!chunk) changed();
    const value = Buffer.from(JSON.stringify({v: 1, owner: owner.id, manifest: owner.descriptor!.manifestSha256, filters: filterSha,
      chunk: chunk.ordinal, record: ordinal - chunk.firstRecord, ordinal})).toString("base64url");
    return value + "." + createHmac("sha256", cursorKey).update(value).digest("base64url");
  }
  function position(cursor: string | undefined, owner: Owner, manifest: DrawingDocumentStoredIndexSnapshot, filterSha: string) {
    if (cursor === undefined) return 0;
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(cursor)) cursorInvalid();
    const [value, signature] = cursor.split(".") as [string, string], mac = createHmac("sha256", cursorKey).update(value).digest();
    const supplied = Buffer.from(signature, "base64url"); if (supplied.length !== mac.length || supplied.toString("base64url") !== signature
      || Buffer.from(value, "base64url").toString("base64url") !== value || !timingSafeEqual(supplied, mac)) cursorInvalid();
    let p: Record<string, unknown>; try {p = object(JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(Buffer.from(value, "base64url"))));} catch {return cursorInvalid();}
    if (Object.keys(p).length !== 7 || Object.keys(p).some(k => !["v", "owner", "manifest", "filters", "chunk", "record", "ordinal"].includes(k))
      || p.v !== 1 || p.owner !== owner.id || p.manifest !== owner.descriptor!.manifestSha256 || p.filters !== filterSha
      || !Number.isSafeInteger(p.chunk) || !Number.isSafeInteger(p.record) || !Number.isSafeInteger(p.ordinal)) cursorInvalid();
    const chunk = manifest.chunks[Number(p.chunk)];
    if (!chunk || Number(p.record) < 0 || Number(p.record) >= chunk.recordCount || Number(p.ordinal) !== chunk.firstRecord + Number(p.record)) cursorInvalid();
    return Number(p.ordinal);
  }
  return {
    async begin(ownerId: string): Promise<PdfSealedIndexSession> {
      checkOpen(); if (!isId(ownerId)) invalid("A generated PDF job owner ID is required.");
      if (owners.has(ownerId)) throw new PdfServiceError("index_exists", 409, "This PDF job already owns an index transaction.");
      if (owners.size >= 64) capacity("The sealed PDF index owner store is full.");
      const owner: Owner = {id: ownerId, namespace: randomUUID(), state: "building", files: new Map(), blobs: new Map(), readers: 0, writers: 0,
        drained: Promise.resolve(), blobStore: undefined as unknown as DrawingDocumentBlobStore};
      owner.blobStore = makeBlobStore(owner); owners.set(ownerId, owner);
      return {
        blobStore: owner.blobStore,
        async revalidate() {live(owner, ["building", "committed"]); if (owner.writers) throw new PdfServiceError("index_busy", 409, "The PDF index writer is still active."); for (const blob of owner.files.values()) {await stamp(blob); live(owner, ["building", "committed"]);}},
        async commit(manifest, nativeTextInventory) {
          live(owner, ["building"]); if (owner.writers) throw new PdfServiceError("index_busy", 409, "The PDF index writer is still active.");
          const offeredManifest = structuredClone(manifest);
          const offeredInventory = nativeTextInventory === undefined ? undefined : structuredClone(nativeTextInventory);
          owner.state = "committing"; enter(owner, "writers");
          let snapshot: DrawingDocumentStoredIndexSnapshot | undefined;
          try {
            const header = offeredManifest?.header;
            if (!header || !isSha(header.sourceSha256) || !Number.isSafeInteger(header.pageNumber)) invalid("A complete stored index manifest is required.");
            const encoded = Buffer.from(JSON.stringify(offeredManifest)); if (encoded.length > PDF_INDEX_LIMITS.manifestBytes) capacity("The PDF manifest exceeds its fixed byte limit.");
            const manifestSha256 = digest(encoded), ref = `local://platform-blobs/${owner.namespace}/tool-result-artifacts/${manifestSha256}`, blob = owner.blobs.get(ref);
            if (!blob || blob.mediaType !== "application/json") changed();
            const payload = {kind: "tool_result_artifact" as const, blobRef: ref, sha256: manifestSha256, sizeBytes: blob.sizeBytes, mediaType: "application/json" as const};
            const parsed = await readDrawingDocumentStoredIndexManifest(owner.blobStore, payload, header.sourceSha256, header.pageNumber);
            snapshot = parsed;
            live(owner, ["committing"]); if (!isDeepStrictEqual(parsed.manifest, offeredManifest)) changed();
            for (const part of parsed.ownedPayloads) {const own = owner.blobs.get(part.blobRef);
              if (!own || own.sha256 !== part.sha256 || own.sizeBytes !== part.sizeBytes || own.mediaType !== part.mediaType) changed();
              await stamp(own); live(owner, ["committing"]);}
            let adopted: DrawingDocumentNativeTextInventoryDescriptor | undefined;
            if (offeredInventory !== undefined) {
              if (parsed.manifest.schemaVersion !== "drawing-document-index.v2") changed();
              const inventory = await readDrawingDocumentNativeTextInventory({store: owner.blobStore, descriptor: offeredInventory,
                expectedOuterPayload: payload, expectedManifest: parsed.manifest, namespace: `local://platform-blobs/${owner.namespace}`,
                qualifications: inventoryQualifications});
              live(owner, ["committing"]);
              const part = inventory.descriptor.payload, own = owner.blobs.get(part.blobRef);
              if (!own || own.sha256 !== part.sha256 || own.sizeBytes !== part.sizeBytes || own.mediaType !== "application/json") changed();
              await stamp(own); live(owner, ["committing"]); adopted = structuredClone(inventory.descriptor);
            }
            const descriptor: PdfSealedIndexDescriptor = {schemaVersion: "cad-pdf-sealed-index.v1", manifestSha256, sourceSha256: header.sourceSha256,
              pageNumber: header.pageNumber, parserProfile: header.parserProfile, coordinateFrame: structuredClone(parsed.coordinateFrame),
              summary: structuredClone(parsed.summary), chunkCount: parsed.chunks.length, quantityEligible: false};
            owner.payload = payload; owner.descriptor = descriptor;
            if (adopted && parsed.manifest.schemaVersion === "drawing-document-index.v2") {
              owner.nativeTextInventory = adopted; owner.inventoryManifest = structuredClone(parsed.manifest);
            }
            owner.state = "committed"; return structuredClone(descriptor);
          } catch (error) {
            if (owner.state === "committing") owner.state = "building";
            if (error instanceof DrawingDocumentNativeTextInventoryError && error.code === "unsupported_producer")
              throw new PdfServiceError("unsupported_inventory_producer", 409, "The native text inventory has no current operator-owned qualification.");
            throw error;
          }
          finally {try {if (snapshot) await closeDrawingDocumentStoredIndex(snapshot);} finally {leave(owner, "writers");}}
        },
        async abort() {if (owners.get(owner.id) === owner) await dispose(owner);}
      };
    },
    /** Complete inventory of the sealed native text records, not visible-page
     * completeness. Every chunk and every kind is validated; the outer reader
     * lease prevents TTL/removal between the individual blob reader leases. */
    async readNativeText(ownerId: string, signal?: AbortSignal): Promise<PdfSealedNativeTextInventory> {
      signal?.throwIfAborted(); const owner = find(ownerId, true);
      if (activeQueries >= PDF_SEALED_QUERY_LIMITS.simultaneousQueries) capacity("The PDF index query reader queue is full.");
      enter(owner, "readers"); activeQueries++;
      const deadline = performance.now() + PDF_SEALED_NATIVE_TEXT_LIMITS.softDeadlineMs;
      const check = () => {
        signal?.throwIfAborted(); live(owner, ["committed"]);
        if (performance.now() >= deadline) capacity("The sealed native text inventory exceeded its fixed soft deadline.");
      };
      let snapshot: DrawingDocumentStoredIndexSnapshot | undefined;
      try {
        if (owner.nativeTextInventory) {
          check(); if (!owner.inventoryManifest || !owner.payload) changed();
          const inventory = await readDrawingDocumentNativeTextInventory({store: owner.blobStore,
            descriptor: owner.nativeTextInventory, expectedOuterPayload: owner.payload, expectedManifest: owner.inventoryManifest,
            namespace: `local://platform-blobs/${owner.namespace}`, qualifications: inventoryQualifications, signal});
          check();
          return {index: structuredClone(owner.descriptor!), records: inventory.records, coverage: inventory.coverage};
        }
        const descriptor = owner.descriptor!, manifest = await readDrawingDocumentStoredIndexManifest(owner.blobStore, owner.payload!, descriptor.sourceSha256, descriptor.pageNumber, signal);
        snapshot = manifest;
        check();
        const chunkLimit = manifest.storageKind === "clip-pool-v2" ? PDF_SEALED_POOL_READ_LIMITS.inventoryChunks : PDF_SEALED_NATIVE_TEXT_LIMITS.chunks;
        if (manifest.chunks.length > chunkLimit
          || manifest.summary.recordCount > PDF_SEALED_NATIVE_TEXT_LIMITS.validatedRecords
          || manifest.summary.textCount > PDF_SEALED_NATIVE_TEXT_LIMITS.textRecords
          || manifest.chunks.reduce((n, c) => n + c.decodedBytes, 0) > PDF_SEALED_NATIVE_TEXT_LIMITS.decodedBytes)
          capacity("The sealed native text inventory exceeds its fixed source budget.");
        const records: DrawingDocumentTextRecord[] = [];
        let validatedRecords = 0, scannedChunks = 0, decodedBytes = 0, textRecordBytes = 2, physicalBytes = manifest.manifestReadBytes;
        for (const chunk of manifest.chunks) {
          check();
          if (scannedChunks + 1 > chunkLimit
            || validatedRecords + chunk.recordCount > PDF_SEALED_NATIVE_TEXT_LIMITS.validatedRecords
            || decodedBytes + chunk.decodedBytes > PDF_SEALED_NATIVE_TEXT_LIMITS.decodedBytes)
            capacity("The sealed native text inventory exceeds its fixed source budget.");
          const reserve = physicalReadCost(manifest, chunk.ordinal);
          if (physicalBytes + reserve > PDF_SEALED_POOL_READ_LIMITS.inventoryPhysicalBytes) capacity("The sealed native text inventory exceeds its physical read budget.");
          const {records: rows, usage} = await readDrawingDocumentStoredIndexChunk(owner.blobStore, manifest, chunk.ordinal, signal); check();
          const actualPhysical = usage.encodedBytes + usage.manifestBytes + usage.compressedBytes;
          if (actualPhysical > reserve) changed();
          physicalBytes += actualPhysical;
          scannedChunks++; decodedBytes += chunk.decodedBytes; validatedRecords += rows.length;
          for (const row of rows) {
            check();
            if (row.kind !== "text") continue;
            const nextBytes = textRecordBytes + Buffer.byteLength(JSON.stringify(row)) + (records.length ? 1 : 0);
            if (records.length >= PDF_SEALED_NATIVE_TEXT_LIMITS.textRecords || nextBytes > PDF_SEALED_NATIVE_TEXT_LIMITS.textRecordBytes)
              capacity("The sealed native text records exceed their fixed count or serialized byte budget.");
            records.push(row); textRecordBytes = nextBytes;
          }
        }
        check();
        if (validatedRecords !== manifest.summary.recordCount || records.length !== manifest.summary.textCount) changed();
        return {index: structuredClone(descriptor), records, coverage: {validatedRecords, scannedChunks, decodedBytes, inventoryComplete: true}};
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof PdfServiceError) throw error;
        if (error instanceof DrawingDocumentNativeTextInventoryError && error.code === "unsupported_producer")
          throw new PdfServiceError("unsupported_inventory_producer", 409, "The native text inventory has no current operator-owned qualification.");
        changed();
      } finally {try {if (snapshot) await closeDrawingDocumentStoredIndex(snapshot);} finally {activeQueries--; leave(owner, "readers");}}
    },
    async query(ownerId: string, request: PdfSealedIndexQueryRequest = {}, signal?: AbortSignal): Promise<PdfSealedIndexQueryPage> {
      signal?.throwIfAborted(); const owner = find(ownerId, true);
      if (activeQueries >= PDF_SEALED_QUERY_LIMITS.simultaneousQueries) capacity("The PDF index query reader queue is full.");
      const {filters, cursor} = filtersFor(request, owner.descriptor!.coordinateFrame), filterSha = digest(JSON.stringify(filters));
      enter(owner, "readers"); activeQueries++;
      const check = () => {signal?.throwIfAborted(); live(owner, ["committed"]);};
      const deadline = performance.now() + PDF_SEALED_QUERY_LIMITS.softDeadlineMs;
      let snapshot: DrawingDocumentStoredIndexSnapshot | undefined;
      try {
        const descriptor = owner.descriptor!, manifest = await readDrawingDocumentStoredIndexManifest(owner.blobStore, owner.payload!, descriptor.sourceSha256, descriptor.pageNumber, signal);
        snapshot = manifest;
        const chunkLimit = manifest.storageKind === "clip-pool-v2" ? PDF_SEALED_POOL_READ_LIMITS.queryChunks : PDF_SEALED_QUERY_LIMITS.chunks;
        check(); const start = position(cursor, owner, manifest, filterSha), records: DrawingDocumentIndexRecord[] = [];
        let next = start, scannedRecords = 0, validatedRecords = 0, scannedChunks = 0, decodedBytes = 0, physicalBytes = manifest.manifestReadBytes, stopReason: StopReason = "index_end";
        const needle = filters.text === undefined ? undefined : normalize(filters.text);
        // The request DTO is already captured above. Only a v2 query whose
        // existing AND semantics cannot return clip/context opts in. Ordinary
        // all-kind, bounds-only, v1 and full/path readers stay on the old API.
        const projection: DrawingDocumentStoredIndexProjection | undefined = manifest.storageKind === "clip-pool-v2"
          && (filters.text !== undefined || filters.kinds !== undefined && filters.kinds.every(kind => kind !== "clip" && kind !== "context"))
          ? "exclude-clip-context.v1" : undefined;
        const response = (): PdfSealedIndexQueryPage => {
          const nextCursor = cursorFor(owner, manifest, filterSha, next);
          return {schemaVersion: "cad-pdf-sealed-index-query.v1", index: structuredClone(descriptor), filters: structuredClone(filters), records,
            nextCursor, pageComplete: nextCursor === null, hasMore: nextCursor !== null,
            coverage: {indexComplete: manifest.summary.complete, loadedRecordCount: records.length, totalRecordCount: manifest.summary.recordCount,
              scannedRecords, validatedRecords, scanStartOrdinal: start, nextRecordOrdinal: next, scannedChunks, decodedBytes, stopReason, semanticCoverage: "unavailable"}, quantityEligible: false};
        };
        outer: for (const chunk of manifest.chunks) {
          if (chunk.firstRecord + chunk.recordCount <= next) continue;
          check();
          if (scannedChunks >= chunkLimit) {stopReason = "chunk_limit"; break;}
          if (decodedBytes + chunk.decodedBytes > PDF_SEALED_QUERY_LIMITS.decodedBytes) {stopReason = "decoded_limit"; break;}
          // The unchanged portable reader validates every row in a decoded
          // chunk, including a prefix before this cursor and a suffix after a
          // response limit. Reserve that entire real cost before decoding.
          if (chunk.recordCount > PDF_SEALED_QUERY_LIMITS.scannedRecords) capacity("A sealed PDF chunk exceeds the fixed query validation budget.");
          if (validatedRecords + chunk.recordCount > PDF_SEALED_QUERY_LIMITS.scannedRecords) {stopReason = "scan_limit"; break;}
          if (scannedRecords && performance.now() >= deadline) {stopReason = "time_limit"; break;}
          const reserve = physicalReadCost(manifest, chunk.ordinal);
          if (physicalBytes + reserve > PDF_SEALED_POOL_READ_LIMITS.queryPhysicalBytes) {stopReason = "decoded_limit"; break;}
          const decoded = projection
            ? await readDrawingDocumentStoredIndexChunkProjection(owner.blobStore, manifest, chunk.ordinal, projection, signal)
            : await readDrawingDocumentStoredIndexChunk(owner.blobStore, manifest, chunk.ordinal, signal); check();
          const rows = "slots" in decoded ? decoded.slots : decoded.records, {usage} = decoded;
          if (rows.length !== chunk.recordCount || usage.expandedRecords !== chunk.recordCount) changed();
          const actualPhysical = usage.encodedBytes + usage.manifestBytes + usage.compressedBytes;
          if (actualPhysical > reserve) changed();
          physicalBytes += actualPhysical;
          scannedChunks++; decodedBytes += chunk.decodedBytes; validatedRecords += usage.expandedRecords;
          for (let i = next - chunk.firstRecord; i < rows.length; i++) {
            check(); if (scannedRecords >= PDF_SEALED_QUERY_LIMITS.scannedRecords) {stopReason = "scan_limit"; break outer;}
            if (scannedRecords && performance.now() >= deadline) {stopReason = "time_limit"; break outer;}
            const row = rows[i]!; scannedRecords++;
            if (row === null) {next = chunk.firstRecord + i + 1; continue;}
            const bounds = filters.bounds;
            const matched = (!filters.kinds || filters.kinds.includes(row.kind)) && (!bounds || row.bounds[0] <= bounds[2] && row.bounds[2] >= bounds[0] && row.bounds[1] <= bounds[3] && row.bounds[3] >= bounds[1])
              && (needle === undefined || row.kind === "text" && normalize(row.text).includes(needle));
            if (matched) {
              records.push(row); next = row.ordinal + 1;
              if (Buffer.byteLength(JSON.stringify(response())) > PDF_SEALED_QUERY_LIMITS.responseBytes) {
                records.pop(); next = row.ordinal; stopReason = "byte_limit";
                if (!records.length && next === start) capacity("A native PDF row cannot fit the bounded query response.");
                break outer;
              }
            } else next = row.ordinal + 1;
            if (records.length >= filters.limit && next < manifest.summary.recordCount) {stopReason = "record_limit"; break outer;}
          }
        }
        check(); const result = response();
        if (Buffer.byteLength(JSON.stringify(result)) > PDF_SEALED_QUERY_LIMITS.responseBytes) capacity("The PDF query response exceeds its fixed byte limit.");
        return result;
      } finally {try {if (snapshot) await closeDrawingDocumentStoredIndex(snapshot);} finally {activeQueries--; leave(owner, "readers");}}
    },
    async remove(ownerId: string) {
      const owner = isId(ownerId) ? owners.get(ownerId) : undefined; if (!owner) return true;
      if (owner.readers || owner.writers || owner.state === "committing" || owner.disposal) return false;
      owner.state = "disposing"; await cleanup(owner); return true;
    },
    async close() {closed = true; const results = await Promise.allSettled([...owners.values()].map(dispose)); const errors = results.filter((r): r is PromiseRejectedResult => r.status === "rejected"); if (errors.length) throw new AggregateError(errors.map(r => r.reason), "Owned sealed PDF index cleanup failed.");},
    stats() {return {owners: owners.size, committed: [...owners.values()].filter(o => o.state === "committed").length,
      bytes, reservedBytes, activeQueries, activeReaders: [...owners.values()].reduce((n, o) => n + o.readers, 0),
      activeWriters: [...owners.values()].reduce((n, o) => n + o.writers, 0), maximumBytes};}
  };
}
export type PdfSealedIndexStore = Awaited<ReturnType<typeof createPdfSealedIndexStore>>;
