import {createHash, randomUUID} from "node:crypto";
import {mkdir, realpath, open, lstat, unlink, statfs} from "node:fs/promises";
import {join} from "node:path";
import {PdfServiceError} from "./types.js";

export interface PdfArtifactInfo {artifactId: string; name: string; mediaType: string; sha256: string; sizeBytes: number}
interface Entry {info: PdfArtifactInfo; file: string; mtimeNs: bigint; ino: bigint; readers: number; removing: boolean}
export async function createPdfArtifactStore(directory: string, maximumBytes = 2 * 1024 * 1024 * 1024) {
  await mkdir(directory, {recursive: true}); const root = await realpath(directory), entries = new Map<string, Entry>();
  let totalBytes = 0, closed = false;
  let readers = 0, readersDrained = Promise.resolve(), resolveReadersDrain: (() => void) | undefined;
  function releaseReader(entry: Entry) {entry.readers--; readers--; if (!readers) resolveReadersDrain?.();}
  const activeWriters = new Set<() => Promise<void>>(), pendingCreates = new Set<Promise<void>>();
  async function writer(name: string, mediaType: "image/png" | "application/x-ndjson", maximumArtifactBytes: number) {
    if (closed) throw new PdfServiceError("service_closing", 503, "The PDF artifact store is stopping.");
    let createdResolve!: () => void;
    const creating = new Promise<void>(resolve => {createdResolve = resolve;}); pendingCreates.add(creating);
    try {
    const space = await statfs(root, {bigint: true});
    if (space.bavail * space.bsize < BigInt(maximumArtifactBytes) + 512n * 1024n * 1024n)
      throw new PdfServiceError("requires_capacity", 503, "The PDF artifact store needs more free disk space.");
    const artifactId = randomUUID(), file = join(root, artifactId + (mediaType === "image/png" ? ".png" : ".jsonl"));
    if (closed) throw new PdfServiceError("service_closing", 503, "The PDF artifact store is stopping.");
    const handle = await open(file, "wx", 0o600);
    let ino: bigint;
    try {ino = (await handle.stat({bigint: true})).ino;}
    catch (error) {await handle.close().catch(() => {}); throw error;}
    const hash = createHash("sha256"); let sizeBytes = 0, ended = false, committed = false, aborted = false, appendFlight = false;
    let writeFlight: Promise<void> = Promise.resolve();
    async function abort() {
      if (committed || aborted) return; aborted = true; ended = true;
      try {
        await writeFlight.catch(() => {}); await handle.close().catch(() => {});
        const s = await lstat(file, {bigint: true});
        if (s.isFile() && !s.isSymbolicLink() && s.ino === ino) {await unlink(file); totalBytes -= sizeBytes;}
      } finally {activeWriters.delete(abort);}
    }
    activeWriters.add(abort);
    if (closed) {await abort(); throw new PdfServiceError("service_closing", 503, "The PDF artifact store is stopping.");}
    return {
      async append(bytes: Buffer) {
        if (ended || appendFlight) throw new Error("PDF artifact writer is closed or has concurrent writes");
        if (sizeBytes + bytes.length > maximumArtifactBytes || totalBytes + bytes.length > maximumBytes)
          throw new PdfServiceError("requires_capacity", 503, "The PDF artifact byte limit was reached.");
        appendFlight = true; sizeBytes += bytes.length; totalBytes += bytes.length; hash.update(bytes);
        try {writeFlight = handle.writeFile(bytes); await writeFlight;} finally {appendFlight = false;}
      },
      async finish(): Promise<PdfArtifactInfo> {
        if (ended || appendFlight) throw new Error("PDF artifact writer cannot finalize");
        ended = true; await handle.close();
        if (aborted) throw new Error("PDF artifact writer was aborted");
        const s = await lstat(file, {bigint: true});
        if (aborted) throw new Error("PDF artifact writer was aborted");
        if (!s.isFile() || s.isSymbolicLink() || s.ino !== ino || s.size !== BigInt(sizeBytes)) throw new Error("PDF artifact write identity mismatch");
        const info: PdfArtifactInfo = {artifactId, name, mediaType, sha256: hash.digest("hex"), sizeBytes};
        entries.set(artifactId, {info, file, ino, mtimeNs: s.mtimeNs, readers: 0, removing: false}); committed = true; activeWriters.delete(abort); return info;
      }, abort
    };
    } finally {pendingCreates.delete(creating); createdResolve();}
  }
  async function remove(id: string) {
    const entry = entries.get(id); if (!entry) return true; if (entry.readers || entry.removing) return false;
    entry.removing = true;
    try {
      const s = await lstat(entry.file, {bigint: true});
      if (!s.isFile() || s.isSymbolicLink() || s.ino !== entry.ino || s.mtimeNs !== entry.mtimeNs || s.size !== BigInt(entry.info.sizeBytes))
        throw new PdfServiceError("artifact_changed", 409, "The stored PDF artifact changed.");
      await unlink(entry.file); entries.delete(id); totalBytes -= entry.info.sizeBytes; return true;
    } finally {entry.removing = false;}
  }
  return {
    writer,
    async putPng(name: string, bytes: Buffer) {
      if (bytes.length < 24 || bytes.length > 24 * 1024 * 1024 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        || bytes.toString("ascii", 12, 16) !== "IHDR" || !bytes.readUInt32BE(16) || !bytes.readUInt32BE(20)
        || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16_000_000)
        throw new PdfServiceError("invalid_artifact", 502, "The PDF engine returned invalid PNG evidence.");
      const sink = await writer(name, "image/png", 24 * 1024 * 1024);
      try {await sink.append(bytes); return await sink.finish();} catch (error) {await sink.abort(); throw error;}
    },
    async open(id: string) {
      if (closed) throw new PdfServiceError("service_closing", 503, "The PDF artifact store is stopping.");
      const entry = entries.get(id); if (!entry || entry.removing) throw new PdfServiceError("artifact_not_found", 404, "PDF artifact is unavailable.");
      if (!readers) readersDrained = new Promise<void>(resolve => {resolveReadersDrain = resolve;});
      entry.readers++; readers++;
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(entry.file, "r"); const s = await handle.stat({bigint: true});
        if (!s.isFile() || s.ino !== entry.ino || s.size !== BigInt(entry.info.sizeBytes) || s.mtimeNs !== entry.mtimeNs)
          throw new PdfServiceError("artifact_changed", 409, "The stored PDF artifact changed.");
        const stream = handle.createReadStream({autoClose: true});
        stream.once("close", () => releaseReader(entry)); return {info: {...entry.info}, stream};
      } catch (error) {try {await handle?.close();} finally {releaseReader(entry);} throw error;}
    }, remove,
    async close() {closed = true; await Promise.all([...pendingCreates]); await Promise.all([...activeWriters].map(abort => abort())); await readersDrained; for (const id of [...entries.keys()]) await remove(id);},
    stats() {return {artifacts: entries.size, bytes: totalBytes, maximumBytes};}
  };
}
export type PdfArtifactStore = Awaited<ReturnType<typeof createPdfArtifactStore>>;
