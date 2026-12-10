import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import { resolve } from "node:path";
import { createInflateRaw, crc32 } from "node:zlib";
import type { CadBridgeRequest, CadBridgeResponse, CadPreviewProjectionGzipArtifact,
  CadPreviewProjectionGzipMember } from "./bridge_contract.js";
import { cadExecutionRemainingMs, waitForCadExecution } from "./bridge_execution.js";
import type { CadPreviewArtifactEntry } from "./service_preview_artifact_store.js";

const MAX_ENCODED = 64 * 1024 * 1024;
// Internal decoded gzip cache inventory only. Public complete-area/quantity
// exporters keep independent 128MiB inventory AND stream admission gates.
const CAD_GZIP_CACHE_MAX_DECODED_BYTES = 512 * 1024 * 1024;
const MAX_ROWS = 200000;
const MAX_ROW = 12 * 1024 * 1024;
const MAX_MEMBER_RAW = MAX_ROW + 1;
const MAX_MEMBER_ENCODED = 16 * 1024 * 1024;
const MAX_MEMBERS = 512;
const MAX_DESCRIPTOR = 256 * 1024;
const GZIP_HEADER = Buffer.from("1f8b0800000000000203", "hex");
/** Exact native space_schema contract, independent of quantity_primitives. */
export const CAD_COMPLETE_AREA_SCHEMA: readonly (readonly [string, string])[] = Object.freeze([
  ["spaceId", "CHAR"], ["drawingId", "CHAR"], ["entityType", "CHAR"],
  ["containerType", "CHAR"], ["containerName", "CHAR"], ["layer", "CHAR"],
  ["areaRaw", "DOUBLE"], ["areaNormalizedM2", "DOUBLE"], ["perimeterRaw", "DOUBLE"],
  ["centroidX", "DOUBLE"], ["centroidY", "DOUBLE"], ["primaryLabel", "CHAR"],
  ["primaryLabelHeight", "DOUBLE"], ["labelCount", "DOUBLE"], ["labelsJson", "CHAR"],
  ["unitSource", "CHAR"], ["methodVersion", "CHAR"], ["legacySpaceId", "CHAR"],
  ["spaceIdentityVersion", "CHAR"], ["identityEvidenceJson", "CHAR"],
  ["sourceFrameId", "CHAR"], ["scopeStatus", "CHAR"], ["scopeReviewJson", "CHAR"]
].map(pair => Object.freeze(pair as [string, string])));
const signature = (s: Stats) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
const samePath = (a: string, b: string) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
const fail = (message: string): never => { throw new Error(`Invalid gzip CAD projection: ${message}`); };
function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("descriptor object");
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !keys.includes(key))
    || keys.some(key => !Object.prototype.hasOwnProperty.call(result, key)))
    return fail("unexpected or missing descriptor field");
  return result;
}
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max)
    return fail("integer or capacity");
  return value;
}
function hashText(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) return fail("SHA256");
  return value;
}

