import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {lstat, open, readdir, readFile} from "node:fs/promises";
import {dirname, isAbsolute, join, relative} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {performance} from "node:perf_hooks";
import {z} from "zod";
import {buildDrawingDocumentPooledIndex, DRAWING_DOCUMENT_ENGINE_BUNDLE,
  DrawingDocumentCapacityError as SharedCapacityError, type DrawingDocumentBlobStore} from "@foundry-platform/drawing-document-engine";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {DrawingDocumentCapacityError} from "./platform_core_runtime_drawing_document_worker.js";
import {revalidateDrawingDocumentApplicationSourceFence, type DrawingDocumentApplicationSourceFence}
  from "./drawing_document_application_scope.js";

const sha = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const id = z.string().min(1).max(200).refine(value => value.trim() === value);
const namespace = z.string().min(1).max(500).regex(/^[A-Za-z0-9_.\/-]+$/u)
  .refine(value => value.split("/").every(part => part && part !== "." && part !== ".."));
const applicationSchema = z.object({resourceId: id, version: z.number().int().positive(), artifactSha256: digest,
  agentId: id, agentResourceId: id, agentVersion: z.number().int().positive()}).strict();
const authoritySchema = applicationSchema.extend({sourceResourceIds: z.array(id).min(1).max(100)}).strict();
const engineSchema = z.object({packageName: z.literal("@foundry-platform/drawing-document-engine"), version: id,
  packageFilesSha256: digest, bundleSha256: digest, parserProfile: z.string().min(1).max(256),
  workerSha256: digest, geometrySha256: digest}).strict();
const receiptSchema = z.object({schemaVersion: z.literal("foundry-pooled-index-producer-qualification.v1"), ok: z.literal(true),
  scope: z.literal("single-published-application-pooled-index-producer"),
  review: z.object({masterSha256: digest, qualificationSha256: digest}).strict(),
  engine: engineSchema, application: authoritySchema,
  indexSchema: z.literal("drawing-document-index.v2"), storageSchema: z.literal("drawing-document-clip-pool-storage.v2"),
  nativeTextDirectory: z.literal(false), quantityEligible: z.literal(false)}).strict();
type Receipt = z.infer<typeof receiptSchema>;
export type FoundryPooledIndexApplicationAuthority = z.infer<typeof authoritySchema>;
export type FoundryPooledIndexEngineIdentity = z.infer<typeof engineSchema>;
export interface FoundryPooledIndexProducerPolicy {readonly kind: "foundry-pooled-index-producer-policy.v1"}
export type FoundryPooledIndexPolicyLoader = () => Promise<FoundryPooledIndexProducerPolicy | undefined>;
type Runtime = {pythonExecutable: string; memoryLimitMiB: number};
const policies = new WeakMap<FoundryPooledIndexProducerPolicy, {receipt: Receipt; receiptSha256: string; runtime: Runtime}>();

/** Independently inspect the actually resolved public package, never workspace
 * source or a receipt's claimed asset directory. The operator pins this result
 * in a separately reviewed receipt and its SHA in server configuration. */
