import type {
  RegisteredToolDescriptor,
  ToolCallRecord,
  ToolRunResponse
} from "#shared";
import type {
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionRecord
} from "#shared/agents";
import type {
  PlatformMemoryService,
  PlatformToolRun,
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import {
  inspectExcelDocument,
  inspectPdfDocument,
  pdfPageRecordsFromText
} from "../../../presets/core/platform_core_document_inspection_service.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import {
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
} from "../awareness/platform_agent_awareness_tool_names.js";
import type {
  PlatformAgentSessionFileContentRecord,
  PlatformAgentSessionFileReadRequest
} from "./platform_agent_session_file_store.js";

const SESSION_TOOLBOX_ID = "platform.agent-lite-session";
const DEFAULT_SESSION_FILE_TEXT_CHARS = 12_000;
const MAX_SESSION_FILE_TEXT_CHARS = 60_000;
const DEFAULT_SESSION_SEARCH_LIMIT = 8;
const MAX_SESSION_SEARCH_LIMIT = 20;
const DEFAULT_SESSION_PDF_QUERY_CONTEXT_CHARS = 360;
const MAX_SESSION_PDF_QUERY_CONTEXT_CHARS = 1_200;
const DEFAULT_SESSION_PDF_QUERY_MATCHES = 6;
const MAX_SESSION_PDF_QUERY_MATCHES = 20;

export const PLATFORM_AGENT_SESSION_TOOL_BINDINGS = [
  {
    toolName: PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
    description: "List files uploaded into this private Lite conversation session. This never lists project-authorized files."
  },
  {
    toolName: PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
    description: "Fallback raw-text reader for a file uploaded into this private Lite conversation session. Prefer inspect_session_excel/pdf for tables, PDFs, and field comparison."
  },
  {
    toolName: PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME,
    description: "Search only the temporary knowledge index for this Lite conversation session."
  },
  {
    toolName: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
    description: "Inspect a spreadsheet uploaded into this private Lite conversation session using the resident spreadsheet parser."
  },
  {
    toolName: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
    description: "Inspect a PDF uploaded into this private Lite conversation session using the resident PDF/OCR parser."
  }
];

export const PLATFORM_AGENT_SESSION_MODEL_TOOL_BINDINGS = PLATFORM_AGENT_SESSION_TOOL_BINDINGS.filter((binding) =>
  binding.toolName === PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME ||
  binding.toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME ||
  binding.toolName === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME ||
  binding.toolName === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
);

const SESSION_TOOL_DESCRIPTORS: RegisteredToolDescriptor[] = [
  {
    name: PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
    description: "List files uploaded into the current Agent Lite conversation session. The result is limited to this session and excludes project-authorized files.",
    permission: "read",
    category: "document",
    toolboxId: SESSION_TOOLBOX_ID,
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" }
      }
    },
    outputHint: "Session-only file metadata, upload/indexing status, file ids, names, MIME types, sizes, and document ids."
  },
  {
    name: PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
    description: "Fallback raw-text reader for plain text uploads in the current Agent Lite session. Do not use for xlsx/pdf table or field comparison; use inspect_session_excel/pdf instead. This does not read project resources.",
    permission: "read",
    category: "document",
    toolboxId: SESSION_TOOLBOX_ID,
    inputSchema: {
      type: "object",
      properties: {
        fileId: { type: "string" },
        fileName: { type: "string" },
        maxChars: { type: "number" }
      }
    },
    outputHint: "A session-file evidence packet with metadata, extracted text preview, extraction metadata, and truncation status."
  },
  {
    name: PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME,
    description: "Search only the current Agent Lite session's temporary long-turn memory dataset. This is a supplemental service fallback, not the primary parser for uploaded documents.",
    permission: "read",
    category: "memory",
    toolboxId: SESSION_TOOLBOX_ID,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        fileName: { type: "string" },
        limit: { type: "number" }
      },
      required: ["query"]
    },
    outputHint: "Session-only knowledge chunks with dataset, document id, title, score, and text."
  },
  {
    name: PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
    description: "Inspect a spreadsheet/table file uploaded into the current Agent Lite session. For file overviews or comparisons, omit rowCount to inspect the parsed rows. Use mode=tail for last rows and mode=range with startRow for specific row positions. Use fileId or fileName from agent.list_session_files. This does not read project files.",
    permission: "read",
    category: "document",
    toolboxId: SESSION_TOOLBOX_ID,
    inputSchema: {
      type: "object",
      properties: {
        fileId: { type: "string" },
        fileName: { type: "string" },
        sheetName: { type: "string" },
        mode: {
          type: "string",
          enum: ["head", "tail", "range"]
        },
        rowCount: {
          type: "number",
          description: "Rows to return when the user asks for a specific sample or row position. Omit rowCount for file overviews and comparisons."
        },
        startRow: { type: "number" },
        columns: {
          type: "array",
          items: { type: "string" }
        },
        focusFields: {
          type: "array",
          items: { type: "string" }
        }
      }
    },
    outputHint: "A compact spreadsheet inspection with deterministic rowWindow rows derived only from the selected session upload."
  },
  {
    name: PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
    description: "Inspect a PDF/OCR-text file uploaded into the current Agent Lite session. Use fileId or fileName from agent.list_session_files. Pass queries for concrete invoice values or field names to return focused evidence snippets. This does not read project files.",
    permission: "read",
    category: "document",
    toolboxId: SESSION_TOOLBOX_ID,
    inputSchema: {
      type: "object",
      properties: {
        fileId: { type: "string" },
        fileName: { type: "string" },
        focusFields: {
          type: "array",
          items: { type: "string" }
        },
        queries: {
          type: "array",
          items: { type: "string" }
        },
        maxMatches: { type: "number" }
      }
    },
    outputHint: "A compact PDF/OCR inspection derived only from the selected session upload, including queryMatches when concrete queries are supplied."
  }
];