/** Copy every scalar into a private frozen tree; retain no caller index aliases. */
export function normalizeCadGzipDescriptor(value: unknown, expectedPath: string): CadPreviewProjectionGzipArtifact {
  const input = object(value, ["kind", "path", "sha256", "byteSize", "rowCount",
    "uncompressedSha256", "uncompressedBytes", "members"]);
  if (input.kind !== "complete_native_preview_rows.gzip.v2" || typeof input.path !== "string"
    || !samePath(resolve(input.path), expectedPath)) return fail("kind or allocated path");
  if (!Array.isArray(input.members) || !input.members.length || input.members.length > MAX_MEMBERS)
    return fail("member count");
  const byteSize = integer(input.byteSize, 1, MAX_ENCODED), rowCount = integer(input.rowCount, 1, MAX_ROWS);
  const uncompressedBytes = integer(input.uncompressedBytes, 1, CAD_GZIP_CACHE_MAX_DECODED_BYTES);
  let encoded = 0, raw = 0, rows = 0;
  const members: CadPreviewProjectionGzipMember[] = input.members.map(value => {
    const member = object(value, ["offset", "byteSize", "sha256", "rowOffset", "rowCount",
      "uncompressedSha256", "uncompressedBytes"]);
    const result: CadPreviewProjectionGzipMember = {
      offset: integer(member.offset, 0, MAX_ENCODED),
      byteSize: integer(member.byteSize, 20, MAX_MEMBER_ENCODED),
      sha256: hashText(member.sha256),
      rowOffset: integer(member.rowOffset, 0, MAX_ROWS),
      rowCount: integer(member.rowCount, 1, MAX_ROWS),
      uncompressedSha256: hashText(member.uncompressedSha256),
      uncompressedBytes: integer(member.uncompressedBytes, 1, MAX_MEMBER_RAW)
    };
    if (result.offset !== encoded || result.rowOffset !== rows) return fail("noncontiguous member or rows");
    encoded += result.byteSize; raw += result.uncompressedBytes; rows += result.rowCount;
    if (encoded > byteSize || raw > uncompressedBytes || rows > rowCount) return fail("member totals");
    return Object.freeze(result);
  });
  if (encoded !== byteSize || raw !== uncompressedBytes || rows !== rowCount) return fail("incomplete member totals");
  const result: CadPreviewProjectionGzipArtifact = {
    kind: "complete_native_preview_rows.gzip.v2", path: expectedPath,
    sha256: hashText(input.sha256), byteSize, rowCount,
    uncompressedSha256: hashText(input.uncompressedSha256), uncompressedBytes, members
  };
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_DESCRIPTOR) return fail("descriptor capacity");
  Object.freeze(members);
  return Object.freeze(result);
}

export const CAD_ENTITY_METADATA_FIELDS: readonly string[] = Object.freeze([
  "entityId", "handle", "containerType", "containerName", "entityType", "layer"
]);

export class CadGzipProjectionReader {
  private constructor(readonly artifact: CadPreviewProjectionGzipArtifact,
    private readonly entry: CadPreviewArtifactEntry, private readonly fieldCount: number,
    private readonly fileSignature: string, private readonly schema: readonly (readonly [string, string])[]) {}

  static async accept(result: CadBridgeResponse, sourceSha256: string, entry: CadPreviewArtifactEntry,
    execution: CadBridgeRequest): Promise<CadGzipProjectionReader> {
    if (entry.encoding !== "gzip-members-v2" || !result.ok || result.operation !== "preview"
      || result.sourceSha256 !== sourceSha256 || !Array.isArray(result.schema)) return fail("source or negotiation");
    const descriptor = normalizeCadGzipDescriptor(result.projectionArtifact, entry.gzipPath);
    if (descriptor.rowCount !== result.rowCount) return fail("response total");
    const info = await waitForCadExecution(lstat(entry.gzipPath), execution);
    if (!info.isFile() || info.isSymbolicLink() || info.size !== descriptor.byteSize) return fail("file type or size");
    const schema = Object.freeze(result.schema.map(field => Object.freeze([field.name, field.type] as const)));
    const reader = new CadGzipProjectionReader(descriptor, entry, result.schema.length, signature(info), schema);
    await reader.scan(execution, 0, 0, true);
    return reader;
  }

