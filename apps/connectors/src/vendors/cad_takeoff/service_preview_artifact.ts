import { CadGzipProjectionReader } from "./service_preview_gzip_artifact.js";
import { createHash } from "node:crypto";
import { createReadStream, type Stats } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import type { CadBridgeRequest, CadBridgeResponse, CadPreviewProjectionArtifact } from "./bridge_contract.js";
import { cadExecutionRemainingMs, waitForCadExecution } from "./bridge_execution.js";
import type { CadPreviewArtifactEntry } from "./service_preview_artifact_store.js";

export const CAD_PREVIEW_ARTIFACT_MAX_BYTES = 64 * 1024 * 1024;
const MAX_ROW_BYTES = 12 * 1024 * 1024;
const signature = (info: Stats) => `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
const samePath = (left: string, right: string) => process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;

export class CadPreviewProjectionSnapshot {
  private constructor(readonly artifact: CadPreviewProjectionArtifact, private readonly entry: CadPreviewArtifactEntry,
    private readonly fieldCount: number, private readonly fileSignature: string,
    private readonly gzip?: CadGzipProjectionReader) {}

  static async accept(result: CadBridgeResponse, sourceSha256: string, entry: CadPreviewArtifactEntry,
    execution: CadBridgeRequest): Promise<CadPreviewProjectionSnapshot | undefined> {
    const artifact = result.projectionArtifact;
    if (!artifact) return undefined;
    if (artifact.kind === "complete_native_preview_rows.gzip.v2") {
      const gzip = await CadGzipProjectionReader.accept(result, sourceSha256, entry, execution);
      entry.retain(gzip.artifact.byteSize); // Physical encoded bytes, never raw bytes.
      return new CadPreviewProjectionSnapshot(gzip.artifact, entry, 0, "", gzip);
    }

    if (!result.ok || result.operation !== "preview" || result.sourceSha256 !== sourceSha256 || !result.schema
      || artifact.kind !== "complete_native_preview_rows.v1" || !samePath(resolve(artifact.path), entry.path)
      || !/^[a-f0-9]{64}$/u.test(artifact.sha256) || !Number.isInteger(artifact.byteSize)
      || artifact.byteSize <= 0 || artifact.byteSize > CAD_PREVIEW_ARTIFACT_MAX_BYTES
      || !Number.isInteger(artifact.rowCount) || artifact.rowCount <= 0 || artifact.rowCount > 200000
      || artifact.rowCount !== result.rowCount) throw new Error("Invalid complete native CAD projection artifact");
    const info = await waitForCadExecution(lstat(entry.path), execution);
    const snapshot = new CadPreviewProjectionSnapshot({ ...artifact }, entry, result.schema.length, signature(info));
    await snapshot.scan(execution, 0, 0, true);
    entry.retain(artifact.byteSize);
    return snapshot;
  }

  dispose(): void { this.entry.dispose(); }
  get available(): boolean { return this.entry.available; }
  async read(execution: CadBridgeRequest, offset: number, limit: number): Promise<string[][]> {
    return this.gzip ? this.gzip.read(execution, offset, limit) : this.scan(execution, offset, limit, false);
  }
  async selectQuantityMetadata(execution: CadBridgeRequest, offset: number, limit: number,
    matches: (cells: readonly string[]) => boolean): Promise<{rows: string[][]; rowCount: number}> {
    if (!this.gzip) throw new Error("Quantity metadata selection requires an owned gzip projection");
    return this.gzip.selectQuantityMetadata(execution, offset, limit, matches);
  }
  async selectEntityMetadata(execution: CadBridgeRequest, offset: number, limit: number,
    matches: (cells: readonly string[]) => boolean): Promise<{rows: string[][]; rowCount: number}> {
    if (!this.gzip) throw new Error("Entity metadata selection requires an owned gzip projection");
    return this.gzip.selectEntityMetadata(execution, offset, limit, matches);
  }
  async consumeRows(execution: CadBridgeRequest,
    consume: (cells: string[], originalLine: Uint8Array) => Promise<void>): Promise<void> {
    if (!this.gzip) throw new Error("Explicit CAD complete stream requires an owned gzip projection");
    await this.gzip.consumeRows(execution, consume);
  }
  async consumeAreaRows(execution: CadBridgeRequest,
    consume: (cells: string[], originalLine: Uint8Array) => Promise<void>): Promise<void> {
    if (!this.gzip) throw new Error("Explicit CAD complete area stream requires an owned gzip projection");
    await this.gzip.consumeAreaRows(execution, consume);
  }
  private async scan(execution: CadBridgeRequest, offset: number, limit: number, validateAll: boolean): Promise<string[][]> {
    return this.entry.use(async () => {
      const path = this.entry.path;
      const before = await waitForCadExecution(lstat(path), execution);
      if (!before.isFile() || before.isSymbolicLink() || before.size !== this.artifact.byteSize || signature(before) !== this.fileSignature
        || !samePath(await waitForCadExecution(realpath(path), execution), path))
        throw new Error("CAD preview projection changed or escaped its allocated entry");
      const hash = createHash("sha256"), decoder = new TextDecoder("utf-8", { fatal: true });
      const rows: string[][] = []; let byteCount = 0, rowCount = 0, lineBytes = 0; let fragments: Buffer[] = [];
      for await (const raw of createReadStream(path, { signal: execution.signal, highWaterMark: 64 * 1024 })) {
        cadExecutionRemainingMs(execution); const chunk = raw as Buffer; hash.update(chunk); byteCount += chunk.length;
        if (byteCount > CAD_PREVIEW_ARTIFACT_MAX_BYTES) throw new Error("CAD preview projection exceeds its byte budget");
        let start = 0;
        while (start < chunk.length) {
          const newline = chunk.indexOf(10, start), end = newline < 0 ? chunk.length : newline;
          const selected = validateAll || (rowCount >= offset && rowCount < offset + limit);
          lineBytes += end - start;
          if (lineBytes > MAX_ROW_BYTES) throw new Error("CAD preview projection row exceeds its byte budget");
          if (selected && end > start) fragments.push(chunk.subarray(start, end));
          if (newline < 0) break;
          if (!lineBytes) throw new Error("CAD preview projection contains an empty record");
          if (selected) {
            const parsed = JSON.parse(decoder.decode(fragments.length === 1 ? fragments[0] : Buffer.concat(fragments, lineBytes)));
            if (!Array.isArray(parsed) || parsed.length !== this.fieldCount || parsed.some(cell => typeof cell !== "string"))
              throw new Error("CAD preview projection has invalid row cells");
            if (!validateAll) rows.push(parsed);
          }
          rowCount++; if (rowCount > this.artifact.rowCount) throw new Error("CAD preview projection exceeds its declared row count");
          lineBytes = 0; fragments = []; start = newline + 1;
        }
      }
      const after = await waitForCadExecution(lstat(path), execution);
      if (lineBytes || byteCount !== this.artifact.byteSize || rowCount !== this.artifact.rowCount
        || hash.digest("hex") !== this.artifact.sha256 || signature(after) !== this.fileSignature
        || !samePath(await waitForCadExecution(realpath(path), execution), path))
        throw new Error("CAD preview projection integrity verification failed");
      return rows;
    });
  }
}
