import type {IncomingMessage} from "node:http";
import type {ToolResultRecord} from "#shared";
import type {DrawingDocumentRevisionSource} from "#shared/applications";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformToolService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import {requireDrawingDocumentTextMatchesResultAccess} from "./drawing_document_text_result_access.js";
import {resolveCurrentDrawingDocumentTextApplicationAuthority} from "./drawing_document_text_application_access.js";
import {DRAWING_DOCUMENT_TEXT_DIRECTORY_PRODUCER_QUALIFICATIONS} from "../../presets/core/platform_core_runtime_drawing_document_text_directory_profiles.js";
import {DRAWING_DOCUMENT_TEXT_PROFILE_QUALIFICATIONS} from "../../presets/core/platform_core_runtime_drawing_document_text_profiles.js";
import {DRAWING_DOCUMENT_TEXT_MATCH_PROFILE} from "../../presets/core/platform_core_runtime_drawing_document_text_projection.js";
import {pdfIndexFrame, pdfIndexSha} from "../../presets/core/platform_core_runtime_drawing_document_index_storage.js";
import {snapshotDrawingDocumentResult, sameDrawingDocumentResultSnapshot} from "../../presets/core/drawing_document_result_snapshot.js";
import {validateDrawingDocumentMetadata} from "../../presets/core/platform_core_runtime_drawing_document_metadata_contract.js";
import {DRAWING_DOCUMENT_METADATA_RETRIEVAL_WORKER_SHA256S} from "../../presets/core/platform_core_runtime_drawing_document_metadata_worker.js";
import {parseDrawingDocumentRevisionRequest} from "../../presets/core/platform_core_runtime_drawing_document_revision_contract.js";
import {readDrawingDocumentRevisionToolResult,readDrawingDocumentRevisionFailure} from "../../presets/core/platform_core_runtime_drawing_document_revision_result_contract.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {authorizeDrawingDocumentStoredIndexReferenceAccess, assertDrawingDocumentIndexSource} from "../../platform/applications/capabilities/drawing_document_index_result_authority.js";
import {ToolResultSourceAccessError} from "../../platform/applications/capabilities/tool_result_source_authority.js";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200;
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const producerResourceId = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value.trim() : undefined;
type Context = {auth?: PlatformAuthService; projects?: PlatformProjectService;
  agents?: Pick<PlatformAgentStudioService, "getPublishedApp">;
  tools?: Pick<PlatformToolService, "getResult" | "getResultArtifact">; allowedSourceResourceIds?: readonly string[]};
const unavailable = () => new HttpRouteError("The drawing document source or sealed index is no longer available in this result's authorized scope.", 404);
const revisionCanonical=(v:unknown):string=>JSON.stringify(v&&typeof v==="object"?(Array.isArray(v)?v.map(x=>JSON.parse(revisionCanonical(x))):Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).filter(([,x])=>x!==undefined).map(([k,x])=>[k,JSON.parse(revisionCanonical(x))]))):v);
const revisionHash=(v:unknown)=>createHash("sha256").update(revisionCanonical(v)).digest("hex");

async function sourceAccess(request: IncomingMessage, context: Context, record: ToolResultRecord,
  source: Record<string, unknown>, reference: Record<string, unknown>, freshSession = false) {
  assertDrawingDocumentIndexSource(record, source, reference, context.allowedSourceResourceIds);
  const projects = context.projects;
  if (!projects) throw new HttpRouteError("The drawing document project service is unavailable.", 503);
  const readMetadata = projects.getResourceFileMetadata;
  // Route helpers normally share one request-scoped auth snapshot. At the
  // post-artifact boundary use a fresh service identity so the same helper
  // resolves the current session and current grants before source metadata.
  const auth = freshSession && context.auth
    ? {...context.auth, currentSession: context.auth.currentSession.bind(context.auth)} : context.auth;
  const access = await requireRouteProjectAccess(request, {auth, projects,
    scope: {projectId: source.projectId, resourceId: source.resourceId}, mode: "read", area: "drawing document source"});
  if (readMetadata !== undefined) {
    if (typeof readMetadata !== "function") throw unavailable();
    const file = await readMetadata.call(projects, source.projectId, source.resourceId, source.fileId, access.accessOptions);
    if (!file || file.projectId !== source.projectId || file.resourceId !== source.resourceId || file.fileId !== source.fileId
      || file.sha256 !== source.sourceSha256 || file.sizeBytes !== source.sizeBytes) throw unavailable();
    return access;
  }
  let cursor: string | undefined;
  const cursors = new Set<string>();
  for (let page = 0; page < 20; page++) {
    const directory = await projects.listResourceFiles(source.projectId, source.resourceId, {...access.accessOptions, limit: 100, ...(cursor ? {cursor} : {})});
    const file = directory.items.find(item => item.fileId === source.fileId);
    if (file) {
      if (file.projectId !== source.projectId || file.resourceId !== source.resourceId || file.sha256 !== source.sourceSha256 || file.sizeBytes !== source.sizeBytes) throw unavailable();
      return access;
    }
    const next = directory.page.nextCursor ?? undefined;
    if (!next || cursors.has(next)) throw unavailable();
    cursors.add(next); cursor = next;
  }
  throw unavailable();
}