  async read(execution: CadBridgeRequest, offset: number, limit: number): Promise<string[][]> {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 0 || limit > 200)
      return fail("page interval");
    return this.scan(execution, offset, limit, false);
  }

  /** Collect a bounded metadata page only after the complete owned stream validates. */
  async selectQuantityMetadata(execution: CadBridgeRequest, offset: number, limit: number,
    matches: (cells: readonly string[]) => boolean): Promise<{rows: string[][]; rowCount: number}> {
    if (this.schema[0]?.[0] !== "quantityId" || this.schema.some(([name]) => name === "evidenceJson") ||
        !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200)
      return fail("quantity metadata selection contract");
    const rows: string[][] = [];
    let rowCount = 0;
    await this.consumeVerifiedRows(execution, this.fieldCount, async cells => {
      if (!matches(cells)) return;
      if (rowCount >= offset && rows.length < limit) rows.push([...cells]);
      rowCount++;
    });
    return {rows, rowCount};
  }

  /** Fixed entities metadata selection preserves complete-stream integrity and row order. */
  async selectEntityMetadata(execution: CadBridgeRequest, offset: number, limit: number,
    matches: (cells: readonly string[]) => boolean): Promise<{rows: string[][]; rowCount: number}> {
    if (this.schema.length !== CAD_ENTITY_METADATA_FIELDS.length || this.schema.some(([name, type], index) =>
        name !== CAD_ENTITY_METADATA_FIELDS[index] || type !== "CHAR") ||
        !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200)
      return fail("entity metadata selection contract");
    const rows: string[][] = [];
    let rowCount = 0;
    await this.consumeVerifiedRows(execution, CAD_ENTITY_METADATA_FIELDS.length, async cells => {
      if (!matches(cells)) return;
      if (rowCount >= offset && rows.length < limit) rows.push([...cells]);
      rowCount++;
    });
    return {rows, rowCount};
  }

  /** Explicit complete-export scope only. Ordinary paged reads remain unchanged.
   * The caller must retain its source/runtime/unit/owner lease and final full-source
   * authorization checks. This reader validates bytes, not external authority.
   * No callback or descriptor escapes its owned FD/entry lifetime. */
  async consumeRows(execution: CadBridgeRequest,
    consume: (cells: string[], originalLine: Uint8Array) => Promise<void>): Promise<void> {
    if (this.fieldCount !== 20) return fail("complete quantity requires twenty cells");
    return this.consumeVerifiedRows(execution, 20, consume);
  }

  /** Area-only byte reader; business projection and final authority remain the caller's responsibility. */
  async consumeAreaRows(execution: CadBridgeRequest,
    consume: (cells: string[], originalLine: Uint8Array) => Promise<void>): Promise<void> {
    if (this.schema.length !== CAD_COMPLETE_AREA_SCHEMA.length
      || this.schema.some((field, i) => field[0] !== CAD_COMPLETE_AREA_SCHEMA[i]![0]
        || field[1] !== CAD_COMPLETE_AREA_SCHEMA[i]![1])) return fail("complete area schema changed");
    return this.consumeVerifiedRows(execution, 23, consume);
  }

  private async consumeVerifiedRows(execution: CadBridgeRequest, width: number,
    consume: (cells: string[], originalLine: Uint8Array) => Promise<void>): Promise<void> {
    try {
      await this.entry.use(async () => {
        await this.assertPath(execution);
        const flags = constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW);
        const opening = open(this.entry.gzipPath, flags);
        let handle: FileHandle;
        try { handle = await waitForCadExecution(opening, execution); }
        catch (error) {
          void opening.then(value => value.close().catch(() => undefined), () => undefined);
          throw error;
        }
        try {
          if (signature(await waitForCadExecution(handle.stat(), execution)) !== this.fileSignature)
            return fail("opened complete stream identity changed");
          await this.hashWholeFile(handle, execution);
          const rawHash = createHash("sha256"), ids = new Set<string>();
          let rawBytes = 0, rows = 0;
          for (const member of this.artifact.members) {
            cadExecutionRemainingMs(execution);
            if (!this.entry.available) return fail("complete stream entry evicted");
            // One bounded member is fully authenticated before any of its rows
            // can be delivered. Existing decode checks header/SHA/CRC/EOF/ISIZE.
            let fragments: Buffer[] = [];
            await this.decodeMember(handle, execution, member, chunk => { fragments.push(chunk); });
            const raw = fragments.length === 1 ? fragments[0]! : Buffer.concat(fragments, member.uncompressedBytes);
            fragments = [];
            rawHash.update(raw); rawBytes += raw.length;
            if (rawBytes > this.artifact.uncompressedBytes || rawBytes > CAD_GZIP_CACHE_MAX_DECODED_BYTES) return fail("complete stream raw capacity");
            const decoder = new TextDecoder("utf-8", { fatal: true });
            let start = 0, memberRows = 0;
            while (start < raw.length) {
              const lf = raw.indexOf(10, start);
              if (lf < 0 || lf === start || lf - start > MAX_ROW) return fail("complete stream JSONL row/EOF");
              const cells: unknown = JSON.parse(decoder.decode(raw.subarray(start, lf)));
              if (!Array.isArray(cells) || cells.length !== width || cells.some(cell => typeof cell !== "string")
                || !cells[0] || ids.has(cells[0])) return fail(width === 20
                  ? "complete stream schema or quantity identity" : "complete stream schema or row identity");
              ids.add(cells[0]); ++rows; ++memberRows;
              if (rows > this.artifact.rowCount || memberRows > member.rowCount) return fail("complete stream row count");
              cadExecutionRemainingMs(execution);
              // Copy only one row; the consumer cannot mutate a subsequent row
              // via the member ArrayBuffer. Awaiting preserves bounded pressure.
              await waitForCadExecution(Promise.resolve().then(() =>
                consume(cells as string[], Uint8Array.from(raw.subarray(start, lf + 1)))), execution);
              cadExecutionRemainingMs(execution);
              if (!this.entry.available) return fail("complete stream entry evicted");
              start = lf + 1;
            }
            if (memberRows !== member.rowCount) return fail("complete stream member row count");
          }
          if (rows !== this.artifact.rowCount || rawBytes !== this.artifact.uncompressedBytes
            || rawHash.digest("hex") !== this.artifact.uncompressedSha256) return fail("complete stream whole raw SHA/EOF/count");
          // Catch tail changes even when already delivered bytes are restored or
          // a later member was changed while awaiting consumer backpressure.
          await this.hashWholeFile(handle, execution);
          if (signature(await waitForCadExecution(handle.stat(), execution)) !== this.fileSignature)
            return fail("complete stream opened file changed");
          await this.assertPath(execution);
        } finally { await handle.close(); }
      });
    } catch (error) { this.entry.dispose(); throw error; }
  }

  private async assertPath(execution: CadBridgeRequest): Promise<void> {
    const info = await waitForCadExecution(lstat(this.entry.gzipPath), execution);
    if (!info.isFile() || info.isSymbolicLink() || signature(info) !== this.fileSignature
      || !samePath(await waitForCadExecution(realpath(this.entry.gzipPath), execution), this.entry.gzipPath))
      return fail("file identity changed");
  }

  private async readExactly(handle: FileHandle, execution: CadBridgeRequest,
    position: number, buffer: Buffer): Promise<void> {
    let received = 0;
    while (received < buffer.length) {
      cadExecutionRemainingMs(execution);
      const value = await waitForCadExecution(handle.read(buffer, received, buffer.length - received,
        position + received), execution);
      if (!value.bytesRead) return fail("truncated encoded input");
      received += value.bytesRead;
    }
  }

  /** Always verify the WHOLE encoded file before considering any requested member. */
  private async hashWholeFile(handle: FileHandle, execution: CadBridgeRequest): Promise<void> {
    const hash = createHash("sha256"), buffer = Buffer.allocUnsafe(1024 * 1024);
    for (let offset = 0; offset < this.artifact.byteSize;) {
      const bytes = Math.min(buffer.length, this.artifact.byteSize - offset);
      const part = buffer.subarray(0, bytes);
      await this.readExactly(handle, execution, offset, part); hash.update(part); offset += bytes;
    }
    if (hash.digest("hex") !== this.artifact.sha256) return fail("whole encoded SHA256");
  }

  private async decodeMember(handle: FileHandle, execution: CadBridgeRequest,
    member: CadPreviewProjectionGzipMember, onChunk: (chunk: Buffer) => void): Promise<void> {
    const encoded = Buffer.allocUnsafe(member.byteSize);
    await this.readExactly(handle, execution, member.offset, encoded);
    if (createHash("sha256").update(encoded).digest("hex") !== member.sha256
      || !encoded.subarray(0, 10).equals(GZIP_HEADER)) return fail("encoded member SHA/header");
    const payload = encoded.subarray(10, encoded.length - 8), inflater = createInflateRaw({ chunkSize: 64 * 1024 });
    const rawHash = createHash("sha256"); let rawBytes = 0, crc = 0;
    const iterator = inflater[Symbol.asyncIterator]();
    inflater.end(payload);
    try {
      while (true) {
        const next = await waitForCadExecution(iterator.next(), execution);
        if (next.done) break;
        const chunk = next.value as Buffer;
        rawBytes += chunk.length;
        if (rawBytes > member.uncompressedBytes || rawBytes > MAX_MEMBER_RAW) return fail("decoded member capacity");
        crc = crc32(chunk, crc); rawHash.update(chunk); onChunk(chunk);
      }
      // Raw DEFLATE permits unused input. Require exact consumption ourselves,
      // then validate gzip CRC/ISIZE. No hidden concatenated member or padding.
      if (inflater.bytesWritten !== payload.length || rawBytes !== member.uncompressedBytes
        || encoded.readUInt32LE(encoded.length - 8) !== crc
        || encoded.readUInt32LE(encoded.length - 4) !== rawBytes
        || rawHash.digest("hex") !== member.uncompressedSha256) return fail("member EOF/CRC/ISIZE/raw SHA");
    } finally { inflater.destroy(); }
  }

  private async scan(execution: CadBridgeRequest, offset: number, limit: number,
    validateAll: boolean): Promise<string[][]> {
    return this.entry.use(async () => {
      await this.assertPath(execution);
      const flags = constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW);
      const opening = open(this.entry.gzipPath, flags);
      let handle: FileHandle;
      try { handle = await waitForCadExecution(opening, execution); }
      catch (error) {
        // Cancellation may beat fs.open. Close a late successful handle too.
        void opening.then(value => value.close().catch(() => undefined), () => undefined);
        throw error;
      }
      try {
        if (signature(await waitForCadExecution(handle.stat(), execution)) !== this.fileSignature)
          return fail("opened file identity changed");
        await this.hashWholeFile(handle, execution);
        const rows: string[][] = [], totalRawHash = createHash("sha256");
        let totalRawBytes = 0, totalRows = 0;
        for (const member of this.artifact.members) {
          const relevant = member.rowOffset < offset + limit && member.rowOffset + member.rowCount > offset;
          if (!validateAll && !relevant) continue;
          let lines = 0, lineBytes = 0, fragments: Buffer[] = [];
          const decoder = new TextDecoder("utf-8", { fatal: true });
          await this.decodeMember(handle, execution, member, chunk => {
            if (validateAll) { totalRawHash.update(chunk); totalRawBytes += chunk.length; }
            let start = 0;
            while (start < chunk.length) {
              const lf = chunk.indexOf(10, start), end = lf < 0 ? chunk.length : lf;
              lineBytes += end - start;
              if (lineBytes > MAX_ROW) return fail("JSON row capacity");
              if (end > start) fragments.push(chunk.subarray(start, end));
              if (lf < 0) break;
              if (!lineBytes) return fail("empty JSONL row");
              const raw = fragments.length === 1 ? fragments[0]! : Buffer.concat(fragments, lineBytes);
              const parsed: unknown = JSON.parse(decoder.decode(raw));
              if (!Array.isArray(parsed) || parsed.length !== this.fieldCount
                || parsed.some(cell => typeof cell !== "string")) return fail("row schema/cell type");
              const row = member.rowOffset + lines;
              if (!validateAll && row >= offset && row < offset + limit) rows.push(parsed as string[]);
              ++lines; if (lines > member.rowCount) return fail("member row count");
              lineBytes = 0; fragments = []; start = lf + 1;
            }
          });
          if (lineBytes || fragments.length || lines !== member.rowCount) return fail("complete JSONL EOF/count");
          totalRows += lines;
        }
        if (validateAll && (totalRows !== this.artifact.rowCount || totalRawBytes !== this.artifact.uncompressedBytes
          || totalRawHash.digest("hex") !== this.artifact.uncompressedSha256)) return fail("whole raw SHA/EOF/count");
        if (signature(await waitForCadExecution(handle.stat(), execution)) !== this.fileSignature)
          return fail("opened file changed while reading");
        await this.assertPath(execution);
        return rows;
      } finally { await handle.close(); }
    });
  }
}
