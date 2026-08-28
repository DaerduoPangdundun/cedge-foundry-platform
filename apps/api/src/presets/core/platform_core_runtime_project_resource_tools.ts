import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { extractText, extractTextItems, getDocumentProxy } from "unpdf";

import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL, PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL } from "./platform_core_runtime_seed.js";
import type { PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import {
  booleanValue,
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  recordValue,
  resourceTypeFromAgentInput,
  statusFilterValue,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";
import { settlePlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";

function fileIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  return firstStringValue(record.fileId, record.projectResourceFileId, record.resourceFileId);
}

const DEFAULT_RESOURCE_FILE_PREVIEW_BYTES = 256_000;
const MAX_RESOURCE_FILE_PREVIEW_BYTES = 512_000;
const RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT = 100;
const RESOURCE_FILE_RESOLUTION_MAX_RESOURCES = 1_000;
const RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT = 50;
const RESOURCE_FILE_RESOLUTION_MAX_FILE_PAGES_PER_RESOURCE = 20;
const XLSX_PREVIEW_SHEET_LIMIT = 6;
const XLSX_PREVIEW_ROW_LIMIT = 240;
const XLSX_PREVIEW_COLUMN_LIMIT = 80;
const STRUCTURED_DOCUMENT_MAX_INPUT_BYTES = 16 * 1024 * 1024;
const ZIP_MAX_ENTRY_COUNT = 2_048;
const ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
const ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;

function fileMaxBytes(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_RESOURCE_FILE_PREVIEW_BYTES;
  return Math.max(256, Math.min(Math.floor(value), MAX_RESOURCE_FILE_PREVIEW_BYTES));
}

function looksTextualMimeType(value: string | undefined): boolean {
  if (!value) return true;
  if (/openxmlformats|pdf|octet-stream/i.test(value)) return false;
  return /^text\//i.test(value) ||
    /json|csv|xml|yaml|markdown|javascript|typescript|sql|html|plain/i.test(value);
}

function sanitizePreviewText(value: string): string {
  return value
    .replace(/\u0000/gu, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, " ");
}

function createFileContentPreview(content: Buffer, mimeType: string | undefined, encoding: string | undefined, maxBytes: number) {
  const truncated = content.length > maxBytes;
  const preview = content.subarray(0, maxBytes);
  const mode = encoding === "base64" || (encoding !== "text" && !looksTextualMimeType(mimeType))
    ? "base64"
    : "text";
  return {
    encoding: mode,
    truncated,
    previewBytes: preview.length,
    ...(mode === "base64"
      ? { base64Preview: preview.toString("base64") }
      : { textPreview: sanitizePreviewText(preview.toString("utf8")) })
  };
}

export interface ProjectResourceFileTextExtraction {
  format: "docx" | "odt" | "pdf" | "pptx" | "rtf" | "xlsx";
  textPreview: string;
  previewBytes: number;
  truncated: boolean;
  quality?: "readable" | "limited" | "unreadable";
  parser?: string;
  pages?: number;
  itemCount?: number;
  tableCount?: number;
  tableRowCount?: number;
  derivedTableCount?: number;
  derivedColumnCount?: number;
  notes?: string[];
}

interface PdfTextItem {
  str?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface PdfLayoutTextItem {
  page: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PdfLayoutRow {
  page: number;
  y: number;
  items: PdfLayoutTextItem[];
}

interface PdfInferredTable {
  kind: "customs_line_items";
  title: string;
  columnLabels: string[];
  rows: string[][];
}

interface PdfDerivedTable {
  title: string;
  columnLabels: string[];
  rows: string[][];
  fieldCount: number;
}

function boundedTextPreview(value: string, maxBytes: number): { textPreview: string; previewBytes: number; truncated: boolean } {
  const normalized = sanitizePreviewText(value)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  let output = "";
  let usedBytes = 0;
  let truncated = false;
  for (const char of normalized) {
    const charBytes = Buffer.byteLength(char, "utf8");
    if (usedBytes + charBytes > maxBytes) {
      truncated = true;
      break;
    }
    output += char;
    usedBytes += charBytes;
  }
  return {
    textPreview: output,
    previewBytes: usedBytes,
    truncated
  };
}

function renderPdfPageText(pageTexts: string[]): string {
  return pageTexts
    .map((pageText, index) => `[PDF Page ${index + 1}]\n${pageText}`.trim())
    .filter(Boolean)
    .join("\n\n");
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return "\"";
    if (entity === "apos") return "'";
    if (entity.startsWith("#x")) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return match;
  });
}

function xmlBufferToString(value: Buffer | undefined): string {
  if (!value) return "";
  return value.toString("utf8").replace(/^\uFEFF/u, "");
}

function xmlAttribute(value: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\s)${escaped}="([^"]*)"`, "u").exec(value);
  return match ? decodeXmlEntities(match[1] ?? "") : undefined;
}

