import {inflateRawSync} from "node:zlib";
import ExcelJS from "exceljs";
import {workbookCellWindow, type WorkbookCellWindowRequest} from "./platform_workbook_cell_window.js";
import {boundedTextPreview, sanitizePreviewText, type ProjectResourceFileTextExtraction} from "./platform_project_file_text_common.js";
const XLSX_PREVIEW_SHEET_LIMIT = 6;
const XLSX_PREVIEW_ROW_LIMIT = 240;
const XLSX_PREVIEW_COLUMN_LIMIT = 80;
const ZIP_MAX_ENTRY_COUNT = 2_048;
const ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
const ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;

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

export function createDocxTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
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

export function createPptxTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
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

export function createOdtTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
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

export function createRtfTextExtraction(content: Buffer, maxBytes: number): ProjectResourceFileTextExtraction {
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

export async function createXlsxTextExtraction(content: Buffer, maxBytes: number, window?: WorkbookCellWindowRequest): Promise<ProjectResourceFileTextExtraction> {
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(content as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    if (window) {
      const text=JSON.stringify(workbookCellWindow(workbook,window));
      if(text.length>20_000||Buffer.byteLength(text,"utf8")>maxBytes) throw new Error("Cell evidence exceeds the response budget; request a smaller cellRange/headerRange or increase maxBytes.");
      return {format:"xlsx",parser:"exceljs/xlsx-cell-window",...boundedTextPreview(text,maxBytes)};
    }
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
    if (window) throw error;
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

