import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";

export const DRAWING_DOCUMENT_METADATA_SCHEMA = "drawing-document-metadata.v1" as const;
export const DRAWING_DOCUMENT_METADATA_LIMITS = Object.freeze({requestBytes: 8192, sourceBytes: 32 * 1024 * 1024,
  outputBytes: 256 * 1024, pages: 500, pageWindow: 50, groups: 128, uiEntries: 256,
  configurationRefs: 512, annotationScan: 4096, annotationEntries: 32, annotationTypes: 32, nameBytes: 256,
  memoryLimitMiB: 192, extractionSeconds: 15, supervisorTimeoutMs: 20_000});

export class DrawingDocumentMetadataContractError extends Error {
  constructor(readonly code: string, message: string) {super(message); this.name = "DrawingDocumentMetadataContractError";}
}
const fail = (message: string): never => {throw new DrawingDocumentMetadataContractError("metadata_mismatch", message);};
const sha = z.string().regex(/^[a-f0-9]{64}$/u), count = z.number().int().min(0).max(10_000_000);
const text = z.string().refine(value => Buffer.byteLength(value, "utf8") <= DRAWING_DOCUMENT_METADATA_LIMITS.nameBytes, "Metadata name exceeds its UTF-8 bound.");
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const bounds = z.tuple([coordinate, coordinate, coordinate, coordinate]).refine(value => value[0] <= value[2] && value[1] <= value[3]);
const frame = z.object({coordinateSystem: z.literal("page-points-y-up"), pageNumber: z.number().int().min(1).max(500),
  width: coordinate.positive(), height: coordinate.positive(), rotation: z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),
  cropBox: bounds}).strict().refine(value => value.width * value.height <= 1_000_000_000);

export const drawingDocumentMetadataRequestSchema = z.object({operation: z.literal("metadata"), sourceSha256: sha,
  pageNumber: z.number().int().min(1).max(500).optional(), pageStart: z.number().int().min(1).max(500).optional(),
  pageLimit: z.number().int().min(1).max(50).optional(), runtimeMemoryLimitMiB: z.number().int().min(128).max(192).optional()}).strict()
  .refine(value => value.pageNumber === undefined || value.pageStart === undefined && value.pageLimit === undefined,
    "Choose one metadata page or one directory window.");
export type DrawingDocumentMetadataRequest = z.infer<typeof drawingDocumentMetadataRequestSchema>;
export function parseDrawingDocumentMetadataRequest(value: unknown): DrawingDocumentMetadataRequest {
  let bytes: number;
  try {bytes = Buffer.byteLength(JSON.stringify(value));} catch {return fail("The metadata request is not bounded JSON.");}
  if (bytes > DRAWING_DOCUMENT_METADATA_LIMITS.requestBytes) fail("The metadata request exceeds its fixed byte policy.");
  return drawingDocumentMetadataRequestSchema.parse(value);
}

const config = z.object({on: z.array(count).max(512).optional(), off: z.array(count).max(512).optional(),
  locked: z.array(count).max(512).optional(), rbgroups: z.array(z.array(count).max(512)).max(128).optional(),
  basestate: z.enum(["ON", "OFF", "Unchanged"]).optional()}).strict().refine(value =>
  [...(value.on ?? []), ...(value.off ?? []), ...(value.locked ?? []), ...(value.rbgroups ?? []).flat()].length <= 512);
const group = z.object({xref: count, name: text, nameTruncated: z.boolean(), rawOnHint: z.boolean().nullable(),
  effectiveDefaultState: z.enum(["on", "off", "unknown"]), effectiveDefaultOn: z.boolean().nullable(),
  stateBasis: z.enum(["incomplete-or-direct-group", "conflicting-on-off", "ambiguous-group-name", "unmapped-or-ambiguous-ui-state",
    "configuration-ui-disagreement", "configuration-and-native-ui", "native-ui-confirmed-unchanged-base"])}).strict().refine(value =>
  value.effectiveDefaultOn === (value.effectiveDefaultState === "unknown" ? null : value.effectiveDefaultState === "on"));
const optionalContent = z.object({status: z.enum(["not_present", "qualified", "partial", "unknown", "blocked_password"]),
  groupCount: count.nullable(), groups: z.array(group).max(128), groupsTruncated: z.boolean(), configuration: config.nullable(),
  configurationSha256: sha.nullable(), configurationComplete: z.boolean(), uiEntryCount: count, uiEntriesTruncated: z.boolean(),
  effectiveStatesComplete: z.boolean(), policy: z.literal("actual-document-default-only; no-layer-toggle-or-repaint-claim"),
  rawOnHintPolicy: z.literal("library-hint-only")}).strict();