function columnIndexFromCellRef(cellRef: string | undefined): number | undefined {
  const match = /^([A-Z]+)/iu.exec(cellRef ?? "");
  if (!match) return undefined;
  let index = 0;
  for (const char of match[1]!.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

function zipEntries(content: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  const minEocdOffset = Math.max(0, content.length - 65_557);
  let eocdOffset = -1;
  for (let offset = content.length - 22; offset >= minEocdOffset; offset -= 1) {
    if (content.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) return entries;

  const centralDirectorySize = content.readUInt32LE(eocdOffset + 12);
  const centralDirectoryOffset = content.readUInt32LE(eocdOffset + 16);
  const declaredEntryCount = content.readUInt16LE(eocdOffset + 10);
  if (declaredEntryCount > ZIP_MAX_ENTRY_COUNT) throw new Error("ZIP package contains too many entries");
  if (centralDirectoryOffset + centralDirectorySize > content.length) throw new Error("ZIP central directory is invalid");
  const centralDirectoryEnd = Math.min(content.length, centralDirectoryOffset + centralDirectorySize);
  let offset = centralDirectoryOffset;
  let entryCount = 0;
  let totalUncompressedBytes = 0;
  while (offset + 46 <= centralDirectoryEnd && content.readUInt32LE(offset) === 0x02014b50) {
    entryCount += 1;
    if (entryCount > ZIP_MAX_ENTRY_COUNT) throw new Error("ZIP package contains too many entries");
    const flags = content.readUInt16LE(offset + 8);
    const compressionMethod = content.readUInt16LE(offset + 10);
    const compressedSize = content.readUInt32LE(offset + 20);
    const uncompressedSize = content.readUInt32LE(offset + 24);
    const fileNameLength = content.readUInt16LE(offset + 28);
    const extraLength = content.readUInt16LE(offset + 30);
    const commentLength = content.readUInt16LE(offset + 32);
    const localHeaderOffset = content.readUInt32LE(offset + 42);
    const fileName = content.subarray(offset + 46, offset + 46 + fileNameLength).toString("utf8");
    offset += 46 + fileNameLength + extraLength + commentLength;

    if ((flags & 0x1) !== 0) throw new Error("Encrypted ZIP entries are not accepted");
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) throw new Error("ZIP64 entries are not accepted");
    if (uncompressedSize > ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES) throw new Error("ZIP entry exceeds the extraction limit");
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES) throw new Error("ZIP package exceeds the extraction limit");

    if (localHeaderOffset + 30 > content.length || content.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;
    const localFileNameLength = content.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = content.readUInt16LE(localHeaderOffset + 28);
    const dataOffset = localHeaderOffset + 30 + localFileNameLength + localExtraLength;
    if (dataOffset + compressedSize > content.length) throw new Error("ZIP entry data is truncated");
    const compressed = content.subarray(dataOffset, dataOffset + compressedSize);
    try {
      const uncompressed = compressionMethod === 0
        ? Buffer.from(compressed)
        : compressionMethod === 8
          ? inflateRawSync(compressed)
          : undefined;
      if (uncompressed) entries.set(fileName.replace(/\\/g, "/"), uncompressed);
    } catch {
      // Leave unsupported or malformed entries out of the structured preview.
    }
  }
  return entries;
}

function parseWorkbookRelationships(xml: string): Map<string, string> {
  const relationships = new Map<string, string>();
  for (const match of xml.matchAll(/<Relationship\b([^>]*)\/?>/giu)) {
    const attrs = match[1] ?? "";
    const id = xmlAttribute(attrs, "Id");
    const target = xmlAttribute(attrs, "Target");
    if (!id || !target) continue;
    const normalizedTarget = target.startsWith("/")
      ? target.slice(1)
      : `xl/${target.replace(/^\.\//u, "")}`;
    relationships.set(id, normalizedTarget.replace(/\\/g, "/"));
  }
  return relationships;
}

function parseWorkbookSheets(entries: Map<string, Buffer>): Array<{ name: string; path: string }> {
  const workbookXml = xmlBufferToString(entries.get("xl/workbook.xml"));
  const relationships = parseWorkbookRelationships(xmlBufferToString(entries.get("xl/_rels/workbook.xml.rels")));
  const sheets: Array<{ name: string; path: string }> = [];
  for (const match of workbookXml.matchAll(/<(?:[\w.-]+:)?sheet\b([^>]*)\/?>/giu)) {
    const attrs = match[1] ?? "";
    const name = xmlAttribute(attrs, "name") ?? `Sheet ${sheets.length + 1}`;
    const sheetId = xmlAttribute(attrs, "sheetId") ?? String(sheets.length + 1);
    const relationshipId = xmlAttribute(attrs, "r:id");
    const path = relationshipId ? relationships.get(relationshipId) : undefined;
    sheets.push({ name, path: path ?? `xl/worksheets/sheet${sheetId}.xml` });
  }
  if (sheets.length) return sheets;
  return [...entries.keys()]
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/iu.test(entry))
    .sort()
    .map((path, index) => ({ name: `Sheet ${index + 1}`, path }));
}

function parseSharedStrings(entries: Map<string, Buffer>): string[] {
  const xml = xmlBufferToString(entries.get("xl/sharedStrings.xml"));
  const strings: string[] = [];
  for (const match of xml.matchAll(/<(?:[\w.-]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?si>/giu)) {
    const body = match[1] ?? "";
    const text = [...body.matchAll(/<(?:[\w.-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?t>/giu)]
      .map((part) => decodeXmlEntities(part[1] ?? ""))
      .join("");
    strings.push(text);
  }
  return strings;
}

function cellTextFromSheetXml(body: string, attrs: string, sharedStrings: string[]): string {
  const type = xmlAttribute(attrs, "t");
  if (type === "inlineStr") {
    return [...body.matchAll(/<(?:[\w.-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?t>/giu)]
      .map((part) => decodeXmlEntities(part[1] ?? ""))
      .join("");
  }
  const value = decodeXmlEntities(/<(?:[\w.-]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?v>/iu.exec(body)?.[1] ?? "");
  if (type === "s") {
    const index = Number.parseInt(value, 10);
    return Number.isFinite(index) ? sharedStrings[index] ?? value : value;
  }
  if (type === "b") return value === "1" ? "TRUE" : "FALSE";
  return value;
}

function parseWorksheetRows(xml: string, sharedStrings: string[], rowLimit: number, columnLimit: number): string[][] {
  const rows: string[][] = [];
  for (const rowMatch of xml.matchAll(/<(?:[\w.-]+:)?row\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?row>/giu)) {
    const cells: string[] = [];
    let sequentialColumn = 0;
    for (const cellMatch of (rowMatch[1] ?? "").matchAll(/<(?:[\w.-]+:)?c\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?c>/giu)) {
      const attrs = cellMatch[1] ?? "";
      const columnIndex = columnIndexFromCellRef(xmlAttribute(attrs, "r")) ?? sequentialColumn;
      sequentialColumn = columnIndex + 1;
      if (columnIndex >= columnLimit) continue;
      const value = cellTextFromSheetXml(cellMatch[2] ?? "", attrs, sharedStrings)
        .replace(/\s+/gu, " ")
        .trim();
      cells[columnIndex] = value;
    }
    const normalized = cells.slice(0, columnLimit).map((cell) => cell ?? "");
    if (normalized.some((cell) => cell.length > 0)) rows.push(normalized);
    if (rows.length >= rowLimit) break;
  }
  return rows;
}

function pathSortKey(path: string): string {
  return path.replace(/\d+/g, (value) => value.padStart(8, "0"));
}

function xmlPlainText(value: string): string {
  return decodeXmlEntities(value.replace(/<[^>]+>/gu, ""))
    .replace(/\s+/gu, " ")
    .trim();
}

function ooxmlRunText(xml: string): string {
  const normalized = xml
    .replace(/<w:tab\b[^>]*\/?>/giu, "\t")
    .replace(/<w:br\b[^>]*\/?>/giu, "\n")
    .replace(/<a:br\b[^>]*\/?>/giu, "\n");
  const runs = [...normalized.matchAll(/<(?:w|a):t\b[^>]*>([\s\S]*?)<\/(?:w|a):t>/giu)]
    .map((match) => decodeXmlEntities(match[1] ?? ""));
  if (runs.length) return runs.join("").replace(/[ \t]+\n/gu, "\n").trim();
  return xmlPlainText(normalized);
}

function createDocxTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
  const entries = zipEntries(content);
  const lines: string[] = [];
  const documentParts = [
    "word/document.xml",
    ...[...entries.keys()]
      .filter((path) => /^word\/(?:header|footer)\d+\.xml$/iu.test(path))
      .sort((left, right) => pathSortKey(left).localeCompare(pathSortKey(right)))
  ];
  for (const partPath of documentParts) {
    const xml = xmlBufferToString(entries.get(partPath));
    if (!xml) continue;
    const tables = [...xml.matchAll(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/giu)];
    for (const table of tables) {
      const rows = [...(table[1] ?? "").matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/giu)]
        .map((row) => [...(row[1] ?? "").matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/giu)]
          .map((cell) => ooxmlRunText(cell[1] ?? "").replace(/\s+/gu, " ").trim())
          .filter(Boolean))
        .filter((row) => row.length);
      if (rows.length) {
        lines.push("[Table]");
        lines.push(...rows.slice(0, 120).map((row) => row.join("\t")));
      }
    }
    const paragraphs = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/giu)]
      .map((paragraph) => ooxmlRunText(paragraph[1] ?? ""))
      .map((text) => text.replace(/\s+/gu, " ").trim())
      .filter(Boolean);
    if (paragraphs.length) lines.push(...paragraphs);
  }
  const text = Array.from(new Set(lines)).join("\n");
  return {
    format: "docx",
    quality: text ? "readable" : "unreadable",
    parser: "ooxml/docx-light",
    ...boundedTextPreview(text || "No readable document text was extractable from this docx file.", maxBytes),
    notes: text ? undefined : ["docx preview extraction returned no document text"]
  };
}

function createPptxTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
  const entries = zipEntries(content);
  const slidePaths = [...entries.keys()]
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/iu.test(path))
    .sort((left, right) => pathSortKey(left).localeCompare(pathSortKey(right)));
  const lines: string[] = [];
  for (const [index, slidePath] of slidePaths.entries()) {
    const xml = xmlBufferToString(entries.get(slidePath));
    if (!xml) continue;
    const texts = [...xml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/giu)]
      .map((match) => decodeXmlEntities(match[1] ?? "").replace(/\s+/gu, " ").trim())
      .filter(Boolean);
    if (!texts.length) continue;
    lines.push(`[Slide ${index + 1}]`);
    lines.push(...texts);
  }
  const text = lines.join("\n");
  return {
    format: "pptx",
    quality: text ? "readable" : "unreadable",
    parser: "ooxml/pptx-light",
    ...boundedTextPreview(text || "No readable slide text was extractable from this pptx file.", maxBytes),
    notes: text ? undefined : ["pptx preview extraction returned no slide text"]
  };
}

function createOdtTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
  const entries = zipEntries(content);
  const xml = xmlBufferToString(entries.get("content.xml"));
  const lines: string[] = [];
  for (const match of xml.matchAll(/<(?:text:h|text:p)\b[^>]*>([\s\S]*?)<\/(?:text:h|text:p)>/giu)) {
    const text = xmlPlainText((match[1] ?? "")
      .replace(/<text:tab\b[^>]*\/?>/giu, "\t")
      .replace(/<text:line-break\b[^>]*\/?>/giu, "\n"));
    if (text) lines.push(text);
  }
  for (const table of xml.matchAll(/<table:table\b[^>]*>([\s\S]*?)<\/table:table>/giu)) {
    const rows = [...(table[1] ?? "").matchAll(/<table:table-row\b[^>]*>([\s\S]*?)<\/table:table-row>/giu)]
      .map((row) => [...(row[1] ?? "").matchAll(/<table:table-cell\b[^>]*>([\s\S]*?)<\/table:table-cell>/giu)]
        .map((cell) => xmlPlainText(cell[1] ?? ""))
        .filter(Boolean))
      .filter((row) => row.length);
    if (rows.length) {
      lines.push("[Table]");
      lines.push(...rows.slice(0, 120).map((row) => row.join("\t")));
    }
  }
  const text = Array.from(new Set(lines)).join("\n");
  return {
    format: "odt",
    quality: text ? "readable" : "unreadable",
    parser: "opendocument/odt-light",
    ...boundedTextPreview(text || "No readable document text was extractable from this odt file.", maxBytes),
    notes: text ? undefined : ["odt preview extraction returned no document text"]
  };
}

function createRtfTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
  const raw = content.toString("utf8");
  const text = raw
    .replace(/\\u(-?\d+)\??/gu, (_match, value: string) => {
      let codePoint = Number.parseInt(value, 10);
      if (codePoint < 0) codePoint += 65_536;
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : "";
    })
    .replace(/\\'([0-9a-f]{2})/giu, (_match, value: string) => String.fromCharCode(Number.parseInt(value, 16)))
    .replace(/\\(?:par|line)\b\s*/giu, "\n")
    .replace(/\\tab\b\s*/giu, "\t")
    .replace(/\\[{}\\]/gu, (match) => match.slice(1))
    .replace(/\\[a-z]+-?\d*\s?/giu, "")
    .replace(/[{}]/gu, "")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return {
    format: "rtf",
    quality: text ? "readable" : "unreadable",
    parser: "rtf-light",
    ...boundedTextPreview(text || "No readable text was extractable from this rtf file.", maxBytes),
    notes: text ? undefined : ["rtf preview extraction returned no text"]
  };
}

function excelPrimitiveText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return String(value);
  const record = value as Record<string, unknown>;
  if ("result" in record) return excelPrimitiveText(record.result);
  if (typeof record.text === "string") return record.text;
  if (Array.isArray(record.richText)) {
    return record.richText
      .map((part) => typeof part === "object" && part ? excelPrimitiveText((part as { text?: unknown }).text) : "")
      .join("");
  }
  if (typeof record.formula === "string") return record.formula;
  return "";
}

function excelCellText(cell: ExcelJS.Cell): string {
  if (cell.isMerged && cell.master.address !== cell.address) return "";
  return excelPrimitiveText(cell.value)
    .replace(/\s+/gu, " ")
    .trim();
}

async function createXlsxTextExtraction(content: Buffer, maxBytes: number): Promise<ProjectResourceFileTextExtraction> {
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(content as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const lines: string[] = [];
    for (const sheet of workbook.worksheets.slice(0, XLSX_PREVIEW_SHEET_LIMIT)) {
      const rows: string[] = [];
      const maxRow = Math.min(sheet.rowCount, XLSX_PREVIEW_ROW_LIMIT);
      const maxColumn = Math.min(sheet.columnCount, XLSX_PREVIEW_COLUMN_LIMIT);
      for (let rowNumber = 1; rowNumber <= maxRow; rowNumber += 1) {
        const rowCells: string[] = [];
        for (let columnNumber = 1; columnNumber <= maxColumn; columnNumber += 1) {
          rowCells[columnNumber - 1] = excelCellText(sheet.getCell(rowNumber, columnNumber));
        }
        while (rowCells.length && !rowCells[rowCells.length - 1]) rowCells.pop();
        if (rowCells.some((cell) => cell.length > 0)) rows.push(rowCells.join("\t"));
      }
      if (rows.length) {
        lines.push(`[Sheet: ${sheet.name}]`);
        lines.push(...rows);
      }
    }
    const text = lines.length
      ? lines.join("\n")
      : "No workbook rows were extractable from this xlsx file preview.";
    return {
      format: "xlsx",
      parser: "exceljs/xlsx",
      ...boundedTextPreview(text, maxBytes),
      notes: lines.length ? undefined : ["xlsx preview extraction returned no worksheet rows"]
    };
  } catch (error) {
    const fallback = createXlsxTextExtractionFromXml(content, maxBytes);
    if (!fallback.notes?.length) {
      return {
        ...fallback,
        parser: "ooxml/xlsx-resilient"
      };
    }
    return {
      ...fallback,
      notes: [
        ...(fallback.notes ?? []),
        `exceljs parser failed: ${error instanceof Error ? error.message : String(error)}`
      ]
    };
  }
}

