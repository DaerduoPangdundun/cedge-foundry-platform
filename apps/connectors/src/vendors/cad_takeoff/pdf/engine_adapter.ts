import {
  createDrawingDocumentEngine, splitDrawingDocumentVisualParts, DRAWING_DOCUMENT_ENGINE_BUNDLE,
  type DrawingDocumentEngine, type DrawingDocumentEngineConfiguration,
  type PdfInspectOptions, type PdfPageOptions, type PdfRegionOptions, type PdfVisualComparisonOptions,
  type DrawingDocumentNativeTextInventoryQualification
} from "#drawing-document-engine";
import {PDF_SOURCE_LIMIT, PdfServiceError, object, type PdfEnginePort, type PdfEngineWork, type PdfEngineSource} from "./types.js";
import {capturePdfNativeTextInventoryQualifications, type PdfIndexCodec} from "./config.js";

/** Deployment/operator settings only. These never come from work.options. */
export interface PdfEngineAdapterOptions {indexCodec?: PdfIndexCodec;
  nativeTextInventoryQualifications?: readonly DrawingDocumentNativeTextInventoryQualification[]}
type SealedIndexBuilder = (...args: Parameters<NonNullable<DrawingDocumentEngine["buildPooledIndex"]>>) =>
  Promise<Awaited<ReturnType<DrawingDocumentEngine["buildIndex"]>>
    | Awaited<ReturnType<NonNullable<DrawingDocumentEngine["buildPooledIndex"]>>>>;

export function exactOptions(value: unknown, allowed: readonly string[]) {
  const result = object(value);
  if (Object.keys(result).some(key => !allowed.includes(key)))
    throw new PdfServiceError("invalid_request", 400, "The PDF operation contains an unsupported option.");
  return result;
}
export function sourceCount(sources: PdfEngineSource[], expected: number) {
  if (!Array.isArray(sources) || sources.length !== expected
    || Array.from({length: expected}, (_, i) => !Object.hasOwn(sources, i) || !sources[i] || typeof sources[i]!.loadContent !== "function").some(Boolean))
    throw new PdfServiceError("invalid_request", 400, "The PDF operation requires its exact authorized source count.");
}

/** One instance is shared by every PDF HTTP job. The engine owns admission,
 * lazy source seals, native budgets, cancellation and actual-child-close. */
