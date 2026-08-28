import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import {
  isSafeNotepadLink,
  type NotepadDocumentMark,
  type NotepadDocumentNode,
  type NotepadPageSetup
} from "#shared/notepad";

export const NOTEPAD_DOCX_MAX_INPUT_BYTES = 12 * 1024 * 1024;
const NOTEPAD_DOCX_MAX_DOCUMENT_XML_BYTES = 8 * 1024 * 1024;
const NOTEPAD_DOCX_MAX_ARCHIVE_ENTRIES = 512;
const NOTEPAD_DOCX_MAX_ARCHIVE_ENTRY_BYTES = 16 * 1024 * 1024;
const NOTEPAD_DOCX_MAX_ARCHIVE_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;
const NOTEPAD_DOCX_MAX_ENTRY_NAME_BYTES = 1024;
const ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES = 22;
const ZIP_END_OF_CENTRAL_DIRECTORY_MAX_SEARCH_BYTES = 65_557;
const ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const ZIP_CENTRAL_DIRECTORY_ENTRY_SIGNATURE = 0x02014b50;

export type NotepadDocxDiagnosticCode =
  | "unsupported-node"
  | "unsupported-mark"
  | "unsupported-section"
  | "unsupported-page-decoration"
  | "unsupported-watermark"
  | "unsupported-table-merge"
  | "external-relationship"
  | "unsafe-link"
  | "malformed-package";

export interface NotepadDocxDiagnostic {
  code: NotepadDocxDiagnosticCode;
  count: number;
}

export interface NotepadDocxExportResult {
  bytes: Uint8Array;
  diagnostics: NotepadDocxDiagnostic[];
}

export interface NotepadDocxImportResult {
  document: NotepadDocumentNode;
  pageSetup: NotepadPageSetup | null;
  diagnostics: NotepadDocxDiagnostic[];
  title: string | null;
}

interface DocxRelationship {
  id: string;
  target: string;
  type: string;
  external: boolean;
}

export { exportNotepadDocx } from "./docx_export.js";

type OrderedXmlNode = Record<string, unknown>;


export async function importNotepadDocx(bytes: Uint8Array): Promise<NotepadDocxImportResult> {
  if (!bytes.length || bytes.length > NOTEPAD_DOCX_MAX_INPUT_BYTES) throw new Error("DOCX input exceeds the supported package size");
  assertBoundedDocxArchive(bytes);
  const diagnostics = new Map<NotepadDocxDiagnosticCode, number>();
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes, { checkCRC32: true, createFolders: false });
  } catch {
    throw new Error("DOCX package is not a valid ZIP container");
  }
  if (zip.file("word/vbaProject.bin")) throw new Error("Macro-enabled Word packages are not accepted");
  const documentXml = await requiredXml(zip, "word/document.xml", NOTEPAD_DOCX_MAX_DOCUMENT_XML_BYTES);
  const relationshipXml = await optionalXml(zip, "word/_rels/document.xml.rels", 1024 * 1024);
  const numberingSource = await optionalXml(zip, "word/numbering.xml", 1024 * 1024);
  const coreSource = await optionalXml(zip, "docProps/core.xml", 256 * 1024);
  const relationships = parseRelationships(relationshipXml, diagnostics);
  const numbering = parseNumbering(numberingSource);
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
    removeNSPrefix: true,
    trimValues: false,
    processEntities: false
  });
  let parsed: OrderedXmlNode[];
  try {
    parsed = parser.parse(documentXml) as OrderedXmlNode[];
  } catch {
    throw new Error("DOCX document.xml is malformed");
  }
  const documentElement = firstElement(parsed, "document");
  const bodyElement = documentElement ? firstElement(elementChildren(documentElement), "body") : null;
  if (!bodyElement) throw new Error("DOCX package has no Word document body");
  const bodyChildren = elementChildren(bodyElement);
  const blocks: NotepadDocumentNode[] = [];
  let pendingList: { ordered: boolean; start: number; items: NotepadDocumentNode[] } | null = null;

  const flushList = () => {
    if (!pendingList) return;
    blocks.push({
      type: pendingList.ordered ? "orderedList" : "bulletList",
      ...(pendingList.ordered ? { attrs: { start: pendingList.start } } : {}),
      content: pendingList.items
    });
    pendingList = null;
  };

  for (const child of bodyChildren) {
    const name = elementName(child);
    if (name === "p") {
      const parsedParagraph = parseParagraph(child, relationships, diagnostics);
      if (parsedParagraph.breakBlock) {
        flushList();
        if (parsedParagraph.node.content?.length) blocks.push(parsedParagraph.node);
        blocks.push(parsedParagraph.breakBlock);
        continue;
      }
      const listInfo = paragraphListInfo(child, numbering);
      if (listInfo) {
        if (!pendingList || pendingList.ordered !== listInfo.ordered) {
          flushList();
          pendingList = { ordered: listInfo.ordered, start: listInfo.start, items: [] };
        }
        pendingList.items.push({ type: "listItem", content: [{ ...parsedParagraph.node, type: "paragraph" }] });
      } else {
        flushList();
        blocks.push(parsedParagraph.node);
      }
    } else if (name === "tbl") {
      flushList();
      blocks.push(parseTable(child, relationships, diagnostics));
    }
  }
  flushList();
  if (!blocks.length) blocks.push({ type: "paragraph" });
  const sectionElement = [...bodyChildren].reverse().find((child) => elementName(child) === "sectPr") ?? null;
  const pageSetup = sectionElement ? parsePageSetup(sectionElement) : null;
  return {
    document: { type: "doc", content: blocks },
    pageSetup,
    diagnostics: diagnosticsList(diagnostics),
    title: parseCoreTitle(coreSource)
  };
}

