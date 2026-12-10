import type {PlatformProjectResourceFileRecord} from "../platform_project_contract.js";
import type {WorkbookCellWindowRequest} from "./platform_workbook_cell_window.js";
import {boundedTextPreview, type ProjectResourceFileTextExtraction} from "./platform_project_file_text_common.js";
import {createDocxTextExtraction, createPptxTextExtraction, createOdtTextExtraction, createRtfTextExtraction, createXlsxTextExtraction} from "./platform_project_file_office_text.js";
import {createPdfTextExtractionWithPdfjs} from "./platform_project_file_pdf_text.js";
export type {ProjectResourceFileTextExtraction} from "./platform_project_file_text_common.js";
const STRUCTURED_DOCUMENT_MAX_INPUT_BYTES = 16 * 1024 * 1024;
function supportedFileName(fileName: string | undefined, extension: string): boolean {
  return fileName?.toLowerCase().endsWith(extension) ?? false;
}

export async function createStructuredDocumentTextExtraction(
  content: Buffer,
  file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">,
  maxBytes: number,
  window?: WorkbookCellWindowRequest
): Promise<ProjectResourceFileTextExtraction | undefined> {
  const format = structuredDocumentFormat(file);
  if(window&&format!=="xlsx") throw new Error("Cell windows require an xlsx resource file.");
  if (!format) return undefined;
  if (!content.length || content.length > STRUCTURED_DOCUMENT_MAX_INPUT_BYTES) {
    return rejectedStructuredDocumentExtraction(format, maxBytes, "Document input exceeds the extraction size limit");
  }
  try {
    if (format === "docx") return createDocxTextExtraction(content, maxBytes);
    if (format === "pptx") return createPptxTextExtraction(content, maxBytes);
    if (format === "odt") return createOdtTextExtraction(content, maxBytes);
    if (format === "rtf") return createRtfTextExtraction(content, maxBytes);
    if (format === "xlsx") return await createXlsxTextExtraction(content, maxBytes, window);
    if (format === "pdf") return await createPdfTextExtractionWithPdfjs(content, maxBytes);
  } catch (error) {
    if (window) throw error;
    return rejectedStructuredDocumentExtraction(
      format,
      maxBytes,
      error instanceof Error ? error.message : "Document parser rejected the input"
    );
  }
  return rejectedStructuredDocumentExtraction(format, maxBytes, "Document parser rejected the input");
}

function structuredDocumentFormat(
  file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">
): ProjectResourceFileTextExtraction["format"] | undefined {
  if (supportedFileName(file.fileName, ".docx") || file.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (supportedFileName(file.fileName, ".pptx") || file.mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation") return "pptx";
  if (supportedFileName(file.fileName, ".odt") || file.mimeType === "application/vnd.oasis.opendocument.text") return "odt";
  if (supportedFileName(file.fileName, ".rtf") || file.mimeType === "application/rtf" || file.mimeType === "text/rtf") return "rtf";
  if (supportedFileName(file.fileName, ".xlsx") || file.mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return "xlsx";
  if (supportedFileName(file.fileName, ".pdf") || file.mimeType === "application/pdf") return "pdf";
  return undefined;
}

function rejectedStructuredDocumentExtraction(
  format: ProjectResourceFileTextExtraction["format"],
  maxBytes: number,
  reason: string
): ProjectResourceFileTextExtraction {
  return {
    format,
    quality: "unreadable",
    parser: "input-safety-guard",
    ...boundedTextPreview("Document extraction was rejected by input safety limits.", maxBytes),
    notes: [reason]
  };
}

