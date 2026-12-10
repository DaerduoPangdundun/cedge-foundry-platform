import type { CadPreviewCacheEncoding } from "./bridge_contract.js";
import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, realpath, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve, relative, isAbsolute } from "node:path";

const pools = new Map<string, Promise<CadPreviewArtifactPool>>();
const hex = () => randomBytes(16).toString("hex");
const samePath = (left: string, right: string) => process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
const inside = (root: string, path: string) => { const within = relative(root, path); return !!within && !isAbsolute(within) && !within.startsWith(".."); };

/** Only the two known cache files and their exclusively allocated directory are removed. */
async function removeOwnedEntry(pool: string, entry: string): Promise<void> {
  if (!/^[a-f0-9]{32}$/u.test(entry)) throw new Error("Invalid CAD cache entry");
  const directory = join(pool, entry);
  if (!inside(pool, directory)) throw new Error("CAD cache cleanup escaped its pool");
  try {
    if (!(await lstat(directory)).isDirectory() || (await lstat(directory)).isSymbolicLink()
      || !samePath(await realpath(directory), directory)) return;
    for (const file of ["rows.tmp", "rows.jsonl", "rows.jsonl.gz.tmp", "rows.jsonl.gz"]) {
      const path = join(directory, file);
      try { const info = await lstat(path); if (info.isFile() && !info.isSymbolicLink()) await unlink(path); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    await rmdir(directory);
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

async function pruneDeadPools(base: string): Promise<void> {
  const entries = await readdir(base, { withFileTypes: true });
  for (const entry of entries.slice(0, 256)) {
    const match = /^p([1-9]\d{0,9})_([a-f0-9]{32})$/u.exec(entry.name);
    if (!match || !entry.isDirectory() || entry.isSymbolicLink()) continue;
    try { process.kill(Number(match[1]), 0); continue; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") continue; }
    const directory = join(base, entry.name);
    if (!samePath(await realpath(directory), directory)) continue;
    try {
      const markerPath = join(directory, "owner.json"), markerInfo = await lstat(markerPath);
      if (!markerInfo.isFile() || markerInfo.isSymbolicLink() || markerInfo.size > 4096) continue;
      const marker = JSON.parse(await readFile(markerPath, "utf8"));
      if (marker.kind !== "cad-preview-projection-cache.v1" || marker.pid !== Number(match[1]) || marker.pool !== entry.name) continue;
      for (const child of await readdir(directory, { withFileTypes: true })) {
        if (child.isDirectory() && !child.isSymbolicLink() && /^[a-f0-9]{32}$/u.test(child.name))
          await removeOwnedEntry(directory, child.name);
      }
      if ((await readdir(directory)).every(file => file === "owner.json")) { await unlink(markerPath); await rmdir(directory); }
    } catch { /* Preserve an unknown or inaccessible directory rather than broadening cleanup. */ }
  }
}

export class CadPreviewArtifactEntry {
  readonly path: string;
  readonly temporaryPath: string;
  private users = 0;
  private disposed = false;
  private cleanup: Promise<void> | undefined;
  constructor(readonly token: string, private readonly pool: string, private readonly entry: string,
    private readonly owner?: CadPreviewArtifactPool, readonly encoding?: CadPreviewCacheEncoding) {
    this.path = join(pool, entry, "rows.jsonl"); this.temporaryPath = join(pool, entry, "rows.tmp");
  }
  get gzipPath(): string { return join(this.pool, this.entry, "rows.jsonl.gz"); }
  get gzipTemporaryPath(): string { return join(this.pool, this.entry, "rows.jsonl.gz.tmp"); }
  get available(): boolean { return !this.disposed; }
  retain(bytes: number): void { this.owner?.retain(this, bytes); }
  async use<T>(invoke: () => Promise<T>): Promise<T> {
    if (this.disposed) throw new Error("CAD preview projection was evicted; retry the page");
    this.users++; this.owner?.touch(this);
    try { return await invoke(); }
    finally { this.users--; if (this.disposed && !this.users) this.startCleanup(); }
  }
  dispose(): void { this.disposed = true; this.owner?.forget(this); if (!this.users) this.startCleanup(); }
  private startCleanup(): void {
    this.cleanup ??= removeOwnedEntry(this.pool, this.entry).catch(() => undefined);
  }
  async closed(): Promise<void> { this.dispose(); if (!this.users) await this.cleanup; }
}

export class CadPreviewArtifactPool {
  private readonly retained = new Map<CadPreviewArtifactEntry, number>();
  private bytes = 0;
  private closed = false;
  private constructor(private readonly path: string, private readonly name: string) {}
  static async create(artifactRoot: string): Promise<CadPreviewArtifactPool> {
    await mkdir(artifactRoot, { recursive: true }); const root = await realpath(artifactRoot);
    let base = root;
    for (const name of ["_preview_projection_cache", "v1"]) {
      base = join(base, name); await mkdir(base, { recursive: true }); const info = await lstat(base);
      if (!info.isDirectory() || info.isSymbolicLink() || !inside(root, base) || !samePath(await realpath(base), base))
        throw new Error("CAD preview cache escaped its governed artifact root");
    }
    await pruneDeadPools(base);
    const name = `p${process.pid}_${hex()}`, path = join(base, name); await mkdir(path);
    await writeFile(join(path, "owner.json"), JSON.stringify({ kind: "cad-preview-projection-cache.v1", pid: process.pid, pool: name }), { flag: "wx" });
    return new CadPreviewArtifactPool(path, name);
  }
  async allocate(encoding?: CadPreviewCacheEncoding): Promise<CadPreviewArtifactEntry> {
    if (this.closed) throw new Error("CAD preview cache pool was retired; retry");
    const entry = hex(); await mkdir(join(this.path, entry));
    return new CadPreviewArtifactEntry(`${this.name}/${entry}`, this.path, entry, this, encoding);
  }
  retain(entry: CadPreviewArtifactEntry, bytes: number): void {
    if (this.closed) { entry.dispose(); return; }
    this.forget(entry); this.retained.set(entry, bytes); this.bytes += bytes;
    while (this.bytes > 256 * 1024 * 1024 || this.retained.size > 32) this.retained.keys().next().value!.dispose();
  }
  touch(entry: CadPreviewArtifactEntry): void {
    const bytes = this.retained.get(entry);
    if (bytes !== undefined) { this.retained.delete(entry); this.retained.set(entry, bytes); }
  }
  forget(entry: CadPreviewArtifactEntry): void {
    const bytes = this.retained.get(entry);
    if (bytes !== undefined) { this.bytes -= bytes; this.retained.delete(entry); }
  }
  close(): void { this.closed = true; for (const entry of [...this.retained.keys()]) entry.dispose(); }
}

export async function allocateCadPreviewArtifact(artifactRoot: string, encoding?: CadPreviewCacheEncoding): Promise<CadPreviewArtifactEntry> {
  const key = resolve(artifactRoot); let pool = pools.get(key);
  if (!pool) {
    pool = CadPreviewArtifactPool.create(key); pools.set(key, pool);
    void pool.catch(() => { if (pools.get(key) === pool) pools.delete(key); });
    while (pools.size > 16) {
      const oldest = pools.keys().next().value!, retired = pools.get(oldest)!; pools.delete(oldest);
      void retired.then(value => value.close(), () => undefined);
    }
  }
  return (await pool).allocate(encoding);
}
