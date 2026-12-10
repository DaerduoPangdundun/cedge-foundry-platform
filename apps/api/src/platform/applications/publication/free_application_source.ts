import { TextDecoder, isDeepStrictEqual } from "node:util";
import { FREE_APPLICATION_SOURCE_LIMITS, type PlatformFreeApplicationPublishRequest, type PlatformFreeApplicationSourceResponse } from "#shared/applications";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceFileResponse, PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../projects/platform_project_contract.js";
import { HttpRouteError } from "../../../http/route_helpers.js";
import { freeApplicationDigest, freeApplicationSourcePath } from "./free_application_build.js";

export const FREE_APPLICATION_SOURCE_MAX_BYTES = FREE_APPLICATION_SOURCE_LIMITS.maxBytes;
export const FREE_APPLICATION_SOURCE_MAX_FILE_BYTES = FREE_APPLICATION_SOURCE_LIMITS.maxFileBytes;
export const FREE_APPLICATION_SOURCE_MAX_FILES = FREE_APPLICATION_SOURCE_LIMITS.maxFiles;
export const FREE_APPLICATION_SOURCE_METADATA_PAGE_LIMIT = 20;
const METADATA_PAGE_SIZE = 200;

type SourceHead = { id: string | null; committedAt?: string };
type SourceSnapshot = Pick<PlatformFreeApplicationSourceResponse, "sourceTransactionId" | "files"> & { sourceTransactionCommittedAt?: string };
type SourceUpload = { fileName: string; mimeType: string; content: Buffer };

function snapshotIdentity(page: PlatformProjectResourceFileResponse): SourceHead {
  const kernel = page.kernel?.activeView?.transactionId ?? null;
  const storage = page.storage?.activeView?.transactionId ?? null;
  if ((kernel !== null && (typeof kernel !== "string" || !kernel.trim() || kernel.length > 200 || kernel.trim() !== kernel))
    || (storage !== null && (typeof storage !== "string" || !storage.trim() || storage.length > 200 || storage.trim() !== storage))
    || (kernel !== null && storage !== null && kernel !== storage)) {
    throw new HttpRouteError("application source snapshot metadata is inconsistent", 409);
  }
  const timestampValues = [page.kernel?.activeView?.transactionCommittedAt, page.storage?.activeView?.transactionCommittedAt]
    .filter((value) => value != null);
  if (timestampValues.some((value) => typeof value !== "string" || !Number.isFinite(Date.parse(value)))) {
    throw new HttpRouteError("application source snapshot metadata is inconsistent", 409);
  }
  const timestamps = timestampValues.map((value) => new Date(value).toISOString());
  if (timestamps.length === 2 && timestamps[0] !== timestamps[1]) {
    throw new HttpRouteError("application source snapshot metadata is inconsistent", 409);
  }
  return { id: kernel ?? storage, ...(timestamps[0] && { committedAt: timestamps[0] }) };
}

