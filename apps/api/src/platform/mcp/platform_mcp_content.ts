import {
  MCP_INLINE_IMAGE_MAX_BYTES,
  MCP_PNG_IMAGE_MIME_TYPE,
  type McpCallToolContent
} from "#shared/mcp-protocol";
import { prepareInlinePngForMcp } from "./platform_mcp_png.js";

export const PLATFORM_MCP_CONTENT_MAX_BYTES = 512 * 1024;
export const PLATFORM_MCP_TEXT_MAX_BYTES = 32 * 1024;
const MAX_IMAGE_INPUT_BYTES = 2 * 1024 * 1024;
const MAX_CONTENT_NODES = 16_384;
const MAX_CONTENT_DEPTH = 48;
const IMAGE_DATA_FIELDS = ["data", "base64", "pngBase64", "imageBase64", "bytesBase64"];

/** A delivery failure: execution may already have completed and must not be repeated. */
export class PlatformMcpContentLimitError extends Error {
  constructor(readonly reason: "response_too_large" | "unsupported_binary" | "complexity" | "invalid_json") {
    super("MCP result requires bounded delivery.");
  }
}

export interface PlatformMcpContentOptions {
  maxInlineImageBytes?: number;
}

export interface PlatformMcpImageProjection {
  path: string;
  mimeType: typeof MCP_PNG_IMAGE_MIME_TYPE;
  originalByteLength: number;
  byteLength?: number;
  inlined: boolean;
  omittedReason?: "too_large" | "invalid_png" | "image_limit" | "response_budget";
}

export interface PlatformMcpContentProjection {
  content: McpCallToolContent[];
  structuredOutputs: Record<string, unknown>;
  images: PlatformMcpImageProjection[];
}

interface PngCandidate {
  key: string;
  path: string;
  base64: string;
  dataFields?: string[];
  inline?: ReturnType<typeof prepareInlinePngForMcp>;
  projection?: PlatformMcpImageProjection;
}

export function mcpContentFromLogicOutputs(
  outputs: Record<string, unknown>,
  options: PlatformMcpContentOptions = {}
): PlatformMcpContentProjection {
  const requestedImageLimit = options.maxInlineImageBytes ?? MCP_INLINE_IMAGE_MAX_BYTES;
  const maxInlineImageBytes = Number.isSafeInteger(requestedImageLimit) && requestedImageLimit >= 0
    ? Math.min(requestedImageLimit, MCP_INLINE_IMAGE_MAX_BYTES) : MCP_INLINE_IMAGE_MAX_BYTES;
  const candidates = collectPngCandidates(outputs);
  const inlineContent: McpCallToolContent[] = [];
  const images: PlatformMcpImageProjection[] = [];

  for (const [index, candidate] of candidates.entries()) {
    const encoded = stripBase64Prefix(candidate.base64);
    const inputTooLarge = encoded.length > Math.ceil(MAX_IMAGE_INPUT_BYTES * 4 / 3) + 4;
    const buffer = !inputTooLarge && index < 3 ? Buffer.from(encoded, "base64") : undefined;
    const inline = buffer ? prepareInlinePngForMcp(buffer, maxInlineImageBytes) : null;
    candidate.inline = inline;
    const projection: PlatformMcpImageProjection = inline
      ? {
        path: candidate.path,
        mimeType: MCP_PNG_IMAGE_MIME_TYPE,
        originalByteLength: inline.originalByteLength,
        byteLength: inline.byteLength,
        inlined: true
      }
      : {
        path: candidate.path,
        mimeType: MCP_PNG_IMAGE_MIME_TYPE,
        originalByteLength: buffer?.length ?? estimatedBase64Bytes(encoded),
        inlined: false,
        omittedReason: inputTooLarge ? "too_large" : index >= 3 ? "image_limit"
          : isPngBase64(candidate.base64) ? "too_large" : "invalid_png"
      };
    candidate.projection = projection;
    images.push(projection);
    if (inline) {
      inlineContent.push({
        type: "image",
        data: inline.data,
        mimeType: MCP_PNG_IMAGE_MIME_TYPE
      });
    }
  }

  const byPath = new Map(candidates.map(candidate => [candidate.key, candidate]));
  const project = (): PlatformMcpContentProjection => {
    const structuredOutputs = sanitizeStructuredOutputs(outputs, byPath);
    return { content: [{ type: "text", text: textFromStructuredOutput(structuredOutputs) }, ...inlineContent], structuredOutputs, images };
  };
  let projected = project();
  if (contentBytes(projected) > PLATFORM_MCP_CONTENT_MAX_BYTES && inlineContent.length) {
    // Image payloads are optional renderings; keep the declared metadata representation.
    inlineContent.length = 0;
    for (const candidate of candidates) if (candidate.inline && candidate.projection) {
      candidate.inline = undefined;
      candidate.projection.inlined = false;
      candidate.projection.omittedReason = "response_budget";
    }
    projected = project();
  }
  if (contentBytes(projected) > PLATFORM_MCP_CONTENT_MAX_BYTES) throw new PlatformMcpContentLimitError("response_too_large");
  return projected;
}

