import {
  numberLimit,
  recordArray,
  recordValue,
  stringArrayValue,
  stringValue
} from "./platform_core_runtime_tool_helpers.js";

const MAX_TEXT_CHARS = 80_000;
const PDF_EXCERPT_CHARS = 30_000;
const MAX_HEADER_COUNT = 40;
const MAX_PREVIEW_COLUMNS = 10;
const MAX_ROW_WINDOW_ROWS = 100;
const MAX_KEY_VALUE_PAIRS = 80;
const PDF_DEFAULT_PAGE_WINDOW = 12;
const HEADER_HINT_KEYS = new Set([
  "amount",
  "amountusd",
  "brand",
  "country",
  "desc",
  "description",
  "hscode",
  "nw",
  "nwkgs",
  "no",
  "qty",
  "qtypcs",
  "snlot",
  "type",
  "unitprice",
  "unitpriceusd",
  "器械名称",
  "产品类别",
  "管理类别",
  "月度销量",
  "月度销量件",
  "当前库存",
  "当前库存件",
  "参考单价",
  "参考单价元",
  "库存覆盖月数",
  "供应商",
  "采购日期",
  "采购金额万元",
  "\u5b57\u6bb5",
  "\u5185\u5bb9",
  "\u9879\u53f7",
  "\u5546\u54c1\u7f16\u53f7",
  "\u5546\u54c1\u540d\u79f0",
  "\u5883\u5185\u8d27\u6e90\u5730",
  "\u5f81\u514d",
  "\u6570\u91cf",
  "\u5355\u4ef7",
  "\u603b\u4ef7",
  "\u5e01\u5236",
  "\u539f\u4ea7\u56fd"
]);

type SpreadsheetWindowMode = "head" | "tail" | "range";

interface SpreadsheetRow {
  rowNumber: number;
  values: Record<string, unknown>;
}

interface SpreadsheetHeaderMapping {
  header: string;
  startColumn: number;
  endColumn: number;
}

interface SpreadsheetKeyValuePair {
  rowNumber: number;
  key: string;
  value: string | number | boolean | null;
  sourceHeaders?: string[];
}

interface SpreadsheetSheet {
  name: string;
  source: "structured_input" | "text";
  headers: string[];
  rows: SpreadsheetRow[];
  keyValuePairs: SpreadsheetKeyValuePair[];
}

