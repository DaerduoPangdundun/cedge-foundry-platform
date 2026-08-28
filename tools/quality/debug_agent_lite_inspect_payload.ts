import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";

import {
  toolCallResultForModel,
  toolResultMessagePayload
} from "../../apps/api/src/platform/agents/platform_agent_runtime_messages.js";
import { createPlatformAgentSessionToolService } from "../../apps/api/src/platform/agents/platform_agent_session_tools.js";
import {
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
} from "../../apps/api/src/platform/agents/platform_agent_awareness_tool_names.js";
import { createStructuredDocumentTextExtraction } from "../../apps/api/src/presets/core/platform_core_runtime_project_resource_tools.js";

function renderCell(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return record.text;
    if (Array.isArray(record.richText)) {
      return record.richText
        .map((part) => typeof part?.text === "string" ? part.text : "")
        .join("");
    }
    if (record.result != null) return renderCell(record.result);
    if (record.formula != null) return renderCell(record.formula);
    if (record.hyperlink != null && record.text != null) return renderCell(record.text);
    return JSON.stringify(value);
  }
  return String(value);
}

async function workbookText(filePath: string): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const lines: string[] = [];
  for (const sheet of workbook.worksheets) {
    lines.push(`[Sheet: ${sheet.name}]`);
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cellCount = Math.max(row.cellCount, row.actualCellCount);
      const cells: string[] = [];
      for (let column = 1; column <= cellCount; column += 1) {
        cells.push(renderCell(row.getCell(column).value));
      }
      lines.push(cells.join("\t").replace(/\t+$/u, ""));
    });
  }
  return lines.join("\n");
}

function jsonChars(value: unknown): number {
  return JSON.stringify(value).length;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(recordValue) : [];
}

function stripNestedRows(value: unknown): unknown {
  const clone = deepClone(recordValue(value));
  delete clone.rowWindowRows;
  const inspection = recordValue(clone.inspection);
  for (const sheet of recordArray(inspection.sheets)) {
    const rowWindow = recordValue(sheet.rowWindow);
    delete rowWindow.rows;
  }
  const structuredEvidence = recordValue(clone.structuredEvidence);
  for (const sheet of recordArray(structuredEvidence.sheets)) {
    const rowWindow = recordValue(sheet.rowWindow);
    delete rowWindow.rows;
  }
  return clone;
}

function stripInspection(value: unknown): unknown {
  const clone = deepClone(recordValue(value));
  delete clone.inspection;
  delete clone.rowWindowRows;
  const structuredEvidence = recordValue(clone.structuredEvidence);
  for (const sheet of recordArray(structuredEvidence.sheets)) {
    const rowWindow = recordValue(sheet.rowWindow);
    delete rowWindow.rows;
  }
  return clone;
}

function stripInspectionAndKeyValues(value: unknown): unknown {
  const clone = stripInspection(value);
  const structuredEvidence = recordValue(recordValue(clone).structuredEvidence);
  delete structuredEvidence.keyValuePairs;
  for (const sheet of recordArray(structuredEvidence.sheets)) {
    delete sheet.keyValuePairs;
  }
  return clone;
}

function modelPayloadStats(toolName: string, resultPreview: unknown) {
  const call = {
    name: toolName,
    permission: "read",
    input: {},
    ok: true,
    resultSummary: `Inspected session file.`,
    resultPreview
  };
  const preCapPayload = toolCallResultForModel(call as never);
  const messagePayload = toolResultMessagePayload(call as never);
  let capped = false;
  try {
    capped = recordValue(JSON.parse(messagePayload)).resultPreviewTruncated === true;
  } catch {
    capped = false;
  }
  return {
    rawResultChars: jsonChars(resultPreview),
    modelPayloadBeforeCapChars: jsonChars(preCapPayload),
    toolMessageChars: messagePayload.length,
    capped
  };
}

function resultShapeStats(result: unknown) {
  const record = recordValue(result);
  const inspection = recordValue(record.inspection);
  const structuredEvidence = recordValue(record.structuredEvidence);
  const inspectionRows = recordArray(inspection.sheets)
    .flatMap((sheet) => recordArray(recordValue(sheet.rowWindow).rows));
  const structuredRows = recordArray(structuredEvidence.sheets)
    .flatMap((sheet) => recordArray(recordValue(sheet.rowWindow).rows));
  const canonicalRows = recordArray(structuredEvidence.rowWindowRows);
  const topLevelRows = recordArray(record.rowWindowRows);
  return {
    inspectionChars: jsonChars(record.inspection ?? null),
    structuredEvidenceChars: jsonChars(record.structuredEvidence ?? null),
    topLevelRowWindowRowsChars: jsonChars(record.rowWindowRows ?? null),
    inspectionNestedRowCount: inspectionRows.length,
    structuredNestedRowCount: structuredRows.length,
    canonicalRowCount: canonicalRows.length,
    topLevelRowCount: topLevelRows.length
  };
}