export function createPdfEngineAdapter(
  config: DrawingDocumentEngineConfiguration = {},
  engine: DrawingDocumentEngine = createDrawingDocumentEngine(config),
  operator: PdfEngineAdapterOptions = {}
): PdfEnginePort {
  const indexCodec = operator.indexCodec ?? "legacy-v1";
  if (Object.keys(operator).some(key => key !== "indexCodec" && key !== "nativeTextInventoryQualifications") || (indexCodec !== "legacy-v1" && indexCodec !== "clip-pool-v2"))
    throw new Error("PDF adapter index codec must be legacy-v1 or clip-pool-v2.");
  if (operator.nativeTextInventoryQualifications !== undefined && indexCodec !== "clip-pool-v2")
    throw new Error("Native text inventory qualification requires clip-pool-v2.");
  const nativeTextInventoryQualifications = capturePdfNativeTextInventoryQualifications(operator.nativeTextInventoryQualifications);
  const buildSealedIndex: SealedIndexBuilder | undefined = indexCodec === "clip-pool-v2" ? engine.buildPooledIndex : engine.buildIndex;
  if (indexCodec === "clip-pool-v2" && typeof buildSealedIndex !== "function")
    throw new Error("Configured PDF clip-pool-v2 requires shared engine buildPooledIndex support.");
  return {
    capabilities: {
      schemaVersion: "drawing-document-engine-port.v1",
      bundle: DRAWING_DOCUMENT_ENGINE_BUNDLE,
      operations: ["inspect", "page", "region", "index", "compare_visual"],
      sourceLimitBytes: PDF_SOURCE_LIMIT,
      indexOutput: "validated_backpressured_jsonl",
      indexModes: ["sealed"],
      indexCodec,
      nativeTextInventoryAvailable: nativeTextInventoryQualifications !== undefined,
      sealedIndexBuilderAvailableInSharedEngine: true,
      quantityEligible: false,
      memory: {configuredLimitMiB: config.memoryLimitMiB ?? 192,
        hardRssEnforcement: process.platform === "linux" ? "linux_poll_and_peak" : "not_available"}
    },
    async execute(work: PdfEngineWork, sources, signal, onIndexMessage, context) {
      signal.throwIfAborted();
      switch (work.operation) {
        case "inspect": {
          sourceCount(sources, 1);
          const options = exactOptions(work.options, ["rotation", "pageStart", "pageLimit"]);
          const result = await engine.inspect(sources[0]!, options as PdfInspectOptions, signal);
          return {metadata: result.metadata};
        }
        case "page": {
          sourceCount(sources, 1);
          const options = exactOptions(work.options, ["pageNumber", "rotation"]);
          const result = await engine.page(sources[0]!, options as unknown as PdfPageOptions, signal);
          return {metadata: result.metadata, images: [{name: "page.png", bytes: result.image}]};
        }
        case "region": {
          sourceCount(sources, 1);
          const options = exactOptions(work.options, ["pageNumber", "rotation", "expectedFrame", "roi", "maxEdge", "maxDpi", "pixelsPerPagePoint"]);
          const result = await engine.region(sources[0]!, options as unknown as PdfRegionOptions, signal);
          return {metadata: result.metadata, images: [{name: "region.png", bytes: result.image}]};
        }
        case "index": {
          sourceCount(sources, 1);
          const options = exactOptions(work.options, ["pageNumber", "mode"]);
          if (options.mode !== undefined && options.mode !== "sealed")
            throw new PdfServiceError("invalid_request", 400, "The PDF index mode is unsupported.");
          if (options.mode === "sealed") {
            const sealed = context?.sealedIndex;
            if (!sealed || typeof sealed.blobStore?.write !== "function" || typeof sealed.blobStore?.stream !== "function"
              || typeof sealed.revalidateSource !== "function")
              throw new PdfServiceError("invalid_request", 400, "A service-owned sealed index transaction is required.");
            if (typeof buildSealedIndex !== "function") throw new Error("The configured PDF sealed index builder is unavailable.");
            const result = await buildSealedIndex.call(engine, sources[0]!, {pageNumber: options.pageNumber as number,
              blobStore: sealed.blobStore, revalidateSource: sealed.revalidateSource,
              ...(nativeTextInventoryQualifications === undefined ? {} : {nativeTextInventoryQualifications})}, signal);
            signal.throwIfAborted();
            return {metadata: result};
          }
          if (typeof onIndexMessage !== "function") throw new PdfServiceError("invalid_request", 400, "The PDF index requires a backpressured sink.");
          const summary = await engine.streamIndex(sources[0]!, {
            pageNumber: options.pageNumber as number,
            onMessage: async (message, consumerSignal) => {
              signal.throwIfAborted(); consumerSignal.throwIfAborted();
              await onIndexMessage(message);
              signal.throwIfAborted(); consumerSignal.throwIfAborted();
            }
          }, signal);
          return {metadata: summary};
        }
        case "compare_visual": {
          sourceCount(sources, 2);
          const options = exactOptions(work.options, ["primary", "secondary", "matrix", "pairingConfirmed", "bounds", "excludedBounds", "pixelTolerance", "registrationTolerancePixels", "minRegionPixels", "pixelsPerPagePoint"]);
          const primary = exactOptions(options.primary, ["pageNumber", "expectedFrame"]);
          const secondary = exactOptions(options.secondary, ["pageNumber", "expectedFrame"]);
          const {primary: _p, secondary: _s, ...policy} = options;
          const result = await engine.compareVisual({...policy,
            primary: {...primary, source: sources[0]!}, secondary: {...secondary, source: sources[1]!}
          } as unknown as PdfVisualComparisonOptions, signal);
          return {metadata: result.metadata,
            images: splitDrawingDocumentVisualParts(result).map(part => ({name: `${part.role}.png`, bytes: part.image}))};
        }
        default: throw new PdfServiceError("invalid_request", 400, "Unsupported PDF operation.");
      }
    }
  };
}
