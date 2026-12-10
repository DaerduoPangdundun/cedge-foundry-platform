import { cp, mkdir, open, readFile, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
/** Root is injectable only for filesystem fixture controls. Importing this
 * build helper performs no synchronization and never starts the PDF engine. */
export async function syncApiWorkspaceDependencies(workspaceRoot = root, options = {}) {
const apiNodeModules = join(resolve(workspaceRoot), "apps", "api", "node_modules", "@foundry-platform");
const supportedPackages = ["shared", "notepad-runtime", "agent", "osdk-generator", "drawing-document-engine"];
const requested=options.packages??supportedPackages;
const edition = options.edition ?? "commercial";
if (edition !== "public" && edition !== "commercial") throw new Error("API dependency edition must be public or commercial.");
if(!Array.isArray(requested)||!requested.length||requested.some(name=>!supportedPackages.includes(name)))
  throw new Error("Workspace synchronization requires an explicit known package selection.");
const workspacePackages=[...new Set(requested)];
await mkdir(apiNodeModules, { recursive: true });
const releaseLock = await acquireSyncLock(join(apiNodeModules, ".workspace-sync.lock"));
try {
  for (const packageName of workspacePackages) {
    const sourceRoot = join(resolve(workspaceRoot), "packages", packageName);
    const sourceDist = join(sourceRoot, "dist");
    const targetRoot = join(apiNodeModules, packageName);
    const targetDist = join(targetRoot, "dist");
    await requireDirectory(sourceDist, `Build packages/${packageName} before syncing API workspace dependencies.`);
    const engine = packageName === "drawing-document-engine" ? await engineDistribution(sourceDist, edition) : undefined;
    if (await sameLocation(sourceRoot, targetRoot)) continue;
    await mkdir(targetRoot, { recursive: true });
    await replaceDirectoryAtomically(sourceDist, targetDist, apiNodeModules, engine
      ? async staged => { await engineDistribution(staged, edition, engine); } : undefined);
    await cp(join(sourceRoot, "package.json"), join(targetRoot, "package.json"));
    if (engine) await engineDistribution(targetDist, edition, engine);
  }
} finally {
  await releaseLock();
}

if(workspacePackages.includes("shared")){
const sourceContractHash = await fileDigest(join(resolve(workspaceRoot), "packages", "shared", "dist", "notepad.js"));
const apiContractHash = await fileDigest(join(apiNodeModules, "shared", "dist", "notepad.js"));
if (sourceContractHash !== apiContractHash) {
  throw new Error("API Notepad contract does not exactly match the workspace contract after synchronization.");
}
}

console.log(`API workspace dependencies synchronized and verified: ${workspacePackages.join(", ")}.`);
return {packages:workspacePackages};
}

const nativeEngineAssets = ["drawing_document_worker.py", "drawing_document_region_worker.py", "drawing_document_visual_compare_worker.py",
  "drawing_document_page_display_worker.py", "drawing_document_comparison_display_worker.py", "drawing_document_comparison_batch_display_worker.py",
  "drawing_document_index_worker.py", "drawing_document_index_geometry.py"];
const commercialEngineAssets = [...nativeEngineAssets, "drawing_document_ocr_worker.py",
  "drawing_document_ocr_models.json", "drawing_document_ocr_language_qualification.json"];

const nativeCompatibilityShims = new Map([["engine", "AAAA,cAAc,oBAAoB,CAAC"], ["runtime", "AAAA,cAAc,qBAAqB,CAAC"]]
  .flatMap(([name, mappings]) => {
    const reexport = `export * from "./native_${name}.js";\n`;
    const map = JSON.stringify({version: 3, file: `${name}.js`, sourceRoot: "", sources: [`../src/${name}.ts`], names: [], mappings});
    return [[`${name}.js`, [reexport, `${reexport}//# sourceMappingURL=${name}.js.map`]],
      [`${name}.d.ts`, [reexport]], [`${name}.js.map`, [map]]];
  }));

async function assertPublicEngineModules(directory, files) {
  for (const {path, bytes} of files) {
    if (!/(?:^|\/)(?:ocr_|engine\.|runtime\.)/iu.test(path)) continue;
    const matching = nativeCompatibilityShims.get(path);
    if (!matching || bytes > 256) throw new Error("Public PDF engine distribution includes commercial modules.");
    const actual = (await readFile(join(directory, path), "utf8")).replace(/\r\n/gu, "\n");
    if (!matching.some(expected => actual === expected || actual === `${expected}\n`)) {
      throw new Error("Public PDF engine distribution includes commercial modules or a modified native compatibility shim.");
    }
  }
}

async function distributionFiles(directory, prefix = "") {
  const result = [];
  for (const entry of (await readdir(directory, {withFileTypes: true})).sort((a,b) => a.name.localeCompare(b.name))) {
    const name = prefix + entry.name, file = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await distributionFiles(file, name + "/"));
    else if (entry.isFile()) { const bytes = await readFile(file); result.push({path: name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex")}); }
    else throw new Error("The generated PDF engine distribution must contain only ordinary files and directories.");
  }
  return result;
}

async function engineDistribution(directory, edition, expected) {
  const publicEdition = edition === "public";
  const runtime = publicEdition ? "native_runtime" : "runtime";
  const engine = publicEdition ? "native_engine" : "engine";
  const engineAssetNames = [...(publicEdition ? nativeEngineAssets : commercialEngineAssets)].sort();
  const files = await distributionFiles(directory), byPath = new Map(files.map(f => [f.path, f]));
  if (publicEdition) await assertPublicEngineModules(directory, files);
  const bundle = expected?.bundle ?? (await import(pathToFileURL(join(directory, runtime + ".js")).href + "?sync=" + randomUUID())).DRAWING_DOCUMENT_ENGINE_BUNDLE;
  if (bundle?.schemaVersion !== "drawing-document-engine-bundle.v1" || !bundle.assets
    || JSON.stringify(Object.keys(bundle.assets).sort()) !== JSON.stringify(engineAssetNames)) throw new Error("Build the complete sealed PDF engine for the selected edition before synchronization.");
  for (const name of ["index.js", "index.d.ts", engine + ".js", engine + ".d.ts", runtime + ".js", runtime + ".d.ts"])
    if (!byPath.has(name)) throw new Error(`Build the PDF engine JavaScript and declarations before synchronization: ${name}`);
  const assetFiles = files.filter(f => f.path.startsWith("assets/")).map(f => f.path.slice(7)).sort();
  if (JSON.stringify(assetFiles) !== JSON.stringify([...engineAssetNames, "bundle.json"].sort())) throw new Error("The generated PDF engine contains missing or unsealed assets.");
  for (const [name, seal] of Object.entries(bundle.assets)) {
    const actual = byPath.get("assets/" + name);
    if (actual?.sha256 !== seal.sha256 || actual?.bytes !== seal.sizeBytes) throw new Error(`PDF engine asset seal changed: ${name}`);
  }
  const declared = JSON.parse(await readFile(join(directory, "assets", "bundle.json"), "utf8"));
  if (JSON.stringify(declared) !== JSON.stringify(bundle)) throw new Error("The generated PDF engine bundle descriptor changed.");
  if (expected && JSON.stringify(files) !== JSON.stringify(expected.files)) throw new Error("The synchronized PDF engine distribution differs from its build input.");
  return {bundle, files};
}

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

function ownedTarget(path, boundary) {
  const normalized = process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
  const base = process.platform === "win32" ? resolve(boundary).toLowerCase() : resolve(boundary);
  if (!normalized.startsWith(base + sep)) throw new Error("Workspace synchronization target escaped its API dependency directory.");
}

async function replaceDirectoryAtomically(source, target, boundary, validateStaged) {
  const suffix = `${process.pid}-${randomUUID()}`;
  const staged = `${target}.staged-${suffix}`;
  const previous = `${target}.previous-${suffix}`;
  ownedTarget(target, boundary);
  await removeDirectory(staged, boundary);
  await removeDirectory(previous, boundary);
  await cp(source, staged, { recursive: true });
  await requireDirectory(staged, `Workspace dependency staging failed for ${source}.`);
  let movedPrevious = false;
  try {
    if (validateStaged) await validateStaged(staged);
    if (await exists(target)) {
      await renameWithRetry(target, previous, boundary);
      movedPrevious = true;
    }
    await renameWithRetry(staged, target, boundary);
  } catch (error) {
    if (!(await exists(target)) && movedPrevious && await exists(previous)) {
      await renameWithRetry(previous, target, boundary);
      movedPrevious = false;
    }
    throw error;
  } finally {
    await removeDirectory(staged, boundary);
    if (movedPrevious && await exists(target)) await removeDirectory(previous, boundary);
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

async function renameWithRetry(source, target, boundary) {
  ownedTarget(source, boundary); ownedTarget(target, boundary);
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

async function removeDirectory(path, boundary) {
  ownedTarget(path, boundary);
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--edition")) {
    throw new Error("Usage: node tools/deployment/sync_api_workspace_dependencies.mjs [--edition public|commercial]");
  }
  await syncApiWorkspaceDependencies(root, { edition: args[1] });
}