export async function readFoundryPooledIndexEngineIdentity(): Promise<FoundryPooledIndexEngineIdentity> {
  const entry = createRequire(import.meta.url).resolve("@foundry-platform/drawing-document-engine");
  const root = dirname(dirname(entry)), files: Array<{path: string; sha256: string; sizeBytes: number}> = [];
  let totalBytes = 0;
  const visit = async (directory: string): Promise<void> => {
    const info = await lstat(directory); if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("The pooled engine package is not a fixed regular directory.");
    for (const item of (await readdir(directory, {withFileTypes: true})).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const file = join(directory, item.name);
      if (item.isDirectory()) {await visit(file); continue;}
      if (!item.isFile() || item.isSymbolicLink() || files.length >= 2048) throw new Error("The pooled engine package has unsupported entries.");
      const before = await lstat(file, {bigint: true});
      if (before.size > 32n * 1024n * 1024n || totalBytes + Number(before.size) > 32 * 1024 * 1024) throw new Error("The pooled engine package exceeds its identity budget.");
      const bytes = await readFile(file), after = await lstat(file, {bigint: true});
      if (before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || bytes.length !== Number(before.size))
        throw new Error("The pooled engine package changed during identity verification.");
      totalBytes += bytes.length; files.push({path: relative(root, file).replaceAll("\\", "/"), sha256: sha(bytes), sizeBytes: bytes.length});
    }
  };
  await visit(root); files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const packageBytes = await readFile(join(root, "package.json"));
  const packageJson = JSON.parse(packageBytes.toString("utf8")) as {name?: unknown; version?: unknown};
  if (packageJson.name !== "@foundry-platform/drawing-document-engine" || packageJson.version !== DRAWING_DOCUMENT_ENGINE_BUNDLE.version
    || files.find(file => file.path === "package.json")?.sha256 !== sha(packageBytes)) throw new Error("The pooled engine package identity differs from the loaded bundle.");
  const bundleBytes = await readFile(join(root, "dist/assets/bundle.json"));
  if (!isDeepStrictEqual(JSON.parse(bundleBytes.toString("utf8")), DRAWING_DOCUMENT_ENGINE_BUNDLE)
    || files.find(file => file.path === "dist/assets/bundle.json")?.sha256 !== sha(bundleBytes)) throw new Error("The loaded pooled engine bundle differs from its fixed asset manifest.");
  for (const [name, pin] of Object.entries(DRAWING_DOCUMENT_ENGINE_BUNDLE.assets)) {
    const actual = files.find(file => file.path === "dist/assets/" + name);
    if (!actual || actual.sha256 !== pin.sha256 || actual.sizeBytes !== pin.sizeBytes) throw new Error("A pooled engine asset differs from its actual bundle seal.");
  }
  return engineSchema.parse({packageName: packageJson.name, version: packageJson.version,
    packageFilesSha256: sha(JSON.stringify(files)), bundleSha256: sha(bundleBytes), parserProfile: DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile,
    workerSha256: DRAWING_DOCUMENT_ENGINE_BUNDLE.assets["drawing_document_index_worker.py"].sha256,
    geometrySha256: DRAWING_DOCUMENT_ENGINE_BUNDLE.assets["drawing_document_index_geometry.py"].sha256});
}

async function fixedReceipt(file: string, expectedSha: string): Promise<Buffer> {
  if (!isAbsolute(file) || !digest.safeParse(expectedSha).success || file.includes("\0")) throw new Error("Pooled index qualification requires an absolute operator file and SHA256.");
  const before = await lstat(file, {bigint: true});
  if (!before.isFile() || before.isSymbolicLink() || before.size < 1n || before.size > 65536n) throw new Error("The pooled index qualification is not a bounded regular file.");
  const handle = await open(file, "r");
  try {
    const opened = await handle.stat({bigint: true}), buffer = Buffer.alloc(65537); let count = 0;
    for (;;) {const next = await handle.read(buffer, count, buffer.length - count, null); count += next.bytesRead;
      if (count > 65536) throw new Error("The pooled index qualification exceeds its fixed byte limit."); if (!next.bytesRead) break;}
    const after = await handle.stat({bigint: true}), current = await lstat(file, {bigint: true});
    if (current.isSymbolicLink() || !current.isFile() || [opened, after, current].some(value => value.ino !== before.ino
      || value.dev !== before.dev || value.size !== before.size || value.mtimeNs !== before.mtimeNs) || count !== Number(before.size))
      throw new Error("The pooled index qualification changed during verification.");
    const bytes = buffer.subarray(0, count); if (sha(bytes) !== expectedSha) throw new Error("The pooled index qualification differs from its operator-pinned SHA256."); return bytes;
  } finally {await handle.close();}
}

/** Called once by central service composition. Environment is server-owned,
 * captured before queueing, and never read from HTTP/tool input. Each index
 * checks the file and actual package afresh. Both fields absent preserves v1;
 * half configuration or bad receipts fail closed rather than selecting v1. */