/** HTTP source authority stays transport-specific; every sealed-index rule is shared with background consumers. */
export async function requireDrawingDocumentStoredIndexReferenceAccess(request: IncomingMessage, context: Context, record: ToolResultRecord,
  source: Record<string, unknown>, reference: Record<string, unknown>, expected: {manifestSha256: unknown; parserProfile: unknown; frame: unknown}) {
  try {
    return await authorizeDrawingDocumentStoredIndexReferenceAccess(context, record, source, reference, expected,
      fresh => sourceAccess(request, context, record, source, reference, fresh));
  } catch (error) {
    if (error instanceof ToolResultSourceAccessError) throw new HttpRouteError(error.message, error.status);
    throw error;
  }
}

/** Existing grants and consumers remain v1-only until separately migrated. */
export async function requireDrawingDocumentIndexReferenceAccess(...args: Parameters<typeof requireDrawingDocumentStoredIndexReferenceAccess>) {
  const sealed = await requireDrawingDocumentStoredIndexReferenceAccess(...args);
  if (sealed.manifest.schemaVersion !== "drawing-document-index.v1") throw unavailable();
  return {...sealed, manifest: sealed.manifest};
}

/** A saved query is view-space evidence; its sealed index is canonical. */
async function queryReferenceAccess(request: IncomingMessage, context: Context, record: ToolResultRecord,
  source: Record<string, unknown>, input: Record<string, unknown>, result: Record<string, unknown>) {
  let querySnapshot: ToolResultRecord;
  try {querySnapshot = snapshotDrawingDocumentResult(record);} catch {throw unavailable();}
  if (!id(querySnapshot.resultId) || !sha(querySnapshot.sha256)) throw unavailable();
  const query = object(result.query), frame = object(query.coordinateFrame), coverage = object(query.coverage);
  const rotation = input.rotation === undefined ? 0 : input.rotation;
  const pageNumber = input.pageNumber === undefined ? 1 : input.pageNumber;
  if (input.operation !== result.operation || ![0, 90, 180, 270].includes(rotation as number)
    || result.quantityEligible !== false || query.quantityEligible !== false || query.schemaVersion !== "drawing-document-index.v1"
    || query.indexResultId !== input.indexResultId || !sha(query.indexManifestSha256)
    || !Array.isArray(query.records) || query.records.length > 512 || !Number.isSafeInteger(pageNumber)
    || frame.pageNumber !== pageNumber || !isDeepStrictEqual(object(result.page).coordinateFrame, query.coordinateFrame)
    || !Number.isSafeInteger(coverage.loadedRecordCount) || coverage.loadedRecordCount !== query.records.length
    || !Number.isSafeInteger(coverage.totalRecordCount) || coverage.semanticCoverage !== "unavailable"
    || typeof query.pageComplete !== "boolean" || query.nextCursor !== null && typeof query.nextCursor !== "string") throw unavailable();
  const access = await sourceAccess(request, context, record, source, input);
  const original = object(record.input);
  if (!context.tools?.getResult || !context.tools.getResultArtifact)
    throw new HttpRouteError("The sealed PDF index result service is unavailable.", 503);
  if (!id(input.indexResultId) || !sha(input.indexResultSha256) || original.actor !== access.actor
    || !id(original.agentId) || record.resourceType !== "runtime-agent" || !id(record.resourceId)) throw unavailable();
  const filters = {projectId: record.projectId, resourceId: record.resourceId, resourceType: record.resourceType,
    organizationId: access.organizationId, spaceId: access.spaceId};
  const origin = await context.tools.getResult(input.indexResultId, filters), originResult = object(origin?.result);
  if (!origin || origin.resultId !== input.indexResultId || origin.sha256 !== input.indexResultSha256) throw unavailable();
  // App37 query wire has the manifest SHA and view frame, but no copied parser
  // profile/canonical frame. Obtain those only from the current sealed origin;
  // the shared guard proves every source/actor/Agent/manifest binding below.
  const sealed = await requireDrawingDocumentStoredIndexReferenceAccess(request, context, record, source, {...input, pageNumber},
    {manifestSha256: query.indexManifestSha256, parserProfile: object(originResult.index).parserProfile,
      frame: object(originResult.page).coordinateFrame});
  if (sealed.manifest.schemaVersion === "drawing-document-index.v2"
    ? query.storageSchemaVersion !== "drawing-document-index.v2" : query.storageSchemaVersion !== undefined) throw unavailable();
  if (sealed.manifest.schemaVersion === "drawing-document-index.v2" && (input.nativePath !== undefined || result.nativePath !== undefined)) throw unavailable();
  const canonical = sealed.manifest.header.coordinateFrame, swaps = rotation === 90 || rotation === 270;
  const view = pdfIndexFrame(String(source.sourceSha256), {...canonical, width: swaps ? canonical.height : canonical.width,
    height: swaps ? canonical.width : canonical.height, rotation: ((canonical.rotation + Number(rotation)) % 360) as 0 | 90 | 180 | 270});
  if (!isDeepStrictEqual(query.coordinateFrame, view) || coverage.indexComplete !== sealed.manifest.summary.complete
    || coverage.totalRecordCount !== sealed.manifest.summary.recordCount || Number(coverage.loadedRecordCount) > sealed.manifest.summary.recordCount
    || query.filters !== undefined && object(query.filters).rotation !== rotation) throw unavailable();
  if (["coordinateSystem", "pageNumber", "width", "height", "rotation", "cropBox", "pageFingerprint"].some(key =>
    !isDeepStrictEqual(object(result.page)[key], (view as unknown as Record<string, unknown>)[key]))) throw unavailable();
  const currentQuery = await context.tools.getResult(querySnapshot.resultId, sealed.filters);
  if (!currentQuery || !sameDrawingDocumentResultSnapshot(currentQuery, querySnapshot)
    || !sameDrawingDocumentResultSnapshot(record, querySnapshot)) throw unavailable();
}