async function listSourceFiles(
  projects: PlatformProjectService,
  resource: PlatformProjectResourceRecord,
  access: PlatformProjectAccessOptions,
  uploads?: ReadonlyMap<string, { mimeType: string; sizeBytes: number; sha256: string }>
) {
  const initial = await projects.listResourceFiles(resource.projectId, resource.resourceId, { ...access, limit: 1 });
  const source = snapshotIdentity(initial);
  const sourceTransactionId = source.id;
  const files: PlatformProjectResourceFileRecord[] = [];
  const seenCursors = new Set<string>(), seenIds = new Set<string>(), sourcePaths = new Set<string>();
  let cursor: string | undefined, metadataBytes = 0;
  for (let pageNumber = 0; pageNumber < FREE_APPLICATION_SOURCE_METADATA_PAGE_LIMIT; pageNumber++) {
    const page = await projects.listResourceFiles(resource.projectId, resource.resourceId, {
      ...access, limit: METADATA_PAGE_SIZE, ...(cursor ? { cursor } : {}),
      ...(sourceTransactionId ? { endTransactionId: sourceTransactionId } : {})
    });
    if (!Array.isArray(page.items) || page.items.length > METADATA_PAGE_SIZE) throw new HttpRouteError("application source metadata exceeds the page limit", 413);
    // Snapshot listings may omit active-view metadata; if supplied it must match the requested snapshot.
    const listed = snapshotIdentity(page);
    if ((listed.id !== null && listed.id !== sourceTransactionId)
      || (listed.committedAt !== undefined && source.committedAt !== undefined && listed.committedAt !== source.committedAt)) {
      throw new HttpRouteError("application source changed during listing; reload before reading", 409);
    }
    for (const file of page.items) {
      if (file.projectId !== resource.projectId || file.resourceId !== resource.resourceId || typeof file.fileId !== "string" || !file.fileId
        || typeof file.fileName !== "string" || seenIds.has(file.fileId)) throw new HttpRouteError("application source metadata contains invalid or repeated files", 409);
      seenIds.add(file.fileId);
      if (file.fileName.startsWith(".free-app/") || !/\.(tsx?|jsx?|css|json)$/u.test(file.fileName)) continue;
      if (uploads) {
        const upload = uploads.get(file.fileName);
        if (!upload || sourcePaths.has(file.fileName) || file.mimeType !== upload.mimeType
          || file.sizeBytes !== upload.sizeBytes || file.sha256 !== upload.sha256) {
          return { source, files, matches: false };
        }
      }
      const path = freeApplicationSourcePath(file.fileName);
      if (path.length > FREE_APPLICATION_SOURCE_LIMITS.maxPathLength) throw new HttpRouteError("application source path exceeds its limit", 413);
      if (sourcePaths.has(path)) throw new HttpRouteError("application source contains duplicate paths", 409);
      sourcePaths.add(path);
      if (files.length >= FREE_APPLICATION_SOURCE_MAX_FILES) throw new HttpRouteError(`application source exceeds ${FREE_APPLICATION_SOURCE_MAX_FILES} files`, 413);
      if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0 || typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(file.sha256)) {
        throw new HttpRouteError("application source metadata is invalid", 409);
      }
      if (file.sizeBytes > FREE_APPLICATION_SOURCE_MAX_FILE_BYTES) throw new HttpRouteError("application source file exceeds 2 MiB", 413);
      metadataBytes += file.sizeBytes;
      if (metadataBytes > FREE_APPLICATION_SOURCE_MAX_BYTES) throw new HttpRouteError("application source exceeds 4 MiB", 413);
      files.push(file);
    }
    const next = page.page.nextCursor;
    if (next === null || next === undefined) break;
    if (typeof next !== "string" || !next.trim() || next.length > 4096 || seenCursors.has(next)) throw new HttpRouteError("application source listing returned an invalid or repeated cursor", 409);
    seenCursors.add(next);
    if (!sourceTransactionId) throw new HttpRouteError("application source pagination requires a committed snapshot", 409);
    if (pageNumber + 1 >= FREE_APPLICATION_SOURCE_METADATA_PAGE_LIMIT) throw new HttpRouteError("application source metadata exceeds 20 pages", 413);
    cursor = next;
  }
  return { source, files, matches: uploads?.size === files.length };
}

function isSameResource(current: PlatformProjectResourceRecord, resource: PlatformProjectResourceRecord): boolean {
  return current.projectId === resource.projectId && current.resourceId === resource.resourceId
    && current.resourceType === resource.resourceType;
}

async function assertSourceCurrent(
  projects: PlatformProjectService,
  resource: PlatformProjectResourceRecord,
  access: PlatformProjectAccessOptions,
  source: SourceHead,
  resourceUpdatedAt: string
): Promise<void> {
  const final = snapshotIdentity(await projects.listResourceFiles(resource.projectId, resource.resourceId, { ...access, limit: 1 }));
  if (final.id !== source.id || final.committedAt !== source.committedAt) {
    throw new HttpRouteError("application source changed during reading; reload before reading", 409);
  }
  const current = (await projects.getResource!(resource.projectId, resource.resourceId, access)).resource;
  if (!current || !isSameResource(current, resource) || current.updatedAt !== resourceUpdatedAt) {
    throw new HttpRouteError("application resource changed during reading; reload before reading", 409);
  }
}