export function createFoundryPooledIndexPolicyLoader(configuration: {
  filePath?: string; sha256?: string; pythonExecutable?: string; memoryLimitMiB?: string;
}): FoundryPooledIndexPolicyLoader {
  const {filePath, sha256: expectedSha, pythonExecutable, memoryLimitMiB} = configuration;
  const runtime = {pythonExecutable: pythonExecutable ?? (process.platform === "win32" ? "python" : "python3"),
    memoryLimitMiB: memoryLimitMiB === undefined ? 192 : Number(memoryLimitMiB)};
  return async () => {
    if (filePath === undefined && expectedSha === undefined) return undefined;
    if (!filePath || !expectedSha || !runtime.pythonExecutable.trim() || runtime.pythonExecutable.includes("\0")
      || !Number.isSafeInteger(runtime.memoryLimitMiB) || runtime.memoryLimitMiB < 128 || runtime.memoryLimitMiB > 512)
      throw new Error("The server pooled index qualification/runtime configuration is incomplete or invalid.");
    const bytes = await fixedReceipt(filePath, expectedSha);
    const receipt = receiptSchema.parse(JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes)));
    if (new Set(receipt.application.sourceResourceIds).size !== receipt.application.sourceResourceIds.length
      || !isDeepStrictEqual(receipt.engine, await readFoundryPooledIndexEngineIdentity()))
      throw new Error("The pooled index qualification does not match the actual engine package and fixed assets.");
    const policy = Object.freeze({kind: "foundry-pooled-index-producer-policy.v1" as const});
    policies.set(policy, {receipt, receiptSha256: expectedSha, runtime: {...runtime}}); return policy;
  };
}

const sourceSchema = z.object({organizationId: id, spaceId: id, actor: id, projectId: id, agentId: id,
  sourceResourceId: id, fileId: id, sourceSha256: digest, pageNumber: z.number().int().min(1).max(500),
  expectedBytes: z.number().int().min(1).max(32 * 1024 * 1024)}).strict();
export type FoundryPooledIndexSource = z.infer<typeof sourceSchema>;
export interface FoundryPooledIndexProduction {readonly kind: "foundry-pooled-index-production.v1"}
type Production = {source: FoundryPooledIndexSource; application: z.infer<typeof applicationSchema>;
  runtime: Runtime; revalidate: () => Promise<void>; namespace: string};
const productions = new WeakMap<FoundryPooledIndexProduction, Production>();

type BuildPhase = "preFence" | "blobWrite" | "postFence" | "otherFence";
type BuildOutcome = "succeeded" | "failed" | "aborted";
type PhaseTiming = {attempts: number; completed: number; failed: number; wallMs: number | null};
/** Operation-local, best-effort wall timings only. No identity or input enters
 * the summary, and neither a broken clock nor a logging failure owns control
 * flow. The unmeasured remainder includes native/IO/codec waits, never CPU. */
function createBuildTiming() {
  let clock: (() => number) | undefined, sink: ((line: string) => void) | undefined;
  try {clock = performance.now.bind(performance);} catch { /* Timing is optional. */ }
  try {sink = console.info.bind(console);} catch { /* Logging is optional. */ }
  let reliable = true, last = 0, active = 0, overlap = false, finished = false;
  const now = (): number | null => {
    try {
      const value = clock?.();
      if (!reliable || typeof value !== "number" || !Number.isFinite(value) || value < last) {reliable = false; return null;}
      last = value; return value;
    } catch {reliable = false; return null;}
  };
  const fresh = (): PhaseTiming => ({attempts: 0, completed: 0, failed: 0, wallMs: 0});
  const phases: Record<BuildPhase, PhaseTiming> = {preFence: fresh(), blobWrite: fresh(), postFence: fresh(), otherFence: fresh()};
  const started = now();
  return {
    async measure<T>(phase: BuildPhase, operation: () => Promise<T>): Promise<T> {
      const item = phases[phase], before = now(); let completed = false;
      item.attempts++; if (++active > 1) overlap = true;
      try {const value = await operation(); completed = true; return value;}
      finally {
        active--; if (completed) item.completed++; else item.failed++;
        const after = now(), duration = before === null || after === null ? null : after - before;
        const sum = duration === null || item.wallMs === null ? null : item.wallMs + duration;
        item.wallMs = sum !== null && Number.isFinite(sum) && sum >= 0 ? sum : null;
      }
    },
    finish(outcome: BuildOutcome): void {
      if (finished) return; finished = true;
      try {
        const ended = now(), totalWallMs = started === null || ended === null ? null : ended - started;
        const measured = Object.values(phases).map(item => item.wallMs);
        const unattributedWallMs = overlap || totalWallMs === null || measured.some(value => value === null) ? null
          : Math.max(0, totalWallMs - measured.reduce<number>((sum, value) => sum + value!, 0));
        const line = JSON.stringify({event: "foundry.pooled_index.phase_timing", schemaVersion: "foundry-pooled-index-operational-timing.v1",
          outcome, clock: reliable ? "available" : "unavailable", accounting: overlap ? "overlapping" : "disjoint",
          totalWallMs, unattributedWallMs, phases});
        if (line.length <= 2048) sink?.(line);
      } catch { /* Telemetry must never replace a build result, error or abort. */ }
    }
  };
}
type BuildTiming = ReturnType<typeof createBuildTiming>;
const authoritySnapshot = (value: unknown) => {const parsed = authoritySchema.parse(value);
  if (new Set(parsed.sourceResourceIds).size !== parsed.sourceResourceIds.length) throw new Error("The current App source authority is ambiguous.");
  return {...parsed, sourceResourceIds: [...parsed.sourceResourceIds].sort()};};

