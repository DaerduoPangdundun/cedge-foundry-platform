import {
  AlignmentType,
  ColumnBreak,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  LevelFormat,
  NumberFormat,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  VerticalAlignTable,
  WidthType,
  convertMillimetersToTwip,
  type FileChild,
  type IParagraphOptions,
  type IRunOptions,
  type ParagraphChild
} from "docx";
import {
  isNotepadDocumentContentEnvelope,
  isSafeNotepadLink,
  notepadPageDimensionsMm,
  resolveNotepadColumnLayout,
  type NotepadDocumentContentEnvelope,
  type NotepadDocumentMark,
  type NotepadDocumentNode
} from "#shared/notepad";
import type { NotepadDocxDiagnostic, NotepadDocxDiagnosticCode, NotepadDocxExportResult } from "./docx.js";

interface ExportContext {
  diagnostics: Map<NotepadDocxDiagnosticCode, number>;
}

export async function exportNotepadDocx(
  content: NotepadDocumentContentEnvelope,
  options: { title?: string; creator?: string } = {}
): Promise<NotepadDocxExportResult> {
  if (!isNotepadDocumentContentEnvelope(content)) {
    throw new Error("DOCX export requires the current Notepad document contract");
  }
  const context: ExportContext = { diagnostics: new Map() };
  const dimensions = notepadPageDimensionsMm(content.pageSetup);
  const columns = resolveNotepadColumnLayout(content.pageSetup);
  if (content.pageSetup.pageDecoration?.borderStyle) increment(context, "unsupported-page-decoration");
  if (content.pageSetup.watermark) increment(context, "unsupported-watermark");

  const document = new Document({
    creator: options.creator ?? "Foundry Platform",
    lastModifiedBy: options.creator ?? "Foundry Platform",
    title: options.title ?? "Notepad document",
    evenAndOddHeaderAndFooters: content.pageRegionOptions.differentOddEven,
    numbering: {
      config: [
        { reference: "notepad-bullets", levels: [numberingLevel(LevelFormat.BULLET, "•")] },
        { reference: "notepad-decimal", levels: [numberingLevel(LevelFormat.DECIMAL, "%1.")] }
      ]
    },
    sections: [{
      properties: {
        page: {
          size: {
            width: convertMillimetersToTwip(dimensions.widthMm),
            height: convertMillimetersToTwip(dimensions.heightMm),
            orientation: content.pageSetup.orientation === "landscape" ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT
          },
          margin: {
            top: mm(content.pageSetup.marginTopMm),
            right: mm(content.pageSetup.marginRightMm),
            bottom: mm(content.pageSetup.marginBottomMm),
            left: mm(content.pageSetup.marginLeftMm),
            header: mm(content.pageSetup.headerDistanceMm ?? 12.7),
            footer: mm(content.pageSetup.footerDistanceMm ?? 12.7),
            gutter: mm(content.pageSetup.gutterMm ?? 0)
          },
          ...(content.pageSetup.pageNumbering ? {
            pageNumbers: {
              start: content.pageSetup.pageNumbering.startAt,
              formatType: pageNumberFormat(content.pageSetup.pageNumbering.format)
            }
          } : {})
        },
        titlePage: content.pageRegionOptions.differentFirstPage,
        column: { count: columns.count, space: mm(columns.gapMm), separate: columns.separator }
      },
      headers: regionHeaders(content, context),
      footers: regionFooters(content, context),
      children: blocks(content.document.content ?? [], context)
    }]
  });
  const bytes = await Packer.pack(document, "uint8array");
  return { bytes, diagnostics: diagnostics(context.diagnostics) };
}

function blocks(nodes: readonly NotepadDocumentNode[], context: ExportContext): FileChild[] {
  return nodes.flatMap((node) => block(node, context));
}

