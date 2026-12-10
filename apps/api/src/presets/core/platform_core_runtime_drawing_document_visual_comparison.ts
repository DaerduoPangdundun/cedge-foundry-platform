import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import type {DrawingDocumentRevisionIndexReference} from "#shared/applications";
import type {PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformCoreToolRunOptions} from "./platform_core_runtime_tool_types.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import {recordValue, projectAccessFromAgentInput, projectIdFromAgentInput, toolCall} from "./platform_core_runtime_tool_helpers.js";
import {drawingDocumentRevisionIndexReferenceSchema} from "./platform_core_runtime_drawing_document_revision_contract.js";
import {drawingDocumentVisualComparisonSchema} from "./platform_core_runtime_drawing_document_visual_contract.js";
import {openAuthorizedDrawingDocumentVisualIndex, type DrawingDocumentRevisionDependencies} from "./platform_core_runtime_drawing_document_revision_access.js";
import {DRAWING_DOCUMENT_MAX_BYTES, DrawingDocumentCapacityError, DrawingDocumentBusyError,
  runDrawingDocumentVisualWorkerFromSources, type DrawingDocumentVisualWorkerRequest} from "./platform_core_runtime_drawing_document_worker.js";

import {validateDrawingDocumentVisualMetadata} from "./platform_core_runtime_drawing_document_visual_result_validation.js";

const sha = (raw: Buffer | string) => createHash("sha256").update(raw).digest("hex");
const referenceKeys = ["sourceResourceId", "fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256"];
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** MuPDF receives a float32 matrix. Match the worker's downward conversion
 * exactly, rather than allowing a lower density within a numerical tolerance. */
function nativeComparisonScale(value: number): number {
  const bytes = new DataView(new ArrayBuffer(4));
  bytes.setFloat32(0, value);
  if (bytes.getFloat32(0) > value) bytes.setUint32(0, bytes.getUint32(0) - 1);
  return bytes.getFloat32(0);
}

function checkedFixedSampling(metadata: Record<string, unknown>, request: DrawingDocumentVisualWorkerRequest): void {
  if (request.pixelsPerPagePoint === undefined) return;
  const scale = nativeComparisonScale(request.pixelsPerPagePoint), mapping = metadata.imageToPage, bounds = metadata.bounds;
  const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const dense = (value: unknown, length: number): value is number[] => Array.isArray(value) && value.length === length
    && Array.from({length}, (_, index) => index).every(index => Object.hasOwn(value, index) && finite(value[index]));
  const fail = (): never => {throw new Error("The fixed visual comparison response differs from its requested sampling grid.");};
  if (!(scale > 0) || metadata.requestedPixelsPerPagePoint !== request.pixelsPerPagePoint || metadata.pixelsPerPagePoint !== scale
    || !dense(mapping, 6) || !dense(bounds, 4)
    || mapping[0] !== 1 / scale || mapping[1] !== 0 || mapping[2] !== 0 || mapping[3] !== -1 / scale
    || !Number.isSafeInteger(metadata.pixelWidth) || Number(metadata.pixelWidth) < 1 || Number(metadata.pixelWidth) > 1280
    || !Number.isSafeInteger(metadata.pixelHeight) || Number(metadata.pixelHeight) < 1 || Number(metadata.pixelHeight) > 1280) return fail();
  const frame = request.sources[0]!.expectedFrame, roi = request.bounds ?? [0, 0, frame.width, frame.height];
  if (!isDeepStrictEqual(metadata.requestedBounds, roi) || metadata.renderScope !== (request.bounds ? 'selected_region' : 'page_overview')) return fail();
  const left = mapping[4], top = mapping[5], right = left + Number(metadata.pixelWidth) / scale, bottom = top - Number(metadata.pixelHeight) / scale;
  // Bounds are intentionally rounded to six decimals by the pinned worker.
  if (![left, bottom, right, top].every((value, index) => Math.abs(value - bounds[index]!) <= .000001)) return fail();
  // The raster origin belongs to the primary page's pixel grid. MuPDF may
  // snap a clip edge within 0.001 pixel of an integer; accept only that adjacent
  // boundary, never an arbitrary translated grid or a stretched request ROI.
  const boundary = (actual: number, logical: number, start: boolean) => {
    const expected = start ? Math.floor(logical) : Math.ceil(logical), adjacent = start ? Math.ceil(logical) : Math.floor(logical);
    return Math.abs(actual - expected) <= .000001 || Math.abs(logical - adjacent) <= .001001 && Math.abs(actual - adjacent) <= .000001;
  };
  const x = left * scale, y = (frame.height - top) * scale;
  if (!boundary(x, roi[0]! * scale, true) || !boundary(y, (frame.height - roi[3]!) * scale, true)
    || !boundary(x + Number(metadata.pixelWidth), roi[2]! * scale, false)
    || !boundary(y + Number(metadata.pixelHeight), (frame.height - roi[1]!) * scale, false)) return fail();
}