/** Optional document capability: derived pages retain their original file's current access and SHA. */
export async function requireDrawingDocumentResultSourceAccess(request: IncomingMessage,
  context: Context, record: ToolResultRecord): Promise<void> {
  if (record.tool.name !== "agent.inspect_drawing_document") return;
  const result = object(record.result);
  if(result.operation==="compare"||object(record.input).operation==="compare"){
    await requireNativeRevisionResultAccess(request,context,record);return;
  }
  // Saved native match evidence always reopens its independently sealed index.
  // Content-free failures have a dedicated bounded shape; neither path can
  // fall through to the generic file-only source check.
  if (result.operation === "search_matches" || object(record.input).operation === "search_matches") {
    await requireDrawingDocumentTextMatchesResultAccess(request, context, record, {
      requireIndexReferenceAccess: requireDrawingDocumentStoredIndexReferenceAccess,
      profileQualifications: DRAWING_DOCUMENT_TEXT_PROFILE_QUALIFICATIONS,
      textDirectoryProducerQualifications:DRAWING_DOCUMENT_TEXT_DIRECTORY_PRODUCER_QUALIFICATIONS,
      projectionProfiles: [DRAWING_DOCUMENT_TEXT_MATCH_PROFILE],
      resolveCurrentApplicationAuthority: resolveCurrentDrawingDocumentTextApplicationAuthority
    });
    return;
  }
  if (result.ok === false) return; // Failed runs contain no document or page data.
  const source = object(result.source), originalInput = object(record.input);
  if (result.ok !== true) throw unavailable();
  if (result.kind === "drawing_document_measurement" && result.operation === "measure" && originalInput.operation === "measure") {
    const candidate = object(result.candidate), measuredSource = object(candidate.source), index = object(candidate.index), reference = object(originalInput.measurement);
    if (candidate.status !== "candidate" || candidate.requiresHumanReview !== true || candidate.quantityEligible !== false
      || result.quantityEligible !== false || ["fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256"].some(key => reference[key] !== originalInput[key])
      || index.resultId !== reference.indexResultId || index.resultSha256 !== reference.indexResultSha256
      || object(candidate.coordinateFrame).pageFingerprint !== reference.expectedPageFingerprint || reference.coordinateSpace !== "canonical") throw unavailable();
    await requireDrawingDocumentIndexReferenceAccess(request, context, record, measuredSource, {...reference, sourceResourceId: originalInput.sourceResourceId},
      {manifestSha256: index.manifestSha256, parserProfile: index.parserProfile, frame: candidate.coordinateFrame});
    return;
  }
  if (result.kind !== "drawing_document") throw unavailable();
  if (result.operation === "metadata") {
    if (originalInput.operation !== "metadata" || result.quantityEligible !== false || result.requiresHumanReview !== true
      || result.nativeExtractionStatus !== "not_attempted" || !Array.isArray(result.artifacts) || result.artifacts.length !== 0) throw unavailable();
    try {
      const workerSha256=object(result.metadata).workerSha256;
      if(typeof workerSha256!=="string"||!DRAWING_DOCUMENT_METADATA_RETRIEVAL_WORKER_SHA256S.some(qualified=>qualified===workerSha256)) throw unavailable();
      const metadata = validateDrawingDocumentMetadata(result.metadata, {sourceSha256: String(source.sourceSha256), sizeBytes: Number(source.sizeBytes),
        workerSha256, request: {operation: "metadata", sourceSha256: String(originalInput.expectedSourceSha256),
          ...(originalInput.pageNumber !== undefined ? {pageNumber: originalInput.pageNumber as number} : {}),
          ...(originalInput.pageStart !== undefined ? {pageStart: originalInput.pageStart as number} : {}),
          ...(originalInput.pageLimit !== undefined ? {pageLimit: originalInput.pageLimit as number} : {})}});
      if (!isDeepStrictEqual(result.document, metadata.document) || !isDeepStrictEqual(result.pages, metadata.pages)
        || !isDeepStrictEqual(result.pageWindow, metadata.pageWindow)) throw unavailable();
    } catch {throw unavailable();}
    await sourceAccess(request, context, record, source, originalInput);
    return;
  }
  if (result.operation === "query" || result.operation === "search") {
    await queryReferenceAccess(request, context, record, source, originalInput, result);
    return;
  }
  if (result.operation === "analyze" || originalInput.operation === "analyze") {
    let analysisSnapshot: ToolResultRecord;
    try {analysisSnapshot = snapshotDrawingDocumentResult(record);} catch {throw unavailable();}
    const analysisInput = object(analysisSnapshot.input), analysisResult = object(analysisSnapshot.result), analysisSource = object(analysisResult.source);
    const hybrid = object(analysisResult.hybrid), coverage = object(hybrid.coverage), frame = object(hybrid.coordinateFrame);
    if (!id(analysisSnapshot.resultId) || !sha(analysisSnapshot.sha256)
      || analysisResult.operation !== "analyze" || analysisInput.operation !== "analyze" || hybrid.schemaVersion !== "drawing-document-hybrid-analysis.v1"
      || hybrid.indexResultId !== analysisInput.indexResultId || hybrid.canonicalPageFingerprint !== analysisInput.expectedPageFingerprint
      || hybrid.mayExecuteOcr !== false || hybrid.mayExecuteVlm !== false || hybrid.quantityEligible !== false
      || coverage.scanComplete !== true || !Array.isArray(hybrid.cells) || hybrid.cells.length > 64
      || !isDeepStrictEqual(object(analysisResult.page).coordinateFrame, frame)) throw unavailable();
    const seal = await requireDrawingDocumentStoredIndexReferenceAccess(request, context, analysisSnapshot, analysisSource, analysisInput,
      {manifestSha256: hybrid.indexManifestSha256, parserProfile: hybrid.parserProfile,
        frame: hybrid.canonicalCoordinateFrame});
    const canonical = seal.manifest.header.coordinateFrame, rotation = Number(analysisInput.rotation ?? 0), swaps = rotation === 90 || rotation === 270;
    const view = pdfIndexFrame(String(analysisSource.sourceSha256), {...canonical, width: swaps ? canonical.height : canonical.width,
      height: swaps ? canonical.width : canonical.height, rotation: ((canonical.rotation + rotation) % 360) as 0 | 90 | 180 | 270});
    if (![0,90,180,270].includes(rotation) || !isDeepStrictEqual(frame, view)
      || hybrid.canonicalPageFingerprint !== seal.manifest.coordinateFrame.pageFingerprint) throw unavailable();
    // Only sealed metadata is reopened here. The execution path owns and closes
    // its request-local geometry reader; this access guard never opens one.
    let currentAccess = await sourceAccess(request, context, analysisSnapshot, analysisSource, analysisInput, true);
    const application = await resolveCurrentDrawingDocumentTextApplicationAuthority(request, context, analysisSnapshot, currentAccess);
    if (analysisInput.applicationBinding !== undefined && (!application
      || !application.sourceResourceIds.includes(String(analysisSource.resourceId)))) throw unavailable();
    if (application) currentAccess = await sourceAccess(request, context, analysisSnapshot, analysisSource, analysisInput, true);
    if (currentAccess.actor !== analysisInput.actor || currentAccess.organizationId !== seal.filters.organizationId
      || currentAccess.spaceId !== seal.filters.spaceId) throw unavailable();
    const currentIndex = await context.tools!.getResult(seal.origin.resultId, seal.filters);
    if (!currentIndex || !sameDrawingDocumentResultSnapshot(currentIndex, seal.origin)) throw unavailable();
    const current = await context.tools!.getResult(analysisSnapshot.resultId, seal.filters);
    if (!current || !sameDrawingDocumentResultSnapshot(current, analysisSnapshot)
      || !sameDrawingDocumentResultSnapshot(record, analysisSnapshot)) throw unavailable();
    return;
  }
  if (result.operation === "compare_visual" || originalInput.operation === "compare_visual") {
    let visualSnapshot: ToolResultRecord;
    try {visualSnapshot = snapshotDrawingDocumentResult(record);} catch {throw unavailable();}
    if (result.operation !== originalInput.operation) throw unavailable();
    const secondary = object(result.secondarySource), secondaryInput = object(object(originalInput.comparison).secondary);
    if (result.quantityEligible !== false || result.requiresHumanReview !== true || result.engineeringChangeProven !== false) throw unavailable();
    if (result.operation === "compare_visual") {
      const compared = object(result.comparison), requested = object(originalInput.comparison), alignment = object(requested.alignment);
      const frames = [source, secondary].map(side => Object.fromEntries(Object.entries(object(side.coordinateFrame)).filter(([key]) => key !== "pageFingerprint")));
      if (requested.mode !== "visual" || object(requested.sheetPairing).confirmed !== true || alignment.mode !== "manual_affine" || alignment.confirmed !== true
        || compared.schemaVersion !== "drawing-document-visual-comparison.v1" || compared.quantityEligible !== false || compared.requiresHumanReview !== true
        || !isDeepStrictEqual(compared.frames, frames) || !isDeepStrictEqual(compared.matrix, alignment.matrix)
        || !Array.isArray(result.artifacts) || result.artifacts.length !== 3 || result.artifacts.some((artifact, i) =>
          object(artifact).kind !== "drawing_document_visual_comparison" || object(artifact).role !== ["primary", "secondary_aligned", "difference"][i])) throw unavailable();
    }
    const sides = [[source, originalInput], [secondary, secondaryInput]];
    for (const [currentSource, reference] of sides) {
      if (["sourceResourceId", "fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256"].some(key =>
        !(key === "sourceResourceId" && reference === originalInput && reference[key] === undefined && result.operation === "compare_visual")
        && currentSource![key] !== reference![key])) throw unavailable();
    }
    // Both sides own independent sealed metadata reads. Drain every started
    // check before rejecting, retaining primary-before-secondary error order.
    const checked = await Promise.allSettled(sides.map(([currentSource, reference]) => Promise.resolve().then(() =>
      requireDrawingDocumentStoredIndexReferenceAccess(request, context, record, currentSource!, reference!, {manifestSha256: currentSource!.indexManifestSha256,
        parserProfile: currentSource!.parserProfile, frame: currentSource!.coordinateFrame}))));
    const seals = checked.map(check => {if (check.status === "rejected") throw check.reason; return check.value;});
    // Each round owns its captured receiver and argument copies. Keep the two
    // rounds separate, drain both sides, and retain primary error priority.
    const revalidateOrigins = async () => {
      const tools = context.tools!, readResult = tools.getResult.bind(tools);
      const checks = await Promise.allSettled(seals.map(seal => {
        const resultId = seal.origin.resultId, filters = {...seal.filters};
        return Promise.resolve().then(async () => {
          if (!sameDrawingDocumentResultSnapshot(await readResult(resultId, filters), seal.origin)) throw unavailable();
        });
      }));
      for (const check of checks) if (check.status === "rejected") throw check.reason;
    };
    await revalidateOrigins();
    let currentAccess = await sourceAccess(request, context, record, source, originalInput, true);
    // Reopening an older immutable comparison still requires the current App's
    // independently resolved grants; a stored binding is never a new grant.
    const application = await resolveCurrentDrawingDocumentTextApplicationAuthority(request, context, visualSnapshot, currentAccess);
    if (object(visualSnapshot.input).applicationBinding !== undefined && (!application
      || ![source, secondary].every(side => application.sourceResourceIds.includes(String(side.resourceId))))) throw unavailable();
    const capturedResult = object(visualSnapshot.result), capturedInput = object(visualSnapshot.input), sourceContext = {...context};
    const latestSources = [object(capturedResult.source), object(capturedResult.secondarySource)],
      latestReferences = [capturedInput, object(object(capturedInput.comparison).secondary)];
    const latest = await Promise.allSettled([
      Promise.resolve().then(() => application ? sourceAccess(request, sourceContext, visualSnapshot, latestSources[0]!, latestReferences[0]!, true) : currentAccess),
      Promise.resolve().then(() => sourceAccess(request, sourceContext, visualSnapshot, latestSources[1]!, latestReferences[1]!, true))
    ]);
    for (const check of latest) if (check.status === "rejected") throw check.reason;
    const accessValue = <T>(check: PromiseSettledResult<T>): T => {if (check.status === "rejected") throw check.reason; return check.value;};
    currentAccess = accessValue(latest[0]!);
    const secondaryAccess = accessValue(latest[1]!);
    for (const latest of [currentAccess, secondaryAccess]) if (latest.actor !== object(visualSnapshot.input).actor
      || latest.organizationId !== seals[0]!.filters.organizationId || latest.spaceId !== seals[0]!.filters.spaceId) throw unavailable();
    await revalidateOrigins();
    const current = await context.tools!.getResult(visualSnapshot.resultId, seals[0]!.filters);
    if (!current || !sameDrawingDocumentResultSnapshot(current, visualSnapshot)
      || !sameDrawingDocumentResultSnapshot(record, visualSnapshot)) throw unavailable();
    return;
  }
  await sourceAccess(request, context, record, source, originalInput);
}

