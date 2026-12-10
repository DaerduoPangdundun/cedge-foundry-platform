import {createHash} from "node:crypto";
import type {DrawingDocumentWorkerResponse} from "./binary_worker.js";

const png = Buffer.from([137,80,78,71,13,10,26,10]);
export type DrawingDocumentVisualPartRole = "primary" | "secondary_aligned" | "difference";
export interface DrawingDocumentVisualPart {role: DrawingDocumentVisualPartRole; image: Buffer; sha256: string; sizeBytes: number}

/** compare_visual emits three sealed concatenated PNGs, not a single image. */
export function splitDrawingDocumentVisualParts(response: DrawingDocumentWorkerResponse): DrawingDocumentVisualPart[] {
  const render = response.metadata.render as Record<string, unknown> | undefined;
  if (!render || render.sizeBytes !== response.image.byteLength || !Array.isArray(render.parts) || render.parts.length !== 3)
    throw new Error("The visual comparison omitted its three sealed render parts.");
  let offset = 0;
  const roles = ["primary", "secondary_aligned", "difference"] as const;
  const parts = render.parts.map((value, index) => {
    const part = value && typeof value === "object" ? value as Record<string, unknown> : {};
    if (part.role !== roles[index] || !Number.isSafeInteger(part.sizeBytes) || Number(part.sizeBytes) < 33
      || typeof part.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(part.sha256)) throw new Error("Invalid visual comparison part descriptor.");
    const end = offset + Number(part.sizeBytes), image = response.image.subarray(offset, end);
    if (end > response.image.byteLength || !image.subarray(0, 8).equals(png) || image.readUInt32BE(8) !== 13 || image.toString("ascii", 12, 16) !== "IHDR"
      || image.readUInt32BE(16) !== response.metadata.pixelWidth || image.readUInt32BE(20) !== response.metadata.pixelHeight
      || createHash("sha256").update(image).digest("hex") !== part.sha256) throw new Error("A visual comparison part failed its seal.");
    offset = end;
    return {role: roles[index]!, image, sha256: part.sha256, sizeBytes: image.byteLength};
  });
  if (offset !== response.image.byteLength) throw new Error("Unexpected bytes after the visual comparison parts.");
  return parts;
}