const SESSION_TOOL_DESCRIPTOR_BY_NAME = new Map(SESSION_TOOL_DESCRIPTORS.map((tool) => [tool.name, tool]));

export interface PlatformAgentSessionToolServiceOptions {
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  base?: PlatformToolService;
  session: PlatformAgentSessionRecord;
  listSessionFiles(): Promise<PlatformAgentSessionFileRecord[]>;
  readSessionFile(request: PlatformAgentSessionFileReadRequest): Promise<PlatformAgentSessionFileContentRecord>;
  memory?: PlatformMemoryService;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(recordValue).filter((item) => Object.keys(item).length > 0) : [];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim())
    : [];
}

function boundedInteger(value: unknown, fallback: number, max: number): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(1, Math.min(Math.floor(numeric), max));
}

function toolCall(tool: RegisteredToolDescriptor, input: unknown, resultSummary: string): ToolCallRecord {
  return {
    name: tool.name,
    permission: tool.permission,
    input,
    resultSummary
  };
}

function toolRun(tool: RegisteredToolDescriptor, input: unknown, result: unknown, resultSummary: string): PlatformToolRun {
  return {
    tool,
    call: toolCall(tool, input, resultSummary),
    result
  };
}

function toolRunOk(result: unknown): boolean {
  return recordValue(result).ok !== false;
}

function toolRunError(result: unknown): string | undefined {
  return stringValue(recordValue(result).error);
}

function fileSummary(file: PlatformAgentSessionFileRecord): Record<string, unknown> {
  return {
    fileId: file.fileId,
    fileName: file.fileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    status: file.status,
    datasetId: file.datasetId,
    documentId: file.documentId,
    ingestJobId: file.ingestJobId,
    textChars: file.textChars,
    skippedReason: file.skippedReason
  };
}

function truncate(value: string, maxChars: number): { text: string; truncated: boolean } {
  if (value.length <= maxChars) return { text: value, truncated: false };
  return {
    text: `${value.slice(0, maxChars)}\n[truncated ${value.length - maxChars} chars from session file evidence]`,
    truncated: true
  };
}

function sanitizeText(value: string): string {
  return value
    .replace(/\u0000/gu, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, " ")
    .trim();
}

function looksTextualFile(file: PlatformAgentSessionFileContentRecord): boolean {
  const mimeType = file.mimeType?.trim();
  if (mimeType && /^text\//i.test(mimeType)) return true;
  return /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|sql|html|htm|log)$/i.test(file.fileName);
}