/** Both pages are independently authorized before any original PDF bytes are read. */
export async function createDrawingDocumentVisualComparisonToolRun(input: unknown, dependencies: DrawingDocumentRevisionDependencies,
  options: PlatformCoreToolRunOptions & {worker?: typeof runDrawingDocumentVisualWorkerFromSources} = {}): Promise<PlatformToolRun> {
  const completed = (result: Record<string, unknown>, summary: string): PlatformToolRun => ({tool: TOOL, call: toolCall(TOOL, input, summary), result});
  try {
    const raw = recordValue(input), comparison = drawingDocumentVisualComparisonSchema.parse(raw.comparison);
    if (comparison.pixelsPerPagePoint !== undefined && !(nativeComparisonScale(comparison.pixelsPerPagePoint) > 0))
      throw new Error("The fixed visual comparison density is below the renderer's positive float32 range.");
    if (raw.operation !== "compare_visual") throw new Error("Visual comparison requires its explicit operation.");
    const primaryFields = Object.fromEntries(referenceKeys.map(key => [key, raw[key]]));
    // Free applications never supply a top-level source-resource capability.
    // Resolve its file through the current App-scoped locator instead.
    if (primaryFields.sourceResourceId === undefined) {
      const projects = dependencies.projects?.(), projectId = projectIdFromAgentInput(input);
      if (!projects || !projectId || typeof raw.fileId !== "string") throw new Error("The authorized primary PDF source is unavailable.");
      primaryFields.sourceResourceId = (await dependencies.locateFile(projects, projectId, raw.fileId, projectAccessFromAgentInput(input))).resourceId;
    }
    const primaryRef: DrawingDocumentRevisionIndexReference = drawingDocumentRevisionIndexReferenceSchema.parse(primaryFields);
    if (!comparison.sheetPairing.confirmed || comparison.alignment.mode !== "manual_affine" || !comparison.alignment.confirmed)
      throw new Error("Confirm both the sheet pair and an explicit nonsingular alignment before visual comparison.");
    const primary = await openAuthorizedDrawingDocumentVisualIndex(input, primaryRef, dependencies, options.signal);
    const secondary = await openAuthorizedDrawingDocumentVisualIndex(input, comparison.secondary, dependencies, options.signal);
    const both = [primary, secondary], access = projectAccessFromAgentInput(input), projects = dependencies.projects?.();
    if (!projects) throw new Error("The authorized comparison source service is unavailable.");
    const expectedBytes = primary.source.sizeBytes + secondary.source.sizeBytes;
    if (expectedBytes > DRAWING_DOCUMENT_MAX_BYTES)
      throw new DrawingDocumentCapacityError("The two source PDFs exceed the fixed 32 MiB combined visual comparison budget.");
    const revalidate = async () => {for (const page of both) await page.revalidate(); options.signal?.throwIfAborted();};
    const request: DrawingDocumentVisualWorkerRequest = {operation: "compare_visual", pairingConfirmed: true,
      matrix: comparison.alignment.matrix, sources: both.map(page => ({sourceSha256: page.source.sourceSha256,
        sizeBytes: page.source.sizeBytes, pageNumber: page.source.pageNumber, expectedFrame: page.manifest.header.coordinateFrame})),
      ...(comparison.bounds ? {bounds: comparison.bounds} : {}), excludedBounds: comparison.excludedBounds,
      pixelTolerance: comparison.pixelTolerance, registrationTolerancePixels: comparison.registrationTolerancePixels, minRegionPixels: comparison.minRegionPixels,
      ...(comparison.pixelsPerPagePoint !== undefined ? {pixelsPerPagePoint: comparison.pixelsPerPagePoint} : {})};
    const rendered = await (options.worker ?? runDrawingDocumentVisualWorkerFromSources)(async () => {
      await revalidate();
      const buffers: Buffer[] = [];
      for (const page of both) {
        const {source} = page, stored = await projects.readResourceFile(source.projectId, source.resourceId, source.fileId, access);
        if (stored.file.projectId !== source.projectId || stored.file.resourceId !== source.resourceId || stored.file.fileId !== source.fileId
          || stored.file.sha256 !== source.sourceSha256 || stored.file.sizeBytes !== source.sizeBytes || stored.content.length !== source.sizeBytes
          || sha(stored.content) !== source.sourceSha256) throw new Error("An original PDF changed during the authorized visual comparison read.");
        buffers.push(stored.content);
      }
      await revalidate(); return Buffer.concat(buffers, expectedBytes);
    }, expectedBytes, request, options.signal);
    const metadata = rendered.metadata, render = recordValue(metadata.render), parts = render.parts;
    if (metadata.ok !== true || metadata.schemaVersion !== "drawing-document-visual-comparison.v1"
      || !isDeepStrictEqual(metadata.frames, request.sources.map(source => source.expectedFrame)) || !isDeepStrictEqual(metadata.matrix, request.matrix)
      || metadata.quantityEligible !== false || metadata.requiresHumanReview !== true || metadata.completeAtRenderResolution !== true
      || !Array.isArray(parts) || parts.length !== 3 || render.sizeBytes !== rendered.image.length)
      throw new Error("The visual comparison response differs from its sealed source frames or raster policy.");
    checkedFixedSampling(metadata, request);
    validateDrawingDocumentVisualMetadata(metadata, request);
    let offset = 0;
    const images = parts.map((part, index) => {
      const value = recordValue(part), size = value.sizeBytes;
      if (value.role !== ["primary", "secondary_aligned", "difference"][index] || !Number.isSafeInteger(size) || Number(size) < 33)
        throw new Error("Invalid visual comparison PNG directory.");
      const bytes = rendered.image.subarray(offset, offset + Number(size)); offset += Number(size);
      if (bytes.length !== size || !bytes.subarray(0, 8).equals(png) || sha(bytes) !== value.sha256
        || bytes.toString("ascii", 12, 16) !== "IHDR" || bytes.readUInt32BE(16) !== metadata.pixelWidth || bytes.readUInt32BE(20) !== metadata.pixelHeight)
        throw new Error("A visual comparison PNG failed its binary seal.");
      return {role: String(value.role), bytes};
    });
    if (offset !== rendered.image.length) throw new Error("The visual comparison returned unbound trailing image bytes.");
    await revalidate();
    const comparisonSha256 = sha(JSON.stringify({sources: both.map(page => page.source), comparison, pixels: parts}));
    const artifacts: Record<string, unknown>[] = [];
    for (const image of images) {
      await revalidate();
      const blob = await dependencies.blobStore.write({collection: "tool-result-artifacts", content: image.bytes, mediaType: "image/png",
        fileName: `${comparisonSha256}-${image.role}.png`, metadata: {kind: "drawing_document_visual_comparison", comparisonSha256, role: image.role}});
      if (blob.sha256 !== sha(image.bytes) || blob.sizeBytes !== image.bytes.length) throw new Error("A visual comparison artifact failed its stored byte seal.");
      artifacts.push({kind: "drawing_document_visual_comparison", role: image.role, comparisonSha256,
        payload: {kind: "tool_result_artifact", blobRef: blob.blobRef, sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: "image/png"}});
    }
    await revalidate();
    return completed({ok: true, kind: "drawing_document", operation: "compare_visual", projectId: primary.source.projectId,
      source: primary.source, secondarySource: secondary.source, comparison: {...metadata, comparisonSha256,
        sheetPairing: comparison.sheetPairing, alignment: comparison.alignment, excludedBounds: comparison.excludedBounds,
        limitations: ["Changes are raster candidates at the reported resolution and pixel thresholds.",
          "Red indicates removed ink, green added ink, purple both; components and quantities are not inferred.",
          "Only the overlapping aligned page domain is compared. Explicit exclusions and small-region suppression are reported.",
          "Default-visible rendered content includes raster, native vectors and outlined text; hidden layer alternatives are outside this comparison."]},
      artifacts, quantityEligible: false, requiresHumanReview: true, engineeringChangeProven: false},
    `Compared both original PDF pages at a common aligned raster resolution; found ${String(metadata.regionCount)} difference regions.`);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return completed({ok: false, kind: "drawing_document", operation: "compare_visual",
      error: error instanceof z.ZodError ? "The visual PDF comparison request is invalid." : error instanceof Error ? error.message : "Visual PDF comparison failed.",
      ...(error instanceof DrawingDocumentCapacityError ? {capabilityStatus: error.code} : {}),
      ...(error instanceof DrawingDocumentBusyError ? {retryable: true, retryAfterMs: error.retryAfterMs} : {}),
      artifacts: [], quantityEligible: false, requiresHumanReview: true, engineeringChangeProven: false}, "Visual PDF comparison did not produce current authorized evidence.");
  }
}