function createXlsxTextExtractionFromXml(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
  const entries = zipEntries(content);
  const sharedStrings = parseSharedStrings(entries);
  const sheets = parseWorkbookSheets(entries).slice(0, XLSX_PREVIEW_SHEET_LIMIT);
  const lines: string[] = [];
  for (const sheet of sheets) {
    const sheetXml = xmlBufferToString(entries.get(sheet.path));
    if (!sheetXml) continue;
    const rows = parseWorksheetRows(sheetXml, sharedStrings, 80, 24);
    if (!rows.length) continue;
    lines.push(`[Sheet: ${sheet.name}]`);
    lines.push(...rows.map((row) => row.join("\t").replace(/\t+$/u, "")));
  }
  const text = lines.length
    ? lines.join("\n")
    : "No workbook rows were extractable from this xlsx file preview.";
  return {
    format: "xlsx",
    parser: "ooxml/xlsx-light",
    ...boundedTextPreview(text, maxBytes),
    notes: lines.length ? undefined : ["xlsx preview extraction returned no worksheet rows"]
  };
}

function pdfTextLooksCorrupt(value: string): boolean {
  const normalized = sanitizePreviewText(value)
    .replace(/[^\S\n]+/gu, " ")
    .trim();
  if (normalized.length < 2) return false;
  if (normalized.includes("\uFFFD")) return true;

  const compact = normalized.replace(/\s+/gu, "");
  if (!compact) return false;
  const chars = [...compact];
  const cjkCount = chars.filter((char) => /[\u3400-\u9fff]/u.test(char)).length;
  const latin1SupplementCount = chars.filter((char) => /[\u00c0-\u00ff]/u.test(char)).length;
  if (cjkCount === 0 && /[\u00c3\u00c2\u00b5\u00d5\u00fa\u02c6\u0153\u00a7]/u.test(normalized)) return true;
  if (latin1SupplementCount > 0 && cjkCount === 0 && latin1SupplementCount / chars.length > 0.05) return true;

  const readableCount = chars.filter((char) =>
    /[\u3400-\u9fffA-Za-z0-9]/u.test(char) ||
    /[.,;:!?'"()[\]{}<>/@#$%&*+=_|~`^-]/u.test(char) ||
    /[\uFF0C\u3002\uFF1B\uFF1A\uFF01\uFF1F\u3001\uFF08\uFF09\u300A\u300B\u201C\u201D\u2018\u2019\u00B7\uFFE5]/u.test(char)
  ).length;
  return readableCount / chars.length < 0.5;
}

function reliablePdfTokensFromText(text: string): string[] {
  const tokens: string[] = [];
  for (const match of text.matchAll(/\b(?:EXW|FOB|CIF|CFR|CNY|USD|[A-Z0-9]{6,}|[0-9]{3,}(?:\.[0-9]+)?(?:\/[0-9]{2,}(?:\.[0-9]+)?)?)\b/gu)) {
    const token = match[0] ?? "";
    if (!token || tokens.includes(token)) continue;
    tokens.push(token);
    if (tokens.length >= 80) return tokens;
  }
  return tokens;
}

function normalizePdfLayoutText(value: string | undefined): string {
  return sanitizePreviewText(value ?? "")
    .replace(/\s+/gu, " ")
    .trim();
}

function pdfLayoutRows(pages: PdfTextItem[][]): PdfLayoutRow[] {
  const rows: PdfLayoutRow[] = [];
  for (const [pageIndex, pageItems] of pages.entries()) {
    for (const item of pageItems) {
      const text = normalizePdfLayoutText(item.str);
      if (!text) continue;
      const x = Number(item.x);
      const y = Number(item.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const layoutItem: PdfLayoutTextItem = {
        page: pageIndex + 1,
        text,
        x,
        y,
        width: Number.isFinite(item.width) ? Number(item.width) : 0,
        height: Number.isFinite(item.height) ? Number(item.height) : 0
      };
      let row = rows.find((candidate) => candidate.page === layoutItem.page && Math.abs(candidate.y - layoutItem.y) <= 3);
      if (!row) {
        row = { page: layoutItem.page, y: layoutItem.y, items: [] };
        rows.push(row);
      }
      row.items.push(layoutItem);
    }
  }
  for (const row of rows) {
    row.items.sort((left, right) => left.x - right.x);
  }
  return rows.sort((left, right) => left.page - right.page || right.y - left.y);
}

function pdfColumnIndexForX(x: number, columns: Array<{ label: string; x: number }>): number {
  for (let index = 0; index < columns.length - 1; index += 1) {
    const midpoint = (columns[index]!.x + columns[index + 1]!.x) / 2;
    if (x < midpoint) return index;
  }
  return columns.length - 1;
}

function normalizePdfHeaderText(value: string): string {
  return value.replace(/\s+/gu, "");
}

function estimatePdfItemTextX(item: PdfLayoutTextItem, startIndex: number, textLength: number): number {
  const width = item.width > 0 ? item.width : Math.max(item.text.length, 1) * 5;
  return item.x + width * (startIndex / Math.max(textLength, 1));
}

function pdfHeaderColumnMatch(
  row: PdfLayoutRow,
  column: { label: string; aliases: string[] }
): { label: string; x: number } | undefined {
  for (const item of row.items) {
    const itemText = normalizePdfHeaderText(item.text);
    if (!itemText) continue;
    for (const alias of column.aliases) {
      const aliasText = normalizePdfHeaderText(alias);
      if (!aliasText) continue;
      const index = itemText.indexOf(aliasText);
      if (index >= 0) {
        return { label: column.label, x: estimatePdfItemTextX(item, index, itemText.length) };
      }
      if (aliasText.includes(itemText) && itemText.length >= 2) {
        return { label: column.label, x: item.x };
      }
    }
  }
  return undefined;
}

function inferCustomsLineItemsTable(rows: PdfLayoutRow[]): PdfInferredTable | undefined {
  const columnDefinitions = [
    { label: "项号", aliases: ["项号", "No", "Item"] },
    { label: "商品编号", aliases: ["商品编号", "HS Code", "Code"] },
    { label: "商品名称及规格型号", aliases: ["商品名称及规格型号", "Description", "Goods"] },
    { label: "数量及单位", aliases: ["数量及单位", "Qty Unit", "Quantity"] },
    { label: "单价/总价/币值", aliases: ["单价/总价/币值", "Price/Total/Currency", "Price"] },
    { label: "原产国（地区）", aliases: ["原产国（地区）", "原产国", "Origin"] },
    { label: "最终目的国(地区)", aliases: ["最终目的国(地区)", "最终目的国", "Destination"] },
    { label: "境内货源地", aliases: ["境内货源地", "Source Area", "Source"] },
    { label: "征免", aliases: ["征免", "Duty", "Exemption"] }
  ];
  const header = rows
    .map((row) => ({
      row,
      columns: columnDefinitions.map((column) => pdfHeaderColumnMatch(row, column))
    }))
    .find((candidate) => candidate.columns.every(Boolean));
  if (!header) return undefined;

  const columns = header.columns;
  if (columns.some((column) => !column)) return undefined;
  const resolvedColumns = columns as Array<{ label: string; x: number }>;
  const lineRows: string[][] = [];
  for (const row of rows) {
    if (row.page < header.row.page || (row.page === header.row.page && row.y >= header.row.y - 3)) continue;
    const cells = resolvedColumns.map(() => "");
    for (const item of row.items) {
      const columnIndex = pdfColumnIndexForX(item.x, resolvedColumns);
      cells[columnIndex] = [cells[columnIndex], item.text].filter(Boolean).join(" ");
    }
    if (!/^\d{1,3}$/u.test(cells[0] ?? "")) continue;
    if (!/^\d{10}$/u.test((cells[1] ?? "").replace(/\s+/gu, ""))) continue;
    lineRows.push(cells.map((cell) => cell.trim()));
  }
  if (!lineRows.length) return undefined;
  return {
    kind: "customs_line_items",
    title: "Inferred PDF table: customs line items",
    columnLabels: columnDefinitions.map((column) => column.label),
    rows: lineRows
  };
}

function markdownTableCell(value: string): string {
  return value.replace(/\|/gu, "\\|").replace(/\n/gu, " ").trim();
}

function normalizePdfDerivedColumnLabel(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_()（）/\\\-:：]+/gu, "");
}