function extractedText(file: PlatformAgentSessionFileContentRecord): string | undefined {
  const text = stringValue(file.textPreview);
  if (text) return text;
  if (!looksTextualFile(file)) return undefined;
  return sanitizeText(file.content.toString("utf8"));
}

function matchesInspectionKind(
  file: Pick<PlatformAgentSessionFileRecord, "fileName" | "mimeType">,
  kind?: "excel" | "pdf"
): boolean {
  if (!kind) return true;
  if (kind === "excel") {
    return /\.(xlsx|xls|csv|tsv)$/i.test(file.fileName) ||
      /spreadsheet|excel|csv|tab-separated/i.test(file.mimeType ?? "");
  }
  return /\.pdf$/i.test(file.fileName) || file.mimeType === "application/pdf";
}

function preferredSessionFile(
  files: PlatformAgentSessionFileRecord[],
  input: Record<string, unknown>,
  kind?: "excel" | "pdf"
): PlatformAgentSessionFileRecord | undefined {
  const fileId = stringValue(input.fileId);
  const fileName = stringValue(input.fileName);
  const active = files.filter((file) => file.status !== "deleted");
  const explicit = active.find((file) =>
    (fileId ? file.fileId === fileId : false) ||
    (fileName ? file.fileName.toLowerCase() === fileName.toLowerCase() : false)
  );
  if (explicit) return matchesInspectionKind(explicit, kind) ? explicit : undefined;
  if (kind === "excel") {
    return active.find((file) => matchesInspectionKind(file, kind));
  }
  if (kind === "pdf") {
    return active.find((file) => matchesInspectionKind(file, kind));
  }
  return active[0];
}

function compactDocumentInspection(kind: "excel" | "pdf", value: unknown): Record<string, unknown> {
  const result = recordValue(value);
  if (kind === "excel") {
    const sheets = recordArray(result.sheets).map((sheet) => {
      const rowWindow = recordValue(sheet.rowWindow);
      const startRow = typeof rowWindow.startRow === "number" ? rowWindow.startRow : 1;
      const rowCount = typeof rowWindow.rowCount === "number" ? rowWindow.rowCount : recordArray(rowWindow.rows).length;
      const totalRows = typeof rowWindow.totalRows === "number"
        ? rowWindow.totalRows
        : typeof sheet.rowCountEstimate === "number"
          ? sheet.rowCountEstimate
          : rowCount;
      const rowsBeforeWindow = Math.max(0, startRow - 1);
      const rowsAfterWindow = Math.max(0, totalRows - rowsBeforeWindow - rowCount);
      return {
        name: sheet.name,
        source: sheet.source,
        rowCountEstimate: sheet.rowCountEstimate,
        keyValuePairs: sheet.keyValuePairs,
        keyValuePairCount: sheet.keyValuePairCount,
        rowWindow: {
          ...rowWindow,
          windowed: totalRows > rowCount,
          rowWindowComplete: true,
          moreRowsAvailable: totalRows > rowCount,
          rowsBeforeWindow,
          rowsAfterWindow
        },
        focusFields: sheet.focusFields
      };
    });
    return {
      ok: result.ok,
      kind: result.kind,
      workbookName: result.workbookName,
      sheetCount: result.sheetCount,
      requestedSheetName: result.requestedSheetName,
      requestedRowWindow: result.rowWindow,
      sheets,
      keyValuePairs: recordArray(result.keyValuePairs),
      rowWindowRows: sheets.flatMap((sheet) => recordArray(recordValue(sheet.rowWindow).rows).map((row) => ({
        sheetName: sheet.name,
        ...row
      }))),
      evidenceStatus: "complete_for_requested_request",
      guidance: "For spreadsheet row questions, answer directly from rowWindowRows or sheets[].rowWindow.rows. If moreRowsAvailable is true, rows exist outside this requested slice; call the tool again only for a different row range or another file."
    };
  }
  const pages = recordArray(result.pages).map((page) => ({
    ...page,
    excerpt: typeof page.excerpt === "string"
      ? page.excerpt.replace(/\.\.\.\[truncated \d+ chars\]/gu, "\n[excerpt window ended; more page text exists outside this excerpt]")
      : page.excerpt
  }));
  const pageCount = typeof result.pageCount === "number" ? result.pageCount : pages.length;
  return {
    ok: result.ok,
    kind: result.kind,
    fileName: result.fileName,
    pageCount,
    totalChars: result.totalChars,
    pages,
    focusFields: result.focusFields,
    fieldCoverage: result.fieldCoverage,
    pageWindowComplete: true,
    windowed: pageCount > pages.length,
    morePagesAvailable: pageCount > pages.length,
    evidenceStatus: "complete_for_requested_request",
    guidance: "For PDF questions, answer from the supplied page excerpts and query matches. If morePagesAvailable is true, other pages exist outside this requested slice; call the tool again only for a different page or query."
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function queryEvidenceMatches(
  text: string,
  queries: string[],
  contextChars: number,
  maxMatches: number
): Array<{
  query: string;
  found: boolean;
  matchCount: number;
  excerpts: Array<{ pageNumber?: number; charStart: number; charEnd: number; excerpt: string }>;
}> {
  const pages = pdfPageRecordsFromText(text);
  const searchablePages = pages.length ? pages : [{ pageNumber: 1, text }];
  return queries.slice(0, 24).map((query) => {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        query,
        found: false,
        matchCount: 0,
        excerpts: []
      };
    }
    const matches: Array<{ pageNumber?: number; charStart: number; charEnd: number; excerpt: string }> = [];
    const expression = new RegExp(escapeRegExp(trimmed), "giu");
    for (const page of searchablePages) {
      expression.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = expression.exec(page.text)) && matches.length < maxMatches) {
        const matchStart = match.index;
        const matchEnd = match.index + match[0].length;
        const charStart = Math.max(0, matchStart - contextChars);
        const charEnd = Math.min(page.text.length, matchEnd + contextChars);
        matches.push({
          pageNumber: page.pageNumber,
          charStart,
          charEnd,
          excerpt: sanitizeText(page.text.slice(charStart, charEnd).replace(/\s+/g, " "))
        });
        if (matchEnd === match.index) expression.lastIndex += 1;
      }
      if (matches.length >= maxMatches) break;
    }
    return {
      query: trimmed,
      found: matches.length > 0,
      matchCount: matches.length,
      excerpts: matches
    };
  });
}