function block(node: NotepadDocumentNode, context: ExportContext): FileChild[] {
  switch (node.type) {
    case "paragraph": return [paragraph(node, context)];
    case "heading": return [paragraph(node, context, { heading: heading(node.attrs?.level) })];
    case "blockquote": return (node.content ?? []).map((child) => paragraph(child, context, { style: "Quote" }));
    case "codeBlock": return [paragraph(node, context, { style: "Code" })];
    case "caption": return [paragraph(node, context, { style: "Caption" })];
    case "bulletList": return list(node, context, "notepad-bullets");
    case "orderedList": return list(node, context, "notepad-decimal");
    case "horizontalRule": return [new Paragraph({ thematicBreak: true })];
    case "pageBreak": return [new Paragraph({ children: [new PageBreak()] })];
    case "columnBreak": return [new Paragraph({ children: [new ColumnBreak()] })];
    case "sectionBreak":
      increment(context, "unsupported-section");
      return [new Paragraph({ children: [new PageBreak()] })];
    case "table": return [table(node, context)];
    default: {
      increment(context, "unsupported-node");
      const text = nodeText(node);
      return text ? [new Paragraph({ children: [new TextRun(text)] })] : [];
    }
  }
}

function paragraph(node: NotepadDocumentNode, context: ExportContext, base: IParagraphOptions = {}): Paragraph {
  const attrs = node.attrs ?? {};
  const firstLine = finite(attrs.firstLineIndentMm) ? Number(attrs.firstLineIndentMm) : undefined;
  return new Paragraph({
    ...base,
    children: inline(node.content ?? [], context),
    alignment: alignment(attrs.textAlign),
    keepLines: attrs.keepLinesTogether === true,
    keepNext: attrs.keepWithNext === true,
    widowControl: attrs.widowOrphanControl !== false,
    pageBreakBefore: attrs.pageBreakBefore === true,
    bidirectional: attrs.paragraphDirection === "rtl",
    spacing: {
      ...(finite(attrs.spaceBeforePt) ? { before: twipsFromPoints(Number(attrs.spaceBeforePt)) } : {}),
      ...(finite(attrs.spaceAfterPt) ? { after: twipsFromPoints(Number(attrs.spaceAfterPt)) } : {}),
      ...(attrs.lineSpacingMode === "exact" && finite(attrs.exactLineSpacingPt)
        ? { line: twipsFromPoints(Number(attrs.exactLineSpacingPt)), lineRule: "exact" as const }
        : finite(attrs.lineSpacing) ? { line: Math.round(Number(attrs.lineSpacing) * 240), lineRule: "auto" as const } : {})
    },
    indent: {
      ...(finite(attrs.leftIndentMm) ? { left: mm(Number(attrs.leftIndentMm)) } : {}),
      ...(finite(attrs.rightIndentMm) ? { right: mm(Number(attrs.rightIndentMm)) } : {}),
      ...(firstLine !== undefined ? firstLine < 0 ? { hanging: mm(Math.abs(firstLine)) } : { firstLine: mm(firstLine) } : {})
    }
  });
}

function list(node: NotepadDocumentNode, context: ExportContext, reference: string): Paragraph[] {
  return (node.content ?? []).flatMap((item) => (item.content ?? []).map((child, index) => {
    if (index > 0) increment(context, "unsupported-node");
    return paragraph(child, context, { numbering: { reference, level: 0 } });
  }));
}

function inline(nodes: readonly NotepadDocumentNode[], context: ExportContext): ParagraphChild[] {
  return nodes.flatMap((node): ParagraphChild[] => {
    if (node.type === "hardBreak") return [new TextRun({ break: 1 })];
    if (node.type === "pageField") {
      return [new TextRun({ children: [node.attrs?.fieldKind === "pageCount" ? PageNumber.TOTAL_PAGES : PageNumber.CURRENT] })];
    }
    if (node.type !== "text") increment(context, "unsupported-node");
    const marks = node.marks ?? [];
    if (marks.some((mark) => mark.type === "trackedDeletion")) return [];
    const link = marks.find((mark) => mark.type === "link");
    const run = new TextRun(runOptions(nodeText(node), marks.filter((mark) => mark !== link), context));
    if (!link) return [run];
    const href = typeof link.attrs?.href === "string" ? link.attrs.href : "";
    if (!isSafeNotepadLink(href)) {
      increment(context, "unsafe-link");
      return [run];
    }
    return [new ExternalHyperlink({ children: [run], link: href })];
  });
}

