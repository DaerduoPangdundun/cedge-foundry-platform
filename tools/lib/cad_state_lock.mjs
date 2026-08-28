import { mkdirSync, openSync, closeSync, readFileSync, writeFileSync, rmSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";

const STALE_LOCK_MS = 6 * 60 * 60 * 1000;

/**
 * Best-effort exclusive lock for batch-runner state files.
 *
 * Two concurrent runs sharing a report directory would otherwise interleave
 * atomic rename-wins writes and silently erase each other's resume progress.
 * The lock is an O_EXCL file holding {pid, at}; a stale lock (dead pid or
 * older than STALE_LOCK_MS) is taken over so crashed runs never wedge the
 * pipeline permanently.
 */
export class StateFileLock {
  #lockPath;
  #log;
  #acquired = false;

  constructor(statePath, log = () => undefined) {
    this.#lockPath = `${statePath}.lock`;
    this.#log = log;
  }

  async acquire() {
    mkdirSync(dirname(this.#lockPath), { recursive: true });
    const deadline = Date.now() + 30_000;
    for (;;) {
      if (this.#tryAcquire()) return;
      if (this.#takeoverIfStale()) return;
      if (Date.now() > deadline) {
        // Never wedge the batch on lock contention: proceed unlocked and say so.
        this.#log(`state lock busy after 30s, proceeding without it: ${this.#lockPath}`);
        return;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
  }

  release() {
    if (!this.#acquired) return;
    try {
      unlinkSync(this.#lockPath);
    } catch {
      // best-effort; stale-lock takeover by another run is acceptable
    }
    this.#acquired = false;
  }

  get held() {
    return this.#acquired;
  }

  #tryAcquire() {
    try {
      const handle = openSync(this.#lockPath, "wx");
      try {
        writeFileSync(handle, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`);
      } finally {
        closeSync(handle);
      }
      this.#acquired = true;
      return true;
    } catch {
      return false;
    }
  }

  #takeoverIfStale() {
    let payload;
    try {
      payload = JSON.parse(readFileSync(this.#lockPath, "utf8"));
    } catch {
      return false;
    }
    const heldAt = Date.parse(payload.at ?? "");
    const expired = Number.isFinite(heldAt) && Date.now() - heldAt > STALE_LOCK_MS;
    const holderAlive = typeof payload.pid === "number" && pidAlive(payload.pid);
    if (!expired && holderAlive) return false;
    try {
      rmSync(this.#lockPath, { force: true });
    } catch {
      return false;
    }
    this.#log(`took over stale state lock (${expired ? "expired" : `dead pid ${payload.pid}`})`);
    return this.#tryAcquire();
  }
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}