async function readPreferredSessionFile(
  options: PlatformAgentSessionToolServiceOptions,
  input: Record<string, unknown>,
  kind?: "excel" | "pdf"
): Promise<PlatformAgentSessionFileContentRecord> {
  const files = await options.listSessionFiles();
  const fileId = stringValue(input.fileId);
  const fileName = stringValue(input.fileName);
  const active = files.filter((file) => file.status !== "deleted");
  const explicit = active.find((file) =>
    (fileId ? file.fileId === fileId : false) ||
    (fileName ? file.fileName.toLowerCase() === fileName.toLowerCase() : false)
  );
  const selected = preferredSessionFile(files, input, kind);
  if (!selected) {
    if (explicit && kind) {
      throw new Error(`requested file ${explicit.fileName} is not a ${kind === "excel" ? "spreadsheet" : "PDF"} upload`);
    }
    throw new Error(`no matching ${kind ?? "session"} file found`);
  }
  return options.readSessionFile({
    projectId: options.session.projectId,
    resourceId: options.session.resourceId,
    resourceType: options.session.resourceType,
    projectBinding: options.session.projectBinding,
    ...(selected.fileId ? { fileId: selected.fileId } : {}),
    ...(selected.fileName ? { fileName: selected.fileName } : {})
  });
}

async function runListSessionFiles(input: unknown, options: PlatformAgentSessionToolServiceOptions): Promise<PlatformToolRun> {
  const tool = SESSION_TOOL_DESCRIPTOR_BY_NAME.get(PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME)!;
  const files = await options.listSessionFiles();
  const visibleFiles = files.filter((file) => file.status !== "deleted");
  const result = {
    ok: true,
    kind: "agent_session_files",
    sessionId: options.session.sessionId,
    datasetId: options.session.datasetId,
    fileCount: visibleFiles.length,
    files: visibleFiles.map((file, index) => ({
      order: index + 1,
      ...fileSummary(file)
    })),
    guidance: "These files are ordered top-to-bottom exactly as the Lite session file list. For bottom-to-top questions, reverse files[]; the bottom file is the highest order value. These are only files uploaded into the current private Lite session. Project-authorized files are not listed here."
  };
  return toolRun(tool, input, result, `Listed ${visibleFiles.length} session file(s).`);
}