function textFromStructuredOutput(output: Record<string, unknown>): string {
  const text = typeof output.answer === "string" ? output.answer : typeof output.result === "string" ? output.result : JSON.stringify(output, null, 2);
  if (Buffer.byteLength(text, "utf8") <= PLATFORM_MCP_TEXT_MAX_BYTES) return text;
  const notice = "\n[Text summary shortened; complete non-image data remains in structuredContent.]";
  const limit = PLATFORM_MCP_TEXT_MAX_BYTES - Buffer.byteLength(notice, "utf8");
  let bytes = 0, end = 0;
  for (const character of text) {
    const length = Buffer.byteLength(character, "utf8");
    if (bytes + length > limit) break;
    bytes += length; end += character.length;
  }
  return text.slice(0, end) + notice;
}

function contentBytes(value: unknown): number {
  try { return Buffer.byteLength(JSON.stringify(value), "utf8"); }
  catch { throw new PlatformMcpContentLimitError("invalid_json"); }
}
export function platformMcpToolResultFits(value: unknown): boolean {
  try { return contentBytes(value) <= PLATFORM_MCP_CONTENT_MAX_BYTES; }
  catch { return false; }
}
function estimatedBase64Bytes(encoded: string): number {
  return Math.max(0, Math.floor(encoded.length * 3 / 4) - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0));
}

function collectPngCandidates(value: unknown): PngCandidate[] {
  const candidates: PngCandidate[] = [];
  collectPngCandidatesInto(value, [], candidates, 0, { nodes: 0, bytes: 0, active: new WeakSet() });
  return candidates;
}

