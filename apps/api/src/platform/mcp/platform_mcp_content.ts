import {
  MCP_INLINE_IMAGE_MAX_BYTES,
  MCP_PNG_IMAGE_MIME_TYPE,
  type McpCallToolContent
} from "#shared/mcp-protocol";
import { prepareInlinePngForMcp } from "./platform_mcp_png.js";

export interface PlatformMcpContentOptions {
  maxInlineImageBytes?: number;
}

export interface PlatformMcpImageProjection {
  path: string;
  mimeType: typeof MCP_PNG_IMAGE_MIME_TYPE;
  originalByteLength: number;
  byteLength?: number;
  inlined: boolean;
  omittedReason?: "too_large" | "invalid_png";
}

export interface PlatformMcpContentProjection {
  content: McpCallToolContent[];
  structuredOutputs: Record<string, unknown>;
  images: PlatformMcpImageProjection[];
}

interface PngCandidate {
  path: string;
  base64: string;
  dataField?: string;
  inline?: ReturnType<typeof prepareInlinePngForMcp>;
  projection?: PlatformMcpImageProjection;
}

export function mcpContentFromLogicOutputs(
  outputs: Record<string, unknown>,
  options: PlatformMcpContentOptions = {}
): PlatformMcpContentProjection {
  const maxInlineImageBytes = options.maxInlineImageBytes ?? MCP_INLINE_IMAGE_MAX_BYTES;
  const candidates = collectPngCandidates(outputs);
  const content: McpCallToolContent[] = [{
    type: "text",
    text: textFromStructuredOutput(outputs)
  }];
  const images: PlatformMcpImageProjection[] = [];

  for (const candidate of candidates) {
    const buffer = Buffer.from(stripBase64Prefix(candidate.base64), "base64");
    const inline = prepareInlinePngForMcp(buffer, maxInlineImageBytes);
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
        originalByteLength: buffer.length,
        inlined: false,
        omittedReason: isPngBase64(candidate.base64) ? "too_large" : "invalid_png"
      };
    candidate.projection = projection;
    images.push(projection);
    if (inline) {
      content.push({
        type: "image",
        data: inline.data,
        mimeType: MCP_PNG_IMAGE_MIME_TYPE
      });
    }
  }

  return {
    content,
    structuredOutputs: sanitizeStructuredOutputs(outputs, candidates),
    images
  };
}

function textFromStructuredOutput(output: Record<string, unknown>): string {
  if (typeof output.answer === "string") return output.answer;
  if (typeof output.result === "string") return output.result;
  return JSON.stringify(sanitizeImagePayloads(output, collectPngCandidates(output)), null, 2);
}

function collectPngCandidates(value: unknown): PngCandidate[] {
  const candidates: PngCandidate[] = [];
  collectPngCandidatesInto(value, [], candidates, 0);
  return candidates.slice(0, 3);
}

function collectPngCandidatesInto(
  value: unknown,
  path: string[],
  candidates: PngCandidate[],
  depth: number
): void {
  if (candidates.length >= 3 || depth > 5) return;
  const direct = pngCandidateFromValue(value, path);
  if (direct) {
    candidates.push(direct);
    return;
  }
  if (Array.isArray(value)) {
    value.slice(0, 12).forEach((item, index) => collectPngCandidatesInto(item, [...path, String(index)], candidates, depth + 1));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, nested] of Object.entries(value)) {
    collectPngCandidatesInto(nested, [...path, key], candidates, depth + 1);
    if (candidates.length >= 3) return;
  }
}

function pngCandidateFromValue(value: unknown, path: string[]): PngCandidate | null {
  if (typeof value === "string" && isPngDataUrl(value)) {
    return { path: displayPath(path), base64: value };
  }
  if (!isRecord(value)) return null;
  if (mimeTypeValue(value) !== MCP_PNG_IMAGE_MIME_TYPE) return null;
  const dataField = ["data", "base64", "pngBase64", "imageBase64", "bytesBase64"]
    .find((field) => typeof value[field] === "string");
  if (!dataField) return null;
  return {
    path: displayPath(path),
    base64: String(value[dataField]),
    dataField
  };
}

function sanitizeImagePayloads(value: unknown, candidates: PngCandidate[], path: string[] = []): unknown {
  const currentPath = displayPath(path);
  const candidate = candidates.find((item) => item.path === currentPath);
  if (candidate) {
    if (typeof value === "string") return imageMetadata(candidate);
    if (isRecord(value)) {
      const sanitized: Record<string, unknown> = {};
      for (const [key, nested] of Object.entries(value)) {
        if (key === candidate.dataField) continue;
        sanitized[key] = sanitizeImagePayloads(nested, candidates, [...path, key]);
      }
      sanitized.mcpImage = imageMetadata(candidate);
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
  candidates: PngCandidate[]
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
  return value.trim().startsWith(`data:${MCP_PNG_IMAGE_MIME_TYPE};base64,`);
}

function stripBase64Prefix(value: string): string {
  const trimmed = value.trim();
  const marker = ";base64,";
  const markerIndex = trimmed.indexOf(marker);
  return markerIndex >= 0 ? trimmed.slice(markerIndex + marker.length) : trimmed;
}

function mimeTypeValue(record: Record<string, unknown>): string {
  const value = record.mimeType ?? record.mime_type ?? record.mediaType;
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function displayPath(path: string[]): string {
  return path.length ? path.join(".") : "$";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