async function runReadSessionFile(input: unknown, options: PlatformAgentSessionToolServiceOptions): Promise<PlatformToolRun> {
  const tool = SESSION_TOOL_DESCRIPTOR_BY_NAME.get(PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME)!;
  const record = recordValue(input);
  const maxChars = boundedInteger(record.maxChars, DEFAULT_SESSION_FILE_TEXT_CHARS, MAX_SESSION_FILE_TEXT_CHARS);
  const file = await readPreferredSessionFile(options, record);
  const text = extractedText(file);
  if (!text) {
    const result = {
      ok: false,
      kind: "agent_session_file_read",
      sessionId: options.session.sessionId,
      file: fileSummary(file),
      error: "no extracted text is available for this session file",
      guidance: "The original file is stored only in this temporary session; this reader supplies extracted text for plain text uploads."
    };
    return toolRun(tool, input, result, `Session file ${file.fileName} has no extracted text preview.`);
  }
  const preview = truncate(text, maxChars);
  const result = {
    ok: true,
    kind: "agent_session_file_read",
    sessionId: options.session.sessionId,
    file: fileSummary(file),
    extraction: file.extraction,
    textPreview: preview.text,
    textPreviewChars: preview.text.length,
    rawTextPreviewChars: text.length,
    truncated: preview.truncated,
    guidance: "This evidence came only from the current private Lite session upload. Do not describe it as a project-authorized file."
  };
  return toolRun(tool, input, result, `Read session file ${file.fileName}.`);
}

async function runSearchSessionKnowledge(input: unknown, options: PlatformAgentSessionToolServiceOptions): Promise<PlatformToolRun> {
  const tool = SESSION_TOOL_DESCRIPTOR_BY_NAME.get(PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME)!;
  const record = recordValue(input);
  const query = stringValue(record.query) ?? stringValue(record.message) ?? "session file evidence";
  const fileName = stringValue(record.fileName);
  const limit = boundedInteger(record.limit, DEFAULT_SESSION_SEARCH_LIMIT, MAX_SESSION_SEARCH_LIMIT);
  if (!options.memory?.searchLongTurn) {
    const result = {
      ok: false,
      kind: "agent_session_knowledge_search",
      sessionId: options.session.sessionId,
      datasetId: options.session.datasetId,
      query,
      results: [],
      error: "memory service unavailable"
    };
    return toolRun(tool, input, result, "Session knowledge search is unavailable.");
  }
  const tenant = platformTenantScope(options.session);
  const response = await options.memory.searchLongTurn(query, options.session.datasetId, limit, {
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    projectId: options.session.projectId,
    resourceId: options.session.knowledgeResourceId,
    resourceType: options.session.knowledgeResourceType,
    indexId: options.session.indexId
  }, {
    modelAccess: options.modelAccess,
    ...(options.session.vectorCollectionName ? {
      collectionName: options.session.vectorCollectionName,
      vectorNamespace: options.session.vectorCollectionName
    } : {})
  });
  const filteredResults = fileName
    ? response.results.filter((result) =>
        result.documentTitle.toLowerCase().includes(fileName.toLowerCase()) ||
        (result.sourceUri ?? "").toLowerCase().includes(fileName.toLowerCase())
      )
    : response.results;
  const rows = filteredResults.slice(0, limit).map((result, index) => ({
    rank: index + 1,
    score: result.score,
    datasetId: result.datasetId,
    documentId: result.documentId,
    title: result.documentTitle,
    chunkId: result.chunkId,
    chunkIndex: result.chunkIndex,
    sourceUri: result.sourceUri,
    text: result.text,
    embeddingStatus: result.embedding?.status
  }));
  const result = {
    ok: true,
    kind: "agent_session_knowledge_search",
    sessionId: options.session.sessionId,
    datasetId: options.session.datasetId,
    query,
    retrieval: response.retrieval,
    indexId: response.indexId ?? options.session.indexId,
    resultCount: rows.length,
    rows,
    guidance: "Search results are scoped to the current private Lite session dataset only."
  };
  return toolRun(tool, input, result, `Retrieved ${rows.length} session knowledge chunk(s).`);
}