function collectPngCandidatesInto(
  value: unknown,
  path: string[],
  candidates: PngCandidate[],
  depth: number,
  state: { nodes: number; bytes: number; active: WeakSet<object> }
): void {
  if (++state.nodes > MAX_CONTENT_NODES || depth > MAX_CONTENT_DEPTH) throw new PlatformMcpContentLimitError("complexity");
  const direct = pngCandidateFromValue(value, path);
  if (direct) candidates.push(direct);
  if (typeof value === "string") {
    if (direct) return;
    if (/^data:[^,]*;base64,/iu.test(value.trim())) throw new PlatformMcpContentLimitError("unsupported_binary");
    state.bytes += Buffer.byteLength(value, "utf8");
    if (state.bytes > PLATFORM_MCP_CONTENT_MAX_BYTES) throw new PlatformMcpContentLimitError("response_too_large");
    return;
  }
  if (value === null || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return;
  if (!value || typeof value !== "object") throw new PlatformMcpContentLimitError("invalid_json");
  if (state.active.has(value)) throw new PlatformMcpContentLimitError("invalid_json");
  state.active.add(value);
  try {
    if (Array.isArray(value)) {
      value.forEach((item, index) => collectPngCandidatesInto(item, [...path, String(index)], candidates, depth + 1, state));
      return;
    }
    const mime = mimeTypeValue(value as Record<string, unknown>);
    if (!direct && mime && !mime.startsWith("text/") && mime !== "application/json"
      && IMAGE_DATA_FIELDS.some(field => typeof (value as Record<string, unknown>)[field] === "string")) {
      throw new PlatformMcpContentLimitError("unsupported_binary");
    }
    for (const [key, nested] of Object.entries(value)) {
      state.bytes += Buffer.byteLength(key, "utf8");
      if (state.bytes > PLATFORM_MCP_CONTENT_MAX_BYTES) throw new PlatformMcpContentLimitError("response_too_large");
      if (direct?.dataFields?.includes(key)) continue;
      // JSON serialization omits undefined object properties.
      if (nested !== undefined) collectPngCandidatesInto(nested, [...path, key], candidates, depth + 1, state);
    }
  } finally {
    state.active.delete(value);
  }
}

function pngCandidateFromValue(value: unknown, path: string[]): PngCandidate | null {
  if (typeof value === "string" && isPngDataUrl(value)) {
    return { key: JSON.stringify(path), path: displayPath(path), base64: value };
  }
  if (!isRecord(value)) return null;
  if (mimeTypeValue(value) !== MCP_PNG_IMAGE_MIME_TYPE) return null;
  const dataFields = IMAGE_DATA_FIELDS.filter((field) => typeof value[field] === "string");
  if (!dataFields.length) return null;
  return {
    key: JSON.stringify(path),
    path: displayPath(path),
    base64: String(value[dataFields[0]!]),
    dataFields
  };
}

function sanitizeImagePayloads(value: unknown, candidates: Map<string, PngCandidate>, path: string[] = []): unknown {
  const currentPath = JSON.stringify(path);
  const candidate = candidates.get(currentPath);
  if (candidate) {
    if (typeof value === "string") return imageMetadata(candidate);
    if (isRecord(value)) {
      // JSON keys are data, including __proto__; assignment to {} would invoke its legacy setter.
      const sanitized: Record<string, unknown> = Object.fromEntries(Object.entries(value)
        .filter(([key]) => !candidate.dataFields?.includes(key))
        .map(([key, nested]) => [key, sanitizeImagePayloads(nested, candidates, [...path, key])]));
      // Preserve native metadata; authoritative render metadata is also delivered in the outer mcp.images envelope.
      if (!Object.hasOwn(value, "mcpImage") || value.mcpImage === undefined) sanitized.mcpImage = imageMetadata(candidate);
      return sanitized;
    }
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => sanitizeImagePayloads(item, candidates, [...path, String(index)]));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, sanitizeImagePayloads(nested, candidates, [...path, key])])
    );
  }
  return value;
}

function sanitizeStructuredOutputs(
  outputs: Record<string, unknown>,
  candidates: Map<string, PngCandidate>
): Record<string, unknown> {
  const sanitized = sanitizeImagePayloads(outputs, candidates);
  return isRecord(sanitized) ? sanitized : {};
}

function imageMetadata(candidate: PngCandidate): Record<string, unknown> {
  return {
    mimeType: MCP_PNG_IMAGE_MIME_TYPE,
    originalByteLength: candidate.projection?.originalByteLength,
    ...(candidate.projection?.byteLength ? { byteLength: candidate.projection.byteLength } : {}),
    inlined: Boolean(candidate.inline),
    ...(candidate.projection?.omittedReason ? { omittedReason: candidate.projection.omittedReason } : {})
  };
}

function isPngBase64(value: string): boolean {
  return Buffer.from(stripBase64Prefix(value), "base64").subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

function isPngDataUrl(value: string): boolean {
  return /^data:image\/png;base64,/iu.test(value.trim());
}

function stripBase64Prefix(value: string): string {
  const trimmed = value.trim();
  const marker = ";base64,";
  const markerIndex = trimmed.toLowerCase().indexOf(marker);
  return markerIndex >= 0 ? trimmed.slice(markerIndex + marker.length) : trimmed;
}

function mimeTypeValue(record: Record<string, unknown>): string {
  const value = record.mimeType ?? record.mime_type ?? record.mediaType;
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function displayPath(path: string[]): string {
  return path.length ? path.map(segment => segment.replaceAll("\\", "\\\\").replaceAll(".", "\\.")).join(".") : "$";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