function truncate(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}...[truncated ${value.length - limit} chars]`;
}

function normalized(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function compactHeaderKey(value: string): string {
  return normalized(value).replace(/[^\p{L}\p{N}]+/gu, "");
}

function canonicalHeaderKey(value: string): string {
  return value.replace(/uintprice/gu, "unitprice");
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value).replace(/\s+/g, " ").trim();
}

function compactCell(value: unknown): string | number | boolean | null {
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return truncate(value.replace(/\s+/g, " ").trim(), 80);
  if (value === undefined) return "";
  return truncate(JSON.stringify(value), 80);
}

function splitTableLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t");
  if (line.includes("|")) return line.split("|");
  if (line.includes(",")) return line.split(",");
  return line.split(/\s{2,}/);
}

function compactTableCells(line: string): string[] {
  return splitTableLine(line).map((cell) => cell.trim());
}

function headerHintCount(cells: string[]): number {
  return cells.reduce((count, cell) => {
    const key = canonicalHeaderKey(compactHeaderKey(cell));
    return count + (HEADER_HINT_KEYS.has(key) ? 1 : 0);
  }, 0);
}

function looksLikeKeyHeader(header: string): boolean {
  const key = canonicalHeaderKey(compactHeaderKey(header));
  return [
    "field",
    "fields",
    "item",
    "items",
    "key",
    "label",
    "name",
    "property",
    "\u5b57\u6bb5",
    "\u9879\u76ee",
    "\u540d\u79f0",
    "\u680f\u4f4d",
    "\u62a5\u5173\u9879\u76ee",
    "\u7533\u62a5\u9879\u76ee"
  ].includes(key);
}

function looksLikeValueHeader(header: string): boolean {
  const key = canonicalHeaderKey(compactHeaderKey(header));
  return [
    "content",
    "contents",
    "value",
    "values",
    "detail",
    "details",
    "description",
    "\u5b57\u6bb5\u503c",
    "\u5185\u5bb9",
    "\u503c",
    "\u586b\u62a5\u5185\u5bb9",
    "\u7533\u62a5\u5185\u5bb9"
  ].includes(key);
}

function cleanKeyLabel(value: string): string {
  return value.replace(/[\uff1a:]\s*$/u, "").trim();
}

function keyValuePairsFromLines(lines: string[]): SpreadsheetKeyValuePair[] {
  const pairs: SpreadsheetKeyValuePair[] = [];
  for (const [index, line] of lines.entries()) {
    const cells = compactTableCells(line).filter((cell) => cell.trim());
    if (cells.length === 2) {
      const key = cleanKeyLabel(cells[0] ?? "");
      const value = compactCell(cells[1] ?? "");
      if (
        key &&
        value !== "" &&
        value !== null &&
        !firstColumnLooksLikeOrdinal(key) &&
        !(looksLikeKeyHeader(key) && typeof value === "string" && looksLikeValueHeader(value))
      ) {
        pairs.push({
          rowNumber: index + 1,
          key,
          value
        });
      }
    }
  }
  return pairs.slice(0, MAX_KEY_VALUE_PAIRS);
}

function keyValuePairsFromRows(headers: string[], rows: SpreadsheetRow[]): SpreadsheetKeyValuePair[] {
  if (headers.length < 2) return [];
  const keyHeaderIndex = headers.findIndex(looksLikeKeyHeader);
  const valueHeaderIndex = headers.findIndex(looksLikeValueHeader);
  if (keyHeaderIndex < 0 || valueHeaderIndex < 0 || keyHeaderIndex === valueHeaderIndex) return [];
  const keyHeader = headers[keyHeaderIndex]!;
  const valueHeader = headers[valueHeaderIndex]!;
  return rows.flatMap((row) => {
    const key = cleanKeyLabel(cellText(row.values[keyHeader]));
    const value = compactCell(row.values[valueHeader]);
    if (!key || value === "" || value === null || firstColumnLooksLikeOrdinal(key)) return [];
    return [{
      rowNumber: row.rowNumber,
      key,
      value,
      sourceHeaders: [keyHeader, valueHeader]
    }];
  }).slice(0, MAX_KEY_VALUE_PAIRS);
}

function headerLineIndex(lines: string[]): number {
  let bestIndex = 0;
  let bestScore = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const cells = compactTableCells(lines[index] ?? "").filter(Boolean);
    const hintCount = headerHintCount(cells);
    const textualCellCount = cells.filter((cell) => !/^-?\d+(?:\.\d+)?$/u.test(cell.trim())).length;
    const numericCellCount = cells.length - textualCellCount;
    const score = hintCount * 20 + Math.min(cells.length, 12) * 2 + Math.min(textualCellCount, 8) - numericCellCount;
    if (score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestIndex;
}

function firstColumnLooksLikeOrdinal(value: string): boolean {
  return /^\d+(?:\.0+)?$/u.test(value) || /^no[#.\-\s]*\d+$/iu.test(value);
}

function rowLooksLikeSummary(cells: string[]): boolean {
  return cells.some((cell) => /\btotal\b|\u5408\u8ba1|\u603b\u8ba1|\u5c0f\u8ba1/iu.test(cell));
}

function shouldKeepTableRow(headers: string[], cells: string[]): boolean {
  if (!cells.some(Boolean)) return false;
  const firstHeader = canonicalHeaderKey(compactHeaderKey(headers[0] ?? ""));
  if (firstHeader === "no") {
    return firstColumnLooksLikeOrdinal(cells[0] ?? "") || rowLooksLikeSummary(cells);
  }
  return true;
}

function headerMappingsFromCells(cells: string[]): SpreadsheetHeaderMapping[] {
  const mappings: SpreadsheetHeaderMapping[] = [];
  for (let index = 0; index < cells.length; index += 1) {
    const header = cells[index]?.trim();
    if (!header) continue;
    if (mappings.length) mappings[mappings.length - 1]!.endColumn = index - 1;
    mappings.push({
      header,
      startColumn: index,
      endColumn: index
    });
    if (mappings.length >= MAX_HEADER_COUNT) break;
  }
  if (mappings.length) {
    mappings[mappings.length - 1]!.endColumn = Math.max(
      mappings[mappings.length - 1]!.startColumn,
      cells.length - 1
    );
  }
  return mappings;
}

function spanCellValue(cells: string[], mapping: SpreadsheetHeaderMapping): string {
  const span = cells.slice(mapping.startColumn, mapping.endColumn + 1);
  const meaningful = span.find((cell) => {
    const text = cell.trim();
    return text && !/^[.\-\u2014\u2013]+$/u.test(text);
  });
  return meaningful ?? span.find((cell) => cell.trim()) ?? "";
}

function rowsFromCells(mappings: SpreadsheetHeaderMapping[], rows: string[][]): SpreadsheetRow[] {
  return rows.map((cells, index) => ({
    rowNumber: index + 1,
    values: Object.fromEntries(mappings.map((mapping) => [
      mapping.header,
      compactCell(spanCellValue(cells, mapping))
    ]))
  }));
}

function parsedSheetsFromText(text: string): SpreadsheetSheet[] {
  const lines = truncate(text, MAX_TEXT_CHARS)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/gu, ""))
    .filter((line) => Boolean(line.trim()));
  if (!lines.length) return [];

  const sections: Array<{ name: string; lines: string[] }> = [];
  let current: { name: string; lines: string[] } | null = null;
  let sawSheetMarker = false;
  for (const line of lines) {
    const sheetMatch = /^\[Sheet:\s*(.+?)\]$/iu.exec(line);
    if (sheetMatch) {
      if (!sawSheetMarker && current?.name === "pasted_table") {
        sections.length = 0;
      }
      sawSheetMarker = true;
      current = { name: sheetMatch[1]?.trim() || `sheet_${sections.length + 1}`, lines: [] };
      sections.push(current);
      continue;
    }
    if (!sawSheetMarker) {
      if (!current) {
        current = { name: "pasted_table", lines: [] };
        sections.push(current);
      }
      current.lines.push(line);
      continue;
    }
    current?.lines.push(line);
  }

  return sections.flatMap((section) => {
    if (section.lines.length < 2) return [];
    const headerIndex = headerLineIndex(section.lines);
    const headerCells = compactTableCells(section.lines[headerIndex] ?? "")
      .map((cell) => cell.trim());
    const mappings = headerMappingsFromCells(headerCells);
    const headers = mappings.map((mapping) => mapping.header);
    if (!headers.length) return [];
    const maxColumn = Math.max(
      MAX_PREVIEW_COLUMNS,
      ...mappings.map((mapping) => mapping.endColumn + 1)
    );
    const rows = section.lines.slice(headerIndex + 1).map((line) =>
      compactTableCells(line)
        .slice(0, maxColumn)
        .map((cell) => cell.trim())
    ).filter((cells) => shouldKeepTableRow(headers, cells));
    const parsedRows = rowsFromCells(mappings, rows).filter((row) =>
      Object.values(row.values).some((value) => value !== "" && value !== null)
    );
    const linePairs = keyValuePairsFromLines(section.lines.slice(0, headerIndex));
    const rowPairs = keyValuePairsFromRows(headers, parsedRows);
    return [{
      name: section.name,
      source: "text" as const,
      headers,
      rows: parsedRows,
      keyValuePairs: [...linePairs, ...rowPairs].slice(0, MAX_KEY_VALUE_PAIRS)
    }];
  });
}

function headersFromRows(rows: unknown[]): string[] {
  const keys = new Set<string>();
  for (const row of rows.slice(0, 5)) {
    const record = recordValue(row);
    for (const key of Object.keys(record)) {
      keys.add(key);
      if (keys.size >= MAX_HEADER_COUNT) return [...keys];
    }
  }
  return [...keys];
}

function structuredRows(headers: string[], rows: unknown[]): SpreadsheetRow[] {
  return rows.map((row, index) => {
    if (Array.isArray(row)) {
      return {
        rowNumber: index + 1,
        values: Object.fromEntries(headers.map((header, columnIndex) => [
          header,
          compactCell(row[columnIndex])
        ]))
      };
    }
    const record = recordValue(row);
    return {
      rowNumber: index + 1,
      values: Object.fromEntries(headers.map((header) => [
        header,
        compactCell(record[header])
      ]))
    };
  });
}

function sheetNameMatches(actual: string, requested: string | undefined): boolean {
  if (!requested) return true;
  return normalized(actual) === normalized(requested);
}

function inspectMode(value: unknown): SpreadsheetWindowMode {
  const mode = stringValue(value);
  if (mode === "tail" || mode === "range") return mode;
  return "head";
}

function findMatchingHeader(headers: string[], requested: string): string | undefined {
  const requestedKey = canonicalHeaderKey(compactHeaderKey(requested));
  if (!requestedKey) return undefined;
  return headers.find((header) => canonicalHeaderKey(compactHeaderKey(header)) === requestedKey) ??
    headers.find((header) => canonicalHeaderKey(compactHeaderKey(header)).startsWith(requestedKey)) ??
    headers.find((header) => canonicalHeaderKey(compactHeaderKey(header)).includes(requestedKey));
}

function rowWindowStart(mode: SpreadsheetWindowMode, totalRows: number, rowCount: number, startRow: number): number {
  if (mode === "tail") return Math.max(0, totalRows - rowCount);
  if (mode === "range") return Math.max(0, Math.min(startRow - 1, totalRows));
  return 0;
}

function rowWindowForSheet(
  sheet: SpreadsheetSheet,
  mode: SpreadsheetWindowMode,
  rowCount: number,
  startRow: number,
  requestedColumns: string[]
) {
  const startIndex = rowWindowStart(mode, sheet.rows.length, rowCount, startRow);
  const matchedColumns = requestedColumns.length
    ? requestedColumns.map((column) => ({
        requested: column,
        present: Boolean(findMatchingHeader(sheet.headers, column)),
        matchedHeader: findMatchingHeader(sheet.headers, column)
      }))
    : sheet.headers.slice(0, MAX_PREVIEW_COLUMNS).map((header) => ({
        requested: header,
        present: true,
        matchedHeader: header
      }));
  const rows = sheet.rows.slice(startIndex, startIndex + rowCount).map((row) => ({
    rowNumber: row.rowNumber,
    ...Object.fromEntries(matchedColumns.map((column) => [
      column.requested,
      column.matchedHeader ? compactCell(row.values[column.matchedHeader]) : ""
    ]))
  }));
  return {
    mode,
    startRow: startIndex + 1,
    requestedRowCount: rowCount,
    rowCount: rows.length,
    totalRows: sheet.rows.length,
    columns: matchedColumns,
    rows
  };
}

function focusFieldCoverage(headers: string[], focusFields: string[]) {
  const normalizedHeaders = new Map(headers.map((header) => [normalized(header), header]));
  return focusFields.map((field) => ({
    field,
    present: normalizedHeaders.has(normalized(field)),
    ...(normalizedHeaders.get(normalized(field)) ? { matchedHeader: normalizedHeaders.get(normalized(field)) } : {})
  }));
}

export function inspectExcelDocument(input: unknown): Record<string, unknown> {
  const record = recordValue(input);
  const mode = inspectMode(record.mode);
  const explicitRowCount = typeof record.rowCount === "number" || typeof record.maxRows === "number"
    ? numberLimit(record.rowCount ?? record.maxRows, MAX_ROW_WINDOW_ROWS, MAX_ROW_WINDOW_ROWS)
    : undefined;
  const startRow = numberLimit(record.startRow, 1, 100_000);
  const sheetName = stringValue(record.sheetName);
  const requestedColumns = stringArrayValue(record.columns).slice(0, MAX_HEADER_COUNT);
  const focusFields = stringArrayValue(record.focusFields).slice(0, 30);
  const sheets = recordArray(record.sheets);
  const text = stringValue(record.csvText) ?? stringValue(record.tableText) ?? stringValue(record.text);
  const parsedSheets: SpreadsheetSheet[] = sheets.length
      ? sheets.slice(0, 5).map((sheet, index) => {
        const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
        const explicitHeaders = stringArrayValue(sheet.headers).slice(0, MAX_HEADER_COUNT);
        const headers = explicitHeaders.length ? explicitHeaders : headersFromRows(rows);
        const parsedRows = structuredRows(headers, rows);
        return {
          name: stringValue(sheet.name) ?? stringValue(sheet.sheetName) ?? `sheet_${index + 1}`,
          source: "structured_input",
          headers,
          rows: parsedRows,
          keyValuePairs: keyValuePairsFromRows(headers, parsedRows)
        };
      })
    : text
      ? parsedSheetsFromText(text)
      : [];
  const compactSheets = parsedSheets
    .filter((sheet) => sheetNameMatches(sheet.name, sheetName))
    .map((sheet) => {
      const rowWindow = rowWindowForSheet(sheet, mode, explicitRowCount ?? sheet.rows.length, startRow, requestedColumns);
      return {
        name: sheet.name,
        source: sheet.source,
        headerCount: sheet.headers.length,
        headers: sheet.headers,
        rowCountEstimate: sheet.rows.length,
        keyValuePairs: sheet.keyValuePairs,
        keyValuePairCount: sheet.keyValuePairs.length,
        previewRowCount: rowWindow.rowCount,
        previewRows: rowWindow.rows,
        rowWindow,
        focusFields: focusFields.length ? focusFieldCoverage(sheet.headers, focusFields) : undefined,
        truncated: sheet.rows.length > rowWindow.rowCount
      };
    });
  const keyValuePairs = compactSheets.flatMap((sheet) =>
    sheet.keyValuePairs.map((pair) => ({
      sheetName: sheet.name,
      ...pair
    }))
  ).slice(0, MAX_KEY_VALUE_PAIRS);
  const missingFocusFields = focusFields.filter((field) =>
    !compactSheets.some((sheet) => focusFieldCoverage(sheet.headers, [field])[0]?.present)
  );
  const result = {
    ok: true,
    kind: "excel_inspection",
    workbookName: stringValue(record.workbookName) ?? stringValue(record.fileName),
    sheetCount: compactSheets.length,
    ...(sheetName ? { requestedSheetName: sheetName } : {}),
    rowWindow: {
      mode,
      ...(explicitRowCount !== undefined ? { rowCount: explicitRowCount } : { rowCount: "all" }),
      ...(mode === "range" ? { startRow } : {}),
      ...(requestedColumns.length ? { columns: requestedColumns } : {})
    },
    sheets: compactSheets,
    ...(keyValuePairs.length ? { keyValuePairs } : {}),
    ...(focusFields.length ? { focusFields, missingFocusFields } : {}),
    guidance: "This shared document inspection service does not read project files directly. It inspects supplied spreadsheet/table snippets, including spreadsheet text securely resolved by the runtime from a preceding project resource read. Use mode=head, tail, or range for deterministic row-window questions."
  };
  return result;
}


export function pdfPageRecordsFromText(text: string): Array<{ pageNumber: number; text: string }> {
  const markers = [...text.matchAll(/^\[PDF Page (\d+)\]\s*$/gmu)];
  if (!markers.length) return text.trim() ? [{ pageNumber: 1, text }] : [];
  const pages: Array<{ pageNumber: number; text: string }> = [];
  const preface = text.slice(0, markers[0]?.index ?? 0).trim();
  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index]!;
    const next = markers[index + 1];
    const pageNumber = Number(marker[1]);
    const start = marker.index + marker[0].length;
    const end = next?.index ?? text.length;
    const pageText = text.slice(start, end).trim();
    pages.push({
      pageNumber: Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : index + 1,
      text: index === 0 && preface
        ? `${preface}\n\n${pageText}`.trim()
        : pageText
    });
  }
  return pages.filter((page) => page.text);
}

function pageRecordsFromInput(record: Record<string, unknown>) {
  const pages = recordArray(record.pages).map((page, index) => ({
    pageNumber: typeof page.pageNumber === "number" ? page.pageNumber : index + 1,
    text: stringValue(page.text) ?? ""
  })).filter((page) => page.text);
  const text = stringValue(record.text) ?? stringValue(record.ocrText);
  return pages.length
    ? pages
    : text
      ? pdfPageRecordsFromText(text)
      : [];
}

function pdfFocusFieldCoverage(pages: Array<{ pageNumber: number; text: string }>, focusFields: string[]) {
  return focusFields.map((field) => {
    const needle = normalized(field);
    const matchingPages = pages
      .filter((page) => normalized(page.text).includes(needle))
      .map((page) => page.pageNumber);
    return {
      field,
      present: matchingPages.length > 0,
      pages: matchingPages.slice(0, 10)
    };
  });
}

export function inspectPdfDocument(input: unknown): Record<string, unknown> {
  const record = recordValue(input);
  const focusFields = stringArrayValue(record.focusFields).slice(0, 30);
  const maxChars = PDF_EXCERPT_CHARS;
  const pages = pageRecordsFromInput(record);
  const compactPages = pages.slice(0, PDF_DEFAULT_PAGE_WINDOW).map((page) => ({
    pageNumber: page.pageNumber,
    charCount: page.text.length,
    excerpt: truncate(page.text.replace(/\s+/g, " ").trim(), maxChars)
  }));
  const fieldCoverage = focusFields.length ? pdfFocusFieldCoverage(pages, focusFields) : [];
  const result = {
    ok: true,
    kind: "pdf_inspection",
    fileName: stringValue(record.fileName),
    pageCount: pages.length,
    totalChars: pages.reduce((total, page) => total + page.text.length, 0),
    pages: compactPages,
    ...(focusFields.length ? { focusFields, fieldCoverage } : {}),
    truncated: pages.length > compactPages.length || pages.some((page) => page.text.length > maxChars),
    guidance: "This shared document inspection service only inspects user-supplied PDF/OCR text excerpts. It does not read project files or infer values outside the excerpts."
  };
  return result;
}