function assertBoundedDocxArchive(bytes: Uint8Array): void {
  if (bytes.length < ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES) {
    throw new Error("DOCX package is not a valid ZIP container");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const earliestEndRecord = Math.max(0, bytes.length - ZIP_END_OF_CENTRAL_DIRECTORY_MAX_SEARCH_BYTES);
  let endRecordOffset = -1;
  for (let offset = bytes.length - ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES; offset >= earliestEndRecord; offset -= 1) {
    if (view.getUint32(offset, true) !== ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE) continue;
    const commentLength = view.getUint16(offset + 20, true);
    if (offset + ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES + commentLength === bytes.length) {
      endRecordOffset = offset;
      break;
    }
  }
  if (endRecordOffset < 0) throw new Error("DOCX package is not a valid ZIP container");

  const diskNumber = view.getUint16(endRecordOffset + 4, true);
  const centralDirectoryDisk = view.getUint16(endRecordOffset + 6, true);
  const diskEntryCount = view.getUint16(endRecordOffset + 8, true);
  const entryCount = view.getUint16(endRecordOffset + 10, true);
  const centralDirectoryBytes = view.getUint32(endRecordOffset + 12, true);
  const centralDirectoryOffset = view.getUint32(endRecordOffset + 16, true);
  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || diskEntryCount !== entryCount) {
    throw new Error("Multi-disk DOCX packages are not accepted");
  }
  if (entryCount === 0xffff || centralDirectoryBytes === 0xffffffff || centralDirectoryOffset === 0xffffffff) {
    throw new Error("DOCX package uses unsupported ZIP64 metadata");
  }
  if (entryCount > NOTEPAD_DOCX_MAX_ARCHIVE_ENTRIES) {
    throw new Error("DOCX package contains too many entries");
  }
  const centralDirectoryEnd = centralDirectoryOffset + centralDirectoryBytes;
  if (centralDirectoryEnd !== endRecordOffset || centralDirectoryEnd > bytes.length) {
    throw new Error("DOCX package central directory is invalid");
  }

  let entryOffset = centralDirectoryOffset;
  let totalUncompressedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (entryOffset + 46 > centralDirectoryEnd || view.getUint32(entryOffset, true) !== ZIP_CENTRAL_DIRECTORY_ENTRY_SIGNATURE) {
      throw new Error("DOCX package central directory is invalid");
    }
    const flags = view.getUint16(entryOffset + 8, true);
    const compressionMethod = view.getUint16(entryOffset + 10, true);
    const compressedBytes = view.getUint32(entryOffset + 20, true);
    const uncompressedBytes = view.getUint32(entryOffset + 24, true);
    const fileNameBytes = view.getUint16(entryOffset + 28, true);
    const extraFieldBytes = view.getUint16(entryOffset + 30, true);
    const commentBytes = view.getUint16(entryOffset + 32, true);
    if ((flags & 0x0001) !== 0) throw new Error("Encrypted DOCX packages are not accepted");
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new Error("DOCX package uses an unsupported compression method");
    }
    if (compressedBytes === 0xffffffff || uncompressedBytes === 0xffffffff) {
      throw new Error("DOCX package uses unsupported ZIP64 metadata");
    }
    if (fileNameBytes > NOTEPAD_DOCX_MAX_ENTRY_NAME_BYTES) {
      throw new Error("DOCX package entry name is too long");
    }
    if (uncompressedBytes > NOTEPAD_DOCX_MAX_ARCHIVE_ENTRY_BYTES) {
      throw new Error("DOCX package entry exceeds the supported uncompressed size");
    }
    totalUncompressedBytes += uncompressedBytes;
    if (totalUncompressedBytes > NOTEPAD_DOCX_MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
      throw new Error("DOCX package exceeds the supported uncompressed size");
    }
    entryOffset += 46 + fileNameBytes + extraFieldBytes + commentBytes;
    if (entryOffset > centralDirectoryEnd) throw new Error("DOCX package central directory is invalid");
  }
  if (entryOffset !== centralDirectoryEnd) throw new Error("DOCX package central directory is invalid");
}

