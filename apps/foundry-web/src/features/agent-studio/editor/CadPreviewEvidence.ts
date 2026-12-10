import type { CadReviewCoordinateFrame } from "#shared/applications";

export type CadPreviewEvidencePoint = readonly [number, number];
export type CadPreviewEvidenceBox = { id: string; label: string; color: string;
  points: readonly [CadPreviewEvidencePoint, CadPreviewEvidencePoint, CadPreviewEvidencePoint, CadPreviewEvidencePoint] };
/** Transient display evidence. This is never a source-bound review measurement. */
export type CadPreviewEvidence = { source: { sourceSha256: string; coordinateFrame?: CadReviewCoordinateFrame };
  boxes: readonly CadPreviewEvidenceBox[]; focusId?: string };
export type CadPreparedPreviewEvidence = { boxes: Array<CadPreviewEvidenceBox & { bounds: [number, number, number, number] }>;
  focusId?: string; focusSignature: string };
export const CAD_PREVIEW_EVIDENCE_MAX_BOXES = 64;
const FRAME_KEYS = ["coordinateSystem", "pageNumber", "pageFingerprint", "width", "height", "rotation", "cropBox"];
const ownKeys = (record: Record<string, unknown>, keys: string[]) => Object.keys(record).every(key => keys.includes(key));
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Full frame equality is a stale-display guard; backend source authorization remains authoritative. */
function sameFrame(value: unknown, expected: CadReviewCoordinateFrame): boolean {
  const frame = object(value);
  return !!frame && ownKeys(frame, FRAME_KEYS) && frame.coordinateSystem === "page-points-y-up"
    && frame.coordinateSystem === expected.coordinateSystem && frame.pageNumber === expected.pageNumber
    && frame.pageFingerprint === expected.pageFingerprint && typeof frame.pageFingerprint === "string" && /^[a-f0-9]{64}$/u.test(frame.pageFingerprint)
    && Number.isSafeInteger(frame.pageNumber) && Number(frame.pageNumber) >= 1 && Number(frame.pageNumber) <= 500
    && frame.width === expected.width && frame.height === expected.height
    && typeof frame.width === "number" && frame.width > 0 && frame.width <= 144_000
    && typeof frame.height === "number" && frame.height > 0 && frame.height <= 144_000
    && frame.rotation === expected.rotation && [0, 90, 180, 270].includes(Number(frame.rotation))
    && Array.isArray(frame.cropBox) && frame.cropBox.length === 4 && frame.cropBox.every((coordinate, index) =>
      typeof coordinate === "number" && Number.isFinite(coordinate) && coordinate === expected.cropBox[index]);
}

/** Bounds, labels and colors are finite; stale or malformed evidence is hidden without changing the drawing. */
export function prepareCadPreviewEvidence(value: unknown, sourceSha256: string | undefined, frame?: CadReviewCoordinateFrame): CadPreparedPreviewEvidence | null {
  if (value === undefined) return null;
  const record = object(value), source = record && object(record.source);
  if (!record || !ownKeys(record, ["source", "boxes", "focusId"]) || !source || !ownKeys(source, ["sourceSha256", "coordinateFrame"])
    || typeof sourceSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(sourceSha256) || source.sourceSha256 !== sourceSha256
    || (frame ? !sameFrame(source.coordinateFrame, frame) : source.coordinateFrame !== undefined)
    || !Array.isArray(record.boxes) || record.boxes.length > CAD_PREVIEW_EVIDENCE_MAX_BOXES) return null;
  const ids = new Set<string>(), boxes: CadPreparedPreviewEvidence["boxes"] = [];
  for (const value of record.boxes) {
    const box = object(value);
    if (!box || !ownKeys(box, ["id", "label", "color", "points"]) || typeof box.id !== "string" || !box.id.trim()
      || box.id.length > 200 || ids.has(box.id) || typeof box.label !== "string" || box.label.length > 200
      || typeof box.color !== "string" || !/^#[a-fA-F0-9]{6}$/u.test(box.color) || !Array.isArray(box.points) || box.points.length !== 4) return null;
    const points: Array<[number, number]> = [];
    for (const point of box.points) {
      if (!Array.isArray(point) || point.length !== 2 || !point.every(coordinate => typeof coordinate === "number"
        && Number.isFinite(coordinate) && Math.abs(coordinate) <= 1_000_000_000)
        || frame && (point[0] < 0 || point[1] < 0 || point[0] > frame.width || point[1] > frame.height)) return null;
      points.push([point[0], point[1]]);
    }
    const bounds: [number, number, number, number] = [Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1])),
      Math.max(...points.map(point => point[0])), Math.max(...points.map(point => point[1]))];
    if (bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) return null;
    ids.add(box.id); boxes.push({ id: box.id, label: box.label, color: box.color,
      points: [points[0]!, points[1]!, points[2]!, points[3]!], bounds });
  }
  if (record.focusId !== undefined && (typeof record.focusId !== "string" || !ids.has(record.focusId))) return null;
  const focused = boxes.find(box => box.id === record.focusId);
  return { boxes, ...(focused ? { focusId: focused.id } : {}),
    focusSignature: focused ? JSON.stringify([sourceSha256, frame ? [frame.coordinateSystem, frame.pageNumber, frame.pageFingerprint,
      frame.width, frame.height, frame.rotation, frame.cropBox] : null, focused.id, focused.bounds]) : "" };
}
