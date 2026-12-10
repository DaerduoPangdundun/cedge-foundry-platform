import {createHash} from "node:crypto";
import {DrawingDocumentAdmission} from "./admission.js";
import {runDrawingDocumentBinaryWorkerFromSource, type DrawingDocumentWorkerResponse, type DrawingDocumentVisualWorkerRequest} from "./binary_worker.js";
import {splitDrawingDocumentVisualParts} from "./binary_parts.js";
import {validateDrawingDocumentVisualMetadata} from "./visual_validation.js";
import {validateDrawingDocumentRegion} from "./region_validation.js";
import {DRAWING_DOCUMENT_MAX_BYTES} from "./memory.js";
import {resolveDrawingDocumentRuntime, type DrawingDocumentEngineConfiguration} from "./native_runtime.js";
import {streamDrawingDocumentIndex} from "./index_worker.js";
import {buildDrawingDocumentIndex} from "./index_storage.js";
import {buildDrawingDocumentPooledIndex} from "./pooled_index.js";
import {inspectOptionsSchema, pageOptionsSchema, regionOptionsSchema, visualPolicySchema, readSourcePage} from "./request_contract.js";
import type {DrawingDocumentCanonicalFrame, DrawingDocumentBounds, DrawingDocumentIndexMessage, DrawingDocumentIndexSummary} from "./index_types.js";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import type {DrawingDocumentTextDirectoryProducerQualification} from "./text_directory.js";
import type {DrawingDocumentNativeTextInventoryQualification} from "./native_text_inventory.js";
import {prepareDrawingDocumentDisplayExecution} from './display.js';
import type {DrawingDocumentDisplayWorkerRequest} from './display_types.js';