function parseParagraph(
  paragraph: OrderedXmlNode,
  relationships: ReadonlyMap<string, DocxRelationship>,
  diagnostics: Map<NotepadDocxDiagnosticCode, number>
): { node: NotepadDocumentNode; breakBlock: NotepadDocumentNode | null } {
  const children = elementChildren(paragraph);
  const properties = firstElement(children, "pPr");
  const style = properties ? nestedAttribute(properties, "pStyle", "val") : null;
  const attrs: Record<string, unknown> = {};
  const align = properties ? nestedAttribute(properties, "jc", "val") : null;
  if (align === "left" || align === "center" || align === "right" || align === "both" || align === "justify") attrs.textAlign = align === "both" ? "justify" : align;
  if (properties && firstElement(elementChildren(properties), "keepLines")) attrs.keepLinesTogether = true;
  if (properties && firstElement(elementChildren(properties), "keepNext")) attrs.keepWithNext = true;
  if (properties && firstElement(elementChildren(properties), "pageBreakBefore")) attrs.pageBreakBefore = true;
  if (properties && firstElement(elementChildren(properties), "bidi")) attrs.paragraphDirection = "rtl";
  applyImportedParagraphSpacing(properties, attrs);
  applyImportedParagraphIndent(properties, attrs);
  const inline: NotepadDocumentNode[] = [];
  let breakBlock: NotepadDocumentNode | null = null;
  for (const child of children) {
    const name = elementName(child);
    if (name === "r") {
      const parsed = parseRun(child, [], diagnostics);
      inline.push(...parsed.inline);
      breakBlock ??= parsed.breakBlock;
    } else if (name === "hyperlink") {
      const relationshipId = elementAttributes(child).id;
      const relationship = typeof relationshipId === "string" ? relationships.get(relationshipId) : undefined;
      const linkMark: NotepadDocumentMark[] = relationship && isSafeNotepadLink(relationship.target)
        ? [{ type: "link", attrs: { href: relationship.target, target: null, rel: null, class: null, title: null } }]
        : [];
      if (relationship && !linkMark.length) incrementDiagnostic(diagnostics, "unsafe-link");
      for (const nested of elementChildren(child)) {
        if (elementName(nested) !== "r") continue;
        const parsed = parseRun(nested, linkMark, diagnostics);
        inline.push(...parsed.inline);
        breakBlock ??= parsed.breakBlock;
      }
    } else if (name === "bookmarkStart" || name === "bookmarkEnd") {
      incrementDiagnostic(diagnostics, "unsupported-node");
    }
  }
  const heading = typeof style === "string" ? /^Heading([1-3])$/i.exec(style) : null;
  const type = heading ? "heading" : style === "Quote" ? "blockquote" : style === "Code" ? "codeBlock" : "paragraph";
  if (heading) attrs.level = Number(heading[1]);
  const base: NotepadDocumentNode = { type, ...(Object.keys(attrs).length ? { attrs } : {}), ...(inline.length ? { content: inline } : {}) };
  if (type === "blockquote") return { node: { type: "blockquote", content: [{ ...base, type: "paragraph" }] }, breakBlock };
  return { node: base, breakBlock };
}

