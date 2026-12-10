import type {DrawingDocumentBounds as Bounds, DrawingDocumentImageRecord, DrawingDocumentPoint as Point,
  DrawingDocumentTextRecord, DrawingDocumentVectorRecord} from "#shared/applications";

/** Positive area, not touching edges. Bboxes alone are insufficient for a sheared raster. */
export const drawingRegionsOverlap = (a: Bounds, b: Bounds) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export function drawingPolygonRegionArea(polygon: Point[], roi: Bounds): number {
  let points = polygon;
  for (const [axis, edge, sign] of [[0, roi[0], 1], [0, roi[2], -1], [1, roi[1], 1], [1, roi[3], -1]] as const) {
    const output: Point[] = [];
    for (let i = 0; i < points.length; i++) {
      const start = points[i]!, end = points[(i + 1) % points.length]!;
      const startIn = sign * (start[axis] - edge) >= 0, endIn = sign * (end[axis] - edge) >= 0;
      if (startIn) output.push(start);
      if (startIn !== endIn) {
        const ratio = (edge - start[axis]) / (end[axis] - start[axis]);
        output.push([start[0] + ratio * (end[0] - start[0]), start[1] + ratio * (end[1] - start[1])]);
      }
    }
    points = output;
    if (points.length < 3) return 0;
  }
  // Translate before the shoelace sum to avoid cancellation at large page coordinates.
  const anchor = points[0]!;
  let area = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!;
    area += (a[0] - anchor[0]) * (b[1] - anchor[1]) - (a[1] - anchor[1]) * (b[0] - anchor[0]);
  }
  return Math.abs(area) / 2;
}

export function drawingImageRegionEvidence(record: DrawingDocumentImageRecord, roi: Bounds): "present" | "absent" | "uncertain" {
  if (!drawingRegionsOverlap(record.bounds, roi)) return "absent";
  const m = record.transform;
  if (m.length !== 6 || m.some(n => !Number.isFinite(n))) return "uncertain";
  const [a, b, c, d, e, f] = m as [number, number, number, number, number, number];
  if (a * d - b * c === 0) return "uncertain";
  return drawingPolygonRegionArea([[e, f], [a + e, b + f], [a + c + e, b + d + f], [c + e, d + f]], roi) > 0 ? "present" : "absent";
}

export function drawingTextRegionEvidence(record: DrawingDocumentTextRecord, roi: Bounds) {
  const result = {present: false, readableGlyphs: 0, unmappedGlyphs: 0, uncertain: false};
  if (!drawingRegionsOverlap(record.bounds, roi)) return result;
  if (!record.glyphs?.length) return {...result, present: true, uncertain: true};
  for (const glyph of record.glyphs) {
    if (!glyph.unicode.trim() && !/[\ufffd\u0000]/u.test(glyph.unicode)) continue;
    if (!drawingRegionsOverlap(glyph.bounds, roi)) {
      // Degenerate native geometry cannot establish absence inside the span.
      if (glyph.bounds[0] === glyph.bounds[2] || glyph.bounds[1] === glyph.bounds[3]) {
        const [x, y] = glyph.origin;
        if (x >= roi[0] && x <= roi[2] && y >= roi[1] && y <= roi[3]) result.uncertain = true;
      }
      continue;
    }
    if (/[\ufffd\u0000]/u.test(glyph.unicode)) result.unmappedGlyphs++;
    else result.readableGlyphs++;
  }
  result.present = result.uncertain || result.readableGlyphs > 0 || result.unmappedGlyphs > 0;
  return result;
}

function lineIntersects(a: Point, b: Point, roi: Bounds) {
  let low = 0, high = 1;
  for (const axis of [0, 1] as const) {
    const delta = b[axis] - a[axis];
    if (delta === 0) {if (a[axis] < roi[axis] || a[axis] > roi[axis + 2]!) return false;}
    else {
      const first = (roi[axis] - a[axis]) / delta, last = (roi[axis + 2]! - a[axis]) / delta;
      low = Math.max(low, Math.min(first, last)); high = Math.min(high, Math.max(first, last));
      if (low > high) return false;
    }
  }
  return true;
}
export function drawingVectorRegionEvidence(record: DrawingDocumentVectorRecord, roi: Bounds): boolean {
  // Bezier bounds are conservative. Presence never asserts text, ink or clip visibility.
  if (record.shape === "bezier") return drawingRegionsOverlap(record.bounds, roi);
  if (record.shape === "line") return lineIntersects(record.points[0]!, record.points[1]!, roi);
  if (record.style.fill && drawingPolygonRegionArea(record.points, roi) > 0) return true;
  return record.points.some((p, i) => lineIntersects(p, record.points[(i + 1) % record.points.length]!, roi));
}