async function runInspectSessionFile(
  input: unknown,
  options: PlatformAgentSessionToolServiceOptions,
  kind: "excel" | "pdf"
): Promise<PlatformToolRun> {
  const toolName = kind === "excel"
    ? PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME
    : PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME;
  const tool = SESSION_TOOL_DESCRIPTOR_BY_NAME.get(toolName)!;
  const record = recordValue(input);
  let file: PlatformAgentSessionFileContentRecord;
  try {
    file = await readPreferredSessionFile(options, record, kind);
  } catch (error) {
    const result = {
      ok: false,
      kind: `agent_session_${kind}_inspection`,
      sessionId: options.session.sessionId,
      expectedFileKind: kind,
      requestedFileName: stringValue(record.fileName),
      requestedFileId: stringValue(record.fileId),
      error: error instanceof Error ? error.message : "no matching session file found",
      guidance: `Use agent.list_session_files and call this tool only on a current-session ${kind === "excel" ? "spreadsheet" : "PDF"} upload.`
    };
    return toolRun(tool, input, result, `Session ${kind.toUpperCase()} inspection could not select a matching ${kind.toUpperCase()} file.`);
  }
  const text = extractedText(file);
  if (!text) {
    const result = {
      ok: false,
      kind: `agent_session_${kind}_inspection`,
      sessionId: options.session.sessionId,
      file: fileSummary(file),
      error: "no extracted text is available for this session file"
    };
    return toolRun(tool, input, result, `Session file ${file.fileName} has no extracted text to inspect.`);
  }
  const inspectionInput = {
    fileName: file.fileName,
    ...(stringValue(record.sheetName) ? { sheetName: stringValue(record.sheetName) } : {}),
    ...(stringValue(record.mode) ? { mode: stringValue(record.mode) } : {}),
    ...(typeof record.rowCount === "number" ? { rowCount: record.rowCount } : {}),
    ...(typeof record.startRow === "number" ? { startRow: record.startRow } : {}),
    ...(stringArray(record.columns).length ? { columns: stringArray(record.columns) } : {}),
    ...(kind === "excel" ? { text } : { text }),
    ...(stringArray(record.focusFields).length ? { focusFields: stringArray(record.focusFields) } : {}),
    ...(kind === "pdf" && stringArray(record.queries).length ? { queries: stringArray(record.queries) } : {})
  };
  const inspectionResult = kind === "excel"
    ? inspectExcelDocument(inspectionInput)
    : inspectPdfDocument(inspectionInput);
  const inspection = compactDocumentInspection(kind, inspectionResult);
  const rowWindowRows = kind === "excel"
    ? recordArray(inspection.rowWindowRows)
    : [];
  const pdfQueries = kind === "pdf"
    ? [...stringArray(record.queries), ...stringArray(record.focusFields)]
        .map((query) => query.trim())
        .filter((query, index, queries) => Boolean(query) && queries.indexOf(query) === index)
    : [];
  const queryMatches = kind === "pdf" && pdfQueries.length
    ? queryEvidenceMatches(
        text,
        pdfQueries,
        DEFAULT_SESSION_PDF_QUERY_CONTEXT_CHARS,
        boundedInteger(record.maxMatches, DEFAULT_SESSION_PDF_QUERY_MATCHES, MAX_SESSION_PDF_QUERY_MATCHES)
      )
    : [];
  const structuredEvidence = kind === "excel"
    ? {
        kind: "spreadsheet",
        file: fileSummary(file),
        extraction: file.extraction,
        sheetCount: inspection.sheetCount,
        requestedRowWindow: inspection.requestedRowWindow,
        sheets: inspection.sheets,
        keyValuePairs: inspection.keyValuePairs,
        rowWindowRows
      }
    : {
        kind: "pdf",
        file: fileSummary(file),
        extraction: file.extraction,
        pageCount: inspection.pageCount,
        totalChars: inspection.totalChars,
        pages: inspection.pages,
        focusFields: inspection.focusFields,
        fieldCoverage: inspection.fieldCoverage,
        queryMatches
      };
  const result = {
    ok: toolRunOk(inspectionResult),
    kind: `agent_session_${kind}_inspection`,
    sessionId: options.session.sessionId,
    file: fileSummary(file),
    extraction: file.extraction,
    inspection,
    structuredEvidence,
    ...(rowWindowRows.length ? { rowWindowRows } : {}),
    ...(queryMatches.length ? { queryMatches } : {}),
    guidance: kind === "excel"
      ? "Inspection used only the selected current-session upload and the shared document inspection service; project files were not read. Use structuredEvidence.rowWindowRows or structuredEvidence.sheets[].rowWindow.rows as the authoritative structured spreadsheet evidence. Do not retry the same or smaller request just because rows exist outside it."
      : "Inspection used only the selected current-session upload and the shared document inspection service; project files were not read. Use structuredEvidence.queryMatches for concrete value evidence; if a query is not found, report that value as not read instead of repeatedly searching.",
    ...(toolRunError(inspectionResult) ? { error: toolRunError(inspectionResult) } : {})
  };
  return toolRun(tool, input, result, `Inspected session ${kind.toUpperCase()} file ${file.fileName}.`);
}

