import { useEffect, useState } from "react";
import type { CadPreviewScene } from "../../../shared/cad-preview/contracts";

const maxEmbeddedBitmapBytes = 2 * 1024 * 1024;
const emptyBitmaps: ReadonlyMap<string, ImageBitmap> = new Map();

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function bmpPixels(bitmap: Record<string, unknown>, remaining: number): Uint8Array<ArrayBuffer> | undefined {
  const { mimeType, width, height, base64 } = bitmap;
  if (mimeType !== "image/bmp" || typeof width !== "number" || typeof height !== "number" ||
    !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || width > 4096 || height < 1 || height > 4096 ||
    typeof base64 !== "string") return undefined;
  const size = 54 + ((width * 3 + 3) & ~3) * height;
  if (size > remaining || base64.length !== Math.ceil(size / 3) * 4) return undefined;
  let decoded: string;
  try { decoded = atob(base64); } catch { return undefined; }
  if (decoded.length !== size) return undefined;
  const bytes = Uint8Array.from(decoded, character => character.charCodeAt(0));
  const header = new DataView(bytes.buffer);
  if (header.getUint16(0, true) !== 0x4d42 || header.getUint32(2, true) !== size ||
    header.getUint32(10, true) !== 54 || header.getUint32(14, true) !== 40 ||
    header.getInt32(18, true) !== width || Math.abs(header.getInt32(22, true)) !== height ||
    header.getUint16(26, true) !== 1 || header.getUint16(28, true) !== 24 || header.getUint32(30, true) !== 0) return undefined;
  return bytes;
}

function embeddedOleSources(scene: CadPreviewScene) {
  if (scene.version !== "cad-scene.v2" || !Array.isArray(scene.oleFrames) || !scene.oleFrames.some(frame => object(frame)?.bitmap)) return [];
  const placements = new Map<string, { container: string; block: boolean; corners: readonly number[] }>();
  const duplicates = new Set<string>();
  const visit = (entities: CadPreviewScene["model"], container: string, block: boolean) => {
    for (const entity of entities) {
      const [kind, corners, closed] = entity[4];
      if (entity[1] !== "OLE2FRAME" || kind !== "P3" || closed !== true || !Array.isArray(corners) || corners.length !== 12 ||
        !corners.every((value): value is number => typeof value === "number" && Number.isFinite(value))) continue;
      if (placements.has(entity[0])) duplicates.add(entity[0]);
      placements.set(entity[0], {container, block, corners});
    }
  };
  visit(scene.model, "Model", false);
  for (const block of scene.blocks) visit(block[3], block[0], true);
  const sources = [];
  let remaining = maxEmbeddedBitmapBytes;
  for (const value of scene.oleFrames) {
    const frame = object(value), bitmap = object(frame?.bitmap);
    const corners = frame?.corners;
    if (!frame || !bitmap || typeof frame.handle !== "string" || duplicates.has(frame.handle) || !Array.isArray(corners)) continue;
    const placement = placements.get(frame.handle);
    if (!placement || frame.containerName !== placement.container || frame.blockContainer !== placement.block ||
      corners.length !== 12 || !placement.corners.every((coordinate, index) => coordinate === corners[index])) continue;
    const pixels = bmpPixels(bitmap, remaining);
    if (!pixels) continue;
    placements.delete(frame.handle);
    remaining -= pixels.byteLength;
    sources.push({handle: frame.handle, pixels, width: Number(bitmap.width), height: Number(bitmap.height)});
  }
  return sources;
}

export function useCadEmbeddedOleBitmaps(scene: CadPreviewScene | undefined): ReadonlyMap<string, ImageBitmap> {
  const [loaded, setLoaded] = useState<{ scene: CadPreviewScene; bitmaps: ReadonlyMap<string, ImageBitmap> }>();
  useEffect(() => {
    setLoaded(undefined);
    if (!scene || typeof createImageBitmap !== "function") return;
    const sources = embeddedOleSources(scene);
    if (sources.length === 0) return;
    const bitmaps = new Map<string, ImageBitmap>();
    let disposed = false;
    const decode = async ({handle, pixels, width, height}: typeof sources[number]) => {
      const bitmap = await createImageBitmap(new Blob([pixels], {type: "image/bmp"}));
      if (disposed || bitmap.width !== width || bitmap.height !== height) bitmap.close();
      else bitmaps.set(handle, bitmap);
    };
    void Promise.allSettled(sources.map(decode)).then(() => {
      if (!disposed && bitmaps.size > 0) setLoaded({scene, bitmaps});
    });
    return () => {
      disposed = true;
      for (const bitmap of bitmaps.values()) bitmap.close();
    };
  }, [scene]);
  return loaded && loaded.scene === scene ? loaded.bitmaps : emptyBitmaps;
}

export function paintCadEmbeddedOleBitmap(context: CanvasRenderingContext2D, bitmap: ImageBitmap, points: readonly number[]): boolean {
  if (points.length !== 8 || !points.every(Number.isFinite)) return false;
  const [x, y, rightX, rightY, , , downX, downY] = points as [number, number, number, number, number, number, number, number];
  const ux = (rightX - x) / bitmap.width, uy = (rightY - y) / bitmap.width;
  const vx = (downX - x) / bitmap.height, vy = (downY - y) / bitmap.height;
  const determinant = ux * vy - uy * vx;
  if (!Number.isFinite(determinant) || determinant === 0) return false;
  context.save();
  try {
    context.globalAlpha = 1;
    context.transform(ux, uy, vx, vy, x, y);
    context.drawImage(bitmap, 0, 0);
  } finally {
    context.restore();
  }
  return true;
}
