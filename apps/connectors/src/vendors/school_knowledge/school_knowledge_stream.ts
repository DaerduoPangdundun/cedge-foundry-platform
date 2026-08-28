const HTML_TOKEN_MAX_CHARS = 64 * 1024;
const ENTITY_CARRY_CHARS = 32;
const HTML_VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const HTML_IGNORED_TAGS = new Set(["script", "style", "noscript", "svg", "template", "nav", "header", "footer", "aside"]);
const HTML_BLOCK_TAGS = new Set(["address", "article", "blockquote", "div", "dl", "fieldset", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "main", "ol", "p", "pre", "section", "table", "tr", "ul"]);

export interface SchoolKnowledgeTextChunk {
  heading: string;
  content: string;
}

export interface SchoolKnowledgeTextStreamOptions {
  extractionKind: "html" | "text";
  contentPath?: string;
  chunkChars: number;
}

export async function* streamSchoolKnowledgeTextChunks(
  bytes: AsyncIterable<Uint8Array>,
  options: SchoolKnowledgeTextStreamOptions
): AsyncGenerator<SchoolKnowledgeTextChunk> {
  const assembler = new BoundedKnowledgeChunkAssembler(options.chunkChars);
  if (options.extractionKind === "html") {
    const parser = new StreamingHtmlTextParser(assembler, htmlSelector(options.contentPath));
    for await (const value of decodedUtf8Chunks(bytes)) {
      parser.write(value);
      yield* assembler.drain();
    }
    parser.end();
  } else {
    const parser = new StreamingPlainTextParser(assembler);
    for await (const value of decodedUtf8Chunks(bytes)) {
      parser.write(value);
      yield* assembler.drain();
    }
    parser.end();
  }
  assembler.end();
  yield* assembler.drain();
}

async function* decodedUtf8Chunks(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const chunk of bytes) {
    for (let offset = 0; offset < chunk.byteLength; offset += 64 * 1024) {
      const decoded = decoder.decode(chunk.subarray(offset, offset + 64 * 1024), { stream: true });
      if (decoded) yield decoded;
    }
  }
  const trailing = decoder.decode();
  if (trailing) yield trailing;
}

class BoundedKnowledgeChunkAssembler {
  private paragraph = "";
  private output = "";
  private heading = "";
  private readonly ready: SchoolKnowledgeTextChunk[] = [];

  constructor(private readonly maxChars: number) {
    if (!Number.isSafeInteger(maxChars) || maxChars < 1) throw new Error("School knowledge chunk size must be a positive integer.");
  }

  appendInline(value: string): void {
    const normalized = value.replace(/\s+/gu, " ");
    if (!normalized) return;
    const needsSpace = this.paragraph.length > 0 && !this.paragraph.endsWith(" ") && !normalized.startsWith(" ");
    let remaining = `${needsSpace ? " " : ""}${normalized}`;
    while (remaining.length) {
      const capacity = this.maxChars - this.paragraph.length;
      if (capacity === 0) this.flushParagraph(false);
      const take = Math.min(this.maxChars - this.paragraph.length, remaining.length);
      this.paragraph += remaining.slice(0, take);
      remaining = remaining.slice(take);
      if (this.paragraph.length === this.maxChars && remaining.length) this.flushParagraph(false);
    }
  }

  paragraphBoundary(): void {
    this.flushParagraph(true);
  }

  end(): void {
    this.flushParagraph(true);
    this.flushOutput();
  }

  *drain(): Generator<SchoolKnowledgeTextChunk> {
    while (this.ready.length) yield this.ready.shift()!;
  }

  private flushParagraph(completeParagraph: boolean): void {
    const piece = this.paragraph.trim();
    this.paragraph = "";
    if (!piece) return;
    if (completeParagraph && isHeading(piece)) this.heading = piece;
    if (this.output && this.output.length + 2 + piece.length > this.maxChars) this.flushOutput();
    this.output = this.output ? `${this.output}\n\n${piece}` : piece;
    if (this.output.length >= this.maxChars) this.flushOutput();
  }

  private flushOutput(): void {
    const content = this.output.trim();
    this.output = "";
    if (content) this.ready.push({ heading: this.heading, content });
  }
}

class StreamingPlainTextParser {
  private newlineCount = 0;
  private previousCarriageReturn = false;

  constructor(private readonly assembler: BoundedKnowledgeChunkAssembler) {}

  write(value: string): void {
    let text = "";
    for (const character of value) {
      if (character === "\r") {
        this.flushText(text);
        text = "";
        this.lineBreak();
        this.previousCarriageReturn = true;
      } else if (character === "\n") {
        this.flushText(text);
        text = "";
        if (!this.previousCarriageReturn) this.lineBreak();
        this.previousCarriageReturn = false;
      } else {
        this.previousCarriageReturn = false;
        if (this.newlineCount === 1) text += " ";
        this.newlineCount = 0;
        text += character;
      }
    }
    this.flushText(text);
  }

  end(): void {
    if (this.newlineCount >= 2) this.assembler.paragraphBoundary();
  }

  private lineBreak(): void {
    this.newlineCount += 1;
    if (this.newlineCount >= 2) {
      this.assembler.paragraphBoundary();
      this.newlineCount = 0;
    }
  }

  private flushText(value: string): void {
    if (value) this.assembler.appendInline(value);
  }
}

type HtmlSelector = "body" | "main" | "article" | "edb-main";

