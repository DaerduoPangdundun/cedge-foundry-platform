import { pipelineLocalUploadPreviewFromText } from "./pipelineLocalUploadPreview";
import type { PendingPipelineUploadFile } from "../core/pipelineTypes";

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.readAsDataURL(file);
  });
}

export async function fileToPendingPipelineUpload(file: File): Promise<PendingPipelineUploadFile> {
  const contentBase64 = await readFileAsBase64(file);
  const text = await file.text();
  const preview = pipelineLocalUploadPreviewFromText(file.name, text, file.size, file.type || undefined);
  return {
    fileName: file.name,
    ...(file.type ? { mimeType: file.type } : {}),
    sizeBytes: file.size,
    contentBase64,
    preview
  };
}
