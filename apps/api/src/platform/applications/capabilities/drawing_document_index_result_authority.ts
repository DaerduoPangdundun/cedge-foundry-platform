import type {ToolResultRecord} from "#shared";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {parseDrawingDocumentPooledIndexManifestBytes, type DrawingDocumentStoredIndexManifest} from "@foundry-platform/drawing-document-engine";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../projects/platform_project_contract.js";
import type {PlatformToolService} from "../../../core/runtime/platform_runtime_services.js";
import {parseDrawingDocumentIndexManifestBytes, pdfIndexSha} from "../../../presets/core/platform_core_runtime_drawing_document_index_storage.js";
import {snapshotDrawingDocumentResult, sameDrawingDocumentResultSnapshot} from "../../../presets/core/drawing_document_result_snapshot.js";
import {ToolResultSourceAccessError} from "./tool_result_source_authority.js";

export type DrawingDocumentIndexResultServices = {projects?: PlatformProjectService;
  tools?: Pick<PlatformToolService, "getResult" | "getResultArtifact">; allowedSourceResourceIds?: readonly string[]};
export type DrawingDocumentIndexSourceAccess = (fresh: boolean) => Promise<{
  actor?: string; organizationId: string; spaceId: string; accessOptions: PlatformProjectAccessOptions;
}>;
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200;
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const producerResourceId = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value.trim() : undefined;
const unavailable = () => new ToolResultSourceAccessError("The drawing document source or sealed index is no longer available in this result's authorized scope.", 404);

export function assertDrawingDocumentIndexSource(record: ToolResultRecord, source: Record<string, unknown>,
  reference: Record<string, unknown>, allowedSourceResourceIds?: readonly string[]): asserts source is Record<string, unknown> & {projectId: string; resourceId: string; fileId: string} {
  if (source.sourceScope !== "project_file" || !id(source.projectId) || source.projectId !== record.projectId
    || !id(source.resourceId) || !id(source.fileId) || !sha(source.sourceSha256)
    || source.fileId !== reference.fileId || source.sourceSha256 !== reference.expectedSourceSha256
    || producerResourceId(reference.sourceResourceId) !== undefined && source.resourceId !== producerResourceId(reference.sourceResourceId)
    || !Number.isSafeInteger(source.sizeBytes) || Number(source.sizeBytes) < 1 || Number(source.sizeBytes) > 32 * 1024 * 1024
    || allowedSourceResourceIds && !allowedSourceResourceIds.includes(source.resourceId)) throw unavailable();
}

