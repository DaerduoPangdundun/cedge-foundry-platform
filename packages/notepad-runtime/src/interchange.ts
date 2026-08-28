import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { isSafeNotepadLink } from "#shared/notepad";

export type NotepadInterchangeFormat = "markdown" | "plainText";

export interface NotepadInterchangeDiagnostic {
  code:
    | "unsupported-block"
    | "unsupported-formatting"
    | "unsafe-link"
    | "malformed-fence";
  count: number;
}

export interface NotepadInterchangeDocument {
  document: JSONContent;
  diagnostics: NotepadInterchangeDiagnostic[];
}

export interface NotepadInterchangeText {
  content: string;
  diagnostics: NotepadInterchangeDiagnostic[];
}

type DiagnosticCode = NotepadInterchangeDiagnostic["code"];
type DiagnosticCounter = Map<DiagnosticCode, number>;

const PAGE_BREAK_MARKER = "<!-- notepad:page-break -->";

/**
 * Platform-owned text interchange boundary.
 *
 * This deliberately supports a governed Markdown subset instead of delegating
 * the persisted Notepad contract to a third-party parser. Imported JSON still
 * enters the editor through one ProseMirror transaction; stable node ids are
 * assigned by the runtime's stable-id plugin.
 */
export function parseNotepadInterchange(
  source: string,
  format: NotepadInterchangeFormat
): NotepadInterchangeDocument {
  const diagnostics: DiagnosticCounter = new Map();
  const normalized = normalizeText(source);
  const content = format === "plainText"
    ? parsePlainTextBlocks(normalized)
    : parseMarkdownBlocks(normalized, diagnostics);
  return {
    document: { type: "doc", content: content.length ? content : [{ type: "paragraph" }] },
    diagnostics: diagnosticList(diagnostics)
  };
}

export function serializeNotepadInterchange(
  document: ProseMirrorNode,
  format: NotepadInterchangeFormat
): NotepadInterchangeText {
  const diagnostics: DiagnosticCounter = new Map();
  const blocks: string[] = [];
  document.forEach((node) => {
    blocks.push(format === "plainText"
      ? serializePlainTextBlock(node, diagnostics)
      : serializeMarkdownBlock(node, diagnostics));
  });
  return {
    content: blocks.filter((value) => value !== "").join("\n\n").replace(/\n{3,}/g, "\n\n").trimEnd(),
    diagnostics: diagnosticList(diagnostics)
  };
}

function parsePlainTextBlocks(source: string): JSONContent[] {
  if (!source) return [];
  return source.split(/\n{2,}/).map((block) => ({
    type: "paragraph",
    content: inlinePlainText(block)
  }));
}