function pdfColumnLooksLikeQuantityUnit(label: string): boolean {
  const normalized = normalizePdfDerivedColumnLabel(label);
  return [
    "qtyunit",
    "quantityunit",
    "quantity",
    "qty",
    "\u6570\u91cf",
    "\u6570\u91cf\u53ca\u5355\u4f4d"
  ].some((signal) => normalized.includes(signal));
}

function pdfColumnLooksLikePriceTotalCurrency(label: string): boolean {
  const normalized = normalizePdfDerivedColumnLabel(label);
  return [
    "pricetotalcurrency",
    "unitpricetotalcurrency",
    "pricecurrency",
    "\u5355\u4ef7",
    "\u603b\u4ef7",
    "\u5e01\u503c"
  ].some((signal) => normalized.includes(signal)) ||
    (normalized.includes("price") && normalized.includes("total"));
}

function findPdfSemanticColumnIndex(
  table: PdfInferredTable,
  predicate: (label: string) => boolean,
  fallbackIndex: number
): number {
  const directIndex = table.columnLabels.findIndex(predicate);
  if (directIndex >= 0) return directIndex;
  return fallbackIndex < table.columnLabels.length ? fallbackIndex : -1;
}

function splitPdfCompositeCell(value: string): string[] {
  return value
    .split("/")
    .map((part) => part.replace(/\s+/gu, " ").trim())
    .filter(Boolean);
}

function parsePdfNumberWithUnit(value: string): { amount: string; unit: string } | undefined {
  const match = value.trim().match(/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(.*)$/u);
  if (!match) return undefined;
  return {
    amount: match[1]!.replace(/,/gu, ""),
    unit: match[2]!.replace(/\s+/gu, " ").trim()
  };
}

function pdfUnitLooksLikeWeight(unit: string): boolean {
  const normalized = unit.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  return normalized === "kg" ||
    normalized === "kgs" ||
    normalized === "g" ||
    normalized === "gram" ||
    normalized === "grams" ||
    normalized.includes("kilogram") ||
    normalized.includes("\u5343\u514b") ||
    normalized.includes("\u516c\u65a4");
}

function parsePdfQuantityUnitComposite(value: string): { fields: Record<string, string>; notes: string[] } {
  const fields: Record<string, string> = {};
  const notes: string[] = [];
  const parsed = splitPdfCompositeCell(value)
    .map((part, index) => {
      const parsedPart = parsePdfNumberWithUnit(part);
      return parsedPart ? { ...parsedPart, index, isWeight: pdfUnitLooksLikeWeight(parsedPart.unit) } : undefined;
    })
    .filter((part): part is { amount: string; unit: string; index: number; isWeight: boolean } => Boolean(part));

  if (!parsed.length) {
    if (value.trim()) notes.push("unparsedQuantityUnit");
    return { fields, notes };
  }

  const weightPart = parsed.find((part) => part.isWeight);
  const nonWeightParts = parsed.filter((part) => !part.isWeight);
  let primaryPart: (typeof parsed)[number] | undefined = nonWeightParts[0];
  let secondaryPart: (typeof parsed)[number] | undefined = nonWeightParts[1];
  if (weightPart?.index === 0) {
    primaryPart = undefined;
    secondaryPart = nonWeightParts[0];
    notes.push("primaryQuantityMissing");
  }

  if (primaryPart) {
    fields.quantity = primaryPart.amount;
    fields.quantityUnit = primaryPart.unit;
  }
  if (weightPart) {
    fields.netWeight = weightPart.amount;
    fields.netWeightUnit = weightPart.unit;
  }
  if (secondaryPart) {
    fields.secondaryQuantity = secondaryPart.amount;
    fields.secondaryUnit = secondaryPart.unit;
  }
  return { fields, notes };
}

function cleanPdfNumericValue(value: string): string {
  const match = value.match(/[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/u);
  return match ? match[0]!.replace(/,/gu, "") : value.trim();
}

function parsePdfPriceTotalCurrencyComposite(value: string): { fields: Record<string, string>; notes: string[] } {
  const fields: Record<string, string> = {};
  const notes: string[] = [];
  const normalized = value.replace(/\s+/gu, " ").trim();
  const currencyCode = normalized.match(/\b[A-Z]{3}\b/u)?.[0];
  const currencySymbol = currencyCode ? undefined : normalized.match(/[$€£¥￥]/u)?.[0];
  const currency = currencyCode ?? currencySymbol;
  const valueWithoutCurrency = currency
    ? normalized.replace(currency, " ").replace(/\s+/gu, " ").trim()
    : normalized;
  const parts = splitPdfCompositeCell(valueWithoutCurrency);

  if (parts[0]) fields.unitPrice = cleanPdfNumericValue(parts[0]);
  if (parts[1]) fields.totalPrice = cleanPdfNumericValue(parts[1]);
  if (currency) fields.currency = currency;
  if (!parts.length && normalized) notes.push("unparsedPriceTotalCurrency");
  return { fields, notes };
}

function derivePdfStructuredTable(table: PdfInferredTable): PdfDerivedTable | undefined {
  const quantityColumnIndex = findPdfSemanticColumnIndex(table, pdfColumnLooksLikeQuantityUnit, 3);
  const priceColumnIndex = findPdfSemanticColumnIndex(table, pdfColumnLooksLikePriceTotalCurrency, 4);
  if (quantityColumnIndex < 0 && priceColumnIndex < 0) return undefined;

  const columnLabels = ["sourceRow"];
  if (quantityColumnIndex >= 0) {
    columnLabels.push("quantity", "quantityUnit", "netWeight", "netWeightUnit", "secondaryQuantity", "secondaryUnit");
  }
  if (priceColumnIndex >= 0) {
    columnLabels.push("unitPrice", "totalPrice", "currency");
  }
  columnLabels.push("derivedNotes");

  const rows = table.rows.map((row, index) => {
    const fields: Record<string, string> = { sourceRow: row[0] || String(index + 1) };
    const notes: string[] = [];
    if (quantityColumnIndex >= 0) {
      const parsed = parsePdfQuantityUnitComposite(row[quantityColumnIndex] ?? "");
      Object.assign(fields, parsed.fields);
      notes.push(...parsed.notes);
    }
    if (priceColumnIndex >= 0) {
      const parsed = parsePdfPriceTotalCurrencyComposite(row[priceColumnIndex] ?? "");
      Object.assign(fields, parsed.fields);
      notes.push(...parsed.notes);
    }
    return columnLabels.map((label) => label === "derivedNotes" ? notes.join("; ") : fields[label] ?? "");
  });

  return {
    title: "Derived PDF table fields: inferred structured values",
    columnLabels,
    rows,
    fieldCount: columnLabels.filter((label) => label !== "sourceRow" && label !== "derivedNotes").length
  };
}

function renderPdfDerivedTable(table: PdfDerivedTable, rowLimit: number): string {
  const rows = table.rows.slice(0, rowLimit);
  const lines = [
    `[${table.title}]`,
    `Rows: ${table.rows.length}`,
    `| ${table.columnLabels.map(markdownTableCell).join(" | ")} |`,
    `| ${table.columnLabels.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(markdownTableCell).join(" | ")} |`)
  ];
  if (rows.length < table.rows.length) lines.push(`... ${table.rows.length - rows.length} more row(s) omitted from preview.`);
  return lines.join("\n");
}

