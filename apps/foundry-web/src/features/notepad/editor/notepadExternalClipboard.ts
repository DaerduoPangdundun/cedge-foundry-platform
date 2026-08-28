import { isSafeNotepadLink } from "#shared/notepad";
import {
  captureNotepadExternalClipboardSnapshot,
  ProseMirrorDOMParser,
  type EditorState,
  type NotepadClipboardSnapshot
} from "#notepad-runtime/editor";

const discardedExternalClipboardTags = new Set([
  "SCRIPT", "STYLE", "META", "LINK", "BASE", "IFRAME", "FRAME", "OBJECT", "EMBED",
  "SVG", "MATH", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "OPTION",
  "IMG", "PICTURE", "VIDEO", "AUDIO", "SOURCE", "CANVAS", "NOSCRIPT"
]);

const externalClipboardBlockTags = new Set([
  "P", "DIV", "H1", "H2", "H3", "BLOCKQUOTE", "PRE", "UL", "OL", "LI",
  "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD"
]);

const unwrappedExternalClipboardTags = new Set([
  "HTML", "BODY", "MAIN", "ARTICLE", "SECTION", "HEADER", "FOOTER", "ASIDE", "NAV",
  "FIGURE", "FIGCAPTION", "ADDRESS", "CENTER"
]);

const safeExternalClipboardTags: Readonly<Record<string, string>> = {
  P: "p",
  DIV: "p",
  H1: "h1",
  H2: "h2",
  H3: "h3",
  BLOCKQUOTE: "blockquote",
  PRE: "pre",
  UL: "ul",
  OL: "ol",
  LI: "li",
  TABLE: "table",
  THEAD: "thead",
  TBODY: "tbody",
  TFOOT: "tfoot",
  TR: "tr",
  TH: "th",
  TD: "td",
  BR: "br",
  STRONG: "strong",
  B: "strong",
  EM: "em",
  I: "em",
  U: "u",
  S: "s",
  STRIKE: "s",
  DEL: "s",
  MARK: "mark",
  CODE: "code",
  A: "a",
  SPAN: "span",
  FONT: "span",
  SUB: "span",
  SUP: "span"
};

const safeCssColorPattern = /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d\s.,%+-]+\)|[a-z]+)$/iu;

export function captureNotepadExternalHtmlClipboardSnapshot(
  state: EditorState,
  html: string,
  plainText: string
): NotepadClipboardSnapshot | null {
  const container = sanitizeNotepadExternalClipboardHtml(html);
  if (!container || !container.textContent?.trim()) return null;
  try {
    const slice = ProseMirrorDOMParser.fromSchema(state.schema).parseSlice(container, {
      preserveWhitespace: true
    });
    return captureNotepadExternalClipboardSnapshot(state, slice, plainText);
  } catch {
    return null;
  }
}

export function sanitizeNotepadExternalClipboardHtml(html: string): HTMLDivElement | null {
  if (!html.trim() || typeof document === "undefined") return null;
  const template = document.createElement("template");
  template.innerHTML = html;
  const container = document.createElement("div");
  for (const child of Array.from(template.content.childNodes)) {
    const sanitized = sanitizeExternalClipboardNode(child, document);
    if (sanitized) container.appendChild(sanitized);
  }
  return container;
}

function sanitizeExternalClipboardNode(node: Node, owner: Document): Node | null {
  if (node.nodeType === 3) return owner.createTextNode(node.textContent ?? "");
  if (node.nodeType !== 1) return null;
  const source = node as HTMLElement;
  const tag = source.tagName.toUpperCase();
  if (discardedExternalClipboardTags.has(tag)) return null;

  const children = owner.createDocumentFragment();
  for (const child of Array.from(source.childNodes)) {
    const sanitized = sanitizeExternalClipboardNode(child, owner);
    if (sanitized) children.appendChild(sanitized);
  }
  if (unwrappedExternalClipboardTags.has(tag) || !safeExternalClipboardTags[tag]) return children;
  if (tag === "DIV" && Array.from(source.children).some((child) => (
    externalClipboardBlockTags.has(child.tagName.toUpperCase())
  ))) return children;

  const safeTag = tag === "DIV" ? "p" : safeExternalClipboardTags[tag]!;
  const element = owner.createElement(safeTag);
  if (tag === "A") {
    const href = source.getAttribute("href")?.trim() ?? "";
    if (!href || !isSafeNotepadLink(href)) return children;
    element.setAttribute("href", href);
    element.setAttribute("rel", "noopener noreferrer");
    if (source.getAttribute("target") === "_blank") element.setAttribute("target", "_blank");
  } else if (tag === "OL") {
    const start = Number(source.getAttribute("start"));
    if (Number.isInteger(start) && start >= 1 && start <= 9999) element.setAttribute("start", String(start));
  } else if (tag === "TD" || tag === "TH") {
    copyBoundedTableSpan(source, element, "colspan");
    copyBoundedTableSpan(source, element, "rowspan");
  }

  const isBlock = externalClipboardBlockTags.has(tag);
  if (isBlock) {
    const align = source.style.textAlign;
    if (align === "left" || align === "center" || align === "right" || align === "justify") {
      element.style.textAlign = align;
    }
    const direction = source.getAttribute("dir")?.toLowerCase();
    if ((tag === "P" || tag === "DIV" || tag === "H1" || tag === "H2" || tag === "H3")
      && (direction === "ltr" || direction === "rtl")) element.setAttribute("dir", direction);
    element.appendChild(applyExternalInlinePresentation(source, children, owner, tag));
    return element;
  }
  element.appendChild(children);
  return applyExternalInlinePresentation(source, element, owner, tag);
}

