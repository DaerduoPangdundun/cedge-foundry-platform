import {readSpaceSourceMemberPreview} from "./service_source_member_preview.js";
import {validateSourceHatchRequest,readSourceHatchDiagnostics} from "./source_hatch_diagnostics.js";
import {cadExecutionRequest} from "./bridge_execution.js";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {cadPreviewOffset,cadPreviewSnapshot,cadPreviewPage,cadSourcePreviewSnapshot} from "./service_preview_paging.js";
import { stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorHealthEvidence,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncArtifactStreamRow,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type {
  DataConnectionConnectorRunSyncStreamArtifact,
  DataConnectionConnectorRunSyncStreamResult,
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";
import {
  createCadNativeDwgDispatch,
  createCadNativeProductionDispatch,
  createCadNativeRuntimeProcessDispatch,
  type CadBridgeArtifact,
  type CadBridgeDispatch,
  type CadBridgeRequest,
  type CadBridgeResponse,
  type CadBridgeSchemaField
} from "./bridge.js";
import {
  CAD_TABLES,
  CAD_TAKEOFF_AGENT_ID,
  CAD_TAKEOFF_CONNECTOR_ID,
  CAD_TAKEOFF_SOURCE_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  CAD_TAKEOFF_SUMMARY_SYNC_ID,
  CAD_TAKEOFF_SYNC_ID,
  cadTakeoffConnectorManifest,
  type CadTableName
} from "./service_manifest.js";
import {
  DEFAULT_MAX_CONCURRENT_BRIDGES,
  cadServiceConfigGaps as configGaps,
  cadTakeoffServiceConfigFromEnv,
  normalizeCadProducerConfig,
  type CadTakeoffConnectorServiceConfig
} from "./service_config.js";
import {
  createAgentInspectPreviewBundle,
  projectAgentInspectPreview
} from "./service_agent_preview.js";
import { bridgeRequest } from "./service_request.js";
import { createScenePayloadPreview, type CadScenePayloadRuntime, type CadSourceOpacityIndexRuntime } from "./service_scene_payload.js";
export type { CadSourceOpacityIndexRuntime, SourceOpacityIndexMetadata, SourceOpacityIndexConsumer } from "./service_scene_payload.js";
import { createCadPreviewIdentity } from "./service_preview_cache.js";
import { cadPreviewFailure } from "./service_preview_failure.js";
import { cadWallSnapshotPreview, canReadDrawingMetadataDirectly } from "./service_drawing_projection.js";
import { withCadProjectUnitRuntimes } from "./service_project_units.js";
import {createCadPreviewCachePorts} from "./service_preview_projection.js";
import {createCompleteQuantityExporter,createCompleteQuantityIdentityReader,type CadCompleteQuantityRuntime} from "./service_complete_quantity.js";
import {createCompleteAreaExporter,createCompleteAreaIdentityReader,type CadCompleteAreaRuntime} from "./service_complete_area.js";
import {createCompleteProjectionIdentityReader} from "./service_complete_quantity.js";
import {createSourceLayoutViewCandidateReader,type CadSourceLayoutViewRuntime} from "./service_source_view_candidates.js";
export type {CadSourceLayoutViewRuntime,CadSourceLayoutViewRuntimeRequest,CadSourceLayoutViewResult} from "./service_source_view_candidates.js";
export type {CadCompleteAreaRuntime,CadCompleteAreaIdentityRequest,CadCompleteAreaExportRequest,CadCompleteAreaExportMetadata,CadCompleteAreaExportOutput} from "./service_complete_area.js";
export type {CadCompleteQuantityRuntime,CadCompleteQuantityExportRequest,CadCompleteQuantityIdentityRequest,CadCompleteQuantityIdentity,CadCompleteQuantityExportMetadata,CadCompleteQuantityExportOutput,CadCompleteQuantityConsumer} from "./service_complete_quantity.js";
import {
  assertSourceAllowed,
  cadParser,
  cadSourceType,
  discoverCadFiles,
  drawingObjectRef,
  isInsideGovernedRoot,
  objectRefFor,
  parseObjectRef,
  walkCadFiles,
  type ParsedObjectRef
} from "./service_sources.js";

export {
  CAD_TABLES,
  CAD_TAKEOFF_AGENT_ID,
  CAD_TAKEOFF_CONNECTOR_ID,
  CAD_TAKEOFF_SOURCE_ID,
  CAD_TAKEOFF_SOURCE_TYPE_ID,
  CAD_TAKEOFF_SUMMARY_SYNC_ID,
  CAD_TAKEOFF_SYNC_ID,
  cadTakeoffConnectorManifest,
  type CadTableName
} from "./service_manifest.js";
export {
  cadTakeoffServiceConfigFromEnv,
  type CadTakeoffConnectorServiceConfig
} from "./service_config.js";
export { objectRefFor, parseObjectRef } from "./service_sources.js";

const MAX_STREAM_ROW_BYTES = 12 * 1024 * 1024;
export interface CadTakeoffConnectorRuntimeOptions {
  bridge?: CadBridgeDispatch;
  /** Internal: the parent has already selected and validated this immutable policy. */
  projectUnitPolicyScoped?: boolean;
}

export function createCadTakeoffConnectorServiceRuntime(
  config: CadTakeoffConnectorServiceConfig = cadTakeoffServiceConfigFromEnv(),
  options: CadTakeoffConnectorRuntimeOptions = {}
): CadCompleteQuantityRuntime & CadCompleteAreaRuntime & CadSourceLayoutViewRuntime & CadSourceOpacityIndexRuntime & CadScenePayloadRuntime {
  config = normalizeCadProducerConfig(config);
  const manifest = cadTakeoffConnectorManifest();
  const native = createCadNativeRuntimeProcessDispatch({
    executablePath: config.nativeRuntimePath,
    timeoutMs: config.timeoutMs,
    maxQueuedRequests: config.maxQueuedRequests,
    maxConcurrentProcesses: config.maxConcurrentBridges ?? DEFAULT_MAX_CONCURRENT_BRIDGES
  });
  const bridge = options.bridge ?? createCadNativeProductionDispatch({
    native,
    nativeDwg: createCadNativeDwgDispatch({
      ac1018InlineProducer: config.ac1018InlineProducer,
      native,
      nativeExecutablePath: config.nativeRuntimePath,
      timeoutMs: config.timeoutMs,
      maxQueuedRequests: config.maxQueuedRequests,
      maxConcurrentConversions: config.maxConcurrentBridges ?? DEFAULT_MAX_CONCURRENT_BRIDGES
    })
  });
  const previewIdentity = createCadPreviewIdentity(config);
  const agentInspectPreview = createAgentInspectPreviewBundle(config, bridge, previewIdentity);
  const previewPorts = createCadPreviewCachePorts(config, bridge, previewIdentity, {previewCacheEncoding:"gzip-members-v2"});
  const genericPreview = previewPorts.read;
  const scenePreview = createScenePayloadPreview(config, bridge, previewIdentity);
  const cachedPreview = (drawing: ParsedObjectRef, request: Pick<CadBridgeRequest, "fieldNames" | "filters" | "limit" | "offset">) =>
    drawing.table === "scene_payload_chunks" ? scenePreview(drawing.relativePath, request) : genericPreview(drawing, request);
  const preparedRecords = (request:DataConnectionConnectorPreviewRecordsRequest) => previewRecords(request,config,bridge,undefined,async(drawing,query)=>{
    const result=await previewPorts.readPrepared(drawing,query);
    if(!result)throw new Error("Explicit CAD complete quantity preparation is unavailable for this exact scope");
    return result;
  },previewIdentity);
  const sourceLayoutViews=createSourceLayoutViewCandidateReader(config,
    async request=>await previewRecords(request,config,bridge,undefined,genericPreview,previewIdentity),bridge);
  const runtime: CadCompleteQuantityRuntime & CadCompleteAreaRuntime & CadSourceLayoutViewRuntime & CadSourceOpacityIndexRuntime & CadScenePayloadRuntime = {
    manifest,
    readScenePayloadRows: config.projectUnitPolicy ? undefined : async (request, consume) => {
      const drawing = parseObjectRef(request.objectRef);
      if (drawing.table !== "scene_payload_chunks") throw new Error("Indexed delivery requires a scene payload reference.");
      await assertSourceAllowed(config, drawing.relativePath);
      return scenePreview.readScenePayloadRows(drawing.relativePath, request.sourceSha256, consume);
    },
    readSourceOpacityIndex: async (request, consume) => {
      const drawing = parseObjectRef(request.objectRef);
      if (drawing.table !== "scene_payload_chunks") throw new Error("Source opacity index requires a scene payload reference.");
      await assertSourceAllowed(config, drawing.relativePath);
      await scenePreview.readSourceOpacityIndex(drawing.relativePath, request.sourceSha256, request.proofIndexSha256, consume);
    },
    readSourceLayoutViewIdentity:createCompleteProjectionIdentityReader(config,'entities'),
    readSourceLayoutViewCandidates:({config:_requestConfig,...request},authorize)=>sourceLayoutViews(request,authorize),
    readCompleteQuantityIdentity:createCompleteQuantityIdentityReader(config),
    exportCompleteQuantity:createCompleteQuantityExporter(config,previewPorts,preparedRecords,previewIdentity,bridge),
    readCompleteAreaIdentity:createCompleteAreaIdentityReader(config),
    exportCompleteArea:createCompleteAreaExporter(config,previewPorts,
      request=>previewRecords(request,config,bridge,undefined,genericPreview,previewIdentity),previewIdentity),
    testConnection: async (request) => await testConnection(request, config, bridge),
    discoverSources: async (request) => await discoverSources(request, config),
    inspectSchema: async (request) => await inspectSchema(request, config, bridge),
    previewRecords: async (request) => await previewRecords(
      request,
      config,
      bridge,
      agentInspectPreview,
      cachedPreview,
      previewIdentity,
      request.config&&Object.getOwnPropertyDescriptor(request.config,cadWallSnapshotPreview)?.value===true?previewPorts.readWallSnapshot:undefined
    ),
    planSync: async (request) => await planSync(request, config),
    runSyncStream: async (request) => await runSyncStream(request, config, bridge)
  };
  if (options.projectUnitPolicyScoped) return runtime;
  return Object.assign(withCadProjectUnitRuntimes(runtime, config, policy =>
    createCadTakeoffConnectorServiceRuntime({ ...config, projectUnitPolicy: policy },
      { bridge, projectUnitPolicyScoped: true })), {
    readScenePayloadRows: runtime.readScenePayloadRows,
    readSourceOpacityIndex: runtime.readSourceOpacityIndex
  });
}

async function testConnection(
  request: DataConnectionConnectorTestConnectionRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): Promise<DataConnectionConnectorTestConnectionResponse> {
  const base = responseBase(request);
  const configurationGaps = configGaps(config);
  if (configurationGaps.length) {
    const summary = configurationGaps[0] ?? "Open-source CAD connector configuration is incomplete.";
    return {
      ...base,
      ok: false,
      operation: "testConnection",
      status: "blocked",
      summary,
      healthEvidence: cadHealthEvidence(request, base.generatedAt, "blocked", false, summary, configurationGaps),
      diagnostics: configurationGaps.map((message) => diagnostic("error", "cad.config.invalid", message))
    };
  }
  try {
    const probe = await bridge(bridgeRequest(config, { operation: "probe" }));
    const nativeBackendReady = probe.runtimeLanguage === "C++20" && probe.nativeGeometryReady === true;
    const ok = probe.ok && nativeBackendReady;
    const dwgStatus = probe.dwgreadReady ? "DWG and DXF" : "DXF";
    const nativeScaleReady = probe.nativeGeometryReady === true;
    const status = ok ? (probe.dwgreadReady && nativeScaleReady ? "ready" : "partial") : "blocked";
    const summary = ok
      ? `Native C++ CAD runtime is ready for ${dwgStatus}, IFC, STEP, STL, OBJ, PLY, glTF and GLB; production routing is native-only and fail-closed.`
      : probe.error?.message ?? "Native C++ CAD runtime is unavailable.";
    const diagnosticMessages = [
      ...bridgeDiagnostics(probe).map((item) => item.message),
      ...(probe.dwgreadReady ? [] : ["GNU LibreDWG dwgread is not configured; DWG sources will be blocked."]),
      ...(nativeScaleReady ? [] : ["C++ CAD runtime is not configured; production CAD operations are blocked."])
    ];
    return {
      ...base,
      ok,
      operation: "testConnection",
      status,
      summary,
      healthEvidence: cadHealthEvidence(request, base.generatedAt, status, true, summary, diagnosticMessages),
      diagnostics: [
        ...bridgeDiagnostics(probe),
        ...(probe.dwgreadReady ? [] : [diagnostic("warning", "cad.libredwg.unavailable", "GNU LibreDWG dwgread is not configured; DWG sources will be blocked.")]),
        ...(nativeScaleReady ? [] : [diagnostic("warning", "cad.native_scale.unavailable", "C++ CAD scale kernel is not configured; large workloads are not production-scale ready.")])
      ]
    };
  } catch (error) {
    const summary = errorMessage(error);
    return {
      ...base,
      ok: false,
      operation: "testConnection",
      status: "blocked",
      summary,
      healthEvidence: cadHealthEvidence(request, base.generatedAt, "blocked", true, summary, [summary]),
      diagnostics: [diagnostic("error", "cad.bridge.unavailable", summary)]
    };
  }
}

function cadHealthEvidence(
  request: DataConnectionConnectorTestConnectionRequest,
  checkedAt: string,
  status: "ready" | "partial" | "blocked",
  configured: boolean,
  summary: string,
  diagnostics: string[]
): DataConnectionConnectorHealthEvidence {
  return {
    checkedAt,
    sourceTypeId: CAD_TAKEOFF_SOURCE_TYPE_ID,
    connectorSourceId: request.sourceId ?? CAD_TAKEOFF_SOURCE_ID,
    source: {
      status,
      configured,
      summary,
      diagnostics: [...diagnostics]
    },
    syncs: [{
      syncId: CAD_TAKEOFF_SYNC_ID,
      status,
      objectRefs: [],
      blockers: status === "blocked" ? [...diagnostics] : []
    }],
    agents: [{
      agentId: CAD_TAKEOFF_AGENT_ID,
      status,
      diagnostics: [...diagnostics]
    }]
  };
}

async function discoverSources(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  config: CadTakeoffConnectorServiceConfig
): Promise<DataConnectionConnectorDiscoverSourcesResponse> {
  const base = responseBase(request);
  const gaps = configGaps(config);
  if (gaps.length || !config.sourceRoot) {
    return {
      ...base,
      operation: "discoverSources",
      sources: [],
      diagnostics: gaps.map((message) => diagnostic("error", "cad.config.invalid", message))
    };
  }
  try {
    const { files, warnings } = await walkCadFiles(config);
    // Keep the original query because drawing object refs are case-sensitive
    // base64url tokens. A lower-cased object ref can no longer be decoded.
    const rawQuery = request.query?.trim();
    const query = rawQuery?.toLowerCase();
    const objectRefPath = rawQuery && /^drawing:[A-Za-z0-9_-]+:table:drawings$/u.test(rawQuery)
      ? parseObjectRef(rawQuery).relativePath.replaceAll("\\", "/")
      : undefined;
    const nativeDrawingId = query && /^cad-drawing:[0-9a-f]{32}$/u.test(query) ? query : undefined;
    const matchedNativeIds = new Map<string, string>();
    if (nativeDrawingId) {
      const signal = AbortSignal.timeout(config.timeoutMs);
      for (const file of files) {
        signal.throwIfAborted();
        await assertSourceAllowed(config, file.relativePath);
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(resolve(config.sourceRoot, file.relativePath), { signal })) hash.update(chunk);
        const drawingId = `cad-drawing:${hash.digest("hex").slice(0, 32)}`;
        if (drawingId === nativeDrawingId) matchedNativeIds.set(file.relativePath, drawingId);
      }
    }
    const limit = Math.max(1, Math.min(Math.floor(request.limit ?? 100), 500));
    const sources = files
      .filter((file) => {
        if (nativeDrawingId) return matchedNativeIds.has(file.relativePath);
        if (objectRefPath !== undefined) {
          const filePath = file.relativePath.replaceAll("\\", "/");
          return filePath === objectRefPath || filePath.toLowerCase() === objectRefPath.toLowerCase();
        }
        return !query || file.relativePath.toLowerCase().includes(query);
      })
      .slice(0, limit)
      .map((file): DataConnectionConnectorObjectRef => ({
        objectRef: objectRefFor(file.relativePath),
        syncId: CAD_TAKEOFF_SYNC_ID,
        name: basename(file.relativePath),
        type: cadSourceType(file.extension),
        path: file.relativePath,
        description: `Read-only CAD drawing (${file.extension.slice(1).toUpperCase()}, ${file.bytes} bytes).`,
        childCount: CAD_TABLES.length,
        metadata: {
          relativePath: file.relativePath,
          extension: file.extension,
          bytes: String(file.bytes),
          modifiedAt: file.modifiedAt,
          parser: cadParser(file.extension),
          ...(nativeDrawingId ? { drawingId: matchedNativeIds.get(file.relativePath)! } : {})
        }
      }));
    return {
      ...base,
      ok: true,
      operation: "discoverSources",
      sources,
      diagnostics: [
        ...warnings.slice(0, 32).map((message) => diagnostic("warning", "cad.discovery.entry_failed", message)),
        ...(files.length > limit
          ? [diagnostic("info", "cad.discovery.bounded", `CAD discovery returned ${limit} of ${files.length} files.`)]
          : [])
      ]
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      operation: "discoverSources",
      sources: [],
      diagnostics: [diagnostic("error", "cad.discovery.failed", errorMessage(error))]
    };
  }
}

async function inspectSchema(
  request: DataConnectionConnectorInspectSchemaRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): Promise<DataConnectionConnectorInspectSchemaResponse> {
  const base = responseBase(request);
  try {
    const parsed = parseObjectRef(request.objectRef);
    await assertSourceAllowed(config, parsed.relativePath);
    const result = await bridge(bridgeRequest(config, {
      operation: "inspect",
      file: parsed.relativePath,
      table: parsed.table
    }));
    if (!result.ok) throw new Error(result.error?.message ?? "CAD schema inspection failed.");
    return {
      ...base,
      operation: "inspectSchema",
      schema: dataConnectionFields(result.schema),
      rowCount: result.rowCount,
      diagnostics: bridgeDiagnostics(result)
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      operation: "inspectSchema",
      schema: [],
      diagnostics: [diagnostic("error", "cad.schema.failed", errorMessage(error), request.objectRef)]
    };
  }
}

async function previewRecords(
  request: DataConnectionConnectorPreviewRecordsRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch,
  agentInspectPreview?: ReturnType<typeof createAgentInspectPreviewBundle>,
  cachedPreview?: (
    drawing: ParsedObjectRef,
    request: Pick<CadBridgeRequest, "fieldNames" | "filters" | "limit" | "offset" | "cacheProjectionArtifact">
  ) => Promise<CadBridgeResponse>,
  runtimeIdentity?:ReturnType<typeof createCadPreviewIdentity>,
  wallSnapshotPreview?:ReturnType<typeof createCadPreviewCachePorts>["readWallSnapshot"]
): Promise<DataConnectionConnectorPreviewRecordsResponse> {
  const base = responseBase(request);
  try {
    const parsed = parseObjectRef(request.objectRef);
    await assertSourceAllowed(config, parsed.relativePath);
    if(parsed.table==="source_hatch_failures")validateSourceHatchRequest(request,Boolean(config.sourceRoot));
    const limit = Math.max(1, Math.min(Math.floor(request.limit ?? config.previewLimit), 200));
    const paging = Object.hasOwn(request.filters??{},"sourceMemberLayer") || parsed.table === "source_hatch_failures" || request.offset !== undefined || request.expectedSnapshotId !== undefined;
    const offset = cadPreviewOffset(request.offset,request.expectedSnapshotId);
    if(paging && !config.sourceRoot) throw new Error("CAD paging requires a configured source root");
    const snapshotInput={sourcePath:resolve(config.sourceRoot??"",parsed.relativePath),kernelPath:config.nativeRuntimePath,
      objectRef:request.objectRef,filters:request.filters,fieldNames:request.fieldNames,projectUnitPolicy:config.projectUnitPolicy};
    const readSnapshot=async()=>{
      if(!paging)return undefined;
      if(extname(parsed.relativePath).toLowerCase()!==".dwg")return cadPreviewSnapshot(snapshotInput);
      if(!runtimeIdentity)throw new Error("CAD DWG paging requires a trusted runtime identity reader");
      const execution=cadExecutionRequest(bridgeRequest(config,{operation:"preview",file:parsed.relativePath,table:parsed.table}),config.timeoutMs);
      const actual=await runtimeIdentity(parsed.relativePath,execution);
      return cadSourcePreviewSnapshot(config,snapshotInput,actual);
    };
    const before=await readSnapshot();
    if(request.expectedSnapshotId && request.expectedSnapshotId!==before?.snapshotId) throw new Error("CAD page snapshot changed; restart from offset 0");
    const sourceMemberPreview=await readSpaceSourceMemberPreview(config,bridge,parsed,{fieldNames:request.fieldNames,filters:request.filters,limit,offset},runtimeIdentity);
    const wallPreview=await wallSnapshotPreview?.(parsed,{fieldNames:request.fieldNames,filters:request.filters,limit,offset});
    // A narrow read can reuse a completed inventory. Avoid starting an
    // unfiltered summary whose first page cannot establish filtered results.
    const exactSummary = parsed.table === "takeoff_summary" && Object.keys(request.filters ?? {}).length > 0;
    const bundle = wallPreview!==undefined||sourceMemberPreview!==undefined?undefined:await agentInspectPreview?.(parsed,
      canReadDrawingMetadataDirectly(parsed,request)||exactSummary?"completed-only":undefined);
    const projectedBundlePreview = projectAgentInspectPreview(bundle?.previews?.[parsed.table], {
      limit,
      offset,
      fieldNames: request.fieldNames,
      filters: request.filters
    });
    // Preserve bundle-level conversion evidence (for example, the native
    // single-decode DWG path) when projecting one table from the Agent bundle.
    // Persistent-cache diagnostics can exist at both levels, so de-duplicate
    // without changing their first-observed order.
    const bundledPreview = projectedBundlePreview ? {
      ...projectedBundlePreview,
      diagnostics: [...new Set([
        ...(bundle?.diagnostics ?? []),
        ...(projectedBundlePreview.diagnostics ?? [])
      ])]
    } : undefined;
    // Exact pages retain their snapshot checks and can share bounded native work.
    // Negotiated chunk pages retain their verified extraction and capability-bound cache.
    const result = sourceMemberPreview ?? wallPreview ?? bundledPreview ?? await (cachedPreview?.(parsed, {
      fieldNames: request.fieldNames,
      filters: request.filters,
      limit,offset,cacheProjectionArtifact:paging
    }) ?? bridge(bridgeRequest(config, {
      operation: "preview",
      file: parsed.relativePath,
      table: parsed.table,
      fieldNames: request.fieldNames,
      filters: request.filters,
      limit,offset
    })));
    if (!result.ok) return cadPreviewFailure(base,result,request.objectRef);
    if(before){
      const after=await readSnapshot();
      if(after?.snapshotId!==before.snapshotId || result.sourceSha256!==before.sourceSha256)
        throw new Error("CAD page source changed during query; restart from offset 0");
    }
    return {
      ...base,
      operation: "previewRecords",
      fields: dataConnectionFields(result.schema),
      ...(before?{cadNativeMetadata:{schemaVersion:"cad-native-preview-metadata.v1",sourceSha256:before.sourceSha256,kernelSha256:before.kernelSha256,snapshotId:before.snapshotId,table:parsed.table,
        ...(parsed.table==="source_hatch_failures"?{sourceDiagnostics:readSourceHatchDiagnostics(result,before.sourceSha256,offset,limit,request.filters)}:{}),
        ...(result.spaceAssemblyCoverage!==undefined?{spaceAssemblyCoverage:result.spaceAssemblyCoverage}:{}),
        ...(parsed.table==="walls"&&result.wallCandidateCoverage!==undefined?{wallCandidateCoverage:result.wallCandidateCoverage}:{}),
      }}:{}),
      ...(before?{page:{...cadPreviewPage(offset,(result.rows??[]).slice(0,limit).length,result.rowCount??0,before.snapshotId),sourceSha256:before.sourceSha256}}:{}),
      rows: (result.rows ?? []).slice(0, limit),
      rowCount: result.rowCount ?? 0,
      masked: false,
      diagnostics: bridgeDiagnostics(result)
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      operation: "previewRecords",
      fields: [],
      rows: [],
      rowCount: 0,
      masked: false,
      diagnostics: [diagnostic("error", "cad.preview.failed", errorMessage(error), request.objectRef)]
    };
  }
}

async function planSync(
  request: DataConnectionConnectorPlanSyncRequest,
  config: CadTakeoffConnectorServiceConfig
): Promise<DataConnectionConnectorPlanSyncResponse> {
  const base = responseBase(request);
  const refs = request.objectRefs.filter((value) => value.trim()).map((value) => drawingObjectRef(value));
  const blockers = [
    ...configGaps(config),
    ...(!refs.length ? ["Select at least one CAD drawing before planning extraction."] : [])
  ];
  const advisories = await timeoutAdvisories(config, request.objectRefs.filter((value) => value.trim()));
  return {
    ...base,
    ok: blockers.length === 0,
    operation: "planSync",
    plans: refs.length ? [
      {
        syncId: CAD_TAKEOFF_SYNC_ID,
        sourceId: CAD_TAKEOFF_SOURCE_ID,
        name: "Open-source CAD extraction",
        mode: request.mode ?? "manual",
        transactionType: request.transactionType ?? "snapshot",
        target: config.artifactRoot,
        objectRefs: refs,
        blockers
      },
      {
        syncId: CAD_TAKEOFF_SUMMARY_SYNC_ID,
        sourceId: CAD_TAKEOFF_SOURCE_ID,
        name: "CAD takeoff summary",
        mode: request.mode ?? "manual",
        transactionType: request.transactionType ?? "snapshot",
        target: "Governed CAD takeoff summary dataset",
        objectRefs: refs,
        blockers
      }
    ] : [],
    diagnostics: [
      ...blockers.map((message) => diagnostic("warning", "cad.sync.blocked", message)),
      ...advisories
    ]
  };
}

// Conservative LibreDWG+C++ throughput budget: conversion and parsing of a
// large DWG is dominated by disk/CPU, not drawing complexity.
const TIMEOUT_PREDICTION_BASE_MS = 15_000;
const TIMEOUT_PREDICTION_BYTES_PER_SECOND = 256 * 1024;

export async function timeoutAdvisories(
  config: CadTakeoffConnectorServiceConfig,
  entries: string[]
): Promise<ReturnType<typeof diagnostic>[]> {
  const advisories: ReturnType<typeof diagnostic>[] = [];
  for (const entry of entries.slice(0, 32)) {
    if (!config.sourceRoot) continue;
    let relativePath = entry;
    try {
      // Callers pass either bare relative paths or full object refs.
      relativePath = parseObjectRef(entry).relativePath;
    } catch {
      // not an object ref; treat as a plain relative path
    }
    try {
      const info = await stat(resolve(config.sourceRoot, relativePath));
      const predictedMs = TIMEOUT_PREDICTION_BASE_MS + (info.size / TIMEOUT_PREDICTION_BYTES_PER_SECOND) * 1_000;
      if (predictedMs <= config.timeoutMs * 0.8) continue;
      advisories.push(diagnostic(
        "warning",
        "cad.timeout.predicted_exceeded",
        `Drawing ${relativePath} (${info.size} bytes) will likely exceed the configured CAD_CONNECTOR_TIMEOUT_MS ` +
        `(predicted ~${Math.ceil(predictedMs / 1000)}s vs ${Math.ceil(config.timeoutMs / 1000)}s). ` +
        "Large drawings structurally time out; raise the timeout before running this sync."
      ));
    } catch {
      // size unknown (unreadable/missing) — planSync blockers already cover it
    }
  }
  return advisories;
}

async function runSyncStream(
  request: DataConnectionConnectorRunSyncRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch
): Promise<DataConnectionConnectorRunSyncStreamResult> {
  const base = responseBase(request);
  const knownSyncIds = new Set([CAD_TAKEOFF_SYNC_ID, CAD_TAKEOFF_SUMMARY_SYNC_ID]);
  const selectedSyncIds = [...new Set(request.syncIds.filter((syncId) => knownSyncIds.has(syncId)))];
  const unknownSyncIds = request.syncIds.filter((syncId) => !knownSyncIds.has(syncId));
  const refs = (request.objectRefs ?? []).filter((value) => value.trim()).map((value) => drawingObjectRef(value));
  const diagnostics = unknownSyncIds.map((syncId) => diagnostic("warning", "cad.sync.unknown_sync_id", `Unknown CAD sync id was ignored: ${syncId}.`, syncId));
  if (!selectedSyncIds.length || !refs.length) {
    return {
      artifacts: [],
      response: {
        ...base,
        ok: false,
        operation: "runSync",
        runs: [],
        diagnostics: [
          ...diagnostics,
          diagnostic("error", "cad.sync.no_sources", "CAD sync requires the open-source extraction sync id and at least one drawing object ref.")
        ]
      }
    };
  }
  const runs: DataConnectionSyncRunRecord[] = [];
  const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
  for (const syncId of selectedSyncIds) {
    const projected = await mapWithConcurrency(refs, cadSyncConcurrency(), async (objectRef) => {
      try {
        const parsed = parseObjectRef(objectRef);
        await assertSourceAllowed(config, parsed.relativePath);
        return {
          ok: true as const,
          value: await runDrawingSync(request, config, bridge, objectRef, parsed.relativePath, syncId),
        };
      } catch (error) {
        return { ok: false as const, value: blockedCadRun(request, config, objectRef, syncId, error) };
      }
    });
    if (syncId === CAD_TAKEOFF_SUMMARY_SYNC_ID && projected.length > 1 && projected.every((item) => item.ok)) {
      const batch = aggregateTakeoffSummaryRuns(
        request,
        projected.map((item) => item.value)
      );
      runs.push(batch.run);
      artifacts.push(...batch.artifacts);
      continue;
    }
    for (const item of projected) {
      if (item.ok) {
        runs.push(item.value.run);
        artifacts.push(...item.value.artifacts);
      } else {
        runs.push(item.value);
      }
    }
  }
  return {
    artifacts,
    response: {
      ...base,
      ok: runs.length > 0 && runs.every((run) => run.status === "completed"),
      operation: "runSync",
      runs,
      diagnostics
    }
  };
}

export function cadSyncConcurrency(): number {
  const parsed = Number.parseInt(process.env.CAD_SYNC_CONCURRENCY ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 16 ? parsed : 4;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runnerCount = Math.max(1, Math.min(limit, items.length));
  const runners = Array.from({ length: runnerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

function blockedCadRun(
  request: DataConnectionConnectorRunSyncRequest,
  config: CadTakeoffConnectorServiceConfig,
  objectRef: string,
  syncId: string,
  error: unknown
): DataConnectionSyncRunRecord {
  const now = new Date().toISOString();
  return {
    runId: `cad-blocked-${randomUUID()}`,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    syncId,
    syncName: syncId === CAD_TAKEOFF_SUMMARY_SYNC_ID ? "CAD takeoff summary" : "Open-source CAD extraction",
    sourceId: CAD_TAKEOFF_SOURCE_ID,
    sourceName: "Open-source CAD drawing folder",
    status: "blocked",
    mode: "manual",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [objectRef],
    target: config.artifactRoot,
    dryRun: request.dryRun ?? true,
    startedAt: now,
    finishedAt: now,
    detail: errorMessage(error),
    blockers: [errorMessage(error)],
    toolNames: ["cad.open_source.extract"]
  };
}

function aggregateTakeoffSummaryRuns(
  request: DataConnectionConnectorRunSyncRequest,
  items: Array<{ run: DataConnectionSyncRunRecord; artifacts: DataConnectionConnectorRunSyncStreamArtifact[] }>
): { run: DataConnectionSyncRunRecord; artifacts: DataConnectionConnectorRunSyncStreamArtifact[] } {
  const individualRuns = items.map((item) => item.run);
  const runId = `cad-batch-${createHash("sha256")
    .update(individualRuns.map((run) => `${run.runId}:${run.sourceCursor ?? ""}`).join("\n"))
    .digest("hex").slice(0, 24)}`;
  const first = individualRuns[0]!;
  const sourceCursor = createHash("sha256")
    .update(individualRuns.map((run) => run.sourceCursor ?? "").join("\n"))
    .digest("hex");
  const objectRefs = individualRuns.flatMap((run) => run.objectRefs ?? []);
  const run: DataConnectionSyncRunRecord = {
    ...first,
    runId,
    objectRefs,
    sourceCursor,
    checkpointAfter: sourceCursor,
    rows: individualRuns.reduce((total, candidate) => total + (candidate.rows ?? 0), 0),
    startedAt: individualRuns.map((candidate) => candidate.startedAt).sort()[0]!,
    finishedAt: individualRuns.map((candidate) => candidate.finishedAt).sort().at(-1)!,
    detail: request.dryRun
      ? `Validated ${individualRuns.length} CAD drawings through the open-source CAD bridge.`
      : `Materialized one project CAD takeoff snapshot from ${individualRuns.length} drawings.`,
    artifacts: individualRuns.flatMap((candidate) => candidate.artifacts ?? [])
  };
  return {
    run,
    artifacts: items.flatMap((item) => item.artifacts.map((artifact) => ({ ...artifact, runId })))
  };
}

async function runDrawingSync(
  request: DataConnectionConnectorRunSyncRequest,
  config: CadTakeoffConnectorServiceConfig,
  bridge: CadBridgeDispatch,
  objectRef: string,
  relativePath: string,
  syncId: string
): Promise<{ run: DataConnectionSyncRunRecord; artifacts: DataConnectionConnectorRunSyncStreamArtifact[] }> {
  const startedAt = new Date().toISOString();
  const dryRun = request.dryRun ?? true;
  const summarySync = syncId === CAD_TAKEOFF_SUMMARY_SYNC_ID;
  const result = await bridge(bridgeRequest(config, dryRun ? {
    operation: "inspect",
    file: relativePath,
    table: summarySync ? "takeoff_summary" : "drawings"
  } : {
    operation: "extract",
    file: relativePath,
    tables: summarySync ? ["takeoff_summary"] : CAD_TABLES.filter(table=>table!=="source_hatch_failures")
  }));
  if (!result.ok) throw new Error(result.error?.message ?? "CAD extraction failed.");
  const totalRows = result.artifacts?.reduce((total, artifact) => total + (artifact.rowCount ?? 0), 0)
    ?? result.rowCount
    ?? 0;
  const runId = `cad-${createHash("sha256").update(`${relativePath}:${startedAt}`).digest("hex").slice(0, 24)}`;
  const projected: {
    artifact: DataConnectionSyncArtifact;
    rows?: AsyncIterable<DataConnectionSyncArtifactStreamRow>;
  } = dryRun
    ? { artifact: dryRunArtifact(result, objectRef, startedAt) }
    : summarySync
      ? takeoffSummaryStreamArtifact(result, objectRef, startedAt, config)
      : { artifact: manifestArtifact(result, objectRef, startedAt) };
  const run: DataConnectionSyncRunRecord = {
    runId,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    syncId,
    syncName: summarySync ? "CAD takeoff summary" : "Open-source CAD extraction",
    sourceId: CAD_TAKEOFF_SOURCE_ID,
    sourceName: "Open-source CAD drawing folder",
    status: "completed",
    mode: "manual",
    transactionType: request.transactionType ?? "snapshot",
    objectRefs: [objectRef],
    sourceCursor: result.sourceSha256,
    checkpointBefore: request.checkpointBefore ?? request.sourceCursor,
    checkpointAfter: result.sourceSha256,
    target: config.artifactRoot,
    materializationTarget: {
      kind: "external_export",
      displayName: "Partitioned CAD JSONL artifacts",
      projectId: request.projectId,
      path: result.manifestPath ?? config.artifactRoot
    },
    materializationTargets: [
      {
        kind: "dataset",
        displayName: "CAD normalized tables",
        projectId: request.projectId,
        path: result.manifestPath ?? config.artifactRoot
      },
      {
        kind: "media_set",
        displayName: "CAD source and normalized drawing artifacts",
        projectId: request.projectId,
        path: result.normalizedArtifact?.path ?? relativePath
      }
    ],
    dryRun,
    rows: totalRows,
    startedAt,
    finishedAt: new Date().toISOString(),
    detail: dryRun
      ? `Validated ${relativePath} through the open-source CAD bridge.`
      : summarySync
        ? `Materialized the bounded CAD takeoff summary for ${relativePath}.`
        : `Extracted ${relativePath} into ${result.artifacts?.length ?? 0} reference-backed JSONL artifacts.`,
    blockers: [],
    toolNames: ["cad.native_cpp.extract", ...(extname(relativePath).toLowerCase() === ".dwg" ? ["cad.libredwg.convert"] : [])],
    artifacts: [projected.artifact]
  };
  return {
    run,
    artifacts: projected.rows
      ? [{ runId, artifactId: projected.artifact.artifactId, rows: projected.rows }]
      : []
  };
}

function takeoffSummaryStreamArtifact(
  result: CadBridgeResponse,
  objectRef: string,
  generatedAt: string,
  config: CadTakeoffConnectorServiceConfig
): { artifact: DataConnectionSyncArtifact; rows: AsyncIterable<DataConnectionSyncArtifactStreamRow> } {
  const summary = result.artifacts?.find((artifact) => artifact.table === "takeoff_summary");
  if (!summary?.schema || !summary.path) throw new Error("CAD bridge did not return a takeoff summary artifact.");
  const path = resolve(summary.path);
  if (!isInsideGovernedRoot(config.artifactRoot, path)) {
    throw new Error("CAD takeoff summary escaped the governed artifact root.");
  }
  const fieldNames = summary.schema.map((field) => field.name);
  const primaryKeyIndex = fieldNames.indexOf("summaryId");
  const artifact: DataConnectionSyncArtifact = {
    artifactId: summary.artifactId,
    kind: "snapshot_table",
    name: "CAD takeoff summary",
    entityRef: "CadTakeoffSummary",
    fields: dataConnectionFields(summary.schema),
    rowCount: summary.rowCount ?? 0,
    truncated: false,
    generatedAt,
    metadata: {
      syncId: CAD_TAKEOFF_SUMMARY_SYNC_ID,
      bridge: "native-cpp",
      objectRef,
      identityMode: "configured_primary_key",
      primaryKeyPaths: "summaryId",
      sourceSha256: result.sourceSha256 ?? "unknown",
      artifactUri: summary.uri,
      artifactSha256: summary.sha256,
      manifestUri: result.manifestUri ?? "",
      manifestSha256: result.manifestSha256 ?? "",
      completeArtifactWritten: "true"
    }
  };
  return {
    artifact,
    rows: streamVerifiedCadJsonlRows({
      path,
      expectedBytes: summary.byteSize,
      expectedRows: summary.rowCount ?? 0,
      expectedSha256: summary.sha256,
      fieldNames,
      primaryKeyIndex
    })
  };
}

async function* streamVerifiedCadJsonlRows(options: {
  expectedBytes: number;
  expectedRows: number;
  expectedSha256: string;
  fieldNames: string[];
  path: string;
  primaryKeyIndex: number;
}): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  const file = await stat(options.path);
  if (!file.isFile() || file.size !== options.expectedBytes) {
    throw new Error("CAD takeoff summary byte count does not match its artifact manifest.");
  }
  const hash = createHash("sha256");
  let pending = Buffer.alloc(0);
  let rows = 0;
  for await (const value of createReadStream(options.path)) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    hash.update(chunk);
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    if (pending.length > MAX_STREAM_ROW_BYTES && !pending.includes(0x0a)) {
      throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
    }
    let newline = pending.indexOf(0x0a);
    while (newline >= 0) {
      const line = pending.subarray(0, newline);
      pending = pending.subarray(newline + 1);
      if (line.length > MAX_STREAM_ROW_BYTES) throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
      const projected = cadJsonlStreamRow(line, options.fieldNames, options.primaryKeyIndex);
      if (projected) {
        rows += 1;
        yield projected;
      }
      newline = pending.indexOf(0x0a);
    }
  }
  const tail = pending.subarray(0, pending.at(-1) === 0x0d ? -1 : undefined);
  if (tail.length) {
    if (tail.length > MAX_STREAM_ROW_BYTES) throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
    const projected = cadJsonlStreamRow(tail, options.fieldNames, options.primaryKeyIndex);
    if (projected) {
      rows += 1;
      yield projected;
    }
  }
  if (rows !== options.expectedRows) throw new Error("CAD takeoff summary row count does not match its artifact manifest.");
  if (hash.digest("hex") !== options.expectedSha256) throw new Error("CAD takeoff summary digest does not match its artifact manifest.");
}

function cadJsonlStreamRow(
  line: Buffer,
  fieldNames: string[],
  primaryKeyIndex: number
): DataConnectionSyncArtifactStreamRow | undefined {
  const text = line.toString("utf8").replace(/\r$/u, "").trim();
  if (!text) return undefined;
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CAD takeoff summary contains a non-object JSONL row.");
  }
  const record = parsed as Record<string, unknown>;
  const row = fieldNames.map((name) => connectorCell(record[name]));
  return {
    row,
    ...(primaryKeyIndex >= 0 ? { rowKey: row[primaryKeyIndex] ?? "" } : {})
  };
}

function connectorCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return JSON.stringify(value);
}

function dryRunArtifact(result: CadBridgeResponse, objectRef: string, generatedAt: string): DataConnectionSyncArtifact {
  const fields = dataConnectionFields(result.schema);
  return {
    artifactId: `cad:dry-run:${result.sourceSha256 ?? randomUUID()}`,
    kind: "profile_summary",
    name: "CAD extraction validation",
    entityRef: objectRef,
    fields,
    rowCount: result.rowCount ?? 0,
    truncated: true,
    generatedAt,
    metadata: {
      bridge: "native-cpp",
      sourceSha256: result.sourceSha256 ?? "unknown",
      completeArtifactWritten: "false"
    }
  };
}

function manifestArtifact(result: CadBridgeResponse, objectRef: string, generatedAt: string): DataConnectionSyncArtifact {
  return {
    artifactId: `cad:manifest:${result.manifestSha256 ?? randomUUID()}`,
    kind: "manifest",
    name: "CAD reference-backed extraction manifest",
    entityRef: "CadExtractionArtifact",
    fields: [
      schemaField("artifactId", "CHAR"),
      schemaField("drawingObjectRef", "CHAR"),
      schemaField("drawingSourceSha256", "CHAR"),
      schemaField("table", "CHAR"),
      schemaField("uri", "CHAR"),
      schemaField("mediaType", "CHAR"),
      schemaField("rowCount", "DOUBLE"),
      schemaField("byteSize", "DOUBLE"),
      schemaField("sha256", "CHAR")
    ],
    rowCount: result.artifacts?.length ?? 0,
    truncated: false,
    generatedAt,
    metadata: {
      bridge: "native-cpp",
      drawingObjectRef: objectRef,
      sourceSha256: result.sourceSha256 ?? "unknown",
      manifestUri: result.manifestUri ?? "",
      manifestPath: result.manifestPath ?? "",
      manifestSha256: result.manifestSha256 ?? "",
      externalArtifactCount: String(result.artifacts?.length ?? 0),
      completeArtifactWritten: "true",
      licenseBoundary: `foundryCadGeometryKernel:proprietary${result.normalizedArtifact ? ";libredwg:GPL-3.0-or-later:external-process" : ""}`
    }
  };
}

function dataConnectionFields(fields: CadBridgeSchemaField[] | undefined): DataConnectionSchemaField[] {
  return (fields ?? []).map((field) => schemaField(field.name, field.type, field.origin, field.sourceField));
}

function schemaField(name: string, type: string, origin = "Native C++ CAD runtime", sourceField = name): DataConnectionSchemaField {
  return { name, type, origin, linked: 0, sourceField };
}

function bridgeDiagnostics(result: CadBridgeResponse): DataConnectionConnectorDiagnostic[] {
  return (result.diagnostics ?? []).map((message) => diagnostic(
    /recover|required|warning|unsupported/i.test(message) ? "warning" : "info",
    "cad.bridge.diagnostic",
    message
  ));
}

function responseBase(request: { connectorId: string; sourceTypeId: string }) {
  return {
    ok: true,
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId
  };
}

function diagnostic(
  severity: DataConnectionConnectorDiagnostic["severity"],
  code: string,
  message: string,
  target?: string
): DataConnectionConnectorDiagnostic {
  return { severity, code, message, ...(target ? { target } : {}) };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "CAD connector operation failed.";
}