function pdfResultShapeStats(result: unknown) {
  const record = recordValue(result);
  const inspection = recordValue(record.inspection);
  const structuredEvidence = recordValue(record.structuredEvidence);
  const structuredPages = recordArray(structuredEvidence.pages);
  const structuredMatches = recordArray(structuredEvidence.queryMatches);
  return {
    inspectionChars: jsonChars(record.inspection ?? null),
    structuredEvidenceChars: jsonChars(record.structuredEvidence ?? null),
    queryMatchesChars: jsonChars(record.queryMatches ?? null),
    inspectionPageCount: recordArray(inspection.pages).length,
    structuredPageCount: structuredPages.length,
    structuredPageNumbers: structuredPages.map((page) => page.pageNumber),
    structuredQueryMatchCount: structuredMatches.length,
    structuredQueryMatchPages: structuredMatches.flatMap((match) =>
      recordArray(match.excerpts).map((excerpt) => excerpt.pageNumber)
    ).filter((pageNumber) => pageNumber !== undefined),
    topLevelQueryMatchCount: recordArray(record.queryMatches).length
  };
}

async function extractedPdfText(filePath: string, content: Buffer) {
  const extraction = await createStructuredDocumentTextExtraction(content, {
    fileName: path.basename(filePath),
    mimeType: "application/pdf"
  }, 512_000);
  return {
    extraction,
    textPreview: extraction?.textPreview ?? ""
  };
}

async function main() {
  const filePath = path.resolve(process.argv[2] ?? "微创demo事列/invoice.xlsx");
  const stats = await fs.stat(filePath);
  const isPdf = /\.pdf$/iu.test(filePath);
  const content = await fs.readFile(filePath);
  const pdfExtraction = isPdf ? await extractedPdfText(filePath, content) : undefined;
  const textPreview = isPdf ? pdfExtraction?.textPreview ?? "" : await workbookText(filePath);
  const mimeType = isPdf
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const extraction = isPdf
    ? pdfExtraction?.extraction
    : {
        status: "indexed",
        textChars: textPreview.length
      };
  const service = createPlatformAgentSessionToolService({
    session: {
      sessionId: "debug-session",
      agentId: "debug-agent",
      projectId: "debug-project",
      resourceId: "debug-resource",
      resourceType: "runtime-agent",
      datasetId: "agent-session:debug",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: "debug",
      updatedBy: "debug",
      actorId: "debug"
    } as never,
    listSessionFiles: async () => [{
      fileId: "debug-invoice",
      sessionId: "debug-session",
      agentId: "debug-agent",
      projectId: "debug-project",
      resourceId: "debug-resource",
      resourceType: "runtime-agent",
      fileName: path.basename(filePath),
      mimeType,
      sizeBytes: stats.size,
      status: "indexed",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      extraction
    } as never],
    readSessionFile: async () => ({
      fileId: "debug-invoice",
      sessionId: "debug-session",
      agentId: "debug-agent",
      projectId: "debug-project",
      resourceId: "debug-resource",
      resourceType: "runtime-agent",
      fileName: path.basename(filePath),
      mimeType,
      sizeBytes: stats.size,
      status: "indexed",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      content,
      textPreview,
      extraction
    } as never)
  });

  const toolName = isPdf
    ? PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
    : PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME;
  const scenarios = isPdf
    ? [
        { label: "pdf-default", input: { fileName: path.basename(filePath) } },
        { label: "pdf-with-queries", input: { fileName: path.basename(filePath), queries: ["MT-1000", "Endoscopic Surgical System", "Amount", "Total"] } },
        { label: "pdf-query", input: { fileName: path.basename(filePath), queries: ["MT-1000"], maxMatches: 2 } }
      ]
    : [
        { label: "head-default-no-rowCount", input: { fileName: path.basename(filePath), mode: "head" } },
        { label: "head-10", input: { fileName: path.basename(filePath), mode: "head", rowCount: 10 } },
        { label: "range-1-5", input: { fileName: path.basename(filePath), mode: "range", startRow: 1, rowCount: 5 } },
        { label: "default-no-mode-no-rowCount", input: { fileName: path.basename(filePath) } }
      ];

  console.log(JSON.stringify({
    filePath,
    kind: isPdf ? "pdf" : "excel",
    sizeBytes: stats.size,
    extractedTextChars: textPreview.length,
    extractedTextLines: textPreview.split(/\r?\n/u).length,
    extraction
  }, null, 2));

  for (const scenario of scenarios) {
    const run = await service.run(toolName, scenario.input);
    const result = run?.result;
    if (isPdf) {
      console.log(JSON.stringify({
        scenario: scenario.label,
        input: scenario.input,
        shape: pdfResultShapeStats(result),
        current: modelPayloadStats(toolName, result),
        structuredEvidenceOnly: modelPayloadStats(toolName, stripInspection(result))
      }, null, 2));
    } else {
      console.log(JSON.stringify({
        scenario: scenario.label,
        input: scenario.input,
        shape: resultShapeStats(result),
        current: modelPayloadStats(toolName, result),
        withoutTopLevelAndNestedRows: modelPayloadStats(toolName, stripNestedRows(result)),
        structuredEvidenceOnly: modelPayloadStats(toolName, stripInspection(result)),
        structuredRowsOnly: modelPayloadStats(toolName, stripInspectionAndKeyValues(result))
      }, null, 2));
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
