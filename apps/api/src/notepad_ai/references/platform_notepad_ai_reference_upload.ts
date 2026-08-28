import type { PlatformProjectResourceResponse } from "#shared/projects";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { createStructuredDocumentTextExtraction } from "../../presets/core/platform_core_runtime_project_resource_tools.js";

const MAX_REFERENCE_UPLOAD_FILES = 5;
const MAX_REFERENCE_UPLOAD_BYTES = 7 * 1024 * 1024;
const MAX_REFERENCE_EXTRACTED_BYTES = 500_000;

export interface PlatformNotepadAiReferenceUploadFile {
  fileName: string;
  mimeType?: string;
  sizeBytes?: number;
  contentBase64: string;
}

export interface PlatformNotepadAiReferenceUploadRequest {
  files: PlatformNotepadAiReferenceUploadFile[];
}

export class PlatformNotepadAiReferenceUploadError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "PlatformNotepadAiReferenceUploadError";
  }
}

export async function createPlatformNotepadAiReferenceUpload(
  projects: PlatformProjectService,
  projectId: string,
  request: PlatformNotepadAiReferenceUploadRequest,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceResponse> {
  if (!Array.isArray(request.files) || !request.files.length) {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference upload requires files");
  }
  if (request.files.length > MAX_REFERENCE_UPLOAD_FILES) {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference upload accepts at most 5 files", 413);
  }
  const normalized = request.files.map(normalizeUploadFile);
  if (normalized.reduce((total, file) => total + file.content.byteLength, 0) > MAX_REFERENCE_UPLOAD_BYTES) {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference upload exceeds 7 MB", 413);
  }
  const extracted = await Promise.all(normalized.map(async (file) => ({
    file,
    text: await extractReferenceText(file)
  })));
  const plainText = extracted
    .map(({ file, text }) => `[${file.fileName}]\n${text}`)
    .join("\n\n")
    .slice(0, MAX_REFERENCE_EXTRACTED_BYTES)
    .trim();
  if (!plainText) {
    throw new PlatformNotepadAiReferenceUploadError("No readable reference text was extracted", 422);
  }
  const files = normalized.map((file) => ({
    fileName: file.fileName,
    ...(file.mimeType ? { mimeType: file.mimeType } : {}),
    sizeBytes: file.content.byteLength,
    contentBase64: file.content.toString("base64")
  }));
  return projects.createResource(projectId, {
    ...access,
    name: files.length === 1 ? files[0]!.fileName : `External writing references (${files.length})`,
    kind: "file",
    resourceType: "upload-files",
    icon: "upload",
    status: "draft",
    section: "files",
    tags: ["notepad-ai-reference"],
    fileCount: files.length,
    fileNames: files.map((file) => file.fileName),
    files,
    metadata: {
      source: "notepad-ai-reference-upload",
      notepadAiReference: true,
      plainText,
      extractedFileCount: files.length
    }
  });
}

interface NormalizedUploadFile {
  fileName: string;
  mimeType?: string;
  content: Buffer;
}

function normalizeUploadFile(file: PlatformNotepadAiReferenceUploadFile): NormalizedUploadFile {
  if (!file || typeof file !== "object") {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference file must be an object");
  }
  const fileName = typeof file.fileName === "string" ? file.fileName.trim() : "";
  if (!fileName || fileName.length > 500 || /[\u0000-\u001f\u007f]/u.test(fileName)) {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference file name is invalid");
  }
  const base64 = typeof file.contentBase64 === "string"
    ? file.contentBase64.replace(/\s/gu, "").replace(/-/gu, "+").replace(/_/gu, "/")
    : "";
  if (!base64 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(base64)) {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference file content is invalid");
  }
  const content = Buffer.from(base64, "base64");
  if (!content.length || content.byteLength > MAX_REFERENCE_UPLOAD_BYTES) {
    throw new PlatformNotepadAiReferenceUploadError("Notepad AI reference file is empty or too large", 413);
  }
  return {
    fileName,
    ...(typeof file.mimeType === "string" && file.mimeType.trim() ? { mimeType: file.mimeType.trim() } : {}),
    content
  };
}

async function extractReferenceText(file: NormalizedUploadFile): Promise<string> {
  if (isTextReference(file)) {
    const text = sanitizeText(file.content.toString("utf8"));
    if (text.length >= 2) return text;
  }
  const extraction = await createStructuredDocumentTextExtraction(
    file.content,
    { fileName: file.fileName, mimeType: file.mimeType },
    MAX_REFERENCE_EXTRACTED_BYTES
  );
  const text = sanitizeText(extraction?.textPreview ?? "");
  if (!extraction || extraction.quality === "unreadable" || text.length < 2) {
    throw new PlatformNotepadAiReferenceUploadError(
      `Reference file ${file.fileName} has no reliable extractable text`,
      422
    );
  }
  return text;
}

function isTextReference(file: Pick<NormalizedUploadFile, "fileName" | "mimeType">): boolean {
  return Boolean(file.mimeType?.startsWith("text/"))
    || /\.(?:csv|html?|json|md|markdown|txt|xml)$/iu.test(file.fileName);
}

function sanitizeText(value: string): string {
  return value
    .replace(/\u0000/gu, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, " ")
    .replace(/\r\n?/gu, "\n")
    .trim();
}
