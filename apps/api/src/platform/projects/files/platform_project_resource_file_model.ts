import { createHash, randomUUID } from "node:crypto";
import { FREE_APPLICATION_SOURCE_LIMITS } from "#shared/applications";
import type { PlatformProjectResourceFileMetadata } from "../platform_project_contract.js";
import type { PlatformProjectResourceFileBlob } from "./platform_project_resource_file_persistence.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";

const MAX_UPLOADED_FILES = 10;
const DEFAULT_MAX_UPLOADED_FILE_BYTES = 5 * 1024 * 1024;
export const FREE_APPLICATION_SOURCE_UPLOAD_LIMITS = {
  maxFiles: FREE_APPLICATION_SOURCE_LIMITS.maxFiles,
  maxFileBytes: FREE_APPLICATION_SOURCE_LIMITS.maxFileBytes,
  maxTotalBytes: FREE_APPLICATION_SOURCE_LIMITS.maxBytes
} as const;

interface ProjectResourceFileUploadLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}
// Multipart ingestion avoids base64 expansion and uses the platform's bounded
// single-file upload size. JSON uploads retain their existing smaller limit.
export const MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES = 200 * 1024 * 1024;

export function maxStoredProjectResourceFileBytes(): number {
  return Math.max(MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES, maxUploadedProjectResourceFileBytes());
}

export function normalizeProjectResourceFileNames(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new PlatformProjectError("file names must be an array", 400);
  }
  const names = Array.from(new Set(
    value
      .map((item) => textValue(item))
      .filter((item): item is string => Boolean(item))
  ));
  return names.length ? names : undefined;
}

export function normalizeUploadedProjectResourceFiles(
  value: unknown,
  projectId: string,
  resourceId: string,
  actor: string,
  at: string,
  limits?: ProjectResourceFileUploadLimits
): PlatformProjectResourceFileBlob[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new PlatformProjectError("uploaded files must be an array", 400);
  if (value.length > (limits?.maxFiles ?? MAX_UPLOADED_FILES)) throw new PlatformProjectError("too many uploaded files", 413);
  let totalBytes = 0;
  return value.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new PlatformProjectError("uploaded file must be an object", 400);
    }
    const candidate = item as Record<string, unknown>;
    const fileName = textValue(candidate.fileName ?? candidate.name);
    if (!fileName) throw new PlatformProjectError("uploaded file name is required", 400);
    const content = decodeUploadedFileContent(candidate.contentBase64 ?? candidate.content);
    if (limits && content.byteLength > limits.maxFileBytes) {
      throw new PlatformProjectError("application source file exceeds 2 MiB", 413);
    }
    totalBytes += content.byteLength;
    if (limits && totalBytes > limits.maxTotalBytes) {
      throw new PlatformProjectError("application source exceeds 4 MiB", 413);
    }
    const mimeType = normalizeMimeType(candidate.mimeType ?? candidate.type);
    return {
      projectId,
      resourceId,
      fileId: `file-${slugValue(fileName)}-${randomUUID().slice(0, 8)}`,
      fileName,
      ...(mimeType ? { mimeType } : {}),
      sizeBytes: content.byteLength,
      sha256: createHash("sha256").update(content).digest("hex"),
      content,
      createdAt: at,
      createdBy: actor
    };
  });
}

export function projectResourceFileMetadata(file: PlatformProjectResourceFileBlob): PlatformProjectResourceFileMetadata {
  const { content: _content, storage: _storage, ...metadata } = file;
  return metadata;
}

export function assertProjectResourceFileContentIntegrity(
  file: PlatformProjectResourceFileMetadata,
  content: Buffer
): void {
  const actualSha256 = createHash("sha256").update(content).digest("hex");
  if (content.byteLength !== file.sizeBytes || actualSha256 !== file.sha256) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
}

function decodeUploadedFileContent(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) {
    if (!value.length) throw new PlatformProjectError("uploaded file content is required", 400);
    if (value.byteLength > MAX_PROJECT_RESOURCE_BINARY_FILE_BYTES) {
      throw new PlatformProjectError("uploaded file is too large", 413);
    }
    return value;
  }
  const raw = textValue(value);
  if (!raw) throw new PlatformProjectError("uploaded file content is required", 400);
  const base64 = raw.startsWith("data:") ? raw.slice(raw.indexOf(",") + 1) : raw;
  if (!/^[A-Za-z0-9+/=\s_-]+$/.test(base64)) {
    throw new PlatformProjectError("uploaded file content must be base64", 400);
  }
  const normalized = base64.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const content = Buffer.from(normalized, "base64");
  if (!content.length) throw new PlatformProjectError("uploaded file content is required", 400);
  if (content.byteLength > maxUploadedProjectResourceFileBytes()) {
    throw new PlatformProjectError("uploaded file is too large", 413);
  }
  return content;
}

export function maxUploadedProjectResourceFileBytes(): number {
  const configured = Number(process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES);
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : DEFAULT_MAX_UPLOADED_FILE_BYTES;
}

function normalizeMimeType(value: unknown): string | undefined {
  const mimeType = textValue(value);
  return mimeType && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mimeType) ? mimeType : undefined;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function slugValue(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "item";
}