/** Only an existing fresh server App authority may select the pilot. Ordinary
 * Agents and other Apps keep v1. A changed version of the opted-in App refuses;
 * it cannot silently reinterpret the old qualification as a new publication. */
export async function prepareFoundryPooledIndexProduction(options: {
  policy?: FoundryPooledIndexProducerPolicy; source: FoundryPooledIndexSource; blobNamespace: string;
  resolveApplicationAuthority?: () => Promise<FoundryPooledIndexApplicationAuthority | null>;
  revalidateSource: () => Promise<void>; sourceApplicationFence?: DrawingDocumentApplicationSourceFence; signal?: AbortSignal;
}): Promise<FoundryPooledIndexProduction | undefined> {
  const policy = options.policy, source = sourceSchema.parse(options.source), expectedNamespace = namespace.parse(options.blobNamespace);
  const resolveAuthority = options.resolveApplicationAuthority, sourceFence = options.revalidateSource, signal = options.signal,
    combinedFence = options.sourceApplicationFence;
  const freshAuthority = combinedFence === undefined ? resolveAuthority
    : () => revalidateDrawingDocumentApplicationSourceFence(combinedFence, source);
  signal?.throwIfAborted(); if (policy === undefined) return undefined;
  const state = policies.get(policy); if (!state) throw new Error("Pooled index production requires a server-issued qualification policy.");
  if (!freshAuthority) throw new Error("The pooled producer requires fresh current App authority.");
  const current = await freshAuthority(); signal?.throwIfAborted(); if (!current) return undefined;
  const authority = authoritySnapshot(current), {sourceResourceIds: approvedResources, ...approvedApp} = state.receipt.application;
  if (authority.resourceId !== approvedApp.resourceId) return undefined;
  const {sourceResourceIds, ...actualApp} = authority;
  if (!isDeepStrictEqual(actualApp, approvedApp) || source.agentId !== authority.agentId
    || !approvedResources.includes(source.sourceResourceId) || !sourceResourceIds.includes(source.sourceResourceId))
    throw new Error("The current App publication, Agent or source is outside the pooled producer qualification.");
  const revalidate = async () => {signal?.throwIfAborted();
    // Only a real scope-issued fence already contains the post-directory App,
    // actor, Agent and ACL check. Generic callers retain both original ports.
    if (combinedFence === undefined) await sourceFence();
    signal?.throwIfAborted();
    if (!isDeepStrictEqual(authoritySnapshot(await freshAuthority()), authority)) throw new Error("The current pooled App authority changed before storage commit.");
    signal?.throwIfAborted();};
  await revalidate();
  const production = Object.freeze({kind: "foundry-pooled-index-production.v1" as const});
  productions.set(production, {source, application: actualApp, runtime: {...state.runtime}, revalidate, namespace: expectedNamespace}); return production;
}

/** One per admitted operation. Group private body/chunk/inner manifests by the
 * verified owner/source/page/profile. Only the outer root uses the existing
 * tool-result-artifacts collection and its original artifact authority. */
export function createFoundryPooledIndexBlobStore(production: FoundryPooledIndexProduction,
  sourceStore: Pick<PlatformBlobStore, "write" | "stream">, signal?: AbortSignal): DrawingDocumentBlobStore {
  return createPooledIndexBlobStore(production, sourceStore, signal);
}