function parseRun(
  run: OrderedXmlNode,
  inheritedMarks: readonly NotepadDocumentMark[],
  diagnostics: Map<NotepadDocxDiagnosticCode, number>
): { inline: NotepadDocumentNode[]; breakBlock: NotepadDocumentNode | null } {
  const children = elementChildren(run);
  const properties = firstElement(children, "rPr");
  const marks = [...inheritedMarks, ...runMarks(properties, diagnostics)];
  const inline: NotepadDocumentNode[] = [];
  let breakBlock: NotepadDocumentNode | null = null;
  for (const child of children) {
    const name = elementName(child);
    if (name === "t") {
      const text = elementText(child);
      if (text) inline.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
    } else if (name === "tab") {
      inline.push({ type: "text", text: "\t", ...(marks.length ? { marks } : {}) });
    } else if (name === "br") {
      const kind = elementAttributes(child).type;
      if (kind === "page") breakBlock = { type: "pageBreak" };
      else if (kind === "column") breakBlock = { type: "columnBreak" };
      else inline.push({ type: "hardBreak" });
    } else if (name === "instrText") {
      const instruction = elementText(child).trim().toUpperCase();
      if (/\bNUMPAGES\b/.test(instruction)) inline.push({ type: "pageField", attrs: { fieldKind: "pageCount" } });
      else if (/\bPAGE\b/.test(instruction)) inline.push({ type: "pageField", attrs: { fieldKind: "pageNumber" } });
      else incrementDiagnostic(diagnostics, "unsupported-node");
    } else if (name === "drawing" || name === "object" || name === "pict") {
      incrementDiagnostic(diagnostics, "unsupported-node");
    }
  }
  return { inline, breakBlock };
}

function runMarks(properties: OrderedXmlNode | null, diagnostics: Map<NotepadDocxDiagnosticCode, number>): NotepadDocumentMark[] {
  if (!properties) return [];
  const children = elementChildren(properties);
  const marks: NotepadDocumentMark[] = [];
  if (firstElement(children, "b")) marks.push({ type: "bold" });
  if (firstElement(children, "i")) marks.push({ type: "italic" });
  const underline = firstElement(children, "u");
  if (underline) marks.push({ type: "underline", attrs: { underlineStyle: notepadUnderlineStyle(elementAttributes(underline).val), underlineColor: importedColor(elementAttributes(underline).color) } });
  if (firstElement(children, "dstrike")) marks.push({ type: "strike", attrs: { strikeStyle: "double", strikeColor: null } });
  else if (firstElement(children, "strike")) marks.push({ type: "strike", attrs: { strikeStyle: "single", strikeColor: null } });
  const style = firstElement(children, "rStyle");
  if (style && elementAttributes(style).val === "CodeChar") marks.push({ type: "code" });
  const textStyle: Record<string, unknown> = {};
  const color = firstElement(children, "color");
  if (color) textStyle.color = importedColor(elementAttributes(color).val);
  const size = firstElement(children, "sz");
  if (size && finiteNumber(elementAttributes(size).val)) textStyle.fontSizePt = Number(elementAttributes(size).val) / 2;
  const fonts = firstElement(children, "rFonts");
  if (fonts) textStyle.fontFamily = importedFontFamily(elementAttributes(fonts).ascii ?? elementAttributes(fonts).eastAsia);
  const language = firstElement(children, "lang");
  if (language) {
    const tag = elementAttributes(language).val ?? elementAttributes(language).eastAsia;
    if (tag === "zh-CN" || tag === "en-US" || tag === "ja-JP" || tag === "de-DE") textStyle.language = tag;
  }
  const vertical = firstElement(children, "vertAlign");
  if (vertical) {
    const value = elementAttributes(vertical).val;
    if (value === "superscript" || value === "subscript") textStyle.baselinePosition = value;
  }
  if (firstElement(children, "smallCaps")) textStyle.characterCase = "smallCaps";
  if (Object.values(textStyle).some((value) => value !== null && value !== undefined)) marks.push({ type: "textStyle", attrs: textStyle });
  const highlight = firstElement(children, "highlight");
  if (highlight) marks.push({ type: "highlight", attrs: { color: importedHighlight(elementAttributes(highlight).val) } });
  return marks;
}

