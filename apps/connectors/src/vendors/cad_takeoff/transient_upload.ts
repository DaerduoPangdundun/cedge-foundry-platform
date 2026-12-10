import {createLimitedDispatch} from "./bridge_process.js";
import {createCadNativePreviewSessions} from "./bridge_preview_sessions.js";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createGunzip } from "node:zlib";
import { normalizeCadProjectUnitPolicy, type CadProjectUnitPolicy } from "#shared/projects";
import { cadBinarySceneCompletenessScope, decodeCadSceneArtifact } from "./scene_binary_artifact.js";
import { mkdtemp, mkdir, writeFile, rename, rm, realpath, lstat, opendir, statfs } from "node:fs/promises";
import {createReadStream} from "node:fs";
import { join, extname, resolve, dirname, basename } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createCadNativeRuntimeProcessDispatch, createCadNativeDwgDispatch, createCadNativeProductionDispatch, type CadBridgeDispatch } from "./bridge.js";
import { cadProducerSceneVersion, normalizeCadProducerConfig, type CadTakeoffConnectorServiceConfig } from "./service_config.js";
import { createCadTakeoffConnectorServiceRuntime, objectRefFor } from "./service.js";
import { cadWallSnapshotPreview } from "./service_drawing_projection.js";
import type { DataConnectionConnectorPreviewRecordsResponse, DataConnectionSourcePreviewRequest } from "#shared/data-connection";
import { CAD_SCENE_PAYLOAD_METADATA_FIELDS, cadScenePayloadMetadata, cadPartialScenePayloadMetadata,
  cadPartialSceneSourceError } from "../../../../../packages/shared/src/domains/agents/agents_cad_scene.js";
import {buildingModelSourceRequest,resolveBuildingModelSource,MODEL_SOURCE_FIELDS} from "./modeling/source.js";
import {compileBuildingModelFromSource} from "./modeling/compiler.js";
import {BuildingModelError} from "./modeling/contract.js";
import {writeBuildingModelPreview} from "./modeling/http.js";
import {cadExecutionContext,cadExecutionRequest,cadExecutionRemainingMs,withCadHttpExecution,normalizeCadSourceDisplayRequest} from "./bridge_execution.js";
import type {CadCompleteQuantityIdentity,CadCompleteQuantityConsumer} from "./service_complete_quantity.js";
import type {CadCompleteAreaExportOutput} from "./service_complete_area.js";
import type {CadSourceLayoutViewResult} from "./service_source_view_candidates.js";
import {parseTransientSourceViewInput,CAD_SOURCE_VIEW_IDENTITY_PATH,CAD_SOURCE_VIEW_CANDIDATES_PATH,type TransientSourceViewInput} from "./transient_source_views.js";
import {handleTransientSourceViewHttp} from "./transient_source_view_http.js";
import {CAD_SOURCE_SESSIONS_PATH,createCadHttpSourceSessions} from "./transient_source_sessions.js";
import { cadMultipartReservation, stageCadMultipart, type StagedCadUpload } from "./transient_source_upload.js";
import {CAD_AREA_IDENTITY_PATH,CAD_AREA_EXPORT_PATH,cleanAreaExportMetadata,type TransientAreaIdentityInput,type TransientAreaExportInput} from "./transient_area_export.js";
import {cadProjectUnitPolicyIdentity} from "./service_project_units.js";
import {CAD_QUANTITY_IDENTITY_PATH,CAD_QUANTITY_EXPORT_PATH,parseQuantitySourceInput,cleanQuantityIdentity,cleanQuantityExportMetadata,equalQuantityIdentity,writeQuantityChunks,endQuantityResponse,type TransientQuantityIdentityInput,type TransientQuantityExportInput} from "./transient_quantity_export.js";


const CAD_SOURCE_MAX_BYTES = 5 * 1024 * 1024;
const CAD_PROJECT_FILE_MAX_BYTES = 200 * 1024 * 1024;
const CAD_SOURCE_TTL_MS = 15 * 60 * 1000;
const CAD_TRANSIENT_SOURCE_LIMIT = 10;

type TransientCadSource = {
  sourceToken: string; sourceSha256: string; sourceBytes: number; sourceFileName: string;
  identityKey:string;ownerId:string;
  inflight:number;quantityOperations:Set<AbortController>;
  revoked?:boolean;removing?:Promise<void>;
  root: string; artifactRoot: string; file: string; expiresAt: number; work: Promise<void>;
  runtime: ReturnType<typeof createCadTakeoffConnectorServiceRuntime>;
  alternateDisplayRuntime?: ReturnType<typeof createCadTakeoffConnectorServiceRuntime>;
};

async function readBoundedRequest(request: IncomingMessage, maxBytes: number) {
  const chunks: Buffer[] = []; let size = 0;
  const declaredBytes = Number(request.headers["content-length"]);
  if (Number.isSafeInteger(declaredBytes) && declaredBytes > maxBytes) {
    request.resume();
    throw new Error("request_too_large");
  }
  try {
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      const bytes = Buffer.from(chunk); size += bytes.length;
      if (size > maxBytes) throw new Error("request_too_large");
      chunks.push(bytes);
    }
  } catch (error) {
    // Return a controlled rejection and drain without retaining any more bytes.
    // Destroying the request here races the 413 and the next pooled upload.
    request.resume();
    throw error;
  }
  return Buffer.concat(chunks);
}


async function safeTemporaryCadRoot(root: string, parent: string): Promise<boolean> {
  if (dirname(resolve(root)) !== parent || !/^cad-session-[A-Za-z0-9]+$/u.test(basename(root))) return false;
  try { const info = await lstat(root); return (await realpath(parent)) === parent && (await realpath(root)) === resolve(root)
    && info.isDirectory() && !info.isSymbolicLink(); } catch { return false; }
}

function previewRow(response: DataConnectionConnectorPreviewRecordsResponse): Record<string, unknown> | undefined {
  const values = response.rows[0];
  return values ? Object.fromEntries(response.fields.map((field, index) => [field.name, values[index]])) : undefined;
}

class CadIncompleteSceneError extends BuildingModelError {
  readonly partialReasonSha256: string;
  constructor(readonly metadata: NonNullable<ReturnType<typeof cadPartialScenePayloadMetadata>>) {
    super("cad_scene_incomplete", "The native scene has incomplete source coverage; complete-scene delivery is unavailable.", 422);
    this.partialReasonSha256 = createHash("sha256").update(metadata.sceneError).digest("hex");
  }
}