async function readSourceFiles(
  projects: PlatformProjectService,
  resource: PlatformProjectResourceRecord,
  access: PlatformProjectAccessOptions,
  { source, files }: Awaited<ReturnType<typeof listSourceFiles>>,
  resourceUpdatedAt: string
): Promise<SourceSnapshot> {
  const sourceTransactionId = source.id;
  const sources: PlatformFreeApplicationSourceResponse["files"] = [];
  let readBytes = 0;
  for (const file of files) {
    const content = sourceTransactionId && projects.readResourceFileAtTransaction
      ? await projects.readResourceFileAtTransaction(resource.projectId, resource.resourceId, sourceTransactionId, file.fileId, access)
      : await projects.readResourceFile(resource.projectId, resource.resourceId, file.fileId, access);
    if (!Buffer.isBuffer(content.content)) throw new HttpRouteError("application source returned invalid bytes", 409);
    readBytes += content.content.byteLength;
    if (content.content.byteLength > FREE_APPLICATION_SOURCE_MAX_FILE_BYTES || readBytes > FREE_APPLICATION_SOURCE_MAX_BYTES) throw new HttpRouteError("application source exceeds its byte limit", 413);
    if (content.content.byteLength !== file.sizeBytes || content.file.fileId !== file.fileId || content.file.fileName !== file.fileName
      || content.file.projectId !== resource.projectId || content.file.resourceId !== resource.resourceId
      || content.file.mimeType !== file.mimeType || content.file.sha256 !== file.sha256
      || freeApplicationDigest(content.content) !== file.sha256) throw new HttpRouteError("application source integrity check failed", 409);
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content.content); }
    catch { throw new HttpRouteError("application source is not valid UTF-8", 409); }
    sources.push({ fileId: file.fileId, path: file.fileName, sha256: file.sha256, content: text });
  }
  await assertSourceCurrent(projects, resource, access, source, resourceUpdatedAt);
  return {
    sourceTransactionId,
    ...(source.committedAt ? { sourceTransactionCommittedAt: source.committedAt } : {}),
    files: sources
  };
}

/** Reads the executable source at one immutable snapshot, excluding publication artifacts. */
export async function readFreeApplicationSources(
  projects: PlatformProjectService,
  resource: PlatformProjectResourceRecord,
  access: PlatformProjectAccessOptions
): Promise<SourceSnapshot> {
  const resourceUpdatedAt = resource.updatedAt;
  const listing = await listSourceFiles(projects, resource, access);
  return readSourceFiles(projects, resource, access, listing, resourceUpdatedAt);
}

export async function saveFreeApplicationSources(
  projects: PlatformProjectService,
  resource: PlatformProjectResourceRecord,
  access: PlatformProjectAccessOptions,
  files: SourceUpload[],
  draft: PlatformFreeApplicationPublishRequest | null | undefined
): Promise<{ resource: PlatformProjectResourceRecord; source: SourceSnapshot }> {
  if (!projects.replaceResourceFiles) throw new HttpRouteError("application source storage is unavailable", 503);
  const { projectId, resourceId, updatedAt } = resource;
  const draftChanged = draft !== undefined && !isDeepStrictEqual(resource.metadata?.freeApplicationDraft ?? null, draft);
  const uploads = new Map(files.map(({ fileName, mimeType, content }) => [fileName, {
    mimeType, content, sizeBytes: content.byteLength, sha256: freeApplicationDigest(content)
  }]));
  const listing = await listSourceFiles(projects, resource, access, uploads);
  const head = listing.source;
  if (listing.matches) {
    const source = await readSourceFiles(projects, resource, access, listing, updatedAt);
    if (source.files.every(file => uploads.get(file.path)?.content.equals(Buffer.from(file.content)))) {
      if (!draftChanged) return { resource, source };
      const result = await projects.updateResource(projectId, resourceId, {
        ...access,
        expectedUpdatedAt: updatedAt,
        metadata: { ...resource.metadata, freeApplicationDraft: draft }
      });
      if (!isSameResource(result.resource, resource)) throw new HttpRouteError("application resource changed during saving", 409);
      await assertSourceCurrent(projects, resource, access, head, result.resource.updatedAt);
      return { resource: result.resource, source };
    }
  } else {
    await assertSourceCurrent(projects, resource, access, head, updatedAt);
  }

  const written = await projects.replaceResourceFiles(projectId, resourceId, {
    ...access,
    expectedUpdatedAt: updatedAt,
    files,
    freeApplicationSource: {
      ...(head.id && head.committedAt ? { expectedHead: { transactionId: head.id, committedAt: head.committedAt } } : {}),
      ...(draftChanged ? { draft } : {})
    }
  });
  const current = (await projects.getResource!(projectId, resourceId, access)).resource;
  if (!current) throw new HttpRouteError("application resource is unavailable", 404);
  if (!isSameResource(current, resource) || current.updatedAt !== written.activeView.transactionCommittedAt) {
    throw new HttpRouteError("application resource changed during saving. Reload before saving again.", 409);
  }
  const source = await readFreeApplicationSources(projects, current, access);
  if (source.sourceTransactionId !== written.activeView.transactionId
    || source.sourceTransactionCommittedAt !== written.activeView.transactionCommittedAt) {
    throw new HttpRouteError("application source changed during saving. Reload before saving again.", 409);
  }
  return { resource: current, source };
}