function parseTable(
  table: OrderedXmlNode,
  relationships: ReadonlyMap<string, DocxRelationship>,
  diagnostics: Map<NotepadDocxDiagnosticCode, number>
): NotepadDocumentNode {
  const rows: NotepadDocumentNode[] = [];
  for (const rowElement of elementChildren(table).filter((child) => elementName(child) === "tr")) {
    const header = Boolean(firstElement(elementChildren(firstElement(elementChildren(rowElement), "trPr")), "tblHeader"));
    const cells: NotepadDocumentNode[] = [];
    for (const cellElement of elementChildren(rowElement).filter((child) => elementName(child) === "tc")) {
      const properties = firstElement(elementChildren(cellElement), "tcPr");
      const gridSpan = properties ? nestedAttribute(properties, "gridSpan", "val") : null;
      const verticalMerge = properties ? firstElement(elementChildren(properties), "vMerge") : null;
      if (verticalMerge) incrementDiagnostic(diagnostics, "unsupported-table-merge");
      const attrs: Record<string, unknown> = {
        colspan: finiteNumber(gridSpan) ? Number(gridSpan) : 1,
        rowspan: 1,
        colwidth: null
      };
      const shading = properties ? firstElement(elementChildren(properties), "shd") : null;
      if (shading && importedColor(elementAttributes(shading).fill)) attrs.backgroundColor = importedColor(elementAttributes(shading).fill);
      const paragraphs = elementChildren(cellElement)
        .filter((child) => elementName(child) === "p")
        .map((paragraph) => parseParagraph(paragraph, relationships, diagnostics).node);
      cells.push({ type: header ? "tableHeader" : "tableCell", attrs, content: paragraphs.length ? paragraphs : [{ type: "paragraph" }] });
    }
    rows.push({ type: "tableRow", content: cells });
  }
  return { type: "table", content: rows.length ? rows : [{ type: "tableRow", content: [{ type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph" }] }] }] };
}

function parsePageSetup(section: OrderedXmlNode): NotepadPageSetup | null {
  const size = firstElement(elementChildren(section), "pgSz");
  const margins = firstElement(elementChildren(section), "pgMar");
  if (!size || !margins) return null;
  const widthMm = twipsToMm(Number(elementAttributes(size).w));
  const heightMm = twipsToMm(Number(elementAttributes(size).h));
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm)) return null;
  const orientation = elementAttributes(size).orient === "landscape" ? "landscape" : "portrait";
  const portraitWidth = orientation === "landscape" ? heightMm : widthMm;
  const portraitHeight = orientation === "landscape" ? widthMm : heightMm;
  const page = standardPageSize(portraitWidth, portraitHeight);
  const columns = firstElement(elementChildren(section), "cols");
  const count = clamp(Number(elementAttributes(columns).num) || 1, 1, 3) as 1 | 2 | 3;
  return {
    pageSize: page.name,
    orientation,
    marginTopMm: roundHalf(twipsToMm(Number(elementAttributes(margins).top))),
    marginRightMm: roundHalf(twipsToMm(Number(elementAttributes(margins).right))),
    marginBottomMm: roundHalf(twipsToMm(Number(elementAttributes(margins).bottom))),
    marginLeftMm: roundHalf(twipsToMm(Number(elementAttributes(margins).left))),
    headerDistanceMm: clamp(roundTenth(twipsToMm(Number.isFinite(Number(elementAttributes(margins).header))
      ? Number(elementAttributes(margins).header) : 720)), 0, 50),
    footerDistanceMm: clamp(roundTenth(twipsToMm(Number.isFinite(Number(elementAttributes(margins).footer))
      ? Number(elementAttributes(margins).footer) : 720)), 0, 50),
    ...(page.name === "Custom" ? { customWidthMm: roundTenth(portraitWidth), customHeightMm: roundTenth(portraitHeight) } : {}),
    ...(count > 1 ? { columnLayout: { count, gapMm: clamp(roundHalf(twipsToMm(Number(elementAttributes(columns).space) || 567)), 5, 30), separator: elementAttributes(columns).sep === "1" } } : {}),
    ...(Number(elementAttributes(margins).gutter) > 0 ? { gutterMm: roundHalf(twipsToMm(Number(elementAttributes(margins).gutter))) } : {})
  };
}

function parseRelationships(xml: string | null, diagnostics: Map<NotepadDocxDiagnosticCode, number>): Map<string, DocxRelationship> {
  const result = new Map<string, DocxRelationship>();
  if (!xml) return result;
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", removeNSPrefix: true });
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const root = asRecord(parsed.Relationships);
  for (const value of arrayValue(root.Relationship)) {
    const relationship = asRecord(value);
    const id = stringValue(relationship.Id);
    const target = stringValue(relationship.Target);
    const type = stringValue(relationship.Type);
    const external = relationship.TargetMode === "External";
    if (!id || !target) continue;
    if (external && !type.endsWith("/hyperlink")) incrementDiagnostic(diagnostics, "external-relationship");
    result.set(id, { id, target, type, external });
  }
  return result;
}

function parseNumbering(xml: string | null): Map<number, { ordered: boolean; start: number }> {
  const result = new Map<number, { ordered: boolean; start: number }>();
  if (!xml) return result;
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", removeNSPrefix: true });
  const parsed = parser.parse(xml) as Record<string, unknown>;
  const numbering = asRecord(parsed.numbering);
  const abstracts = new Map<number, { ordered: boolean; start: number }>();
  for (const value of arrayValue(numbering.abstractNum)) {
    const abstract = asRecord(value);
    const id = Number(abstract.abstractNumId);
    const level = asRecord(arrayValue(abstract.lvl)[0]);
    const format = stringValue(asRecord(level.numFmt).val);
    const start = Number(asRecord(level.start).val) || 1;
    if (Number.isFinite(id)) abstracts.set(id, { ordered: format !== "bullet", start });
  }
  for (const value of arrayValue(numbering.num)) {
    const num = asRecord(value);
    const id = Number(num.numId);
    const abstractId = Number(asRecord(num.abstractNumId).val);
    const info = abstracts.get(abstractId);
    if (Number.isFinite(id) && info) result.set(id, info);
  }
  return result;
}

function paragraphListInfo(paragraph: OrderedXmlNode, numbering: ReadonlyMap<number, { ordered: boolean; start: number }>): { ordered: boolean; start: number } | null {
  const properties = firstElement(elementChildren(paragraph), "pPr");
  const numPr = properties ? firstElement(elementChildren(properties), "numPr") : null;
  const numId = numPr ? nestedAttribute(numPr, "numId", "val") : null;
  return finiteNumber(numId) ? numbering.get(Number(numId)) ?? { ordered: true, start: 1 } : null;
}

function applyImportedParagraphSpacing(properties: OrderedXmlNode | null, attrs: Record<string, unknown>): void {
  const spacing = properties ? firstElement(elementChildren(properties), "spacing") : null;
  if (!spacing) return;
  const values = elementAttributes(spacing);
  if (finiteNumber(values.before)) attrs.spaceBeforePt = Number(values.before) / 20;
  if (finiteNumber(values.after)) attrs.spaceAfterPt = Number(values.after) / 20;
  if (values.lineRule === "exact" && finiteNumber(values.line)) {
    attrs.lineSpacingMode = "exact";
    attrs.exactLineSpacingPt = Number(values.line) / 20;
  } else if (finiteNumber(values.line)) attrs.lineSpacing = Number(values.line) / 240;
}

function applyImportedParagraphIndent(properties: OrderedXmlNode | null, attrs: Record<string, unknown>): void {
  const indent = properties ? firstElement(elementChildren(properties), "ind") : null;
  if (!indent) return;
  const values = elementAttributes(indent);
  if (finiteNumber(values.left)) attrs.leftIndentMm = roundHalf(twipsToMm(Number(values.left)));
  if (finiteNumber(values.right)) attrs.rightIndentMm = roundHalf(twipsToMm(Number(values.right)));
  if (finiteNumber(values.firstLine)) attrs.firstLineIndentMm = roundHalf(twipsToMm(Number(values.firstLine)));
  if (finiteNumber(values.hanging)) attrs.firstLineIndentMm = -roundHalf(twipsToMm(Number(values.hanging)));
}


async function requiredXml(zip: JSZip, path: string, limit: number): Promise<string> {
  const value = await optionalXml(zip, path, limit);
  if (value === null) throw new Error(`DOCX package is missing ${path}`);
  return value;
}

async function optionalXml(zip: JSZip, path: string, limit: number): Promise<string | null> {
  const file = zip.file(path);
  if (!file) return null;
  const bytes = await file.async("uint8array");
  if (bytes.length > limit) throw new Error(`${path} exceeds the supported XML size`);
  return new TextDecoder().decode(bytes);
}

function parseCoreTitle(xml: string | null): string | null {
  if (!xml) return null;
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true });
  try {
    const parsed = parser.parse(xml) as Record<string, unknown>;
    const title = asRecord(parsed.coreProperties).title;
    return typeof title === "string" && title.trim() ? title.trim().slice(0, 300) : null;
  } catch {
    return null;
  }
}

function firstElement(children: readonly OrderedXmlNode[], name: string): OrderedXmlNode | null {
  return children.find((child) => elementName(child) === name) ?? null;
}

function elementName(node: OrderedXmlNode): string | null {
  return Object.keys(node).find((key) => key !== ":@" && key !== "#text") ?? null;
}

function elementChildren(node: OrderedXmlNode | null): OrderedXmlNode[] {
  if (!node) return [];
  const name = elementName(node);
  const value = name ? node[name] : null;
  return Array.isArray(value) ? value as OrderedXmlNode[] : [];
}

function elementAttributes(node: OrderedXmlNode | null): Record<string, unknown> {
  return node && typeof node[":@"] === "object" && node[":@"] !== null ? node[":@"] as Record<string, unknown> : {};
}

function nestedAttribute(node: OrderedXmlNode, childName: string, attribute: string): unknown {
  return elementAttributes(firstElement(elementChildren(node), childName))[attribute];
}

function elementText(node: OrderedXmlNode): string {
  return elementChildren(node).map((child) => {
    if (typeof child["#text"] === "string" || typeof child["#text"] === "number") return String(child["#text"]);
    return elementText(child);
  }).join("");
}

function nodeText(node: NotepadDocumentNode): string {
  return node.type === "text" ? node.text ?? "" : (node.content ?? []).map(nodeText).join("");
}

function importedFontFamily(value: unknown): string | null {
  const normalized = String(value ?? "").toLowerCase();
  if (normalized.includes("yahei")) return "microsoftYaHei";
  if (normalized.includes("simsun") || normalized.includes("宋体")) return "simsun";
  if (normalized.includes("plex")) return "ibmPlexSans";
  if (normalized.includes("times")) return "timesNewRoman";
  if (normalized.includes("arial")) return "arial";
  return null;
}

function notepadUnderlineStyle(value: unknown): string {
  if (value === "double") return "double";
  if (value === "dotted") return "dotted";
  if (value === "dash" || value === "dashed") return "dashed";
  if (value === "wave" || value === "wavy") return "wavy";
  return "single";
}

function importedColor(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{6}$/i.test(value) ? `#${value.toLowerCase()}` : null;
}

function importedHighlight(value: unknown): string {
  if (value === "cyan") return "#cce8ff";
  if (value === "green") return "#d7f2df";
  if (value === "magenta") return "#ffd9e2";
  if (value === "lightGray") return "#e5e7eb";
  return "#fff2a8";
}

function standardPageSize(widthMm: number, heightMm: number): { name: NotepadPageSetup["pageSize"] } {
  const standards: Array<{ name: NotepadPageSetup["pageSize"]; width: number; height: number }> = [
    { name: "A3", width: 297, height: 420 },
    { name: "A4", width: 210, height: 297 },
    { name: "A5", width: 148, height: 210 },
    { name: "B4Jis", width: 257, height: 364 },
    { name: "B5Jis", width: 182, height: 257 },
    { name: "Letter", width: 215.9, height: 279.4 },
    { name: "Legal", width: 215.9, height: 355.6 },
    { name: "Executive", width: 184.15, height: 266.7 }
  ];
  return standards.find((item) => Math.abs(item.width - widthMm) <= 1 && Math.abs(item.height - heightMm) <= 1) ?? { name: "Custom" };
}

function twipsToMm(twips: number): number {
  return twips * 25.4 / 1440;
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function finiteNumber(value: unknown): boolean {
  return value !== null && value !== "" && Number.isFinite(Number(value));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function incrementDiagnostic(diagnostics: Map<NotepadDocxDiagnosticCode, number>, code: NotepadDocxDiagnosticCode): void {
  diagnostics.set(code, (diagnostics.get(code) ?? 0) + 1);
}

function diagnosticsList(diagnostics: ReadonlyMap<NotepadDocxDiagnosticCode, number>): NotepadDocxDiagnostic[] {
  return [...diagnostics].map(([code, count]) => ({ code, count }));
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}