async function readBinaryScene(source: TransientCadSource, projectUnitPolicy: CadProjectUnitPolicy | null, allowPartialDisplay = false,
  indexedDelivery = false, runtime = source.runtime) {
  const preview = async (table: string, fieldNames: string[], filters?: Record<string, string>) => {
    const result = await runtime.previewRecords!({
      connectorId: "connector-cad-takeoff-open-source",
      sourceTypeId: "cad-drawing-open-source",
      operation: "previewRecords",
      config: { projectUnitPolicy },
      objectRef: objectRefFor(source.file, table as Parameters<typeof objectRefFor>[1]),
      limit: 1,
      fieldNames,
      ...(filters ? { filters } : {})
    });
    if (!result.ok) throw new Error(`CAD ${table} preview is unavailable: ${result.diagnostics.map(item=>item.message).join("; ")}`);
    return previewRow(result);
  };
  // Indexed delivery can validate partial coverage from the native payload.
  // The drawing row is needed by callers using the inline display contract.
  const drawing = allowPartialDisplay && !indexedDelivery ? await preview("drawings", []) : undefined;
  if (allowPartialDisplay && !indexedDelivery && (!drawing || drawing.sha256 !== source.sourceSha256))
    throw new Error("CAD scene source identity mismatch");
  let completenessScope = cadBinarySceneCompletenessScope(drawing?.sceneCompletenessScope);
  const readMetadata = (value: unknown) => cadScenePayloadMetadata(value)
    ?? (allowPartialDisplay ? cadPartialScenePayloadMetadata(value) : null);
  let complete = drawing?.sceneComplete === "true" || drawing?.sceneComplete === true;
  let sceneError = String(drawing?.sceneError ?? "");
  const partial = allowPartialDisplay && (drawing?.sceneComplete === "false" || drawing?.sceneComplete === false)
    && cadPartialSceneSourceError(drawing.sceneError);
  if (partial && drawing?.sceneCompletenessScope === undefined) throw new Error("Partial CAD scene scope is unavailable");
  let encoded = (complete && sceneError === "" || partial) && drawing?.sceneEncoding === "gzip+base64"
    && typeof drawing.sceneData === "string" ? drawing.sceneData : "";
  let compressedBytes = Number(drawing?.sceneCompressedBytes) || 0;
  let uncompressedBytes = Number(drawing?.sceneUncompressedBytes) || 0;
  let assembledMetadata: ReturnType<typeof readMetadata> = null;
  if (!encoded) {
    if (drawing && !String(drawing.sceneError ?? "").startsWith("complete scene exceeds transport limit:")) {
      throw new Error(String(drawing.sceneError ?? "Complete CAD scene is unavailable"));
    }
    const assemble = async (readChunk: (index: number) => Promise<Record<string, unknown> | undefined>) => {
      const chunks: string[] = [];
      let metadata: Record<string, unknown> | undefined;
      let offset = 0;
      for (let index = 0; ; index += 1) {
        const chunk = await readChunk(index);
        if (!chunk || typeof chunk.data !== "string" || !chunk.data
          || chunk.sourceSha256 !== source.sourceSha256 || chunk.encoding !== "gzip+base64"
          || !Number.isSafeInteger(Number(chunk.chunkCount)) || Number(chunk.chunkCount) < 1 || Number(chunk.chunkCount) > 512
          || Number(chunk.chunkIndex) !== index || Number(chunk.chunkOffset) !== offset
          || Number(chunk.chunkBytes) !== chunk.data.length
          || createHash("sha256").update(chunk.data).digest("hex") !== chunk.chunkSha256) {
          throw new Error("CAD scene payload chunk is unavailable or inconsistent");
        }
        if (!readMetadata(chunk)) {
          const partialMetadata = !allowPartialDisplay && index === 0 ? cadPartialScenePayloadMetadata(chunk) : null;
          if (partialMetadata) throw new CadIncompleteSceneError(partialMetadata);
          throw new Error("CAD scene payload chunk is unavailable or inconsistent");
        }
        metadata ??= chunk;
        const chunkScope = cadBinarySceneCompletenessScope(chunk.sceneCompletenessScope);
        if (cadBinarySceneCompletenessScope(metadata.sceneCompletenessScope) !== chunkScope
          || (drawing?.sceneCompletenessScope !== undefined && completenessScope !== chunkScope)) {
          throw new Error("CAD scene payload completeness scope changed between chunks");
        }
        completenessScope = chunkScope;
        for (const field of CAD_SCENE_PAYLOAD_METADATA_FIELDS) {
          if (chunk[field] !== metadata[field]) throw new Error("CAD scene payload metadata changed between chunks");
        }
        chunks.push(chunk.data);
        offset += chunk.data.length;
        if (index + 1 === Number(chunk.chunkCount)) break;
        if (index + 1 > 512) throw new Error("CAD scene payload exceeds chunk limit");
      }
      const payload = chunks.join("");
      if (!metadata || payload.length !== Number(metadata.encodedBytes)
        || createHash("sha256").update(payload).digest("hex") !== metadata.encodedSha256) {
        throw new Error("CAD scene payload digest is inconsistent");
      }
      return { payload, metadata };
    };
    const assembled = indexedDelivery && projectUnitPolicy === null && runtime.readScenePayloadRows
      ? await runtime.readScenePayloadRows({ objectRef: objectRefFor(source.file, "scene_payload_chunks"), sourceSha256: source.sourceSha256 }, assemble)
        .catch(error => {
          if (error instanceof CadIncompleteSceneError) throw error;
          throw new Error(`CAD scene_payload_chunks preview is unavailable: ${error instanceof Error ? error.message : String(error)}`, {cause:error});
        })
      : await assemble(index => preview("scene_payload_chunks", [], {
        sourceSha256: source.sourceSha256,
        chunkIndex: String(index)
      }));
    encoded = assembled.payload;
    const { metadata } = assembled;
    compressedBytes = Math.floor(encoded.length * 3 / 4);
    uncompressedBytes = Number(metadata.rawBytes) || 0;
    assembledMetadata = readMetadata(metadata);
    if (!assembledMetadata) throw new Error("CAD scene payload metadata is unavailable or inconsistent");
    complete = assembledMetadata.sceneComplete;
    sceneError = assembledMetadata.sceneError;
  }
  const counts = {
    modelEntityCount: assembledMetadata?.modelEntityCount ?? (Number(drawing?.sceneModelEntityCount) || 0),
    reachableEntityCount: assembledMetadata?.reachableEntityCount ?? (Number(drawing?.sceneReachableEntityCount) || 0),
    layerCount: assembledMetadata?.layerCount ?? (Number(drawing?.sceneLayerCount) || 0),
    blockCount: assembledMetadata?.blockCount ?? (Number(drawing?.sceneBlockCount) || 0),
  };
  if (!complete && (!Object.values(counts).every(value => Number.isSafeInteger(value) && value >= 0)
    || counts.modelEntityCount < 1 || counts.layerCount < 1 || counts.reachableEntityCount < counts.modelEntityCount))
    throw new Error("Partial CAD scene has no available source geometry");
  if (!complete && !assembledMetadata && (!["sceneModelEntityCount", "sceneReachableEntityCount", "sceneLayerCount",
    "sceneBlockCount", "sceneCompressedBytes", "sceneUncompressedBytes"].every(field =>
      (typeof drawing?.[field] === "string" || typeof drawing?.[field] === "number") && drawing?.[field] !== ""
      && Number.isSafeInteger(Number(drawing?.[field])) && Number(drawing?.[field]) >= 0)
    || drawing?.drawingId !== `cad-drawing:${source.sourceSha256.slice(0, 32)}`
    || !["cad-scene.v1", "cad-scene.v2"].includes(String(drawing?.sceneVersion))))
    throw new Error("Partial CAD scene identity, protocol or coverage counts are inconsistent");
  if (!complete && (encoded.length > 256 * 1024 * 1024 || uncompressedBytes < 1 || uncompressedBytes > 512 * 1024 * 1024))
    throw new Error("Partial CAD scene exceeds its payload size policy");
  const content = decodeCadSceneArtifact(encoded);
  if (assembledMetadata) {
    const decoder = createGunzip(), rawHash = createHash("sha256");
    let rawBytes = 0;
    try {
      decoder.end(content);
      for await (const chunk of decoder) {
        rawBytes += chunk.length;
        if (rawBytes > assembledMetadata.rawBytes) throw new Error("CAD scene exceeds its declared raw payload size");
        rawHash.update(chunk);
      }
      if (rawBytes !== assembledMetadata.rawBytes || rawHash.digest("hex") !== assembledMetadata.rawSha256)
        throw new Error("CAD scene raw payload size or digest is inconsistent");
    } finally { decoder.destroy(); }
  }
  if (!complete && !assembledMetadata && compressedBytes !== content.length)
    throw new Error("Partial CAD scene payload size is inconsistent");
  return {
    content,
    metadata: {
      drawingId: assembledMetadata?.drawingId ?? String(drawing?.drawingId ?? ""),
      sourceSha256: source.sourceSha256,
      sceneVersion: assembledMetadata?.sceneVersion ?? String(drawing?.sceneVersion ?? "cad-scene.v1"),
      completenessScope,
      complete,
      ...(complete ? {} : { partialReasonCode: "incomplete_source_geometry",
        partialReasonSha256: createHash("sha256").update(sceneError).digest("hex") }),
      ...counts,
      compressedBytes: content.length || compressedBytes,
      uncompressedBytes
    }
  };
}