function runOptions(text: string, marks: readonly NotepadDocumentMark[], context: ExportContext): IRunOptions {
  const result: Record<string, unknown> = { text };
  for (const mark of marks) {
    const attrs = mark.attrs ?? {};
    if (mark.type === "bold") result.bold = true;
    else if (mark.type === "italic") result.italics = true;
    else if (mark.type === "underline") result.underline = { type: underline(attrs.underlineStyle), ...(typeof attrs.underlineColor === "string" ? { color: color(attrs.underlineColor) } : {}) };
    else if (mark.type === "strike") attrs.strikeStyle === "double" ? result.doubleStrike = true : result.strike = true;
    else if (mark.type === "code") result.style = "CodeChar";
    else if (mark.type === "highlight") result.highlight = highlight(attrs.color);
    else if (mark.type === "textStyle") applyTextStyle(result, attrs);
    else if (mark.type !== "trackedInsertion" && mark.type !== "link") increment(context, "unsupported-mark");
  }
  return result as IRunOptions;
}

function table(node: NotepadDocumentNode, context: ExportContext): Table {
  const rows = (node.content ?? []).map((row) => new TableRow({
    tableHeader: (row.content ?? []).some((cell) => cell.type === "tableHeader"),
    children: (row.content ?? []).map((cell) => {
      const attrs = cell.attrs ?? {};
      const rowSpan = Number(attrs.rowspan ?? 1);
      if (rowSpan > 1) increment(context, "unsupported-table-merge");
      const children = blocks(cell.content ?? [], context).filter((child): child is Paragraph | Table => child instanceof Paragraph || child instanceof Table);
      return new TableCell({
        children: children.length ? children : [new Paragraph("")],
        columnSpan: Math.max(1, Number(attrs.colspan ?? 1)),
        rowSpan: rowSpan > 1 ? rowSpan : undefined,
        shading: typeof attrs.backgroundColor === "string" ? { fill: color(attrs.backgroundColor) } : undefined,
        verticalAlign: attrs.verticalAlign === "middle" ? VerticalAlignTable.CENTER
          : attrs.verticalAlign === "bottom" ? VerticalAlignTable.BOTTOM : VerticalAlignTable.TOP
      });
    })
  }));
  return new Table({ rows, style: "TableGrid", width: { size: 100, type: WidthType.PERCENTAGE } });
}

function regionHeaders(content: NotepadDocumentContentEnvelope, context: ExportContext) {
  return {
    default: new Header({ children: region(content.header, context) }),
    ...(content.pageRegionOptions.differentFirstPage ? { first: new Header({ children: region(content.firstPageHeader, context) }) } : {}),
    ...(content.pageRegionOptions.differentOddEven ? { even: new Header({ children: region(content.evenPageHeader, context) }) } : {})
  };
}

function regionFooters(content: NotepadDocumentContentEnvelope, context: ExportContext) {
  return {
    default: new Footer({ children: region(content.footer, context) }),
    ...(content.pageRegionOptions.differentFirstPage ? { first: new Footer({ children: region(content.firstPageFooter, context) }) } : {}),
    ...(content.pageRegionOptions.differentOddEven ? { even: new Footer({ children: region(content.evenPageFooter, context) }) } : {})
  };
}

function region(document: NotepadDocumentNode, context: ExportContext): (Paragraph | Table)[] {
  const children = blocks(document.content ?? [], context).filter((child): child is Paragraph | Table => child instanceof Paragraph || child instanceof Table);
  return children.length ? children : [new Paragraph("")];
}