/** Native row coherence is separate from source authorization and cannot be inferred from a file-only guard. */
async function requireNativeRevisionResultAccess(request:IncomingMessage,context:Context,value:ToolResultRecord){
  let record:ToolResultRecord;
  try {record=snapshotDrawingDocumentResult(value);}catch {throw unavailable();}
  const original=object(record.input),raw=object(record.result);
  if(original.operation!=="compare"||raw.operation!=="compare")throw unavailable();
  if(raw.ok===false){try {readDrawingDocumentRevisionFailure(raw);}catch {throw unavailable();}return;}
  if(!id(record.projectId)||!id(record.resourceId)||record.resourceType!=="runtime-agent"||!id(record.resultId)||!sha(record.sha256)
    ||original.projectId!==undefined&&original.projectId!==record.projectId||original.resourceId!==undefined&&original.resourceId!==record.resourceId
    ||original.resourceType!==undefined&&original.resourceType!==record.resourceType)throw unavailable();
  let parsed:ReturnType<typeof parseDrawingDocumentRevisionRequest>;
  try {parsed=parseDrawingDocumentRevisionRequest(original);}catch {throw unavailable();}
  const sources=[object(raw.source),object(raw.secondarySource)],references=[parsed,parsed.comparison.secondary],seals=[];
  for(const [i,current]of sources.entries())seals.push(await requireDrawingDocumentStoredIndexReferenceAccess(request,context,record,current!,{...references[i]!},
    {manifestSha256:current!.indexManifestSha256,parserProfile:current!.parserProfile,frame:current!.coordinateFrame}));
  const primarySeal=seals[0]!,secondarySeal=seals[1]!;
  if(!isDeepStrictEqual(primarySeal.filters,secondarySeal.filters))throw unavailable();
  const independentlyBound=seals.map((seal,i)=>{const native=object(object(seal.origin.result).source),reference=references[i]!;
    return {...Object.fromEntries(["sourceResourceId","fileId","expectedSourceSha256","pageNumber","indexResultId","indexResultSha256"].map(k=>[k,object(reference)[k]])),sourceScope:"project_file",projectId:record.projectId,resourceId:reference.sourceResourceId,
      sourceSha256:reference.expectedSourceSha256,sizeBytes:native.sizeBytes,fileName:native.fileName,
      indexManifestSha256:object(object(seal.origin.result).index).manifestSha256,parserProfile:seal.manifest.header.parserProfile,
      coordinateFrame:seal.manifest.coordinateFrame} as DrawingDocumentRevisionSource;
  });
  // Same canonical hash as the existing engine, using independently current
  // tenant/actor/runtime scope and manifests. No native chunks are opened here.
  const comparison=parsed.comparison,bindingSha256=createHash("sha256").update(JSON.stringify({organizationId:primarySeal.filters.organizationId,
    spaceId:primarySeal.filters.spaceId,actor:original.actor,agentId:original.agentId,projectId:record.projectId,resourceId:record.resourceId,resourceType:record.resourceType})).digest("hex");
  const comparisonSha256=revisionHash({schemaVersion:"drawing-document-revision.v1",bindingSha256,primary:independentlyBound[0],secondary:independentlyBound[1],
    options:{...comparison,cursor:undefined,limit:undefined,recordPairs:[...(comparison.recordPairs??[])].sort((a,b)=>a.primaryRecordId.localeCompare(b.primaryRecordId)),kinds:[...new Set(comparison.kinds??["vector","text","image","clip","context"])].sort()}});
  try {
    const body=readDrawingDocumentRevisionToolResult(raw,{request:parsed,primary:{source:independentlyBound[0]!,summary:primarySeal.manifest.summary},
      secondary:{source:independentlyBound[1]!,summary:secondarySeal.manifest.summary},comparisonSha256});
    for(const row of body.comparison.records)if(row.id!==`pdf-revision:${revisionHash([comparisonSha256,row.status,row.primary?.recordId??null,row.secondary?.recordId??null,row.basis])}`)throw unavailable();
    // Filtered pages intentionally omit unchanged rows, so only a complete,
    // unfiltered first page can independently reproduce the full rows digest.
    if(!comparison.cursor&&body.comparison.pageComplete&&(!comparison.rowFilter||body.comparison.summary.counts.unchanged===0)){
      const digest=createHash("sha256");for(const row of body.comparison.records)digest.update(revisionCanonical(row)+"\n");
      if(digest.digest("hex")!==body.comparison.summary.rowsSha256)throw unavailable();
    }
  }catch {throw unavailable();}
  await sourceAccess(request,context,record,sources[0]!,{...parsed},true);
  await sourceAccess(request,context,record,sources[1]!,{...parsed.comparison.secondary},true);
  for(const seal of seals)if(!sameDrawingDocumentResultSnapshot(await context.tools!.getResult(seal.origin.resultId,seal.filters),seal.origin))throw unavailable();
  const current=await context.tools!.getResult(record.resultId,primarySeal.filters);
  if(!current||!sameDrawingDocumentResultSnapshot(current,record)||!sameDrawingDocumentResultSnapshot(value,record))throw unavailable();
}