function parseMarkdownBlocks(source: string, diagnostics: DiagnosticCounter): JSONContent[] {
  if (!source) return [];
  const lines = source.split("\n");
  const blocks: JSONContent[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (/^```/.test(line)) {
      const language = line.slice(3).trim() || null;
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index] ?? "")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      if (index >= lines.length) incrementDiagnostic(diagnostics, "malformed-fence");
      else index += 1;
      blocks.push({
        type: "codeBlock",
        attrs: { language },
        content: code.length ? [{ type: "text", text: code.join("\n") }] : undefined
      });
      continue;
    }
    if (line.trim() === PAGE_BREAK_MARKER) {
      blocks.push({ type: "pageBreak" });
      index += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({
        type: "heading",
        attrs: { level: heading[1].length },
        content: parseMarkdownInline(heading[2], diagnostics)
      });
      index += 1;
      continue;
    }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      blocks.push({ type: "horizontalRule" });
      index += 1;
      continue;
    }
    const bullet = /^\s*[-+*]\s+(.+)$/.exec(line);
    const ordered = /^\s*(\d+)[.)]\s+(.+)$/.exec(line);
    if (bullet || ordered) {
      const orderedList = Boolean(ordered);
      const items: JSONContent[] = [];
      const start = ordered ? Number(ordered[1]) : undefined;
      while (index < lines.length) {
        const match = orderedList
          ? /^\s*(\d+)[.)]\s+(.+)$/.exec(lines[index] ?? "")
          : /^\s*[-+*]\s+(.+)$/.exec(lines[index] ?? "");
        if (!match) break;
        const body = orderedList ? match[2] : match[1];
        items.push({
          type: "listItem",
          content: [{ type: "paragraph", content: parseMarkdownInline(body, diagnostics) }]
        });
        index += 1;
      }
      blocks.push({
        type: orderedList ? "orderedList" : "bulletList",
        ...(orderedList ? { attrs: { start } } : {}),
        content: items
      });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index] ?? "")) {
        quoted.push((lines[index] ?? "").replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({
        type: "blockquote",
        content: [{ type: "paragraph", content: parseMarkdownLines(quoted, diagnostics) }]
      });
      continue;
    }
    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length && lines[index]?.trim() && !startsMarkdownBlock(lines[index] ?? "")) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push({ type: "paragraph", content: parseMarkdownLines(paragraph, diagnostics) });
  }
  return blocks;
}

function parseMarkdownLines(lines: readonly string[], diagnostics: DiagnosticCounter): JSONContent[] {
  const content: JSONContent[] = [];
  lines.forEach((line, index) => {
    content.push(...parseMarkdownInline(line.replace(/\s{2}$/, ""), diagnostics));
    if (index < lines.length - 1) content.push({ type: "hardBreak" });
  });
  return content;
}

function parseMarkdownInline(source: string, diagnostics: DiagnosticCounter): JSONContent[] {
  const content: JSONContent[] = [];
  const token = /(\[([^\]]+)\]\((\S+?)(?:\s+"([^"]*)")?\)|\*\*([^*]+)\*\*|~~([^~]+)~~|`([^`]+)`|_([^_]+)_)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(source))) {
    appendText(content, unescapeMarkdown(source.slice(cursor, match.index)));
    if (match[2] !== undefined) {
      const href = unescapeMarkdown(match[3] ?? "");
      if (isSafeNotepadLink(href)) {
        appendText(content, unescapeMarkdown(match[2]), [{
          type: "link",
          attrs: {
            href,
            target: null,
            rel: null,
            class: null,
            title: match[4] || null
          }
        }]);
      } else {
        incrementDiagnostic(diagnostics, "unsafe-link");
        appendText(content, unescapeMarkdown(match[2]));
      }
    } else if (match[5] !== undefined) appendText(content, match[5], [{ type: "bold" }]);
    else if (match[6] !== undefined) appendText(content, match[6], [{ type: "strike" }]);
    else if (match[7] !== undefined) appendText(content, match[7], [{ type: "code" }]);
    else if (match[8] !== undefined) appendText(content, match[8], [{ type: "italic" }]);
    cursor = match.index + match[0].length;
  }
  appendText(content, unescapeMarkdown(source.slice(cursor)));
  return content;
}

function serializeMarkdownBlock(node: ProseMirrorNode, diagnostics: DiagnosticCounter): string {
  switch (node.type.name) {
    case "paragraph": return serializeInline(node, "markdown", diagnostics);
    case "heading": return `${"#".repeat(Math.min(3, Number(node.attrs.level) || 1))} ${serializeInline(node, "markdown", diagnostics)}`;
    case "blockquote": return serializeNestedBlocks(node, "markdown", diagnostics).split("\n").map((line) => `> ${line}`).join("\n");
    case "codeBlock": return `\`\`\`${typeof node.attrs.language === "string" ? node.attrs.language : ""}\n${node.textContent}\n\`\`\``;
    case "bulletList": return serializeList(node, false, diagnostics);
    case "orderedList": return serializeList(node, true, diagnostics);
    case "horizontalRule": return "---";
    case "pageBreak": return PAGE_BREAK_MARKER;
    default:
      incrementDiagnostic(diagnostics, "unsupported-block");
      return node.textContent;
  }
}

function serializePlainTextBlock(node: ProseMirrorNode, diagnostics: DiagnosticCounter): string {
  switch (node.type.name) {
    case "paragraph":
    case "heading":
    case "codeBlock": return serializeInline(node, "plainText", diagnostics);
    case "blockquote": return serializeNestedBlocks(node, "plainText", diagnostics);
    case "bulletList": return serializePlainList(node, "• ", diagnostics);
    case "orderedList": return serializePlainList(node, "", diagnostics, Number(node.attrs.start) || 1);
    case "horizontalRule": return "────────";
    case "pageBreak": return "\f";
    default:
      incrementDiagnostic(diagnostics, "unsupported-block");
      return node.textContent;
  }
}

function serializeInline(node: ProseMirrorNode, format: NotepadInterchangeFormat, diagnostics: DiagnosticCounter): string {
  let result = "";
  node.descendants((child) => {
    if (child.type.name === "hardBreak") {
      result += format === "markdown" ? "  \n" : "\n";
      return false;
    }
    if (!child.isText) return true;
    if (child.marks.some((mark) => mark.type.name === "trackedDeletion")) return false;
    let value = child.text ?? "";
    if (format === "markdown") {
      value = escapeMarkdown(value);
      for (const mark of child.marks) {
        switch (mark.type.name) {
          case "bold": value = `**${value}**`; break;
          case "italic": value = `_${value}_`; break;
          case "strike": value = `~~${value}~~`; break;
          case "code": value = `\`${(child.text ?? "").replace(/`/g, "\\`")}\``; break;
          case "link": {
            const href = typeof mark.attrs.href === "string" ? mark.attrs.href : "";
            if (isSafeNotepadLink(href)) {
              const title = typeof mark.attrs.title === "string" && mark.attrs.title
                ? ` "${mark.attrs.title.replace(/"/g, "\\\"")}"`
                : "";
              value = `[${value}](${href}${title})`;
            } else incrementDiagnostic(diagnostics, "unsafe-link");
            break;
          }
          case "trackedInsertion": break;
          default: incrementDiagnostic(diagnostics, "unsupported-formatting"); break;
        }
      }
    }
    result += value;
    return false;
  });
  return result;
}