/** One registered-source owner shared by HTTP and trusted CAD MCP adapters. */
export interface CadTransientSourceHandler {
  (request:IncomingMessage,response:ServerResponse):Promise<boolean>;
  registerSource(input:{fileName:string;content:Uint8Array;sourceSha256?:string},signal?:AbortSignal,access?:CadSourcePortAccess):Promise<Record<string,unknown>>;
  querySource(input:CadSourceEntityQuery,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<Record<string,unknown>>;
  readCompleteQuantityIdentity(input:TransientQuantityIdentityInput,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<CadCompleteQuantityIdentity>;
  exportCompleteQuantity<T>(input:TransientQuantityExportInput,consume:CadCompleteQuantityConsumer<T>,signal?:AbortSignal,access?:CadSourcePortAccess,afterRuntimeValidation?:()=>Promise<void>):Promise<T>;
  readCompleteAreaIdentity(input:TransientAreaIdentityInput,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<CadCompleteQuantityIdentity>;
  exportCompleteArea<T>(input:TransientAreaExportInput,consume:(output:CadCompleteAreaExportOutput)=>Promise<T>,signal?:AbortSignal,access?:CadSourcePortAccess,afterRuntimeValidation?:()=>Promise<void>):Promise<T>;
  readSourceLayoutViewIdentity(input:TransientQuantityIdentityInput,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<CadCompleteQuantityIdentity>;
  readSourceLayoutViewCandidates(input:TransientSourceViewInput,authorize:()=>Promise<void>,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<CadSourceLayoutViewResult>;
  releaseSource(sourceToken:string,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<Record<string,unknown>>;
  modelFromSource(input:unknown,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<Record<string,unknown>>;
  releaseOwner(ownerId:string):Promise<void>;
  close():Promise<void>;
}
export interface CadSourcePortAccess {ownerId?:string;maxSourceBytes?:number;nativePreviewSession?:true}
export interface CadSourceEntityQuery {sourceToken:string;sourceSha256:string;limit?:number;offset?:number;expectedSnapshotId?:string;includeGeometry?:boolean;
  filters?:{entityId?:string;handle?:string;entityType?:string;layer?:string}}
export function createTransientCadUploadHandler(config: CadTakeoffConnectorServiceConfig, testBridge?: CadBridgeDispatch, options:{modelingEnabled?:boolean;scratchMaxBytes?:number;scratchReserveBytes?:number;runtimeFactory?:typeof createCadTakeoffConnectorServiceRuntime}={}):CadTransientSourceHandler {
  config = normalizeCadProducerConfig(config);
  const nativeSingle = createCadNativeRuntimeProcessDispatch({ executablePath: config.nativeRuntimePath, timeoutMs: config.timeoutMs, maxConcurrentProcesses: config.maxConcurrentBridges ?? 2, maxQueuedRequests: config.maxQueuedRequests });
  const previewSessions = testBridge ? undefined : createCadNativePreviewSessions({
    executablePath: config.nativeRuntimePath, timeoutMs: config.timeoutMs,
    maxWorkers: Math.min(2, config.maxConcurrentBridges ?? 2)
  }, nativeSingle);
  const native = previewSessions?.dispatch ?? nativeSingle;
  const routedBridge = testBridge ?? createCadNativeProductionDispatch({native,
    nativeDwg: createCadNativeDwgDispatch({native, prepareNativePreview: previewSessions?.prepare,
      ac1018InlineProducer: config.ac1018InlineProducer, nativeExecutablePath: config.nativeRuntimePath,
      timeoutMs: config.timeoutMs, maxConcurrentConversions: config.maxConcurrentBridges ?? 2,
      maxQueuedRequests: config.maxQueuedRequests})});
  // Only explicit limits add a handler-wide route budget. DWG keeps the raw native
  // dispatch internally, so it never reacquires its own outer workflow slot.
  const bridge = config.maxConcurrentBridges !== undefined || config.maxQueuedRequests !== undefined
    ? createLimitedDispatch(config.maxConcurrentBridges ?? 2, routedBridge, {timeoutMs:config.timeoutMs,maxQueuedRequests:config.maxQueuedRequests}) : routedBridge;
  // Trusted service policy, never request fields. This is a preflight budget, not an OS quota.
  const scratchMaxBytes = options.scratchMaxBytes ?? 1024 * 1024 * 1024;
  const scratchReserveBytes = options.scratchReserveBytes ?? 64 * 1024 * 1024;
  if (!Number.isSafeInteger(scratchMaxBytes) || scratchMaxBytes < 1 || !Number.isSafeInteger(scratchReserveBytes) || scratchReserveBytes < 0) throw new Error("Invalid CAD scratch storage policy.");
  const ownedRoots = new Set<string>(), stagingRoots = new Set<string>();
  const stagedRegistrations = new Set<Promise<unknown>>();
  let parentPromise: Promise<string> | undefined;
  const scratchParent = () => {
    if (parentPromise) return parentPromise;
    const attempt = (async () => {
    await mkdir(config.artifactRoot, {recursive:true}); const artifact = await realpath(config.artifactRoot);
    const target = join(artifact, "_transient_sources"); await mkdir(target, {recursive:true}); const parent = await realpath(target);
    if (dirname(parent) !== artifact || basename(parent) !== "_transient_sources") throw new BuildingModelError("cad_scratch_identity", "CAD scratch parent identity is invalid.", 503);
    return parent;
    })();
    parentPromise = attempt;
    void attempt.catch(() => { if (parentPromise === attempt) parentPromise = undefined; });
    return attempt;
  };
  const directoryBytes = async (directory: string, budget: {entries:number}, depth = 0): Promise<number> => {
    try {
    if (depth > 8) throw new BuildingModelError("cad_scratch_capacity", "CAD scratch admission scan depth exceeds its bounded budget.", 507);
    let total = 0;
    for await (const item of await opendir(directory)) {
      if (++budget.entries > 4096) throw new BuildingModelError("cad_scratch_capacity", "CAD scratch admission scan exceeds its bounded budget.", 507);
      const path = join(directory, item.name), info = await lstat(path);
      if (info.isSymbolicLink()) throw new BuildingModelError("cad_scratch_identity", "CAD scratch entry identity changed.", 503);
      total += info.isDirectory() ? await directoryBytes(path, budget, depth + 1) : info.size; if (total > scratchMaxBytes) break;
    } return total;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT")
        throw new BuildingModelError("cad_scratch_busy", "CAD scratch artifacts changed during admission; retry registration.", 503);
      if ((error as NodeJS.ErrnoException)?.code === "ENOTDIR")
        throw new BuildingModelError("cad_scratch_identity", "CAD scratch entry type changed during admission.", 503);
      throw error;
    }
  };
  const checkScratch = async () => {
    const parent = await scratchParent(); let used = 0; const budget = {entries:0};
    try {
      const info = await lstat(parent);
      if ((await realpath(parent)) !== parent || !info.isDirectory() || info.isSymbolicLink())
        throw new BuildingModelError("cad_scratch_identity", "CAD scratch parent identity changed.", 503);
    } catch { throw new BuildingModelError("cad_scratch_identity", "CAD scratch parent identity is unavailable or changed.", 503); }
    // Only this handler's allocated roots; no orphan discovery or deletion.
    for (const root of [...ownedRoots]) {
      if (!await safeTemporaryCadRoot(root, parent)) throw new BuildingModelError("cad_scratch_identity", "CAD scratch root identity changed.", 503);
      // A staging root's bytes are already included in the live reservation.
      if (!stagingRoots.has(root)) used += await directoryBytes(root, budget);
    }
    const free = await statfs(parent, {bigint:true});
    if (used + reservedSourceBytes + scratchReserveBytes > scratchMaxBytes || free.bavail * free.bsize < BigInt(reservedSourceBytes + scratchReserveBytes))
      throw new BuildingModelError("cad_scratch_capacity", "CAD scratch disk capacity is insufficient; release unused sources or provide governed disk capacity.", 507);
    return parent;
  };
  const admitScratch = async (signal: AbortSignal | undefined): Promise<string> => {
    // A live query can replace an artifact while the capacity scan reads it.
    for (const waitMs of [50, 150]) {
      signal?.throwIfAborted();
      try {
        return await checkScratch();
      } catch (error) {
        if (!(error instanceof BuildingModelError) || error.code !== "cad_scratch_busy") throw error;
        await delay(waitMs, undefined, { signal });
      }
    }
    signal?.throwIfAborted();
    return checkScratch();
  };
  const sourcesByToken = new Map<string, TransientCadSource>();
  // The closed capability vocabulary has two selections, empty and explicit opacity.
  // Keep both caches source-local so one request cannot change another request's parser.
  const displayRuntime = (source: TransientCadSource, capabilities: CadTakeoffConnectorServiceConfig['sourceDisplayCapabilities']) => {
    if (JSON.stringify(capabilities ?? []) === JSON.stringify(config.sourceDisplayCapabilities ?? [])) return source.runtime;
    source.alternateDisplayRuntime ??= (options.runtimeFactory ?? createCadTakeoffConnectorServiceRuntime)({
      ...config, sourceRoot: source.root, artifactRoot: source.artifactRoot, persistentAgentCache: true,
      sourceDisplayCapabilities: capabilities
    }, {bridge});
    return source.alternateDisplayRuntime;
  };
  const tokenByIdentity = new Map<string, string>();
  let active = 0;
  let reservedSourceBytes=0;
  let closed=false;const operations=new Set<AbortController>();

  const removeSource = (source: TransientCadSource) => {
    source.revoked=true;
    if(tokenByIdentity.get(source.identityKey)===source.sourceToken)tokenByIdentity.delete(source.identityKey);
    source.removing??=(async()=>{
      for(const operation of source.quantityOperations)operation.abort();
      await source.work.catch(() => undefined);
      await previewSessions?.release(source.root);
      if(await safeTemporaryCadRoot(source.root,await scratchParent())){
        await rm(source.root,{recursive:true,force:true});
        ownedRoots.delete(source.root);
      }
      sourcesByToken.delete(source.sourceToken);
    })().catch(error=>{source.removing=undefined;throw error;});
    return source.removing;
  };
  const releaseOwner=async(ownerId:string)=>{
    await Promise.all([...sourcesByToken.values()].filter(source=>source.ownerId===ownerId).map(removeSource));
  };
  const httpSourceSessions=createCadHttpSourceSessions(releaseOwner,CAD_SOURCE_TTL_MS);
  const expireSources = async () => {
    const now = Date.now();
    await Promise.all([...sourcesByToken.values()].filter(source => (source.revoked||source.expiresAt<=now)&&source.inflight===0).map(removeSource));
  };
  const sourceExpiryTimer=setInterval(()=>{void Promise.all([expireSources(),httpSourceSessions.expire()]).catch(()=>undefined);},60000);sourceExpiryTimer.unref();
  const runForSource = <T>(source: TransientCadSource, task: () => Promise<T>) => {
    source.inflight++;
    const scheduled = source.work.then(task, task);
    const tracked=scheduled.finally(()=>{source.inflight--;});
    source.work = tracked.then(() => undefined, () => undefined);
    return tracked;
  };
  const owner=(access?:CadSourcePortAccess)=>access?.ownerId??"http";
  const publicSource=(source:TransientCadSource)=>({sourceToken:source.sourceToken,sourceSha256:source.sourceSha256,sourceBytes:source.sourceBytes,fileName:source.sourceFileName,expiresAt:new Date(source.expiresAt).toISOString()});
  const lookup=(token:string,access?:CadSourcePortAccess)=>{const source=sourcesByToken.get(token);if(!source||source.revoked||source.ownerId!==owner(access)||source.expiresAt<=Date.now())throw new BuildingModelError("cad_model_source_expired","CAD source reference expired or is unknown.",410);source.expiresAt=Date.now()+CAD_SOURCE_TTL_MS;return source;};
  const runBudget=async<T>(signal:AbortSignal|undefined,task:(signal:AbortSignal)=>Promise<T>):Promise<T>=>{
    if(closed)throw new BuildingModelError("cad_source_closed","CAD source owner is closed.",503);
    if(active>=2)throw new BuildingModelError("cad_model_busy","CAD source worker is busy. Retry shortly.",429);
    const controller=new AbortController();operations.add(controller);active++;
    const combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    try{combined.throwIfAborted();await expireSources();const execution=cadExecutionRequest({operation:"probe",sourceRoot:"",artifactRoot:"",signal:combined},config.timeoutMs);
      return await cadExecutionContext.run(execution,()=>task(combined));}
    finally{active--;operations.delete(controller);}
  };
  const sourceExtension = (fileName: string) => {
    const extension = extname(fileName).toLowerCase();
    if (!fileName || fileName.length > 240 || /[\\/\u0000-\u001f]/u.test(fileName) ||
      ![".dwg", ".dxf"].includes(extension)) {
      throw new BuildingModelError("cad_source_invalid", "An original DWG or DXF file name is required.");
    }
    return extension;
  };

  const reuseSource = (identityKey: string) => {
    const token = tokenByIdentity.get(identityKey);
    const prior = token ? sourcesByToken.get(token) : undefined;
    if (!prior) return undefined;
    prior.expiresAt = Date.now() + CAD_SOURCE_TTL_MS;
    return {ok:true, ...publicSource(prior), reused:true};
  };

  const stageSource = (
    reservation: number,
    writeSource: (target: string) => Promise<StagedCadUpload>,
    signal?: AbortSignal,
    access?: CadSourcePortAccess
  ) => {
    const task = (async () => {
      signal?.throwIfAborted();
      if (closed) throw new BuildingModelError("cad_source_closed", "CAD source owner is closed.", 503);
      reservedSourceBytes += reservation;
      let root: string | undefined;
      let published = false;
      try {
        const parent = await admitScratch(signal);
        signal?.throwIfAborted();
        root = await mkdtemp(join(parent, "cad-session-"));
        ownedRoots.add(root);
        stagingRoots.add(root);
        const temporary = join(root, "source.upload");
        const upload = await writeSource(temporary);
        const extension = sourceExtension(upload.fileName);
        const artifactRoot = join(root, "artifacts");
        const file = "drawing" + extension;
        await rename(temporary, join(root, file));
        await mkdir(artifactRoot);
        signal?.throwIfAborted();
        if (closed) throw new BuildingModelError("cad_source_closed", "CAD source owner is closed.", 503);

        const ownerId = owner(access);
        const identityKey = [ownerId, upload.sourceSha256, extension].join(":");
        const reused = reuseSource(identityKey);
        if (reused) return reused;
        const sourceBytesInUse = [...sourcesByToken.values()].reduce((total, item) => total + item.sourceBytes, 0);
        if (sourcesByToken.size >= CAD_TRANSIENT_SOURCE_LIMIT || sourceBytesInUse + upload.sourceBytes > 400 * 1024 * 1024) {
          throw new BuildingModelError("cad_source_capacity", "CAD source storage capacity is busy; release unused sources.", 429);
        }
        const runtime = (options.runtimeFactory ?? createCadTakeoffConnectorServiceRuntime)({
          ...config, sourceRoot:root, artifactRoot, persistentAgentCache:true
        }, {bridge});
        const source: TransientCadSource = {
          sourceToken:randomUUID(), sourceSha256:upload.sourceSha256, sourceBytes:upload.sourceBytes,
          sourceFileName:upload.fileName, identityKey, ownerId, inflight:0, quantityOperations:new Set(),
          root, artifactRoot, file, expiresAt:Date.now()+CAD_SOURCE_TTL_MS, work:Promise.resolve(), runtime
        };
        sourcesByToken.set(source.sourceToken, source);
        tokenByIdentity.set(identityKey, source.sourceToken);
        if (access?.nativePreviewSession) previewSessions?.register({sourceRoot:root,artifactRoot,file});
        published = true;
        return {ok:true, ...publicSource(source), reused:false};
      } catch (error) {
        if (["ENOSPC","EDQUOT"].includes((error as NodeJS.ErrnoException)?.code ?? "")) {
          throw new BuildingModelError("cad_scratch_capacity", "CAD scratch disk capacity is insufficient.", 507);
        }
        throw error;
      } finally {
        try {
          if (root && !published && await safeTemporaryCadRoot(root, await scratchParent())) {
            await rm(root, {recursive:true,force:true});
            ownedRoots.delete(root);
          }
        } finally {
          if (root) stagingRoots.delete(root);
          reservedSourceBytes -= reservation;
        }
      }
    })();
    stagedRegistrations.add(task);
    return task.finally(() => { stagedRegistrations.delete(task); });
  };

  const registerCore = async (input:{fileName:string;content:Uint8Array;sourceSha256?:string},
    signal?:AbortSignal, access?:CadSourcePortAccess) => {
    signal?.throwIfAborted();
    if (closed) throw new BuildingModelError("cad_source_closed", "CAD source owner is closed.", 503);
    const extension = sourceExtension(input.fileName);
    const maxBytes = Math.min(access?.maxSourceBytes ?? CAD_SOURCE_MAX_BYTES, config.maxSourceBytes, CAD_PROJECT_FILE_MAX_BYTES);
    if (!input.content.byteLength || input.content.byteLength > maxBytes) {
      throw new BuildingModelError("cad_source_budget", "CAD source exceeds its declared byte budget.", 413);
    }
    const bytes = Buffer.from(input.content);
    const sourceSha256 = createHash("sha256").update(bytes).digest("hex");
    if (input.sourceSha256 !== undefined && input.sourceSha256 !== sourceSha256) {
      throw new BuildingModelError("cad_source_changed", "CAD upload SHA does not match its bytes.", 409);
    }
    const reused = reuseSource([owner(access), sourceSha256, extension].join(":"));
    if (reused) return reused;
    const upload = {fileName:input.fileName, sourceSha256, sourceBytes:bytes.length};
    return stageSource(bytes.length, async (target) => {
      await writeFile(target, bytes, {flag:"wx",mode:0o600,signal});
      return upload;
    }, signal, access);
  };
  const registerSource:CadTransientSourceHandler["registerSource"]=(input,signal,access)=>runBudget(signal,current=>registerCore(input,current,access));
  const querySource:CadTransientSourceHandler["querySource"]=(input,signal,access)=>runBudget(signal,async current=>{
    const source=lookup(input.sourceToken,access);if(input.sourceSha256!==source.sourceSha256)throw new BuildingModelError("cad_source_changed","CAD query SHA does not match its registered source.",409);
    const offset=input.offset??0,limit=input.limit??50;if(!Number.isSafeInteger(offset)||offset<0||offset>1e9||!Number.isInteger(limit)||limit<1||limit>200||offset>0&&!input.expectedSnapshotId)throw new BuildingModelError("cad_source_query_invalid","Use a bounded entity page and its previous snapshot for continuation.");
    return runForSource(source,async()=>{current.throwIfAborted();
      const fieldNames=MODEL_SOURCE_FIELDS.filter(field=>input.includeGeometry||field!=="geometryJson");
      const result=await source.runtime.previewRecords!({connectorId:"connector-cad-takeoff-open-source",sourceTypeId:"cad-drawing-open-source",operation:"previewRecords",objectRef:objectRefFor(source.file,"entities"),config:{projectUnitPolicy:null},limit,offset,fieldNames,
        filters:{containerType:"layout",containerName:"Model",entityType:"LINE",...input.filters},...(input.expectedSnapshotId?{expectedSnapshotId:input.expectedSnapshotId}:{})});
      current.throwIfAborted();if(!result.ok)throw new BuildingModelError("cad_source_query_failed","The native entity page is unavailable or its snapshot changed.",409);
      const raw=result as unknown as Record<string,unknown>,metadata=raw.cadNativeMetadata as Record<string,unknown>|undefined;
      const data={ok:true,source:publicSource(source),sourceSha256:source.sourceSha256,fields:result.fields,rows:result.rows,rowCount:result.rowCount,page:raw.page,
        cadNativeMetadata:metadata?Object.fromEntries(["schemaVersion","sourceSha256","kernelSha256","snapshotId","table"].map(key=>[key,metadata[key]])):undefined};
      if(Buffer.byteLength(JSON.stringify(data))>256*1024)throw new BuildingModelError("cad_source_query_budget","Entity page exceeds 256 KiB; use a smaller page or omit geometry.",413);
      return data as unknown as Record<string,unknown>;
    });
  });
  const releaseSource:CadTransientSourceHandler["releaseSource"]=(token,signal,access)=>runBudget(signal,async current=>{const source=lookup(token,access);await removeSource(source);current.throwIfAborted();return {ok:true,released:true,sourceToken:token};});
  const modelFromSource=async(value:unknown,signal?:AbortSignal,access?:CadSourcePortAccess):Promise<Record<string,unknown>>=>{
    if(!options.modelingEnabled)throw new BuildingModelError("cad_model_disabled","CAD source modeling is disabled.",503);
    return runBudget(signal,async signal=>{
      const input=buildingModelSourceRequest(value),source=lookup(input.sourceToken,access);
      return await runForSource(source,async()=>{
        const hashFile=async(path:string)=>{const hash=createHash("sha256");for await(const bytes of createReadStream(path))hash.update(bytes);return hash.digest("hex");};
        const assertCurrent=async(kernelSha256?:string)=>{signal?.throwIfAborted();
          if(await hashFile(join(source.root,source.file))!==source.sourceSha256)throw new BuildingModelError("cad_model_source_changed","Registered CAD source bytes changed.",409);
          if(kernelSha256!==undefined&&await hashFile(config.nativeRuntimePath)!==kernelSha256)throw new BuildingModelError("cad_model_source_changed","CAD parser changed during source modeling.",409);
        };
        const selected=await resolveBuildingModelSource(input,{sourceSha256:source.sourceSha256,assertCurrent,
          readEntity:async chosen=>source.runtime.previewRecords!({connectorId:"connector-cad-takeoff-open-source",sourceTypeId:"cad-drawing-open-source",operation:"previewRecords",
            objectRef:objectRefFor(source.file,"entities"),config:{projectUnitPolicy:null},limit:2,offset:0,fieldNames:MODEL_SOURCE_FIELDS,
            filters:{entityId:chosen.entityId,handle:chosen.handle},...(chosen.expectedSnapshotId?{expectedSnapshotId:chosen.expectedSnapshotId}:{})})},signal);
        const model=await compileBuildingModelFromSource(selected.native,signal);await assertCurrent(selected.kernelSha256);
        return {ok:true,...model,source:{fileName:source.sourceFileName,...selected.provenance}};
      });
    });
  };

  const withQuantitySource=<T>(input:TransientQuantityIdentityInput,signal:AbortSignal|undefined,access:CadSourcePortAccess|undefined,
    invoke:(source:TransientCadSource,current:AbortSignal,assertCurrent:()=>void)=>Promise<T>,afterInvoke?:()=>Promise<void>):Promise<T>=>runBudget(signal,async current=>{
    const source=lookup(input.sourceToken,access),ownerId=owner(access);
    if(input.sourceSha256!==source.sourceSha256)throw new BuildingModelError("cad_source_changed","CAD quantity source differs from its registered bytes.",409);
    const operation=new AbortController();source.quantityOperations.add(operation);
    const combined=AbortSignal.any([current,operation.signal]);
    const execution=cadExecutionRequest({operation:"probe",sourceRoot:"",artifactRoot:"",signal:combined},config.timeoutMs);
    const assertCurrent=()=>{combined.throwIfAborted();cadExecutionRemainingMs(execution);if(closed||source.revoked||sourcesByToken.get(input.sourceToken)!==source||source.ownerId!==ownerId||source.expiresAt<=Date.now())
      throw new BuildingModelError("cad_model_source_expired","CAD quantity source lease is expired or released.",410);};
    try{return await runForSource(source,()=>cadExecutionContext.run(execution,async()=>{assertCurrent();const result=await invoke(source,combined,assertCurrent);assertCurrent();if(afterInvoke)await afterInvoke();return result;}));}
    finally{source.quantityOperations.delete(operation);}
  });
  const quantityRuntimeRequest=(source:TransientCadSource,input:TransientQuantityIdentityInput)=>({objectRef:objectRefFor(source.file,"quantity_primitives"),sourceSha256:input.sourceSha256,config:{projectUnitPolicy:input.projectUnitPolicy}});
  const sourceQuantityIdentity=async(source:TransientCadSource,input:TransientQuantityIdentityInput)=>{
    const identity=cleanQuantityIdentity(await source.runtime.readCompleteQuantityIdentity(quantityRuntimeRequest(source,input)));
    if(identity.sourceSha256!==source.sourceSha256||identity.unitPolicySha256!==cadProjectUnitPolicyIdentity(input.projectUnitPolicy)||identity.sceneVersion!==cadProducerSceneVersion(config.sceneVersion))
      throw new BuildingModelError("cad_quantity_identity_changed","CAD quantity runtime/source/unit identity differs.",409);
    return identity;
  };
  const readCompleteQuantityIdentity:CadTransientSourceHandler["readCompleteQuantityIdentity"]=(raw,signal,access)=>{
    const input=parseQuantitySourceInput(raw,false);
    return withQuantitySource(input,signal,access,async(source,_,assertCurrent)=>{const identity=await sourceQuantityIdentity(source,input);assertCurrent();return structuredClone(identity);});
  };
  const exportCompleteQuantity=async<T>(raw:TransientQuantityExportInput,consume:CadCompleteQuantityConsumer<T>,signal?:AbortSignal,access?:CadSourcePortAccess,afterRuntimeValidation?:()=>Promise<void>):Promise<T>=>{
    const input=parseQuantitySourceInput(raw,true);
    return withQuantitySource(input,signal,access,async(source,_,assertCurrent)=>{
      const before=await sourceQuantityIdentity(source,input);assertCurrent();
      if(!equalQuantityIdentity(before,input.identity))throw new BuildingModelError("cad_quantity_identity_changed","CAD quantity preflight identity is no longer current.",409);
      const value=await source.runtime.exportCompleteQuantity({...quantityRuntimeRequest(source,input),runtimeSha256:before.runtimeSha256,unitPolicySha256:before.unitPolicySha256,
        ...(input.nativeRows?{nativeRows:true as const}:{})},async output=>{
        assertCurrent();
        const metadata=cleanQuantityExportMetadata(output.metadata,before,input.nativeRows);
        return await consume({...output,metadata,validateBeforePublish:async()=>{assertCurrent();await output.validateBeforePublish();assertCurrent();}});
      });
      // runtime's own FINAL verification has returned; only now may HTTP signal EOF.
      assertCurrent();const after=await sourceQuantityIdentity(source,input);assertCurrent();
      if(!equalQuantityIdentity(before,after))throw new BuildingModelError("cad_quantity_identity_changed","CAD quantity final identity changed.",409);
      return value;
    },afterRuntimeValidation);
  };

  const areaRuntimeRequest=(source:TransientCadSource,input:TransientAreaIdentityInput)=>({objectRef:objectRefFor(source.file,"spaces"),sourceSha256:input.sourceSha256,config:{projectUnitPolicy:input.projectUnitPolicy}});
  const sourceAreaIdentity=async(source:TransientCadSource,input:TransientAreaIdentityInput)=>{
    const identity=cleanQuantityIdentity(await source.runtime.readCompleteAreaIdentity(areaRuntimeRequest(source,input)));
    if(identity.sourceSha256!==source.sourceSha256||identity.unitPolicySha256!==cadProjectUnitPolicyIdentity(input.projectUnitPolicy)||identity.sceneVersion!==cadProducerSceneVersion(config.sceneVersion))
      throw new BuildingModelError("cad_area_identity_changed","CAD area runtime/source/unit identity differs.",409);
    return identity;
  };
  const readCompleteAreaIdentity:CadTransientSourceHandler["readCompleteAreaIdentity"]=(raw,signal,access)=>{
    const input=parseQuantitySourceInput(raw,false);
    return withQuantitySource(input,signal,access,async(source,_,assertCurrent)=>{const identity=await sourceAreaIdentity(source,input);assertCurrent();return structuredClone(identity);});
  };
  const exportCompleteArea:CadTransientSourceHandler["exportCompleteArea"]=async(raw,consume,signal,access,afterRuntimeValidation)=>{
    const input=parseQuantitySourceInput(raw,true);
    return withQuantitySource(input,signal,access,async(source,_,assertCurrent)=>{
      const before=await sourceAreaIdentity(source,input);assertCurrent();
      if(!equalQuantityIdentity(before,input.identity))throw new BuildingModelError("cad_area_identity_changed","CAD area preflight identity is no longer current.",409);
      const value=await source.runtime.exportCompleteArea({...areaRuntimeRequest(source,input),runtimeSha256:before.runtimeSha256,unitPolicySha256:before.unitPolicySha256},async output=>{
        assertCurrent();const metadata=cleanAreaExportMetadata(output.metadata,before);
        return await consume({...output,metadata,validateBeforePublish:async()=>{assertCurrent();await output.validateBeforePublish();assertCurrent();}});
      });
      assertCurrent();const after=await sourceAreaIdentity(source,input);assertCurrent();
      if(!equalQuantityIdentity(before,after))throw new BuildingModelError("cad_area_identity_changed","CAD area final identity changed.",409);
      return value;
    },afterRuntimeValidation);
  };
  const viewRuntimeRequest=(source:TransientCadSource,input:TransientQuantityIdentityInput)=>({objectRef:objectRefFor(source.file,'entities'),sourceSha256:input.sourceSha256,config:{projectUnitPolicy:input.projectUnitPolicy}});
  const sourceViewIdentity=async(source:TransientCadSource,input:TransientQuantityIdentityInput)=>{
    const identity=cleanQuantityIdentity(await source.runtime.readSourceLayoutViewIdentity(viewRuntimeRequest(source,input)));
    if(identity.sourceSha256!==source.sourceSha256||identity.unitPolicySha256!==cadProjectUnitPolicyIdentity(input.projectUnitPolicy)||identity.sceneVersion!==cadProducerSceneVersion(config.sceneVersion))
      throw new BuildingModelError('cad_source_view_identity_changed','CAD view source/runtime/unit identity differs.',409);
    return identity;
  };
  const readSourceLayoutViewIdentity:CadTransientSourceHandler['readSourceLayoutViewIdentity']=(raw,signal,access)=>{
    const input=parseQuantitySourceInput(raw,false);
    return withQuantitySource(input,signal,access,async(source,_,assertCurrent)=>{const identity=await sourceViewIdentity(source,input);assertCurrent();return structuredClone(identity);});
  };
  const readSourceLayoutViewCandidates:CadTransientSourceHandler['readSourceLayoutViewCandidates']=async(raw,authorize,signal,access)=>{
    const input=parseTransientSourceViewInput(raw);
    return withQuantitySource(input,signal,access,async(source,_,assertCurrent)=>{
      const gate=async()=>{assertCurrent();await authorize();assertCurrent();};
      await gate();const before=await sourceViewIdentity(source,input);await gate();
      if(!equalQuantityIdentity(before,input.identity))throw new BuildingModelError('cad_source_view_identity_changed','CAD view preflight identity is no longer current.',409);
      const result=await source.runtime.readSourceLayoutViewCandidates({...viewRuntimeRequest(source,input),runtimeSha256:before.runtimeSha256,unitPolicySha256:before.unitPolicySha256,
        frameLayer:input.frameLayer,titleLayer:input.titleLayer,layoutName:input.layoutName,...(input.includeLineFrames?{includeLineFrames:true}:{})},gate);
      await gate();const after=await sourceViewIdentity(source,input);await gate();
      if(!equalQuantityIdentity(before,after)||!equalQuantityIdentity(before,cleanQuantityIdentity(result.identity)))
        throw new BuildingModelError('cad_source_view_identity_changed','CAD view final identity changed.',409);
      return structuredClone(result);
    });
  };
  const handler=async(request:IncomingMessage,response:ServerResponse):Promise<boolean>=>{
    const path = request.url?.split("?")[0];
    if(path===CAD_SOURCE_SESSIONS_PATH)return httpSourceSessions.lifecycle(request,response);
    if(path==="/cad/parse-scene")return handleSourceRequest(request,response,path);
    if (!["/cad/transient-sources", "/cad/project-file-sources", "/cad/transient-preview", "/cad/transient-scene", "/cad/transient-source-opacity-index", "/cad/transient-model",CAD_QUANTITY_IDENTITY_PATH,CAD_QUANTITY_EXPORT_PATH,CAD_AREA_IDENTITY_PATH,CAD_AREA_EXPORT_PATH,CAD_SOURCE_VIEW_IDENTITY_PATH,CAD_SOURCE_VIEW_CANDIDATES_PATH].includes(path ?? "")) return false;
    if(path==="/cad/transient-model"&&!options.modelingEnabled)return false;
    return httpSourceSessions.run(request,response,access=>handleSourceRequest(request,response,path,access));
  };
  async function handleSourceRequest(request:IncomingMessage,response:ServerResponse,path:string|undefined,access?:CadSourcePortAccess):Promise<boolean>{
    const send = (status: number, data: unknown) => { response.statusCode = status; response.setHeader("content-type", "application/json"); response.end(JSON.stringify(data)); };
    if (request.method !== "POST") { send(405, { error: "method_not_allowed" }); return true; }
    if(await handleTransientSourceViewHttp(request,response,{readSourceLayoutViewIdentity,readSourceLayoutViewCandidates},readBoundedRequest,access))return true;
    if(path===CAD_QUANTITY_IDENTITY_PATH||path===CAD_QUANTITY_EXPORT_PATH||path===CAD_AREA_IDENTITY_PATH||path===CAD_AREA_EXPORT_PATH){
      const area=path===CAD_AREA_IDENTITY_PATH||path===CAD_AREA_EXPORT_PATH;
      const controller=new AbortController(),disconnect=()=>{if(!response.writableFinished)controller.abort();};
      // req.close is normal after the JSON body; it is deliberately NOT a disconnect signal.
      request.once("aborted",disconnect);response.once("close",disconnect);
      try{
        const raw=await readBoundedRequest(request,2*1024*1024),value:unknown=JSON.parse(raw.toString("utf8"));
        if(path===CAD_QUANTITY_IDENTITY_PATH||path===CAD_AREA_IDENTITY_PATH){
          const identity=await (area?readCompleteAreaIdentity:readCompleteQuantityIdentity)(parseQuantitySourceInput(value,false),controller.signal,access);
          controller.signal.throwIfAborted();send(200,{ok:true,identity});
        }else{
          const input=parseQuantitySourceInput(value,true);
          if(area&&input.nativeRows)throw new BuildingModelError("cad_quantity_request_invalid","Invalid complete area request.",400);
          const deliver=async(output:{metadata:unknown;chunks:AsyncIterable<Uint8Array>;validateBeforePublish():Promise<void>})=>{
            const metadata=area?cleanAreaExportMetadata(output.metadata,input.identity):cleanQuantityExportMetadata(output.metadata,input.identity,input.nativeRows);
            const header=Buffer.from(JSON.stringify(metadata)).toString("base64url");
            if(header.length>16384)throw new Error(`CAD ${area?"area":"quantity"} metadata exceeds its header budget`);
            response.statusCode=200;response.setHeader("content-type","application/x-ndjson; charset=utf-8");
            response.setHeader("cache-control","no-store");response.setHeader(area?"x-cad-area-metadata":"x-cad-quantity-metadata",header);
            // Content-Length would allow the last data byte to imply EOF before final validation.
            response.removeHeader("content-length");response.setHeader("transfer-encoding","chunked");response.flushHeaders();
            const scopeSignal=cadExecutionContext.getStore()?.signal??controller.signal;
            await writeQuantityChunks(response,output.chunks,scopeSignal,metadata,input.nativeRows);
            await output.validateBeforePublish();
            // No end here: the selected runtime still owes its own final checks.
          };
          const finish=()=>endQuantityResponse(response,cadExecutionContext.getStore()?.signal??controller.signal);
          if(area)await exportCompleteArea(input,deliver,controller.signal,access,finish);
          else await exportCompleteQuantity(input,deliver,controller.signal,access,finish);
        }
      }catch(error){
        if(response.headersSent)response.destroy();
        else if(error instanceof BuildingModelError)send(error.status,{ok:false,error:error.code,message:error.message});
        else send(error instanceof SyntaxError?400:422,{ok:false,error:area?"cad_area_export_failed":"cad_quantity_export_failed",message:area?"CAD complete area operation failed.":"CAD complete quantity operation failed."});
      }finally{request.off("aborted",disconnect);response.off("close",disconnect);}
      return true;
    }

    if(path==="/cad/transient-model"){
      const controller=new AbortController(),disconnect=()=>{if(!response.writableEnded)controller.abort();};response.once("close",disconnect);
      try{
        const raw=await readBoundedRequest(request,2*1024*1024);
        const model=await modelFromSource(JSON.parse(raw.toString("utf8")),controller.signal,access);
        await writeBuildingModelPreview(request,response,model,controller.signal);
      }catch(error){
        if(response.destroyed||response.writableEnded)return true;
        if(error instanceof BuildingModelError)send(error.status,{ok:false,error:error.code,message:error.message});
        else send(error instanceof SyntaxError?400:422,{ok:false,error:error instanceof Error?error.message:"CAD source modeling failed."});
      }finally{response.off("close",disconnect);}
      return true;
    }
    if (active >= 2) { send(429, { error: "CAD parser is busy. Retry shortly." }); return true; }
    const sourceUpload = path === "/cad/transient-sources" || path === "/cad/project-file-sources";
    const parseUpload = path === "/cad/parse-scene";
    const multipartUpload = sourceUpload || parseUpload;
    if (!multipartUpload) active += 1;
    try {
      if (multipartUpload) {
        // The API selects this authenticated route only after project ACL,
        // file identity and byte SHA checks. Chat attachments retain 5 MiB.
        const sourceMaxBytes = Math.min(path === "/cad/transient-sources"
          ? CAD_SOURCE_MAX_BYTES : CAD_PROJECT_FILE_MAX_BYTES, config.maxSourceBytes);
        const allowPartial = parseUpload ? request.headers["x-cad-allow-partial-display"] : undefined;
        if (allowPartial !== undefined && allowPartial !== "true")
          throw new BuildingModelError("cad_scene_request_invalid", "Partial display requires x-cad-allow-partial-display: true.", 400);
        await withCadHttpExecution(request, response, config.timeoutMs, () =>
          runBudget(cadExecutionContext.getStore()?.signal, async (activeSignal) => {
            const reservation = cadMultipartReservation(request, sourceMaxBytes);
            const signal = AbortSignal.any([activeSignal, AbortSignal.timeout(
              cadExecutionRemainingMs(cadExecutionContext.getStore()!))]);
            const writeSource = (target:string) => stageCadMultipart(request, target, sourceMaxBytes, signal);
            if (!parseUpload) {
              const registered = await stageSource(reservation, writeSource, signal, access);
              send(registered.reused ? 200 : 201, registered);
              return;
            }
            const parseAccess = {ownerId:`parse:${randomUUID()}`};
            let scene: Awaited<ReturnType<typeof readBinaryScene>>;
            try {
              const registered = await stageSource(reservation, writeSource, signal, parseAccess);
              const source = lookup(registered.sourceToken, parseAccess);
              scene = await runForSource(source, () => readBinaryScene(source, null, allowPartial === "true", true));
            } finally {
              // A parser request owns its bytes and artifacts through native completion, including an abort.
              await releaseOwner(parseAccess.ownerId);
            }
            signal.throwIfAborted();
            response.setHeader("cache-control", "no-store");
            sendBinaryCadScene(response, scene, config.sourceDisplayCapabilities);
          }));
        return true;
      }

      await expireSources();
      const raw = await readBoundedRequest(request, 2 * 1024 * 1024);
      const input = JSON.parse(raw.toString("utf8")) as { sourceToken?: string; projectUnitPolicy?: unknown; allowPartialDisplay?: unknown; sceneDelivery?: unknown;
        sourceSha256?: unknown; proofIndexSha256?: unknown; sourceDisplayCapabilities?: unknown; wallSnapshot?: unknown;
        query?: DataConnectionSourcePreviewRequest & { table: string } };
      if (input.allowPartialDisplay !== undefined && typeof input.allowPartialDisplay !== "boolean")
        throw new Error("CAD partial display policy must be a boolean");
      const projectUnitPolicy = input.projectUnitPolicy === undefined || input.projectUnitPolicy === null
        ? null : normalizeCadProjectUnitPolicy(input.projectUnitPolicy);
      const source = typeof input.sourceToken === "string" ? lookup(input.sourceToken,access) : undefined;
      if (!source) { send(410, { error: "CAD source reference expired or is unknown" }); return true; }
      let displayCapabilities = config.sourceDisplayCapabilities;
      if (input.sourceDisplayCapabilities !== undefined) {
        if (path !== '/cad/transient-scene' && path !== '/cad/transient-source-opacity-index')
          throw new BuildingModelError('cad_source_display_invalid', 'Source display selection requires a scene or index request.', 400);
        try {
          displayCapabilities = normalizeCadSourceDisplayRequest({operation: 'probe', sourceRoot: source.root,
            artifactRoot: source.artifactRoot, sceneVersion: config.sceneVersion,
            sourceDisplayCapabilities: input.sourceDisplayCapabilities as CadTakeoffConnectorServiceConfig['sourceDisplayCapabilities']}).sourceDisplayCapabilities;
        } catch {
          throw new BuildingModelError('cad_source_display_invalid', 'Invalid source display capability selection.', 400);
        }
        if (displayCapabilities?.length && !/\.dwg$/iu.test(source.file))
          throw new BuildingModelError('cad_source_display_unsupported', 'Source display capability selection requires a DWG source.', 422);
      }
      source.expiresAt = Date.now() + CAD_SOURCE_TTL_MS;
      await runForSource(source, async () => {
        if (path === "/cad/transient-source-opacity-index") {
          const { sourceSha256, proofIndexSha256 } = input;
          if (typeof sourceSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(sourceSha256) ||
            typeof proofIndexSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(proofIndexSha256))
            throw new BuildingModelError("cad_source_opacity_index_invalid", "Source and opacity-index SHA256 identities are required.", 400);
          if (sourceSha256 !== source.sourceSha256)
            throw new BuildingModelError("cad_source_changed", "Opacity index SHA does not match its registered source.", 409);
          await withCadHttpExecution(request, response, config.timeoutMs, async () => {
            const signal = cadExecutionContext.getStore()!.signal!;
            await displayRuntime(source, displayCapabilities).readSourceOpacityIndex({ objectRef: objectRefFor(source.file, "scene_payload_chunks"),
              sourceSha256, proofIndexSha256 }, async (metadata, chunks) => {
              response.statusCode = 200;
              response.setHeader("content-type", "application/json");
              response.setHeader("content-length", String(metadata.byteSize));
              response.setHeader("cache-control", "no-store");
              response.setHeader("x-cad-source-sha256", metadata.sourceSha256);
              response.setHeader("x-content-sha256", metadata.proofIndexSha256);
              await writeQuantityChunks(response, chunks, signal, { sha256: metadata.proofIndexSha256, sizeBytes: metadata.byteSize });
            });
            await endQuantityResponse(response, signal);
          });
          return;
        }
        if (path === "/cad/transient-scene") {
          if (input.sceneDelivery !== undefined && input.sceneDelivery !== "cad-scene-payload.v1")
            throw new BuildingModelError("cad_scene_delivery_unsupported", "The requested CAD scene delivery is unavailable.", 400);
          const scene = await readBinaryScene(source, projectUnitPolicy, input.allowPartialDisplay === true,
            input.sceneDelivery === "cad-scene-payload.v1" || Boolean(displayCapabilities?.length), displayRuntime(source, displayCapabilities));
          sendBinaryCadScene(response, scene, displayCapabilities);
          return;
        }
        if (input.query) {
          const queryConfig = { projectUnitPolicy, [cadWallSnapshotPreview]: input.wallSnapshot === true };
          const result = await source.runtime.previewRecords!({
            connectorId: "connector-cad-takeoff-open-source", sourceTypeId: "cad-drawing-open-source",
            operation: "previewRecords", objectRef: objectRefFor(source.file, input.query.table as Parameters<typeof objectRefFor>[1]),
            config: queryConfig,
            limit: input.query.limit,
            ...(input.query.offset !== undefined ? { offset: input.query.offset } : {}),
            ...(input.query.expectedSnapshotId !== undefined ? { expectedSnapshotId: input.query.expectedSnapshotId } : {}),
            filters: input.query.filters, fieldNames: input.query.fieldNames
          });
          send(result.ok ? 200 : 422, { ...result, sourceSha256: source.sourceSha256 });
          return;
        }
        await sendPreviewBundle(source, { ...config, projectUnitPolicy: projectUnitPolicy ?? undefined }, bridge, send);
      });
    } catch (error) {
      if (multipartUpload) request.resume();
      if (parseUpload && response.destroyed) return true;
      if (response.headersSent) { response.destroy(); return true; }
      if (error instanceof CadIncompleteSceneError) {
        send(error.status, {ok:false, error:error.code, message:error.message,
          sourceSha256:error.metadata.sourceSha256, sceneComplete:false, quantityEligible:false,
          sceneCompletenessScope:error.metadata.sceneCompletenessScope,
          partialReasonCode:"incomplete_source_geometry", partialReasonSha256:error.partialReasonSha256});
        return true;
      }
      if(error instanceof BuildingModelError){send(error.status,{ok:false,error:error.code,message:error.message});return true;}
      const message = error instanceof Error ? error.message : "unknown_error";
      const status = ["request_too_large", "file_too_large"].includes(message) ? 413 : 422;
      send(status, { error: message === "request_too_large" ? "CAD upload exceeds multipart limit" : message });
    } finally { if (!multipartUpload) active -= 1; }
    return true;
  };
  return Object.assign(handler,{registerSource,querySource,releaseSource,modelFromSource,readCompleteQuantityIdentity,exportCompleteQuantity,readCompleteAreaIdentity,exportCompleteArea,readSourceLayoutViewIdentity,readSourceLayoutViewCandidates,
    releaseOwner,
    async close(){closed=true;clearInterval(sourceExpiryTimer);for(const operation of operations)operation.abort();
      await Promise.allSettled([...stagedRegistrations]);await Promise.all([...sourcesByToken.values()].map(removeSource));}});
}

function sendBinaryCadScene(response: ServerResponse, scene: Awaited<ReturnType<typeof readBinaryScene>>,
  displayCapabilities: CadTakeoffConnectorServiceConfig['sourceDisplayCapabilities']) {
  const {content, metadata} = scene;
  response.statusCode = 200;
  response.setHeader("content-type", "application/gzip");
  response.setHeader("content-length", String(content.length));
  response.setHeader("x-cad-source-sha256", metadata.sourceSha256);
  response.setHeader("x-cad-scene-version", metadata.sceneVersion);
  response.setHeader("x-cad-source-display-capabilities", JSON.stringify(displayCapabilities ?? []));
  response.setHeader("x-cad-scene-completeness-scope", metadata.completenessScope);
  response.setHeader("x-cad-scene-complete", String(metadata.complete));
  if (!metadata.complete) {
    response.setHeader("x-cad-partial-reason-code", metadata.partialReasonCode!);
    response.setHeader("x-cad-partial-reason-sha256", metadata.partialReasonSha256!);
  }
  response.setHeader("x-cad-drawing-id", metadata.drawingId);
  response.setHeader("x-cad-model-entity-count", String(metadata.modelEntityCount));
  response.setHeader("x-cad-reachable-entity-count", String(metadata.reachableEntityCount));
  response.setHeader("x-cad-layer-count", String(metadata.layerCount));
  response.setHeader("x-cad-block-count", String(metadata.blockCount));
  response.setHeader("x-cad-uncompressed-bytes", String(metadata.uncompressedBytes));
  response.setHeader("x-content-sha256", createHash("sha256").update(content).digest("hex"));
  response.end(content);
}

async function sendPreviewBundle(source: TransientCadSource, config: CadTakeoffConnectorServiceConfig, bridge: CadBridgeDispatch, send: (status: number, data: unknown) => void) {
  const tables = ["drawings", "layers", "texts", "blocks", "inserts", "dimensions", "quantity_coverage", "radial_geometry_candidates"];
  const result = await bridge({ operation: "preview_bundle", projectUnitPolicy: config.projectUnitPolicy, sceneVersion: cadProducerSceneVersion(config.sceneVersion), sourceRoot: source.root, artifactRoot: source.artifactRoot, file: source.file, tables, limit: 100, tableLimits: Object.fromEntries(tables.map(table => [table, 100])), dwgreadPath: config.dwgreadPath, timeoutSeconds: Math.ceil(config.timeoutMs / 1000) });
  if (!result.ok) { send(422, { error: result.error?.message ?? "CAD parsing failed" }); return; }
  const drawing = result.previews?.drawings;
  const row: Record<string, unknown> = Object.fromEntries((drawing?.schema ?? []).map((field,index)=>[field.name,drawing?.rows?.[0]?.[index]]));
  const cadPreview = (row.sceneVersion === "cad-scene.v1" || row.sceneVersion === "cad-scene.v2") && (row.sceneComplete === true || row.sceneComplete === "true") && row.sceneEncoding === "gzip+base64" && typeof row.sceneData === "string" && row.sceneData.length <= 10_000_000 && row.sha256 === source.sourceSha256 ? {
    kind: "cad_scene", version: row.sceneVersion, encoding: "gzip+base64", data: row.sceneData,
    drawingId: row.drawingId, drawingSourceSha256: source.sourceSha256, fileName: source.sourceFileName, relativePath: source.sourceFileName,
    modelEntityCount: Number(row.sceneModelEntityCount) || 0, reachableEntityCount: Number(row.sceneReachableEntityCount) || 0,
    layerCount: Number(row.sceneLayerCount) || 0, blockCount: Number(row.sceneBlockCount) || 0,
    compressedBytes: Number(row.sceneCompressedBytes) || 0, uncompressedBytes: Number(row.sceneUncompressedBytes) || 0, complete: true
  } : undefined;
  if (drawing?.schema && drawing.rows) {
    const indexes=drawing.schema.flatMap((field,index)=>["sceneData","previewDataUrl"].includes(field.name)?[]:[index]);
    drawing.rows=drawing.rows.map(values=>indexes.map(index=>values[index]));
    drawing.schema=indexes.map(index=>drawing.schema![index]!);
  }
  const previews = Object.fromEntries(Object.entries(result.previews ?? {}).map(([name, preview]) => [name, {
    ok:preview.ok,error:preview.error,sourceSha256:preview.sourceSha256,schema:preview.schema,
    rows:preview.rows,rowCount:preview.rowCount,truncated:preview.ok===false?null:(preview.rowCount??0)>(preview.rows?.length??0)
  }]));
  const unavailableTables=Object.entries(previews).filter(([,preview])=>preview.ok===false).map(([name])=>name);
  const payload = { ok: true, kind: "transient_cad_preview", bundleComplete:unavailableTables.length===0,unavailableTables,
    sourceFileName: source.sourceFileName, sourceSha256: source.sourceSha256, sourceBytes: source.sourceBytes,
    parser: "native-cpp-cad", previews, decisionBoundary: "Session-only bounded CAD evidence; unavailable tables are unknown, not zero. Table row counts are not installed quantities. Not a complete BoQ. No project resource or data connection created." };
  while (Buffer.byteLength(JSON.stringify(payload)) > 400_000) { const largest = Object.values(previews).filter(p=>p.rows?.length).sort((a,b)=>Buffer.byteLength(JSON.stringify(b.rows))-Buffer.byteLength(JSON.stringify(a.rows)))[0]; if (!largest?.rows?.length) throw new Error("CAD schema exceeds preview budget"); largest.rows.pop(); largest.truncated = true; }
  send(200, { ...payload, ...(cadPreview ? { cadPreview } : {}) });
}
