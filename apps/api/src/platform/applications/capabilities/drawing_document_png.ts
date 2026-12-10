import {createHash} from "node:crypto";

export const DRAWING_DOCUMENT_PNG_MAX_BYTES = 6 * 1024 * 1024;

export function assertDrawingDocumentPngIdentity(content: Buffer,
  expected: {sha256: string; sizeBytes: number; pixelWidth: number; pixelHeight: number}): void {
  if (content.byteLength !== expected.sizeBytes || content.byteLength < 33 || content.byteLength > DRAWING_DOCUMENT_PNG_MAX_BYTES
    || !content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    || content.readUInt32BE(8) !== 13 || content.subarray(12, 16).toString("ascii") !== "IHDR"
    || content.readUInt32BE(16) !== expected.pixelWidth || content.readUInt32BE(20) !== expected.pixelHeight
    || createHash("sha256").update(content).digest("hex") !== expected.sha256) {
    throw new Error("The original sealed page PNG identity changed.");
  }
}