function serializeNestedBlocks(node: ProseMirrorNode, format: NotepadInterchangeFormat, diagnostics: DiagnosticCounter): string {
  const blocks: string[] = [];
  node.forEach((child) => blocks.push(format === "markdown"
    ? serializeMarkdownBlock(child, diagnostics)
    : serializePlainTextBlock(child, diagnostics)));
  return blocks.join("\n");
}

function serializeList(node: ProseMirrorNode, ordered: boolean, diagnostics: DiagnosticCounter): string {
  const rows: string[] = [];
  let number = Number(node.attrs.start) || 1;
  node.forEach((item) => {
    const body = serializeNestedBlocks(item, "markdown", diagnostics).replace(/\n/g, "\n  ");
    rows.push(`${ordered ? `${number}.` : "-"} ${body}`);
    number += 1;
  });
  return rows.join("\n");
}

function serializePlainList(node: ProseMirrorNode, prefix: string, diagnostics: DiagnosticCounter, start?: number): string {
  const rows: string[] = [];
  let number = start ?? 1;
  node.forEach((item) => {
    rows.push(`${start === undefined ? prefix : `${number}. `}${serializeNestedBlocks(item, "plainText", diagnostics)}`);
    number += 1;
  });
  return rows.join("\n");
}

function inlinePlainText(value: string): JSONContent[] {
  const content: JSONContent[] = [];
  value.split("\n").forEach((line, index, lines) => {
    appendText(content, line);
    if (index < lines.length - 1) content.push({ type: "hardBreak" });
  });
  return content;
}

function appendText(content: JSONContent[], text: string, marks?: JSONContent["marks"]): void {
  if (!text) return;
  content.push({ type: "text", text, ...(marks?.length ? { marks } : {}) });
}

function startsMarkdownBlock(line: string): boolean {
  return /^```|^#{1,3}\s|^>\s?|^\s*[-+*]\s+|^\s*\d+[.)]\s+|^\s*(?:[-*_]\s*){3,}$/.test(line)
    || line.trim() === PAGE_BREAK_MARKER;
}

function normalizeText(source: string): string {
  return source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u0000/g, "");
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_{}\[\]()<>#+\-.!|])/g, "\\$1");
}

function unescapeMarkdown(value: string): string {
  return value.replace(/\\([\\`*_{}\[\]()<>#+\-.!|])/g, "$1");
}

function incrementDiagnostic(diagnostics: DiagnosticCounter, code: DiagnosticCode): void {
  diagnostics.set(code, (diagnostics.get(code) ?? 0) + 1);
}

function diagnosticList(diagnostics: DiagnosticCounter): NotepadInterchangeDiagnostic[] {
  return [...diagnostics].map(([code, count]) => ({ code, count }));
}