/** An authorized lazy byte loader, supplied by the hosting service, never a client path. */
export interface PdfSource {
  sourceSha256: string; sizeBytes: number;
  loadContent: (signal?: AbortSignal) => Promise<Buffer>;
  /** Host-owned current source/credential/lease check, never part of a client request. */
  authorize?: () => Promise<void>;
  /** Host receipt after the actual inspect/page/region/index child closes, including failed/canceled children. */
  onWorkerClosed?: () => Promise<void>;
}
export interface PdfInspectOptions {rotation?: 0 | 90 | 180 | 270; pageStart?: number; pageLimit?: number}
export interface PdfPageOptions {pageNumber: number; rotation?: 0 | 90 | 180 | 270}
export interface PdfRegionOptions extends PdfPageOptions {
  expectedFrame: DrawingDocumentCanonicalFrame; roi: DrawingDocumentBounds;
  maxEdge: 960; maxDpi: 600; pixelsPerPagePoint?: number;
}
export interface PdfIndexOptions {
  pageNumber: number;
  onMessage: (message: DrawingDocumentIndexMessage, signal: AbortSignal) => Promise<void>;
}
export interface PdfBuildIndexOptions {
  pageNumber: number; blobStore: DrawingDocumentBlobStore; revalidateSource: () => Promise<void>;
  textDirectoryProducerQualifications?: readonly DrawingDocumentTextDirectoryProducerQualification[];
}
export type PdfBuildPooledIndexOptions = Omit<PdfBuildIndexOptions, "textDirectoryProducerQualifications"> & {
  nativeTextInventoryQualifications?: readonly DrawingDocumentNativeTextInventoryQualification[];
};
export interface PdfComparisonSource {source: PdfSource; pageNumber: number; expectedFrame: DrawingDocumentCanonicalFrame}
export interface PdfVisualComparisonOptions {
  primary: PdfComparisonSource; secondary: PdfComparisonSource; pairingConfirmed: true;
  matrix: [number, number, number, number, number, number]; bounds?: DrawingDocumentBounds;
  excludedBounds?: DrawingDocumentBounds[]; pixelTolerance?: number; registrationTolerancePixels?: number;
  minRegionPixels?: number; pixelsPerPagePoint?: number;
}
export interface DrawingDocumentEngine {
  /** Display-only page/comparison tiles share the same native admission as indexing. */
  display(loadContent: () => Promise<Buffer>, expectedBytes: number, request: DrawingDocumentDisplayWorkerRequest, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse>;
  inspect(source: PdfSource, options?: PdfInspectOptions, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse>;
  page(source: PdfSource, options: PdfPageOptions, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse>;
  region(source: PdfSource, options: PdfRegionOptions, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse>;
  streamIndex(source: PdfSource, options: PdfIndexOptions, signal?: AbortSignal): Promise<DrawingDocumentIndexSummary>;
  buildIndex(source: PdfSource, options: PdfBuildIndexOptions, signal?: AbortSignal): ReturnType<typeof buildDrawingDocumentIndex>;
  /** Optional new storage container; extraction and native admission are shared. */
  buildPooledIndex?(source: PdfSource, options: PdfBuildPooledIndexOptions, signal?: AbortSignal): ReturnType<typeof buildDrawingDocumentPooledIndex>;
  compareVisual(options: PdfVisualComparisonOptions, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse>;
}

export function sourceLoader(source: PdfSource, signal?: AbortSignal) {
  if (!source || typeof source !== "object" || typeof source.sourceSha256 !== "string"
    || !/^[a-f0-9]{64}$/u.test(source.sourceSha256) || !Number.isSafeInteger(source.sizeBytes)
    || source.sizeBytes < 1 || source.sizeBytes > DRAWING_DOCUMENT_MAX_BYTES || typeof source.loadContent !== "function")
    throw new Error("Invalid PDF source seal, byte count or authorized loader.");
  // Capture scalar bindings and loader before queuing; caller mutation cannot
  // silently replace the source of an already admitted request.
  if(source.authorize!==undefined&&typeof source.authorize!=="function")throw new Error("PDF execution authority must be a host-owned callback.");
  if(source.onWorkerClosed!==undefined&&typeof source.onWorkerClosed!=="function")throw new Error("PDF native close receipt must be a host-owned callback.");
  const sourceSha256 = source.sourceSha256, sizeBytes = source.sizeBytes, load = source.loadContent.bind(source), authority=source.authorize?.bind(source);
  const onWorkerClosed=source.onWorkerClosed?.bind(source);
  const authorize=async()=>{signal?.throwIfAborted();await authority?.();signal?.throwIfAborted();};
  return {sourceSha256, sizeBytes, authorize, onWorkerClosed, loadContent: async () => {
    signal?.throwIfAborted();
    await authorize();
    const bytes = await load(signal);
    signal?.throwIfAborted();
    if (!Buffer.isBuffer(bytes) || bytes.byteLength !== sizeBytes || createHash("sha256").update(bytes).digest("hex") !== sourceSha256)
      throw new Error("The PDF changed during its authorized byte read.");
    await authorize();
    return bytes;
  }};
}
function indexPage(pageNumber: number) {
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > 500) throw new Error("Invalid PDF index page number.");
  return pageNumber;
}

function prepareRegionExecution(source: PdfSource, options: PdfRegionOptions,
  runtime: ReturnType<typeof resolveDrawingDocumentRuntime>, signal?: AbortSignal) {
  const s = sourceLoader(source, signal), o = regionOptionsSchema.parse(options);
  const request = {...o, operation: "region" as const, rotation: o.rotation ?? 0, sourceSha256: s.sourceSha256};
  let consumed = false;
  return async (): Promise<DrawingDocumentWorkerResponse> => {
    if (consumed) throw new Error("The prepared PDF region execution cannot be reused.");
    consumed = true; signal?.throwIfAborted();
    const response = await runDrawingDocumentBinaryWorkerFromSource(s.loadContent, s.sizeBytes, request, runtime, signal,s.authorize,s.onWorkerClosed);
    validateDrawingDocumentRegion(response, request); return response;
  };
}

/** Prepare metadata only; the hosting process must execute this one-shot closure
 * inside its own native admission. No engine admission is acquired here. The
 * public engine and admitted hosts share the same worker and region validation. */
export function prepareDrawingDocumentRegionExecution(source: PdfSource, options: PdfRegionOptions,
  configuration: DrawingDocumentEngineConfiguration = {}, signal?: AbortSignal): () => Promise<DrawingDocumentWorkerResponse> {
  return prepareRegionExecution(source, options, resolveDrawingDocumentRuntime(configuration), signal);
}

/** Each instance owns the single native slot shared by preview, indexing and
 * comparison. Hosts must share one instance across their HTTP/job entry points. */
export function createDrawingDocumentEngineRuntime(config: DrawingDocumentEngineConfiguration) {
  const runtime = resolveDrawingDocumentRuntime(config), admission = new DrawingDocumentAdmission();
  const engine: DrawingDocumentEngine = Object.freeze({
    display(loadContent: () => Promise<Buffer>, expectedBytes: number, request: DrawingDocumentDisplayWorkerRequest, signal?: AbortSignal) {
      return admission.run(prepareDrawingDocumentDisplayExecution(loadContent, expectedBytes, request,
        {...runtime, memoryLimitMiB: request.operation === 'comparison_region_batch_display' ? Math.min(192, runtime.memoryLimitMiB) : runtime.memoryLimitMiB}, signal), signal);
    },
    inspect(source: PdfSource, options: PdfInspectOptions = {}, signal?: AbortSignal) {
      const s = sourceLoader(source, signal), o = inspectOptionsSchema.parse(options);
      return admission.run(() => runDrawingDocumentBinaryWorkerFromSource(s.loadContent, s.sizeBytes,
        {operation: "inspect", rotation: o.rotation ?? 0, pageNumber: 1, pageStart: o.pageStart ?? 1, pageLimit: o.pageLimit ?? 50}, runtime, signal,s.authorize,s.onWorkerClosed), signal);
    },
    page(source: PdfSource, options: PdfPageOptions, signal?: AbortSignal) {
      const s = sourceLoader(source, signal), o = pageOptionsSchema.parse(options);
      return admission.run(() => runDrawingDocumentBinaryWorkerFromSource(s.loadContent, s.sizeBytes,
        {operation: "page", rotation: o.rotation ?? 0, pageNumber: o.pageNumber, pageStart: 1, pageLimit: 50}, runtime, signal,s.authorize,s.onWorkerClosed), signal);
    },
    region(source: PdfSource, options: PdfRegionOptions, signal?: AbortSignal) {
      return admission.run(prepareRegionExecution(source, options, runtime, signal), signal);
    },
    streamIndex(source: PdfSource, options: PdfIndexOptions, signal?: AbortSignal) {
      const s = sourceLoader(source, signal), pageNumber = indexPage(options.pageNumber), onMessage = options.onMessage;
      if (typeof onMessage !== "function") throw new Error("The PDF index requires a backpressured message sink.");
      return admission.run(() => streamDrawingDocumentIndex({loadContent: s.loadContent, expectedBytes: s.sizeBytes,
        sourceSha256: s.sourceSha256, pageNumber, onMessage, runtime, signal,authorize:s.authorize,onWorkerClosed:s.onWorkerClosed}), signal);
    },
    buildIndex(source: PdfSource, options: PdfBuildIndexOptions, signal?: AbortSignal) {
      const s = sourceLoader(source, signal), pageNumber = indexPage(options.pageNumber);
      const {blobStore, revalidateSource} = options;
      const textDirectoryProducerQualifications = options.textDirectoryProducerQualifications?.map(q => ({...q, parserProfiles: [...q.parserProfiles]}));
      if (!blobStore || typeof blobStore.write !== "function" || typeof blobStore.stream !== "function" || typeof revalidateSource !== "function")
        throw new Error("Index storage and authorized source revalidation are required.");
      return admission.run(() => buildDrawingDocumentIndex({loadContent: s.loadContent, expectedBytes: s.sizeBytes,
        sourceSha256: s.sourceSha256, pageNumber, blobStore, revalidateSource, textDirectoryProducerQualifications, runtime, signal,authorize:s.authorize,onWorkerClosed:s.onWorkerClosed}), signal);
    },
    buildPooledIndex(source: PdfSource, options: PdfBuildPooledIndexOptions, signal?: AbortSignal) {
      const s = sourceLoader(source, signal), pageNumber = indexPage(options.pageNumber);
      const {blobStore, revalidateSource} = options;
      const nativeTextInventoryQualifications = options.nativeTextInventoryQualifications === undefined ? undefined
        : structuredClone(options.nativeTextInventoryQualifications);
      if (!blobStore || typeof blobStore.write !== "function" || typeof blobStore.stream !== "function" || typeof revalidateSource !== "function")
        throw new Error("Pooled index storage and authorized source revalidation are required.");
      const port = Object.freeze({write: blobStore.write.bind(blobStore), stream: blobStore.stream.bind(blobStore)});
      return admission.run(() => buildDrawingDocumentPooledIndex({loadContent: s.loadContent, expectedBytes: s.sizeBytes,
        sourceSha256: s.sourceSha256, pageNumber, blobStore: port, revalidateSource, nativeTextInventoryQualifications, runtime, signal,authorize:s.authorize}), signal);
    },
    compareVisual(options: PdfVisualComparisonOptions, signal?: AbortSignal) {
      const {primary, secondary, ...policy} = options;
      const p = sourceLoader(primary.source, signal), s = sourceLoader(secondary.source, signal);
      const a = readSourcePage({pageNumber: primary.pageNumber, expectedFrame: primary.expectedFrame});
      const b = readSourcePage({pageNumber: secondary.pageNumber, expectedFrame: secondary.expectedFrame});
      const o = visualPolicySchema.parse(policy), expectedBytes = p.sizeBytes + s.sizeBytes;
      if (expectedBytes > DRAWING_DOCUMENT_MAX_BYTES) throw new Error("The two comparison PDFs must fit the fixed 32 MiB combined input budget.");
      const within = (r: DrawingDocumentBounds) => r[0] >= 0 && r[1] >= 0 && r[2] <= a.expectedFrame.width && r[3] <= a.expectedFrame.height && r[0] < r[2] && r[1] < r[3];
      if (o.bounds && !within(o.bounds) || o.excludedBounds?.some(r => !within(r))) throw new Error("Comparison regions must be inside the primary expected frame.");
      const request: DrawingDocumentVisualWorkerRequest = {...o, operation: "compare_visual", excludedBounds: o.excludedBounds ?? [],
        pixelTolerance: o.pixelTolerance ?? 16, registrationTolerancePixels: o.registrationTolerancePixels ?? 1, minRegionPixels: o.minRegionPixels ?? 4,
        sources: [{...a, sourceSha256: p.sourceSha256, sizeBytes: p.sizeBytes}, {...b, sourceSha256: s.sourceSha256, sizeBytes: s.sizeBytes}]};
      return admission.run(async () => {
        const result = await runDrawingDocumentBinaryWorkerFromSource(async () => {
          const primary = await p.loadContent(); signal?.throwIfAborted(); const secondary = await s.loadContent();
          return Buffer.concat([primary, secondary], expectedBytes);
        }, expectedBytes, request, runtime, signal,async()=>{await p.authorize();await s.authorize();});
        validateDrawingDocumentVisualMetadata(result.metadata, request);
        splitDrawingDocumentVisualParts(result);
        return result;
      }, signal);
    }
  });
  return {engine, runtime, runNativeOperation: admission.run.bind(admission)};
}

export function createDrawingDocumentEngine(config: DrawingDocumentEngineConfiguration = {}): DrawingDocumentEngine {
  return createDrawingDocumentEngineRuntime(config).engine;
}
