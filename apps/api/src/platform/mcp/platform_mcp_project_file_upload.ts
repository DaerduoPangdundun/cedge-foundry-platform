import { createHash } from "node:crypto";
import type { ToolRunFailure } from "#shared";
import type { McpCallToolResult } from "#shared/mcp-protocol";
import { PROJECT_FILE_STORAGE_QUOTA_EXCEEDED } from "#shared/projects";
import { PlatformProjectFileQuotaError } from "../../core/persistence/platform_persistence_helpers.js";
import {cadTimingSpan} from "../cad/cad_timing.js";
import type {CadSavedRevision} from "../cad/cad_saved_revision.js";
import {withFileUploadCadSource} from "../projects/file-operations/file_upload_cad_revision.js";
import {
  FILE_UPLOAD_CHUNK_BYTES, FILE_UPLOAD_LARGE_CHUNK_BYTES, FILE_UPLOAD_OPERATIONS, type FileUploadAction, type FileUploadResult
} from "../projects/file-operations/file_upload_contract.js";

export type PlatformMcpFileUpload = (name: string, args: Record<string, unknown>) => Promise<McpCallToolResult>;
export const projectFileSha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

/** The existing upload transaction owns chunk validation, publication, and exact replay. */
export async function uploadPlatformMcpProjectFile(
  file: { projectId: string; fileName: string; mimeType: string; bytes: Buffer; idempotencyKey: string },
  upload: PlatformMcpFileUpload,
  options: { signal?: AbortSignal; cadRevision?: CadSavedRevision; stageVerifiedContent?: boolean } = {}
) {
  const {projectId, fileName, mimeType, bytes, idempotencyKey} = file;
  const sha256 = projectFileSha256(bytes);
  const transfer = async (action: FileUploadAction, args: Record<string, unknown>): Promise<FileUploadResult> => {
    options.signal?.throwIfAborted();
    const result = await upload(FILE_UPLOAD_OPERATIONS[action], args);
    const failure = result.structuredContent?.failure as ToolRunFailure | undefined;
    if (failure?.code === PROJECT_FILE_STORAGE_QUOTA_EXCEEDED) {
      const limit = failure.limitBytes;
      if (typeof limit === "number" && Number.isSafeInteger(limit) && limit >= 0) {
        throw new PlatformProjectFileQuotaError(limit);
      }
      throw new Error("Project file storage limit exceeded. Remove project files you uploaded before adding more.");
    }
    const operation = result.structuredContent?.result as {data?: FileUploadResult} | undefined;
    if (result.isError || result.structuredContent?.ok !== true || !operation?.data?.upload) {
      throw new Error("Project file upload unavailable");
    }
    return operation.data;
  };
  const begin = () => cadTimingSpan("upload.begin", () => transfer("begin", {
    fileName, mimeType, sizeBytes: bytes.length, sha256, preferredChunkSizeBytes: FILE_UPLOAD_LARGE_CHUNK_BYTES, idempotencyKey
  }));
  const { upload: initial } = await (options.cadRevision || options.stageVerifiedContent
    ? withFileUploadCadSource({
      projectId, fileName, sizeBytes: bytes.length, sha256, idempotencyKey, revision: options.cadRevision,
      ...(options.stageVerifiedContent ? { content: bytes } : {})
    }, begin) : begin());
  const { uploadId, chunkSizeBytes } = initial;
  if (!uploadId || ![FILE_UPLOAD_CHUNK_BYTES, FILE_UPLOAD_LARGE_CHUNK_BYTES].includes(chunkSizeBytes)
      || initial.sha256 !== sha256 || initial.sizeBytes !== bytes.length || initial.fileName !== fileName) {
    throw new Error("Project file upload identity changed");
  }
  // A begin receipt may predate the server-side staging of verified content.
  const firstChunk = options.stageVerifiedContent ? initial.nextChunkIndex : 0;
  if (!Number.isSafeInteger(firstChunk) || firstChunk < 0 || firstChunk > Math.ceil(bytes.length / chunkSizeBytes)
      || options.stageVerifiedContent && initial.receivedBytes !== Math.min(firstChunk * chunkSizeBytes, bytes.length)) {
    throw new Error("Project file upload progress changed");
  }
  for (let index = firstChunk, offset = firstChunk * chunkSizeBytes; offset < bytes.length; index++, offset += chunkSizeBytes) {
    const chunk = bytes.subarray(offset, offset + chunkSizeBytes);
    await cadTimingSpan("upload.chunk", () => transfer("chunk", {
      uploadId, index, contentBase64: chunk.toString("base64"), sha256: projectFileSha256(chunk)
    }));
  }
  const committed = await cadTimingSpan("upload.commit", () => transfer("commit", { uploadId }));
  const saved = committed.file;
  if (committed.upload.status !== "completed" || !saved || saved.projectId !== projectId || saved.fileName !== fileName
      || saved.sha256 !== sha256 || saved.sizeBytes !== bytes.length || !saved.resourceId || !saved.fileId) {
    throw new Error("Saved project file identity unavailable");
  }
  return saved;
}