function applyTextStyle(result: Record<string, unknown>, attrs: Record<string, unknown>): void {
  const family = font(attrs.fontFamily);
  if (family) result.font = family;
  if (finite(attrs.fontSizePt)) result.size = halfPoints(Number(attrs.fontSizePt));
  if (typeof attrs.color === "string") result.color = color(attrs.color);
  if (finite(attrs.letterSpacingPt)) result.characterSpacing = twipsFromPoints(Number(attrs.letterSpacingPt));
  if (attrs.baselinePosition === "superscript") result.superScript = true;
  if (attrs.baselinePosition === "subscript") result.subScript = true;
  if (attrs.characterCase === "smallCaps") result.smallCaps = true;
  if (typeof attrs.language === "string") result.language = { value: attrs.language, eastAsia: attrs.language };
}

function numberingLevel(format: typeof LevelFormat.BULLET | typeof LevelFormat.DECIMAL, text: string) {
  return { level: 0, format, text, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } };
}

function alignment(value: unknown) {
  if (value === "center") return AlignmentType.CENTER;
  if (value === "right") return AlignmentType.RIGHT;
  if (value === "justify") return AlignmentType.JUSTIFIED;
  return value === "left" ? AlignmentType.LEFT : undefined;
}

function heading(value: unknown) {
  if (Number(value) === 2) return HeadingLevel.HEADING_2;
  if (Number(value) >= 3) return HeadingLevel.HEADING_3;
  return HeadingLevel.HEADING_1;
}

function underline(value: unknown) {
  if (value === "double") return UnderlineType.DOUBLE;
  if (value === "dotted") return UnderlineType.DOTTED;
  if (value === "dashed") return UnderlineType.DASH;
  if (value === "wavy") return UnderlineType.WAVE;
  return UnderlineType.SINGLE;
}

function highlight(value: unknown): "cyan" | "green" | "magenta" | "lightGray" | "yellow" {
  const normalized = String(value ?? "").toLowerCase();
  if (normalized.includes("cce8ff")) return "cyan";
  if (normalized.includes("d7f2df")) return "green";
  if (normalized.includes("ffd9e2")) return "magenta";
  if (normalized.includes("e5e7eb")) return "lightGray";
  return "yellow";
}

function pageNumberFormat(value: string) {
  if (value === "lowerRoman") return NumberFormat.LOWER_ROMAN;
  if (value === "upperRoman") return NumberFormat.UPPER_ROMAN;
  if (value === "cjk") return NumberFormat.CHINESE_COUNTING;
  return NumberFormat.DECIMAL;
}

function font(value: unknown): string | undefined {
  if (value === "microsoftYaHei") return "Microsoft YaHei";
  if (value === "simsun") return "SimSun";
  if (value === "ibmPlexSans") return "IBM Plex Sans";
  if (value === "arial") return "Arial";
  if (value === "timesNewRoman") return "Times New Roman";
  return undefined;
}

function nodeText(node: NotepadDocumentNode): string {
  return node.type === "text" ? node.text ?? "" : (node.content ?? []).map(nodeText).join("");
}

function color(value: string): string {
  return value.replace(/^#/, "").toUpperCase();
}

function halfPoints(value: number): number {
  return Math.round(value * 2);
}

function twipsFromPoints(value: number): number {
  return Math.round(value * 20);
}

function mm(value: number): number {
  return convertMillimetersToTwip(value);
}

function finite(value: unknown): boolean {
  return value !== null && value !== "" && Number.isFinite(Number(value));
}

function increment(context: ExportContext, code: NotepadDocxDiagnosticCode): void {
  context.diagnostics.set(code, (context.diagnostics.get(code) ?? 0) + 1);
}

function diagnostics(values: ReadonlyMap<NotepadDocxDiagnosticCode, number>): NotepadDocxDiagnostic[] {
  return [...values].map(([code, count]) => ({ code, count }));
}
