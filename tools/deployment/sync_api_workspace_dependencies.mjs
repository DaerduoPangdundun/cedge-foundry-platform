import { cp, mkdir, open, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const apiNodeModules = join(root, "apps", "api", "node_modules", "@foundry-platform");
const workspacePackages = ["shared", "notepad-runtime", "agent", "osdk-generator"];

await mkdir(apiNodeModules, { recursive: true });
const releaseLock = await acquireSyncLock(join(apiNodeModules, ".workspace-sync.lock"));
try {
  for (const packageName of workspacePackages) {
    const sourceRoot = join(root, "packages", packageName);
    const sourceDist = join(sourceRoot, "dist");
    const targetRoot = join(apiNodeModules, packageName);
    const targetDist = join(targetRoot, "dist");
    await requireDirectory(sourceDist, `Build packages/${packageName} before syncing API workspace dependencies.`);
    if (await sameLocation(sourceRoot, targetRoot)) continue;
    await mkdir(targetRoot, { recursive: true });
    await replaceDirectoryAtomically(sourceDist, targetDist);
    await cp(join(sourceRoot, "package.json"), join(targetRoot, "package.json"));
  }
} finally {
  await releaseLock();
}

const sourceContractHash = await fileDigest(join(root, "packages", "shared", "dist", "notepad.js"));
const apiContractHash = await fileDigest(join(apiNodeModules, "shared", "dist", "notepad.js"));
if (sourceContractHash !== apiContractHash) {
  throw new Error("API Notepad contract does not exactly match the workspace contract after synchronization.");
}

console.log("API workspace dependencies synchronized; exact Notepad contract match verified.");

async function requireDirectory(path, message) {
  try {
    if ((await stat(path)).isDirectory()) return;
  } catch {
    // Report one stable build instruction below.
  }
  throw new Error(message);
}

async function fileDigest(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

async function replaceDirectoryAtomically(source, target) {
  const suffix = `${process.pid}-${randomUUID()}`;
  const staged = `${target}.staged-${suffix}`;
  const previous = `${target}.previous-${suffix}`;
  await removeDirectory(staged);
  await removeDirectory(previous);
  await cp(source, staged, { recursive: true });
  await requireDirectory(staged, `Workspace dependency staging failed for ${source}.`);
  let movedPrevious = false;
  try {
    if (await exists(target)) {
      await renameWithRetry(target, previous);
      movedPrevious = true;
    }
    await renameWithRetry(staged, target);
  } catch (error) {
    if (!(await exists(target)) && movedPrevious && await exists(previous)) {
      await renameWithRetry(previous, target);
      movedPrevious = false;
    }
    throw error;
  } finally {
    await removeDirectory(staged);
    if (movedPrevious && await exists(target)) await removeDirectory(previous);
  }
}

async function acquireSyncLock(lockPath) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const handle = await open(lockPath, "wx");
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
      return async () => {
        await handle.close();
        await removeFile(lockPath);
      };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const lockStat = await stat(lockPath).catch(() => undefined);
      if (lockStat && Date.now() - lockStat.mtimeMs > 300_000) {
        await removeFile(lockPath);
        continue;
      }
      await delay(100);
    }
  }
  throw new Error("Timed out waiting for the API workspace dependency synchronization lock.");
}

async function renameWithRetry(source, target) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await rename(source, target);
      return;
    } catch (error) {
      if (!["EBUSY", "ENOTEMPTY", "EPERM"].includes(error?.code) || attempt === 39) throw error;
      await delay(100);
    }
  }
}

async function removeDirectory(path) {
  await rm(path, { recursive: true, force: true, maxRetries: 40, retryDelay: 100 });
}

async function removeFile(path) {
  await rm(path, { force: true, maxRetries: 40, retryDelay: 100 });
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function sameLocation(left, right) {
  const [resolvedLeft, resolvedRight] = await Promise.all([
    realpath(left).catch(() => undefined),
    realpath(right).catch(() => undefined)
  ]);
  if (!resolvedLeft || !resolvedRight) return false;
  return process.platform === "win32"
    ? resolvedLeft.toLocaleLowerCase() === resolvedRight.toLocaleLowerCase()
    : resolvedLeft === resolvedRight;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
