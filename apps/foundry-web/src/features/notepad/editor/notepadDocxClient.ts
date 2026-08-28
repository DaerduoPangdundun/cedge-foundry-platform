import type { NotepadDocumentContentEnvelope, NotepadDocumentNode, NotepadPageSetup } from "#shared/notepad";
import type { NotepadDocxDiagnostic } from "#notepad-runtime/docx";
import { apiPost } from "../../../shared/api";

export const NOTEPAD_DOCX_MAX_FILE_BYTES = 6 * 1024 * 1024;

export interface NotepadDocxExportPreview {
  kind: "foundry.notepad.docx.export";
  fileName: string;
  mimeType: string;
  byteLength: number;
  contentBase64: string;
  diagnostics: NotepadDocxDiagnostic[];
}

export interface NotepadDocxImportPreview {
  kind: "foundry.notepad.docx.import-preview";
  fileName: string;
  title: string | null;
  document: NotepadDocumentNode;
  pageSetup: NotepadPageSetup | null;
  diagnostics: NotepadDocxDiagnostic[];
}

export async function requestNotepadDocxExport(
  projectId: string,
  resourceId: string,
  content: NotepadDocumentContentEnvelope,
  title: string
): Promise<NotepadDocxExportPreview> {
  return apiPost<NotepadDocxExportPreview>(notepadDocxPath(projectId, resourceId, "export"), { content, title });
}

export async function requestNotepadDocxImportPreview(
  projectId: string,
  resourceId: string,
  file: File
): Promise<NotepadDocxImportPreview> {
  if (!file.name.toLowerCase().endsWith(".docx")) throw new Error("Only .docx files are accepted");
  if (!file.size || file.size > NOTEPAD_DOCX_MAX_FILE_BYTES) throw new Error("DOCX file exceeds the 6 MB limit");
  const contentBase64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
  return apiPost<NotepadDocxImportPreview>(notepadDocxPath(projectId, resourceId, "import-preview"), {
    fileName: file.name,
    contentBase64
  });
}

export function downloadNotepadDocx(preview: NotepadDocxExportPreview): void {
  const bytes = base64ToBytes(preview.contentBase64);
  if (bytes.byteLength !== preview.byteLength) throw new Error("DOCX response size does not match its metadata");
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: preview.mimeType });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = preview.fileName;
  link.click();
  URL.revokeObjectURL(href);
}

function notepadDocxPath(projectId: string, resourceId: string, operation: "export" | "import-preview"): string {
  return `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/notepad-docx/${operation}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