const annotationType = z.object({typeName: text, nativeTypeCode: z.number().int().min(0).max(64).nullable()}).strict();
const annotations = z.object({presence: z.enum(["absent", "present", "unknown"]), count: count.nullable(),
  scannedCount: z.number().int().min(0).max(4096), typeCounts: z.array(annotationType.extend({count}).strict()).max(32),
  entries: z.array(annotationType.extend({xref: count}).strict()).max(32), entriesTruncated: z.boolean(), typesComplete: z.boolean(),
  countIncludesLinksAndWidgets: z.literal(true), countDefinition: z.literal("page-Annots-array-entries; not-distinct-xrefs-or-native-paint-items"),
  nativeGeometryAssignment: z.literal("unavailable"),
  mayAppearAsUnclassifiedNativePaint: z.literal(true)}).strict();
export const drawingDocumentMetadataSchema = z.object({ok: z.literal(true), kind: z.literal("drawing_document_metadata"),
  schemaVersion: z.literal(DRAWING_DOCUMENT_METADATA_SCHEMA), sourceSha256: sha,
  sourceSizeBytes: z.number().int().min(1).max(32 * 1024 * 1024), workerSha256: sha, parserVersion: z.literal("1.27.2.3"),
  metadataProfile: z.string().regex(/^pymupdf-metadata:1\.27\.2\.3:[a-f0-9]{64}$/u), status: z.enum(["ready", "blocked_password", "no_pages"]),
  document: z.object({format: z.literal("pdf"), pageCount: z.number().int().min(0).max(500), isRepaired: z.boolean(),
    encryption: z.object({isEncrypted: z.boolean(), requiresPassword: z.boolean(), authentication: z.literal("not_attempted"),
      passwordInputSupported: z.literal(false)}).strict()}).strict(),
  optionalContent, pages: z.array(z.object({pageNumber: z.number().int().min(1).max(500), coordinateFrame: frame,
    mediaBox: bounds, pageLabel: text.nullable(), pageLabelTruncated: z.boolean(), annotations}).strict()).max(50),
  pageWindow: z.object({start: z.number().int().min(1).max(500), limit: z.number().int().min(1).max(50),
    nextStart: z.number().int().min(1).max(500).nullable()}).strict(),
  quantityEligible: z.literal(false), requiresHumanReview: z.literal(true),
  nativeIndexIdentityPolicy: z.literal("separate-sidecar; native-geometry-ids-profile-unchanged"),
  paintFidelity: z.literal("metadata-only; no-annotation-linkage-layer-toggle-or-full-repaint-claim"),
  limitations: z.array(z.string().max(512)).min(1).max(8),
  resourceUsage: z.object({peakRssKiB: z.number().finite().nonnegative().nullable(), cpuSeconds: z.number().finite().nonnegative(),
    protection: z.string().max(128)}).strict()}).strict();
export type DrawingDocumentMetadata = z.infer<typeof drawingDocumentMetadataSchema>;
export const drawingDocumentMetadataErrorSchema = z.object({ok: z.literal(false), kind: z.literal("drawing_document_metadata"),
  schemaVersion: z.literal(DRAWING_DOCUMENT_METADATA_SCHEMA), code: z.string().min(1).max(64), error: z.string().min(1).max(512),
  quantityEligible: z.literal(false)}).strict();
export type DrawingDocumentMetadataWorkerError = z.infer<typeof drawingDocumentMetadataErrorSchema>;
export type DrawingDocumentMetadataExpectation = {sourceSha256: string; sizeBytes: number; workerSha256: string;
  request: DrawingDocumentMetadataRequest; frames?: ReadonlyMap<number, z.infer<typeof frame>>};
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : value && typeof value === "object"
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted((value as Record<string, unknown>)[key])])) : value;
const valueSha = (value: unknown) => createHash("sha256").update(JSON.stringify(sorted(value))).digest("hex");
export function drawingDocumentMetadataProfile(workerSha256: string): string {
  sha.parse(workerSha256);
  return "pymupdf-metadata:1.27.2.3:" + valueSha({schemaVersion: DRAWING_DOCUMENT_METADATA_SCHEMA, parserVersion: "1.27.2.3", workerSha256,
    annotationStrategy: "bounded-native-Annots-object-array; no-geometry-assignment",
    optionalContentStrategy: "default-config-and-unique-native-ui; raw-on-hint-only"});
}