function renderPdfInferredTable(table: PdfInferredTable, rowLimit: number): string {
  const rows = table.rows.slice(0, rowLimit);
  const lines = [
    `[${table.title}]`,
    `Rows: ${table.rows.length}`,
    `| ${table.columnLabels.map(markdownTableCell).join(" | ")} |`,
    `| ${table.columnLabels.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(markdownTableCell).join(" | ")} |`)
  ];
  if (rows.length < table.rows.length) lines.push(`... ${table.rows.length - rows.length} more row(s) omitted from preview.`);
  return lines.join("\n");
}

async function createPdfTextExtractionWithPdfjs(content: Buffer, maxBytes: number): Promise<ProjectResourceFileTextExtraction> {
  let document: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    document = await getDocumentProxy(new Uint8Array(content));
    const textResult = await extractText(document, { mergePages: false });
    let itemCount: number | undefined;
    let inferredTable: PdfInferredTable | undefined;
    try {
      const itemResult = await extractTextItems(document);
      const itemPages = itemResult.items as PdfTextItem[][];
      itemCount = itemPages.reduce((total, page) => total + page.length, 0);
      inferredTable = inferCustomsLineItemsTable(pdfLayoutRows(itemPages));
    } catch {
      itemCount = undefined;
    }
    const pageTexts = Array.isArray(textResult.text) ? textResult.text : [textResult.text];
    const text = pageTexts.join("\n");
    const pageText = renderPdfPageText(pageTexts);
    const quality = text.trim()
      ? pdfTextLooksCorrupt(text) ? "limited" : "readable"
      : "unreadable";
    if (quality === "readable") {
      const derivedTable = inferredTable ? derivePdfStructuredTable(inferredTable) : undefined;
      return {
        format: "pdf",
        quality,
        parser: "unpdf/pdfjs",
        pages: textResult.totalPages,
        ...(itemCount !== undefined ? { itemCount } : {}),
        ...(inferredTable ? { tableCount: 1, tableRowCount: inferredTable.rows.length } : {}),
        ...(derivedTable ? { derivedTableCount: 1, derivedColumnCount: derivedTable.fieldCount } : {}),
        ...boundedTextPreview(inferredTable
          ? [
              ...(derivedTable ? [renderPdfDerivedTable(derivedTable, 80), ""] : []),
              renderPdfInferredTable(inferredTable, 80),
              "",
              "[Raw PDF text by page]",
              pageText
            ].join("\n")
          : pageText, maxBytes)
      };
    }
    const tokens = reliablePdfTokensFromText(text);
    if (quality === "limited" && tokens.length) {
      const limitedNotes = [
        "pdf text layer appears corrupted or custom-font encoded",
        "pdf preview contains limited machine-readable tokens only; OCR or a structured source file is required for field-level comparison"
      ];
      return {
        format: "pdf",
        quality,
        parser: "unpdf/pdfjs",
        pages: textResult.totalPages,
        ...(itemCount !== undefined ? { itemCount } : {}),
        ...boundedTextPreview([
          "Only limited machine-readable tokens were extracted from this PDF text layer.",
          "The PDF text layer appears corrupted or custom-font encoded; do not use this preview for field-level comparison without OCR or a structured source file.",
          "",
          "[Limited tokens]",
          ...tokens
        ].join("\n"), maxBytes),
        notes: limitedNotes
      };
    }
    return {
      format: "pdf",
      quality: "unreadable",
      parser: "unpdf/pdfjs",
      pages: textResult.totalPages,
      ...(itemCount !== undefined ? { itemCount } : {}),
      ...boundedTextPreview("No reliable extractable PDF text was found. The PDF may be scanned or use font encodings that require OCR.", maxBytes),
      notes: ["pdf preview extraction returned no reliable readable text"]
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      format: "pdf",
      quality: "unreadable",
      parser: "unpdf/pdfjs",
      ...boundedTextPreview(`PDF parser failed: ${message}`, maxBytes),
      notes: [`pdf parser failed: ${message}`]
    };
  } finally {
    await document?.destroy();
  }
}

function supportedFileName(fileName: string | undefined, extension: string): boolean {
  return fileName?.toLowerCase().endsWith(extension) ?? false;
}

