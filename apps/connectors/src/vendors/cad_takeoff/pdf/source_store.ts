import {createHash, randomBytes, randomUUID, timingSafeEqual} from "node:crypto";
import {mkdir, realpath, open, lstat, unlink, statfs} from "node:fs/promises";
import {resolve, join} from "node:path";
import {PDF_SOURCE_LIMIT, PdfServiceError, isId, isSha, type PdfEngineSource} from "./types.js";

const digest = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export const tokenMatches = (token: unknown, expectedDigest: string) => typeof token === "string" && /^[a-f0-9]{64}$/u.test(token)
  && timingSafeEqual(Buffer.from(digest(token), "hex"), Buffer.from(expectedDigest, "hex"));
export interface PdfSourceInfo {sourceId: string; sourceSha256: string; sourceBytes: number; expiresAt: string}
interface Entry {info: PdfSourceInfo; tokenDigest: string; file: string; mtimeNs: bigint; ino: bigint; refs: number; expires: number; removing: boolean}
export interface PdfSourceLease {info: PdfSourceInfo; source: PdfEngineSource; release(): void}

/** Only generated, exclusive upload copies are owned here. Caller filesystem paths are never accepted. */
export async function createPdfSourceStore(directory: string, options: {ttlMs?: number; maximumSources?: number; maximumBytes?: number} = {}) {
  await mkdir(directory, {recursive: true});
  const root = await realpath(directory), entries = new Map<string, Entry>();
  const ttlMs = options.ttlMs ?? 15 * 60_000, maximumSources = options.maximumSources ?? 32;
  const maximumBytes = options.maximumBytes ?? 1024 * 1024 * 1024;
  let totalBytes = 0, pendingSources = 0, pendingBytes = 0, closed = false;
  let drained = Promise.resolve(), resolveDrain: (() => void) | undefined;
  const checkOpen = () => {if (closed) throw new PdfServiceError("service_closing", 503, "The PDF source store is stopping.");};
  const fileFor = (id: string) => {if (!isId(id)) throw new PdfServiceError("source_not_found", 404, "PDF source is unavailable."); return join(root, id + ".pdf");};
  const validStamp = async (entry: Entry) => {
    const s = await lstat(entry.file, {bigint: true});
    if (!s.isFile() || s.isSymbolicLink() || s.size !== BigInt(entry.info.sourceBytes) || s.mtimeNs !== entry.mtimeNs || s.ino !== entry.ino)
      throw new PdfServiceError("source_changed", 409, "The stored PDF source changed.");
  };
  async function remove(entry: Entry) {
    if (entry.refs || entry.removing) return false;
    entry.removing = true;
    try {
      await validStamp(entry);
      if (resolve(entry.file) !== resolve(fileFor(entry.info.sourceId))) throw new Error("PDF source ownership mismatch");
      await unlink(entry.file); entries.delete(entry.info.sourceId); totalBytes -= entry.info.sourceBytes; return true;
    } finally {entry.removing = false;}
  }
  async function sweep() {
    for (const entry of entries.values()) if (!entry.refs && entry.expires <= Date.now()) await remove(entry);
  }
  function find(id: unknown, token: unknown, sha?: unknown) {
    const entry = isId(id) ? entries.get(id) : undefined;
    if (!entry || entry.removing || entry.expires <= Date.now() || !tokenMatches(token, entry.tokenDigest))
      throw new PdfServiceError("source_not_found", 404, "PDF source is unavailable.");
    if (sha !== undefined && (!isSha(sha) || sha !== entry.info.sourceSha256)) throw new PdfServiceError("source_changed", 409, "The expected PDF source SHA256 differs.");
    return entry;
  }
  return {
    async put(bytes: Buffer, expectedSha?: string) {
      checkOpen();
      if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > PDF_SOURCE_LIMIT || !bytes.subarray(0, 1024).includes(Buffer.from("%PDF-")))
        throw new PdfServiceError("invalid_source", 400, "A PDF between one byte and 32 MiB is required.");
      const sourceSha256 = digest(bytes);
      if (expectedSha !== undefined && (!isSha(expectedSha) || expectedSha !== sourceSha256)) throw new PdfServiceError("source_changed", 409, "The uploaded PDF SHA256 differs.");
      await sweep();
      checkOpen();
      if (entries.size + pendingSources >= maximumSources || totalBytes + pendingBytes + bytes.length > maximumBytes)
        throw new PdfServiceError("requires_capacity", 503, "The PDF source store is full.");
      if (!pendingSources) drained = new Promise<void>(resolve => {resolveDrain = resolve;});
      pendingSources++; pendingBytes += bytes.length;
      const sourceId = randomUUID(), token = randomBytes(32).toString("hex"), file = fileFor(sourceId);
      let createdIno: bigint | undefined, committed = false;
      try {
        const space = await statfs(root, {bigint: true});
        if (space.bavail * space.bsize < BigInt(bytes.length) + 512n * 1024n * 1024n)
          throw new PdfServiceError("requires_capacity", 503, "The PDF source store needs more free disk space.");
        const handle = await open(file, "wx", 0o600);
        try {createdIno = (await handle.stat({bigint: true})).ino; await handle.writeFile(bytes);} finally {await handle.close();}
        const s = await lstat(file, {bigint: true}), expires = Date.now() + ttlMs;
        if (!s.isFile() || s.isSymbolicLink() || s.ino !== createdIno || s.size !== BigInt(bytes.length)) throw new Error("PDF source write identity mismatch");
        checkOpen();
        const info: PdfSourceInfo = {sourceId, sourceSha256, sourceBytes: bytes.length, expiresAt: new Date(expires).toISOString()};
        entries.set(sourceId, {info, file, mtimeNs: s.mtimeNs, ino: s.ino, expires, refs: 0, removing: false, tokenDigest: digest(token)});
        totalBytes += bytes.length; committed = true; return {...info, sourceToken: token};
      } finally {
        try {
          if (!committed && createdIno !== undefined) {
            const s = await lstat(file, {bigint: true});
            if (s.isFile() && !s.isSymbolicLink() && s.ino === createdIno) await unlink(file);
          }
        } finally {pendingSources--; pendingBytes -= bytes.length; if (!pendingSources) resolveDrain?.();}
      }
    },
    info(id: unknown, token: unknown) {return {...find(id, token).info};},
    lease(id: unknown, token: unknown, sha: unknown): PdfSourceLease {
      checkOpen();
      const entry = find(id, token, sha); entry.refs++; let released = false;
      return {info: {...entry.info}, source: {sourceSha256: entry.info.sourceSha256, sizeBytes: entry.info.sourceBytes,
        async loadContent(signal) {
          signal?.throwIfAborted(); if (released) throw new PdfServiceError("source_not_found", 404, "PDF source lease ended.");
          await validStamp(entry);
          const handle = await open(entry.file, "r");
          let bytes: Buffer;
          try {
            const opened = await handle.stat({bigint: true});
            if (!opened.isFile() || opened.ino !== entry.ino || opened.size !== BigInt(entry.info.sourceBytes) || opened.mtimeNs !== entry.mtimeNs)
              throw new PdfServiceError("source_changed", 409, "The stored PDF source changed.");
            bytes = await handle.readFile();
          } finally {await handle.close();}
          signal?.throwIfAborted(); await validStamp(entry);
          if (digest(bytes) !== entry.info.sourceSha256) throw new PdfServiceError("source_changed", 409, "The stored PDF source SHA256 differs.");
          return bytes;
        }}, release() {if (!released) {released = true; entry.refs--;}}};
    },
    async remove(id: unknown, token: unknown) {const entry = find(id, token); if (entry.refs) throw new PdfServiceError("source_busy", 409, "PDF source has active jobs."); await remove(entry);},
    sweep,
    async close() {closed = true; await drained; for (const entry of [...entries.values()]) if (!entry.refs) await remove(entry);},
    stats() {return {sources: entries.size, bytes: totalBytes, pendingSources, pendingBytes, ttlMs, maximumSources, maximumBytes};}
  };
}
export type PdfSourceStore = Awaited<ReturnType<typeof createPdfSourceStore>>;
