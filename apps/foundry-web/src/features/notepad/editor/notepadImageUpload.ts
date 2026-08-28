import { apiPost } from "../../../shared/api";
import type { PageEnvelope } from "#shared";
import {
  NOTEPAD_IMAGE_MIME_TYPES,
  type NotepadImageAttributes,
  type NotepadImageMimeType
} from "#shared/notepad";

export const NOTEPAD_IMAGE_MAX_FILE_BYTES = 10 * 1024 * 1024;

interface ProjectResourceFileRecord {
  fileId: string;
  fileName: string;
  mimeType?: string;
}

interface ProjectResourceFilesResponse extends PageEnvelope<ProjectResourceFileRecord> {
  kind: "platform_project_resource_files";
}

export async function uploadNotepadImage(
  projectId: string,
  resourceId: string,
  file: File
): Promise<NotepadImageAttributes> {
  if (!(NOTEPAD_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error("Notepad pictures support PNG, JPEG, WebP, or GIF files.");
  }
  if (file.size <= 0 || file.size > NOTEPAD_IMAGE_MAX_FILE_BYTES) {
    throw new Error("Notepad pictures must be between 1 byte and 10 MB.");
  }
  const contentBase64 = await fileBase64(file);
  const response = await apiPost<ProjectResourceFilesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files`,
    {
      files: [{
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        contentBase64
      }]
    }
  );
  const uploaded = response.items[0];
  if (!uploaded?.fileId) throw new Error("The uploaded picture did not return a project file identity.");
  return {
    src: notepadImageFilePath(projectId, resourceId, uploaded.fileId),
    assetResourceId: resourceId,
    assetFileId: uploaded.fileId,
    fileName: uploaded.fileName || file.name,
    mimeType: file.type as NotepadImageMimeType,
    alt: file.name.replace(/\.[^.]+$/u, ""),
    title: null,
    widthMm: await defaultImageWidthMm(file),
    wrapStyle: "inline",
    alignment: "center"
  };
}

export function notepadImageFilePath(projectId: string, resourceId: string, fileId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files/${encodeURIComponent(fileId)}`;
}

async function fileBase64(file: File): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read the picture."));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.readAsDataURL(file);
  });
}

async function defaultImageWidthMm(file: File): Promise<number> {
  if (typeof URL.createObjectURL !== "function" || typeof Image !== "function") return 80;
  const objectUrl = URL.createObjectURL(file);
  try {
    const widthPx = await new Promise<number>((resolve) => {
      const image = new Image();
      let settled = false;
      const finish = (width: number) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timeout);
        resolve(width);
      };
      const timeout = globalThis.setTimeout(() => finish(0), 500);
      image.onload = () => finish(image.naturalWidth || 0);
      image.onerror = () => finish(0);
      image.src = objectUrl;
    });
    const widthMm = widthPx > 0 ? widthPx * 25.4 / 96 : 80;
    return Math.round(Math.min(140, Math.max(20, widthMm)) * 2) / 2;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