export async function createStructuredDocumentTextExtraction(
  content: Buffer,
  file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">,
  maxBytes: number
): Promise<ProjectResourceFileTextExtraction | undefined> {
  const format = structuredDocumentFormat(file);
  if (!format) return undefined;
  if (!content.length || content.length > STRUCTURED_DOCUMENT_MAX_INPUT_BYTES) {
    return rejectedStructuredDocumentExtraction(format, maxBytes, "Document input exceeds the extraction size limit");
  }
  try {
    if (format === "docx") return createDocxTextExtraction(content, maxBytes);
    if (format === "pptx") return createPptxTextExtraction(content, maxBytes);
    if (format === "odt") return createOdtTextExtraction(content, maxBytes);
    if (format === "rtf") return createRtfTextExtraction(content, maxBytes);
    if (format === "xlsx") return await createXlsxTextExtraction(content, maxBytes);
    if (format === "pdf") return await createPdfTextExtractionWithPdfjs(content, maxBytes);
  } catch (error) {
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

function projectResourceKey(projectId: string, resourceId: string): string {
  return `${projectId}:${resourceId}`;
}

function projectResourceFileSummary(file: PlatformProjectResourceFileRecord) {
  return {
    projectId: file.projectId,
    resourceId: file.resourceId,
    fileId: file.fileId,
    fileName: file.fileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    createdAt: file.createdAt,
    createdBy: file.createdBy
  };
}

function projectResourceSummary(
  resource: PlatformProjectResourceRecord,
  fileInventory?: { total: number; files: PlatformProjectResourceFileRecord[] }
) {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    name: resource.name,
    resourceType: resource.resourceType,
    section: resource.section,
    kind: resource.kind,
    status: resource.status,
    icon: resource.icon,
    updatedAt: resource.updatedAt,
    tags: resource.tags,
    ...(fileInventory
      ? {
          fileTotal: fileInventory.total,
          files: fileInventory.files.map(projectResourceFileSummary)
        }
      : {})
  };
}

async function resolveProjectResourceFileByFileId(
  projects: PlatformProjectService,
  projectId: string,
  fileId: string,
  access: PlatformProjectAccessOptions,
  requestedResourceType?: string
): Promise<{ resourceId: string; resourceType?: string; file: PlatformProjectResourceFileRecord } | undefined> {
  const seenResourceCursors = new Set<string>();
  let resourceCursor: string | undefined;
  let visitedResourceCount = 0;
  do {
    const response = projects.searchResources
      ? await projects.searchResources({
          projectId,
          limit: RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT,
          status: "active",
          ...(requestedResourceType ? { resourceType: requestedResourceType } : {}),
          ...(resourceCursor ? { cursor: resourceCursor } : {}),
          ...access
        })
      : await projects.listResources(projectId, {
          limit: RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT,
          status: "active",
          ...(resourceCursor ? { cursor: resourceCursor } : {}),
          ...access
        });
    for (const resource of response.items) {
      visitedResourceCount += 1;
      const file = await resolveFileFromResource(projects, projectId, resource, fileId, access);
      if (file) return { resourceId: resource.resourceId, resourceType: resource.resourceType, file };
      if (visitedResourceCount >= RESOURCE_FILE_RESOLUTION_MAX_RESOURCES) {
        throw new Error("project resource file resolution exceeded the resource scan limit");
      }
    }
    const nextCursor = response.page.nextCursor;
    if (!nextCursor) break;
    if (seenResourceCursors.has(nextCursor)) {
      throw new Error("project resource file resolution pagination cursor did not advance");
    }
    seenResourceCursors.add(nextCursor);
    resourceCursor = nextCursor;
  } while (resourceCursor);
  return undefined;
}

async function resolveFileFromResource(
  projects: PlatformProjectService,
  projectId: string,
  resource: PlatformProjectResourceRecord,
  fileId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceFileRecord | undefined> {
  const seenFileCursors = new Set<string>();
  let fileCursor: string | undefined;
  let pageCount = 0;
  do {
    pageCount += 1;
    const response = await projects.listResourceFiles(projectId, resource.resourceId, {
      limit: RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT,
      ...(fileCursor ? { cursor: fileCursor } : {}),
      ...access
    });
    const file = response.items.find((candidate) => candidate.fileId === fileId);
    if (file) return file;
    const nextCursor = response.page.nextCursor;
    if (!nextCursor) break;
    if (seenFileCursors.has(nextCursor)) {
      throw new Error("project resource file pagination cursor did not advance");
    }
    if (pageCount >= RESOURCE_FILE_RESOLUTION_MAX_FILE_PAGES_PER_RESOURCE) {
      throw new Error("project resource file resolution exceeded the file page limit");
    }
    seenFileCursors.add(nextCursor);
    fileCursor = nextCursor;
  } while (fileCursor);
  return undefined;
}

function projectInventorySummary(
  project: PlatformProjectRecord,
  resources: PlatformProjectResourceRecord[],
  filesByResourceKey: Map<string, { total: number; files: PlatformProjectResourceFileRecord[] }>
) {
  return {
    projectId: project.projectId,
    name: project.name,
    status: project.status,
    role: project.effectiveAccess?.role ?? "viewer",
    portfolio: project.portfolio,
    resourceCount: resources.length,
    resources: resources.map((resource) =>
      projectResourceSummary(resource, filesByResourceKey.get(projectResourceKey(resource.projectId, resource.resourceId)))
    )
  };
}

export async function createListProjectResourcesToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const projects = dependencies.projects?.();
  const requestedProjectId = projectIdFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const resourceLimit = numberLimit(record.resourceLimit ?? record.limit, 30, 100);
  const fileLimit = numberLimit(record.fileLimit, 8, 20);
  const includeFiles = booleanValue(record.includeFiles);
  const requestedResourceType = firstStringValue(record.filterResourceType, record.resourceTypeFilter);
  const projectStatus = statusFilterValue(record.status, "active");
  const resourceStatus = statusFilterValue(record.status, null);
  const access = projectAccessFromAgentInput(input);

  if (!projects) {
    return {
      tool: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL, input, "Project resource inventory is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.projects unavailable"
      }
    };
  }

  try {
    let projectRecords: PlatformProjectRecord[];
    if (accountScope) {
      projectRecords = (await projects.listProjects({ limit: projectLimit, status: projectStatus, ...access })).items.slice(0, projectLimit);
    } else {
      const projectResponse = await projects.getProject(requestedProjectId!, access);
      projectRecords = projectResponse.project ? [projectResponse.project] : [];
    }
    throwIfAborted(runOptions.signal);

    const notes: string[] = [];
    const resourcesByProjectId = new Map<string, PlatformProjectResourceRecord[]>();
    let loadedResources = false;
    if (accountScope) {
      if (projects.searchResources) {
        const response = await projects.searchResources({
          limit: Math.min(500, Math.max(resourceLimit, projectLimit * resourceLimit)),
          projectIds: projectRecords.map((project) => project.projectId),
          status: resourceStatus,
          ...(requestedResourceType ? { resourceType: requestedResourceType } : {}),
          ...access
        });
        for (const resource of response.items) {
          const group = resourcesByProjectId.get(resource.projectId) ?? [];
          if (group.length < resourceLimit) {
            group.push(resource);
            resourcesByProjectId.set(resource.projectId, group);
          }
        }
      } else {
        notes.push("Project resource projection search unavailable: project-resource projection search is not attached");
      }
      loadedResources = true;
      throwIfAborted(runOptions.signal);
    }

    if (!loadedResources) {
      const resourceResults = await settlePlatformCoreCatalogFanout(projectRecords, async (project) => {
        const response = await projects.listResources(project.projectId, {
          limit: resourceLimit,
          status: resourceStatus,
          ...access
        });
        return {
          projectId: project.projectId,
          resources: response.items
            .filter((resource) => !requestedResourceType || resource.resourceType === requestedResourceType)
            .slice(0, resourceLimit)
        };
      });
      throwIfAborted(runOptions.signal);

      for (const result of resourceResults) {
        if (result.status === "fulfilled") {
          resourcesByProjectId.set(result.value.projectId, result.value.resources);
        } else {
          notes.push(`Project resources unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        }
      }
    }

    const filesByResourceKey = new Map<string, { total: number; files: PlatformProjectResourceFileRecord[] }>();
    if (includeFiles) {
      const fileTargets = [...resourcesByProjectId.values()].flat().slice(0, projectLimit * resourceLimit);
      const fileResults = await settlePlatformCoreCatalogFanout(fileTargets, async (resource) => {
        const response = await projects.listResourceFiles(resource.projectId, resource.resourceId, {
          limit: fileLimit,
          ...access
        });
        return {
          key: projectResourceKey(resource.projectId, resource.resourceId),
          total: typeof response.total === "number" ? response.total : response.items.length,
          files: response.items.slice(0, fileLimit)
        };
      });
      throwIfAborted(runOptions.signal);
      for (const result of fileResults) {
        if (result.status === "fulfilled") {
          filesByResourceKey.set(result.value.key, {
            total: result.value.total,
            files: result.value.files
          });
        } else {
          notes.push(`Project resource files unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        }
      }
    }

    const projectSummaries = projectRecords.map((project) =>
      projectInventorySummary(project, resourcesByProjectId.get(project.projectId) ?? [], filesByResourceKey)
    );
    const resourceCount = projectSummaries.reduce((total, project) => total + project.resourceCount, 0);
    const fileCount = [...filesByResourceKey.values()].reduce((total, inventory) => total + inventory.files.length, 0);
    return {
      tool: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
        input,
        `Listed ${resourceCount} visible resource(s) across ${projectSummaries.length} project(s).`
      ),
      result: {
        ok: true,
        scope: scopeLabel,
        projectId: requestedProjectId,
        projectCount: projectSummaries.length,
        resourceCount,
        ...(includeFiles ? { filePreviewCount: fileCount } : {}),
        ...(requestedResourceType ? { filterResourceType: requestedResourceType } : {}),
        projects: projectSummaries,
        ...(notes.length ? { notes } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL, input, `Project resource inventory failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

export async function createReadResourceFileToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const projects = dependencies.projects?.();
  const projectId = projectIdFromAgentInput(input);
  const explicitResourceId = firstStringValue(record.resourceId);
  const bindingResourceId = firstStringValue(recordValue(record.projectBinding).resourceId);
  let resourceId = explicitResourceId ?? bindingResourceId;
  const resourceType = resourceTypeFromAgentInput(input);
  const fileId = fileIdFromAgentInput(input);
  const access = projectAccessFromAgentInput(input);
  const notes: string[] = [];
  let resolvedResourceType: string | undefined;
  const shouldResolveAmbientResource = Boolean(
    projects &&
    (
      typeof (projects as { searchResources?: unknown }).searchResources === "function" ||
      typeof (projects as { listResources?: unknown }).listResources === "function"
    ) &&
    projectId &&
    fileId &&
    (!resourceId || resourceId === bindingResourceId || resourceType === "runtime-agent")
  );
  if (projects && projectId && fileId && shouldResolveAmbientResource) {
    const resolved = await resolveProjectResourceFileByFileId(
      projects,
      projectId,
      fileId,
      access,
      resourceType === "runtime-agent" ? undefined : resourceType
    );
    if (resolved) {
      if (resourceId && resourceId !== resolved.resourceId) {
        notes.push(`Resolved fileId ${fileId} to resource ${resolved.resourceId} instead of ambient resource ${resourceId}.`);
      } else {
        notes.push(`Resolved fileId ${fileId} to resource ${resolved.resourceId}.`);
      }
      resourceId = resolved.resourceId;
      resolvedResourceType = resolved.resourceType;
    }
  }
  throwIfAborted(runOptions.signal);
  if (!projects || !projectId || !resourceId || !fileId) {
    const missing = [
      !projects ? "core.projects unavailable" : "",
      !projectId ? "projectId" : "",
      !resourceId ? "resourceId" : "",
      !fileId ? "fileId" : ""
    ].filter(Boolean);
    return {
      tool: PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
        input,
        `Project resource file read requires ${missing.join(", ")}.`
      ),
      result: {
        ok: false,
        projectId,
        resourceId,
        resourceType,
        fileId,
        error: `missing ${missing.join(", ")}`
      }
    };
  }
  try {
    const response = await projects.readResourceFile(projectId, resourceId, fileId, access);
    throwIfAborted(runOptions.signal);
    const maxBytes = fileMaxBytes(record.maxBytes);
    const preview = createFileContentPreview(response.content, response.file.mimeType, stringValue(record.encoding), maxBytes);
    const structuredExtraction = await createStructuredDocumentTextExtraction(response.content, response.file, maxBytes);
    const contentPreview = structuredExtraction
      ? {
          encoding: "text",
          previewBytes: structuredExtraction.previewBytes,
          truncated: preview.truncated || structuredExtraction.truncated,
          textPreview: structuredExtraction.textPreview,
          extraction: {
            format: structuredExtraction.format,
            ...(structuredExtraction.quality ? { quality: structuredExtraction.quality } : {}),
            ...(structuredExtraction.parser ? { parser: structuredExtraction.parser } : {}),
            ...(structuredExtraction.pages !== undefined ? { pages: structuredExtraction.pages } : {}),
            ...(structuredExtraction.itemCount !== undefined ? { itemCount: structuredExtraction.itemCount } : {}),
            ...(structuredExtraction.tableCount !== undefined ? { tableCount: structuredExtraction.tableCount } : {}),
            ...(structuredExtraction.tableRowCount !== undefined ? { tableRowCount: structuredExtraction.tableRowCount } : {}),
            ...(structuredExtraction.derivedTableCount !== undefined ? { derivedTableCount: structuredExtraction.derivedTableCount } : {}),
            ...(structuredExtraction.derivedColumnCount !== undefined
              ? { derivedColumnCount: structuredExtraction.derivedColumnCount }
              : {}),
            sourceEncoding: preview.encoding,
            rawPreviewBytes: preview.previewBytes,
            ...(structuredExtraction.notes?.length ? { notes: structuredExtraction.notes } : {})
          }
        }
      : preview;
    const finalProjectId = response.file.projectId || projectId;
    const finalResourceId = response.file.resourceId || resourceId;
    const finalResourceType = resolvedResourceType ??
      (resourceId === bindingResourceId ? resourceType : undefined);
    return {
      tool: PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
        input,
        `Read ${response.file.fileName} (${response.content.length} byte(s)) from resource ${finalResourceId}.`
      ),
      result: {
        ok: true,
        projectId: finalProjectId,
        resourceId: finalResourceId,
        resourceType: finalResourceType,
        file: response.file,
        sizeBytes: response.content.length,
        sha256: response.file.sha256,
        ...contentPreview,
        ...(notes.length || structuredExtraction?.notes?.length
          ? { notes: [...notes, ...(structuredExtraction?.notes ?? [])] }
          : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
      call: toolCall(PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL, input, `Project resource file read failed: ${message}`),
      result: {
        ok: false,
        projectId,
        resourceId,
        resourceType,
        fileId,
        error: message
      }
    };
  }
}