function isSessionTool(toolName: string): boolean {
  return SESSION_TOOL_DESCRIPTOR_BY_NAME.has(toolName);
}

import { bindAgentSessionSourceAccess } from "./platform_agent_session_source_access.js";

export function createPlatformAgentSessionToolService(
  options: PlatformAgentSessionToolServiceOptions
): PlatformToolService {
  const sourceInput = (input: unknown) => bindAgentSessionSourceAccess(input, {
    sessionId: options.session.sessionId,
    listFiles: options.listSessionFiles,
    readFile: fileId => options.readSessionFile({
      projectId: options.session.projectId,
      resourceId: options.session.resourceId,
      resourceType: options.session.resourceType,
      projectBinding: options.session.projectBinding,
      fileId
    })
  });
  async function runSessionTool(toolName: string, input: unknown): Promise<PlatformToolRun | null> {
    if (toolName === PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME) return runListSessionFiles(input, options);
    if (toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME) return runReadSessionFile(input, options);
    if (toolName === PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME) return runSearchSessionKnowledge(input, options);
    if (toolName === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME) return runInspectSessionFile(input, options, "excel");
    if (toolName === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME) return runInspectSessionFile(input, options, "pdf");
    return null;
  }

  return {
    listToolboxes: () => options.base?.listToolboxes() ?? [],
    listByToolbox: (toolboxId) => options.base?.listByToolbox(toolboxId) ?? null,
    describe: (toolName) => SESSION_TOOL_DESCRIPTOR_BY_NAME.get(toolName) ?? options.base?.describe(toolName) ?? null,
    getResult: (resultId, filters) => options.base?.getResult(resultId, filters) ?? Promise.resolve(null),
    getResultArtifact: (resultId, artifactIndex, filters) => options.base?.getResultArtifact?.(resultId, artifactIndex, filters) ?? Promise.resolve(null),
    run: async (toolName, input) => {
      if (isSessionTool(toolName)) return runSessionTool(toolName, input);
      return options.base?.run(toolName, sourceInput(input)) ?? null;
    },
    runAndStore: async (toolName, input, runOptions = {}): Promise<ToolRunResponse> => {
      if (!isSessionTool(toolName)) {
        return options.base?.runAndStore(toolName, sourceInput(input), runOptions) ??
          { ok: false, compact: true, error: "tool service unavailable" };
      }
      if (runOptions.signal?.aborted) {
        throw runOptions.signal.reason instanceof Error
          ? runOptions.signal.reason
          : new Error("agent session tool run aborted");
      }
      const run = await runSessionTool(toolName, input);
      if (!run) return { ok: false, compact: true, error: "unknown session tool" };
      const ok = toolRunOk(run.result);
      return {
        ok,
        tool: run.tool,
        toolCall: run.call,
        resultPreview: run.result,
        compact: true,
        ...(!ok ? { error: toolRunError(run.result) ?? run.call.resultSummary } : {})
      };
    }
  };
}