/** Reopens the current independently sealed index, including the private manifest bytes, without loading geometry. */
export async function authorizeDrawingDocumentStoredIndexReferenceAccess(context: DrawingDocumentIndexResultServices, record: ToolResultRecord,
  source: Record<string, unknown>, reference: Record<string, unknown>, expected: {manifestSha256: unknown; parserProfile: unknown; frame: unknown}, sourceAccess: DrawingDocumentIndexSourceAccess) {
  if (!context.tools?.getResult || !context.tools.getResultArtifact) throw new ToolResultSourceAccessError("The sealed PDF index result service is unavailable.", 503);
  if (!id(reference.indexResultId) || !sha(reference.indexResultSha256) || !Number.isSafeInteger(reference.pageNumber)
    || Number(reference.pageNumber) < 1 || Number(reference.pageNumber) > 500 || !sha(expected.manifestSha256)) throw unavailable();
  assertDrawingDocumentIndexSource(record, source, reference, context.allowedSourceResourceIds);
  const access = await sourceAccess(false);
  const original = object(record.input), filters = {projectId: record.projectId, resourceId: record.resourceId, resourceType: record.resourceType,
    organizationId: access.organizationId, spaceId: access.spaceId};
  if (!id(original.actor) || original.actor !== access.actor || !id(original.agentId) || !id(record.resourceId) || record.resourceType !== "runtime-agent") throw unavailable();
  const origin = await context.tools.getResult(reference.indexResultId, filters), input = object(origin?.input), result = object(origin?.result), originSource = object(result.source);
  if (!origin || origin.resultId !== reference.indexResultId || origin.sha256 !== reference.indexResultSha256
    || origin.projectId !== record.projectId || origin.resourceId !== record.resourceId || origin.resourceType !== record.resourceType
    || origin.tool.name !== "agent.inspect_drawing_document" || result.ok !== true || result.kind !== "drawing_document" || result.operation !== "index"
    || input.operation !== "index" || input.actor !== original.actor || input.agentId !== original.agentId
    || input.fileId !== reference.fileId || input.expectedSourceSha256 !== reference.expectedSourceSha256 || (input.pageNumber === undefined ? 1 : input.pageNumber) !== reference.pageNumber
    || producerResourceId(input.sourceResourceId) !== undefined && producerResourceId(input.sourceResourceId) !== source.resourceId
    || ["sourceScope", "projectId", "resourceId", "fileId", "sourceSha256", "sizeBytes"].some(key => originSource[key] !== source[key])) throw unavailable();
  // Keep every pre-read sealed JSON value even if a backing service exposes
  // mutable instances. Server-only access symbols never belong to this wire
  // identity; source and current authority are independently verified below.
  let originSnapshot: ToolResultRecord;
  try {originSnapshot = snapshotDrawingDocumentResult(origin);} catch {throw unavailable();}
  const index = object(result.index), artifacts = result.artifacts;
  if (!Array.isArray(artifacts) || artifacts.length !== 1 || index.artifactIndex !== 0) throw unavailable();
  const artifact = object(artifacts[0]), payload = object(artifact.payload);
  if (artifact.kind !== "drawing_document_index" || artifact.sourceSha256 !== source.sourceSha256 || artifact.pageNumber !== reference.pageNumber
    || index.manifestSha256 !== expected.manifestSha256 || payload.sha256 !== expected.manifestSha256
    || payload.kind !== "tool_result_artifact" || payload.mediaType !== "application/json"
    || !Number.isSafeInteger(payload.sizeBytes) || Number(payload.sizeBytes) < 1 || Number(payload.sizeBytes) > 2 * 1024 * 1024) throw unavailable();
  const manifestRef = typeof payload.blobRef === "string"
    ? /^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/tool-result-artifacts\/([a-f0-9]{64})$/u.exec(payload.blobRef) : null;
  if (!manifestRef || [".", ".."].includes(manifestRef[2]!) || manifestRef[3] !== payload.sha256) throw unavailable();
  const binary = await context.tools.getResultArtifact(origin.resultId, 0, filters);
  if (!binary || binary.mediaType !== "application/json" || binary.sha256 !== payload.sha256 || binary.sizeBytes !== payload.sizeBytes
    || binary.content.byteLength !== payload.sizeBytes || createHash("sha256").update(binary.content).digest("hex") !== payload.sha256) throw unavailable();
  let manifest: DrawingDocumentStoredIndexManifest;
  try {
    const schema = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(binary.content))?.schemaVersion;
    manifest = schema === "drawing-document-index.v2"
      ? parseDrawingDocumentPooledIndexManifestBytes(binary.content, String(source.sourceSha256), Number(reference.pageNumber))
      : parseDrawingDocumentIndexManifestBytes(binary.content, String(source.sourceSha256), Number(reference.pageNumber));
    if (index.schemaVersion !== manifest.schemaVersion) throw unavailable();
    if (manifest.header.parserProfile !== expected.parserProfile || index.parserProfile !== expected.parserProfile
      || !isDeepStrictEqual(manifest.coordinateFrame, expected.frame) || !isDeepStrictEqual(artifact.coordinateFrame, expected.frame)
      || !isDeepStrictEqual(object(result.page).coordinateFrame, expected.frame) || artifact.pageFingerprint !== manifest.coordinateFrame.pageFingerprint) throw unavailable();
    // The namespace is taken only from the independently loaded, scoped and
    // byte-verified sealed origin manifest. Never from a query/caller field or a
    // guessed deployment namespace. Geometry bytes remain unopened here.
    if (manifest.schemaVersion === "drawing-document-index.v1") {
      const collection = `pdf-index-${String(source.sourceSha256).slice(0, 16)}-${reference.pageNumber}-${pdfIndexSha(manifest.header.parserProfile).slice(0, 12)}`;
      for (const chunk of manifest.chunks) if (!["local", "s3", "oss"].some(scheme =>
        chunk.payload.blobRef === `${scheme}://platform-blobs/${manifestRef[2]}/${collection}/${chunk.payload.sha256}`)) throw unavailable();
    } else {
      // The independently sealed outer root is the authority for its owner.
      // This metadata guard does not open inner storage or geometry chunks.
      const inner = /^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_-]+)\/([a-f0-9]{64})$/u.exec(manifest.storage.payload.blobRef);
      if (!inner || inner[1] !== manifestRef[1] || inner[2] !== manifestRef[2] || inner[4] !== manifest.storage.payload.sha256) throw unavailable();
    }
  } catch {throw unavailable();}
  // A revoked/replaced index or source during the artifact read must not release derived evidence.
  const fresh = await context.tools.getResult(origin.resultId, filters);
  if (!fresh || !sameDrawingDocumentResultSnapshot(fresh, originSnapshot)) throw unavailable();
  const latestAccess = await sourceAccess(true);
  if (latestAccess.actor !== access.actor || latestAccess.organizationId !== access.organizationId || latestAccess.spaceId !== access.spaceId) throw unavailable();
  return {origin: originSnapshot, filters, manifest};
}

/** Existing grants and consumers remain v1-only until separately migrated. */
export async function authorizeDrawingDocumentIndexReferenceAccess(...args: Parameters<typeof authorizeDrawingDocumentStoredIndexReferenceAccess>) {
  const sealed = await authorizeDrawingDocumentStoredIndexReferenceAccess(...args);
  if (sealed.manifest.schemaVersion !== "drawing-document-index.v1") throw unavailable();
  return {...sealed, manifest: sealed.manifest};
}