function applyExternalInlinePresentation(
  source: HTMLElement,
  content: Node,
  owner: Document,
  sourceTag: string
): Node {
  let result = content;
  const style = source.style;
  const weight = style.fontWeight.trim().toLowerCase();
  if (sourceTag !== "B" && sourceTag !== "STRONG"
    && (weight === "bold" || (Number.isFinite(Number(weight)) && Number(weight) >= 600))) {
    result = wrapExternalClipboardNode(owner, "strong", result);
  }
  if (sourceTag !== "I" && sourceTag !== "EM" && style.fontStyle.trim().toLowerCase() === "italic") {
    result = wrapExternalClipboardNode(owner, "em", result);
  }
  const decoration = `${style.textDecorationLine} ${style.textDecoration}`.toLowerCase();
  if (sourceTag !== "U" && decoration.includes("underline")) {
    const underline = owner.createElement("u");
    underline.setAttribute("data-notepad-underline-style", "single");
    underline.appendChild(result);
    result = underline;
  }
  if (sourceTag !== "S" && sourceTag !== "STRIKE" && sourceTag !== "DEL"
    && decoration.includes("line-through")) result = wrapExternalClipboardNode(owner, "s", result);

  const background = safeExternalClipboardColor(style.backgroundColor);
  if (sourceTag !== "MARK" && background && background !== "transparent") {
    const mark = owner.createElement("mark");
    mark.style.backgroundColor = background;
    mark.appendChild(result);
    result = mark;
  }

  const textStyle = externalClipboardTextStyle(source, sourceTag);
  if (Object.keys(textStyle).length) {
    const span = owner.createElement("span");
    span.setAttribute("data-notepad-text-style", "true");
    for (const [attribute, value] of Object.entries(textStyle)) span.setAttribute(attribute, value);
    span.appendChild(result);
    result = span;
  }
  return result;
}

function externalClipboardTextStyle(source: HTMLElement, sourceTag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const style = source.style;
  const family = externalClipboardFontFamily(style.fontFamily || source.getAttribute("face") || "");
  if (family) attributes["data-notepad-font-family"] = family;
  const fontSize = externalClipboardFontSize(style.fontSize, sourceTag === "FONT" ? source.getAttribute("size") : null);
  if (fontSize !== null) attributes["data-notepad-font-size-pt"] = String(fontSize);
  const color = safeExternalClipboardColor(style.color || source.getAttribute("color") || "");
  if (color) attributes["data-notepad-text-color"] = color;
  const verticalAlign = style.verticalAlign.trim().toLowerCase();
  if (sourceTag === "SUP" || verticalAlign === "super") {
    attributes["data-notepad-baseline-position"] = "superscript";
  } else if (sourceTag === "SUB" || verticalAlign === "sub") {
    attributes["data-notepad-baseline-position"] = "subscript";
  }
  const language = externalClipboardLanguage(source.getAttribute("lang") ?? "");
  if (language) attributes["data-notepad-language"] = language;
  return attributes;
}

function wrapExternalClipboardNode(owner: Document, tag: string, content: Node): HTMLElement {
  const wrapper = owner.createElement(tag);
  wrapper.appendChild(content);
  return wrapper;
}

function copyBoundedTableSpan(source: HTMLElement, target: HTMLElement, attribute: "colspan" | "rowspan"): void {
  const value = Number(source.getAttribute(attribute));
  if (Number.isInteger(value) && value >= 1 && value <= 20) target.setAttribute(attribute, String(value));
}

function safeExternalClipboardColor(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && normalized.length <= 64 && safeCssColorPattern.test(normalized)
    ? normalized
    : null;
}

function externalClipboardFontFamily(value: string): string | null {
  const first = value.split(",")[0]?.trim().replace(/^['"]|['"]$/gu, "").toLowerCase() ?? "";
  if (["microsoft yahei", "微软雅黑", "pingfang sc"].includes(first)) return "microsoftYaHei";
  if (["simsun", "宋体", "songti sc"].includes(first)) return "simsun";
  if (["ibm plex sans sc", "ibm plex sans"].includes(first)) return "ibmPlexSans";
  if (first === "arial") return "arial";
  if (first === "times new roman") return "timesNewRoman";
  return null;
}

function externalClipboardFontSize(cssValue: string, legacyValue: string | null): number | null {
  const normalized = cssValue.trim().toLowerCase();
  let value: number | null = null;
  if (/^\d+(?:\.\d+)?pt$/u.test(normalized)) value = Number.parseFloat(normalized);
  else if (/^\d+(?:\.\d+)?px$/u.test(normalized)) value = Number.parseFloat(normalized) * 0.75;
  else if (legacyValue && /^[1-7]$/u.test(legacyValue)) {
    value = [8, 10, 12, 14, 18, 24, 36][Number(legacyValue) - 1] ?? null;
  }
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 2) / 2;
  return rounded >= 6 && rounded <= 96 ? rounded : null;
}

function externalClipboardLanguage(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  if (normalized.startsWith("zh")) return "zh-CN";
  if (normalized.startsWith("en")) return "en-US";
  if (normalized.startsWith("ja")) return "ja-JP";
  if (normalized.startsWith("de")) return "de-DE";
  return null;
}
