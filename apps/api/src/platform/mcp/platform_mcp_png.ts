import { deflateSync, inflateSync } from "node:zlib";
import { MCP_INLINE_IMAGE_MAX_BYTES } from "#shared/mcp-protocol";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PRESERVED_PNG_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
export const PLATFORM_MCP_PNG_MAX_DECODED_BYTES = 16 * 1024 * 1024;

export interface PlatformMcpInlinePngResult {
  data: string;
  byteLength: number;
  originalByteLength: number;
}

interface PngChunk {
  type: string;
  data: Buffer;
}

export function prepareInlinePngForMcp(
  input: Buffer,
  maxBytes = MCP_INLINE_IMAGE_MAX_BYTES
): PlatformMcpInlinePngResult | null {
  if (!isPng(input)) return null;
  const compressed = recompressPngLossless(input);
  if (!compressed || compressed.length > maxBytes) return null;
  return {
    data: compressed.toString("base64"),
    byteLength: compressed.length,
    originalByteLength: input.length
  };
}

function recompressPngLossless(input: Buffer): Buffer | null {
  const chunks = parsePngChunks(input);
  if (!chunks.length || chunks[0]?.type !== "IHDR" || chunks.at(-1)?.type !== "IEND") return null;
  const idat = Buffer.concat(chunks.filter((chunk) => chunk.type === "IDAT").map((chunk) => chunk.data));
  if (!idat.length) return null;
  let outputIdat: Buffer;
  try {
    const decoded = inflateSync(idat, { maxOutputLength: PLATFORM_MCP_PNG_MAX_DECODED_BYTES, info: true }) as unknown as {
      buffer: Buffer;
      engine: { bytesWritten: number };
    };
    const recompressed = deflateSync(decoded.buffer, { level: 9 });
    outputIdat = decoded.engine.bytesWritten === idat.length && idat.length < recompressed.length ? idat : recompressed;
  } catch {
    return null;
  }

  const outputChunks: PngChunk[] = [];
  let wroteIdat = false;
  for (const chunk of chunks) {
    if (!PRESERVED_PNG_CHUNKS.has(chunk.type)) continue;
    if (chunk.type === "IDAT") {
      if (!wroteIdat) {
        outputChunks.push({ type: "IDAT", data: outputIdat });
        wroteIdat = true;
      }
      continue;
    }
    outputChunks.push(chunk);
  }
  if (!wroteIdat) return null;
  return Buffer.concat([PNG_SIGNATURE, ...outputChunks.map(writePngChunk)]);
}

function isPng(buffer: Buffer): boolean {
  return buffer.length > PNG_SIGNATURE.length && buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}

function parsePngChunks(buffer: Buffer): PngChunk[] {
  if (!isPng(buffer)) return [];
  const chunks: PngChunk[] = [];
  let offset = PNG_SIGNATURE.length;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const typeStart = offset + 4;
    const dataStart = typeStart + 4;
    const dataEnd = dataStart + length;
    const crcEnd = dataEnd + 4;
    if (crcEnd > buffer.length) return [];
    const type = buffer.subarray(typeStart, dataStart).toString("ascii");
    const data = buffer.subarray(dataStart, dataEnd);
    chunks.push({ type, data });
    offset = crcEnd;
    if (type === "IEND") break;
  }
  return chunks;
}

function writePngChunk(chunk: PngChunk): Buffer {
  const type = Buffer.from(chunk.type, "ascii");
  const out = Buffer.alloc(12 + chunk.data.length);
  out.writeUInt32BE(chunk.data.length, 0);
  type.copy(out, 4);
  chunk.data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([type, chunk.data])), 8 + chunk.data.length);
  return out;
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const CRC32_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  }
  return value >>> 0;
});
