import {extractText, extractTextItems, getDocumentProxy} from "unpdf";
import {boundedTextPreview, sanitizePreviewText, type ProjectResourceFileTextExtraction} from "./platform_project_file_text_common.js";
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

function renderPdfPageText(pageTexts: string[]): string {
  return pageTexts
    .map((pageText, index) => `[PDF Page ${index + 1}]\n${pageText}`.trim())
    .filter(Boolean)
    .join("\n\n");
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

export async function createPdfTextExtractionWithPdfjs(content: Buffer, maxBytes: number): Promise<ProjectResourceFileTextExtraction> {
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

