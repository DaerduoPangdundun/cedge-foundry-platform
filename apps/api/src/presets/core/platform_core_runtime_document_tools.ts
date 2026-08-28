import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL,
  PLATFORM_AGENT_INSPECT_PDF_TOOL
} from "./platform_core_runtime_seed.js";
import { toolCall } from "./platform_core_runtime_tool_helpers.js";
import {
  inspectExcelDocument,
  inspectPdfDocument
} from "./platform_core_document_inspection_service.js";

export { inspectExcelDocument, inspectPdfDocument };

export function createInspectExcelToolRun(input: unknown): PlatformToolRun {
  const result = inspectExcelDocument(input);
  const sheetCount = typeof result.sheetCount === "number" ? result.sheetCount : 0;
  return {
    tool: PLATFORM_AGENT_INSPECT_EXCEL_TOOL,
    call: toolCall(PLATFORM_AGENT_INSPECT_EXCEL_TOOL, input, `Inspected ${sheetCount} spreadsheet/table snippet(s).`),
    result
  };
}

export function createInspectPdfToolRun(input: unknown): PlatformToolRun {
  const result = inspectPdfDocument(input);
  const pageCount = typeof result.pageCount === "number" ? result.pageCount : 0;
  return {
    tool: PLATFORM_AGENT_INSPECT_PDF_TOOL,
    call: toolCall(PLATFORM_AGENT_INSPECT_PDF_TOOL, input, `Inspected ${pageCount} PDF/OCR page excerpt(s).`),
    result
  };
}