class StreamingHtmlTextParser {
  private pending = "";
  private targetDepth = 0;
  private targetSeen = false;
  private targetCompleted = false;
  private edbMarkerOpen = false;
  private readonly stack: Array<{ name: string; ignored: boolean }> = [];
  private ignoredDepth = 0;

  constructor(
    private readonly assembler: BoundedKnowledgeChunkAssembler,
    private readonly selector: HtmlSelector
  ) {}

  write(value: string): void {
    this.pending += value;
    this.consume(false);
  }

  end(): void {
    this.consume(true);
    if (this.pending) {
      if (this.pending.includes("<")) throw new Error("School knowledge HTML ended inside a markup token.");
      this.emitText(this.pending);
      this.pending = "";
    }
    if (!this.targetSeen) throw new Error(`School knowledge HTML selector ${this.selector} was not found.`);
    if (!this.targetCompleted) throw new Error(`School knowledge HTML selector ${this.selector} did not close.`);
    this.assembler.paragraphBoundary();
  }

  private consume(final: boolean): void {
    for (;;) {
      const markupStart = this.pending.indexOf("<");
      if (markupStart < 0) {
        const keep = final ? 0 : Math.min(this.pending.length, ENTITY_CARRY_CHARS);
        const emitLength = this.pending.length - keep;
        if (emitLength > 0) {
          this.emitText(this.pending.slice(0, emitLength));
          this.pending = this.pending.slice(emitLength);
        }
        return;
      }
      if (markupStart > 0) {
        this.emitText(this.pending.slice(0, markupStart));
        this.pending = this.pending.slice(markupStart);
        continue;
      }
      const comment = this.pending.startsWith("<!--");
      const markupEnd = comment ? this.pending.indexOf("-->") : this.pending.indexOf(">");
      if (markupEnd < 0) {
        if (this.pending.length > HTML_TOKEN_MAX_CHARS) throw new Error("School knowledge HTML markup token exceeds 65536 characters.");
        return;
      }
      const endLength = comment ? 3 : 1;
      const token = this.pending.slice(0, markupEnd + endLength);
      this.pending = this.pending.slice(markupEnd + endLength);
      this.consumeMarkup(token);
    }
  }

  private consumeMarkup(token: string): void {
    if (token.startsWith("<!--")) {
      if (this.selector === "edb-main" && /End of Content/iu.test(token) && this.targetDepth > 0) {
        this.assembler.paragraphBoundary();
        this.targetDepth = 0;
        this.targetCompleted = true;
      }
      return;
    }
    const parsed = /^<\s*(\/)?\s*([A-Za-z][A-Za-z0-9:-]*)\b([^>]*)>/u.exec(token);
    if (!parsed) return;
    const closing = Boolean(parsed[1]);
    const name = parsed[2]!.toLowerCase();
    const attributes = parsed[3] ?? "";
    const selfClosing = /\/\s*>$/u.test(token) || HTML_VOID_TAGS.has(name);
    if (closing) {
      const wasActive = this.active();
      if (wasActive && HTML_BLOCK_TAGS.has(name)) this.assembler.paragraphBoundary();
      this.closeStack(name);
      if (this.selector === "edb-main" && name === "span" && this.edbMarkerOpen) {
        this.edbMarkerOpen = false;
        this.targetDepth = 1;
        this.targetSeen = true;
      } else if (name === this.selector && this.targetDepth > 0) {
        this.targetDepth -= 1;
        if (this.targetDepth === 0) this.targetCompleted = true;
      }
      return;
    }
    if (this.selector === "edb-main" && name === "span" && /\btitle\s*=\s*["']maincontent["']/iu.test(attributes)) {
      this.edbMarkerOpen = true;
    } else if (name === this.selector) {
      this.targetDepth += 1;
      this.targetSeen = true;
    }
    const ignored = this.ignoredDepth > 0 || HTML_IGNORED_TAGS.has(name);
    if (!selfClosing) {
      this.stack.push({ name, ignored });
      if (ignored) this.ignoredDepth += 1;
    }
    if (this.active() && !ignored) {
      if (name === "br" || name === "hr") this.assembler.paragraphBoundary();
      else if (HTML_BLOCK_TAGS.has(name)) this.assembler.paragraphBoundary();
    }
  }

  private closeStack(name: string): void {
    for (let index = this.stack.length - 1; index >= 0; index -= 1) {
      const removed = this.stack.pop()!;
      if (removed.ignored) this.ignoredDepth -= 1;
      if (removed.name === name) return;
    }
  }

  private emitText(value: string): void {
    if (!this.active() || this.ignoredDepth > 0 || !value) return;
    this.assembler.appendInline(decodeHtmlEntities(value));
  }

  private active(): boolean {
    return this.targetDepth > 0 && !this.targetCompleted && !this.edbMarkerOpen;
  }
}

function htmlSelector(value: string | undefined): HtmlSelector {
  const selected = value?.trim().toLowerCase() || "body";
  if (selected === "body" || selected === "main" || selected === "article" || selected === "edb-main") return selected;
  throw new Error("School knowledge HTML contentPath must be body, main, article, or edb-main.");
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/giu, (_match, entity: string) => {
    try {
      if (entity.toLowerCase().startsWith("#x")) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
      if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
      return named[entity.toLowerCase()] ?? " ";
    } catch {
      return " ";
    }
  });
}

function isHeading(value: string): boolean {
  return value.length <= 120 && !/[.!?。！？]$/u.test(value);
}