function createPooledIndexBlobStore(production: FoundryPooledIndexProduction,
  sourceStore: Pick<PlatformBlobStore, "write" | "stream">, signal?: AbortSignal, timing?: BuildTiming): DrawingDocumentBlobStore {
  const state = productions.get(production); if (!state) throw new Error("The pooled store requires a server-issued production handle.");
  const originalWrite = sourceStore.write.bind(sourceStore), originalStream = sourceStore.stream.bind(sourceStore);
  const fence = (phase: BuildPhase) => timing ? timing.measure(phase, state.revalidate) : state.revalidate();
  const source = state.source, ownerDigest = sha(JSON.stringify({...source, application: state.application,
    parserProfile: DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile}));
  const issued = new Set<string>();
  return Object.freeze({async write(input: Parameters<DrawingDocumentBlobStore["write"]>[0]) {
    signal?.throwIfAborted(); const content = Buffer.from(input.content), expectedSha = sha(content), expectedBytes = content.length;
    const metadata = structuredClone(input.metadata), originalCollection = input.collection, mediaType = input.mediaType;
    if (metadata.sourceSha256 !== source.sourceSha256 || metadata.pageNumber !== source.pageNumber
      || Object.keys(metadata).some(key => !["kind", "sourceSha256", "pageNumber"].includes(key))) throw new Error("The pooled write metadata differs from its authorized source.");
    let collection: string;
    if (metadata.kind === "drawing_document_pooled_index" && originalCollection === "tool-result-artifacts" && mediaType === "application/json") collection = originalCollection;
    else if (metadata.kind === "drawing_document_clip_pool_storage" && originalCollection === "clip-pool-body" && mediaType === "application/gzip") collection = ownerDigest + "-b";
    else if (metadata.kind === "drawing_document_clip_pool_storage" && originalCollection === "clip-pool-chunk" && mediaType === "application/gzip") collection = ownerDigest + "-c";
    else if (metadata.kind === "drawing_document_clip_pool_storage" && originalCollection === "tool-result-artifacts" && mediaType === "application/json") collection = ownerDigest + "-m";
    else throw new Error("The pooled writer requested an unsupported artifact role.");
    await fence("preFence"); signal?.throwIfAborted();
    const write = () => originalWrite({collection, content, fileName: "sealed-pdf-pool", mediaType, metadata: {...metadata, ownerBindingSha256: ownerDigest}});
    const blob = await (timing ? timing.measure("blobWrite", write) : write());
    signal?.throwIfAborted(); await fence("postFence"); signal?.throwIfAborted();
    const match = /^(local|s3|oss):\/\/platform-blobs\/(.+)\/([A-Za-z0-9_-]+)\/([a-f0-9]{64})$/u.exec(blob.blobRef);
    if (!match || match[2] !== state.namespace || match[3] !== collection || match[4] !== expectedSha || blob.sha256 !== expectedSha
      || blob.sizeBytes !== expectedBytes || content.length !== expectedBytes || sha(content) !== expectedSha)
      throw new Error("The pooled platform store changed the owned namespace, role or actual write seal.");
    issued.add(blob.blobRef); return {blobRef: blob.blobRef, sha256: blob.sha256, sizeBytes: blob.sizeBytes};
  }, async *stream(ref: string) {
    signal?.throwIfAborted(); if (!issued.has(ref)) throw new Error("The pooled write port cannot read an unissued owner reference.");
    await fence("otherFence"); for await (const piece of originalStream(ref)) {signal?.throwIfAborted(); yield piece;}
    signal?.throwIfAborted(); await fence("otherFence");
  }});
}

/** The caller already owns Foundry's global heavy-worker lease. This direct
 * public builder has no admission queue; no engine instance or nested lease is
 * created. Its original footer and actual-close validation precede outer write. */
export async function buildFoundryPooledIndexAdmitted(options: {production: FoundryPooledIndexProduction;
  blobStore: PlatformBlobStore; loadContent: () => Promise<Buffer>; signal?: AbortSignal}) {
  const {production, blobStore, loadContent, signal} = options, state = productions.get(production);
  if (!state) throw new Error("Pooled index production requires its server-issued operation handle.");
  const timing = createBuildTiming(); let outcome: BuildOutcome = "failed";
  try {
    const store = createPooledIndexBlobStore(production, blobStore, signal, timing);
    const result = await buildDrawingDocumentPooledIndex({sourceSha256: state.source.sourceSha256, pageNumber: state.source.pageNumber,
      expectedBytes: state.source.expectedBytes, loadContent, blobStore: store, maximumConcurrentWrites: 2,
      revalidateSource: () => timing.measure("otherFence", state.revalidate), signal, runtime: {...state.runtime}});
    await timing.measure("otherFence", state.revalidate); signal?.throwIfAborted(); outcome = "succeeded"; return result;
  } catch (error) {
    if (signal?.aborted) outcome = "aborted";
    if (error instanceof SharedCapacityError) throw new DrawingDocumentCapacityError(error.message);
    throw error;
  } finally {timing.finish(outcome);}
}