/** Value/source/runtime binding only. The caller must independently authorize and revalidate the current project source. */
export function validateDrawingDocumentMetadata(value: unknown, expected: DrawingDocumentMetadataExpectation): DrawingDocumentMetadata {
  let metadata: DrawingDocumentMetadata;
  try {if (Buffer.byteLength(JSON.stringify(value)) > DRAWING_DOCUMENT_METADATA_LIMITS.outputBytes) fail("Metadata exceeds its fixed output bound.");
    metadata = drawingDocumentMetadataSchema.parse(value);} catch {return fail("Metadata violates the fixed worker contract.");}
  const request = parseDrawingDocumentMetadataRequest(expected.request), start = request.pageNumber ?? request.pageStart ?? 1,
    limit = request.pageNumber !== undefined ? 1 : request.pageLimit ?? 1, optional = metadata.optionalContent;
  if (metadata.sourceSha256 !== expected.sourceSha256 || request.sourceSha256 !== expected.sourceSha256
    || metadata.sourceSizeBytes !== expected.sizeBytes || metadata.workerSha256 !== expected.workerSha256
    || metadata.metadataProfile !== drawingDocumentMetadataProfile(expected.workerSha256)
    || metadata.pageWindow.start !== start || metadata.pageWindow.limit !== limit) fail("Metadata belongs to a different source, runtime or page locator.");
  const password = metadata.document.encryption.requiresPassword, pageCount = metadata.document.pageCount;
  if (metadata.status !== (password ? "blocked_password" : pageCount === 0 ? "no_pages" : "ready")) fail("Metadata document/password status contradicts its page availability.");
  if (password && (!metadata.document.encryption.isEncrypted || metadata.pages.length || optional.status !== "blocked_password"
    || optional.groupCount !== null || optional.configurationComplete || optional.effectiveStatesComplete || metadata.pageWindow.nextStart !== null))
    fail("Password-blocked metadata cannot expose authorized page/layer evidence.");
  if (!password) {
    const stop = Math.min(pageCount, start + limit - 1), expectedPages = pageCount === 0 ? [] : Array.from({length: stop - start + 1}, (_,i) => start + i);
    if (pageCount > 0 && start > pageCount || !isDeepStrictEqual(metadata.pages.map(page => page.pageNumber), expectedPages)
      || metadata.pageWindow.nextStart !== (pageCount > 0 && stop < pageCount ? stop + 1 : null)) fail("Metadata page directory omitted, duplicated or transplanted a requested page.");
  }
  if (optional.configurationComplete && optional.configurationSha256 !== valueSha(optional.configuration)) fail("The OCG configuration fingerprint is invalid.");
  if (optional.groupCount !== null && (optional.groups.length > optional.groupCount || optional.groupsTruncated !== (optional.groups.length < optional.groupCount)))
    fail("The OCG group coverage differs from its declared total.");
  if (optional.status === "not_present" && (optional.groupCount !== 0 || optional.groups.length || optional.configuration !== null
    || !optional.configurationComplete || !optional.effectiveStatesComplete)) fail("Absent OCG metadata cannot invent a layer configuration.");
  if (optional.effectiveStatesComplete && (optional.groupsTruncated || optional.uiEntriesTruncated || !optional.configurationComplete
    || optional.groups.some(group => group.nameTruncated || group.effectiveDefaultState === "unknown"))) fail("Ambiguous OCG visibility cannot claim complete effective states.");
  if (optional.status === "qualified" && !optional.effectiveStatesComplete) fail("Unqualified OCG states cannot claim default visibility.");
  if (!optional.configurationComplete && optional.configurationSha256 !== null) fail("Incomplete OCG configuration cannot have a complete fingerprint.");
  for (const group of optional.groups) {
    if (group.effectiveDefaultState !== "unknown" && (group.xref === 0 || group.nameTruncated
      || optional.groups.filter(other => other.name === group.name || other.xref === group.xref).length !== 1))
      fail("Direct, truncated or duplicate OCG mappings must keep effective visibility unknown.");
    if (group.effectiveDefaultState !== "unknown" && !["configuration-and-native-ui", "native-ui-confirmed-unchanged-base"].includes(group.stateBasis))
      fail("A library hint or ambiguous mapping cannot become an effective OCG state.");
    if (group.stateBasis === "configuration-and-native-ui") {
      const on = optional.configuration?.on ?? [], off = optional.configuration?.off ?? [], base = optional.configuration?.basestate ?? "ON";
      const derived = on.includes(group.xref) && off.includes(group.xref) ? null : on.includes(group.xref) ? true : off.includes(group.xref) ? false : base === "ON" ? true : base === "OFF" ? false : null;
      if (derived === null || group.effectiveDefaultOn !== derived) fail("Effective OCG state differs from its explicit configuration.");
    }
  }
  for (const page of metadata.pages) {
    if (page.coordinateFrame.pageNumber !== page.pageNumber || expected.frames?.has(page.pageNumber)
      && !isDeepStrictEqual(page.coordinateFrame, expected.frames.get(page.pageNumber))) fail("Metadata frame differs from its current native page.");
    const annotation = page.annotations, totalTypes = annotation.typeCounts.reduce((sum, type) => sum + type.count, 0);
    if (annotation.count === null ? annotation.presence !== "unknown" || annotation.typesComplete || annotation.scannedCount !== 0
      : annotation.presence !== (annotation.count > 0 ? "present" : "absent") || annotation.scannedCount > annotation.count
        || annotation.entriesTruncated !== (annotation.entries.length < annotation.count)) fail("Annotation presence/count coverage is inconsistent.");
    if (totalTypes !== annotation.scannedCount || annotation.entries.length > annotation.scannedCount
      || annotation.typesComplete && annotation.scannedCount !== annotation.count) fail("Annotation type coverage cannot claim an incomplete scan is complete.");
  }
  return metadata;
}
