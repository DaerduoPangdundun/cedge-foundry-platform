const SEGMENTS_PER_PART = 128;

/**
 * Bound each paint operation even when a single source entity contains millions
 * of vertices. Parts retain the exact source coordinates and source ownership;
 * they are a display cache, never an engineering or annotation data source.
 */
export function cadRenderPrimitiveParts(primitive: unknown[]): unknown[][] {
  const kind = primitive[0];
  if (kind === "S") {
    const points = primitive[1] as number[];
    if (points.length <= SEGMENTS_PER_PART * 4) return [primitive];
    const result: unknown[][] = [];
    for (let start = 0; start < points.length; start += SEGMENTS_PER_PART * 4)
      result.push(["S", points.slice(start, start + SEGMENTS_PER_PART * 4)]);
    return result;
  }
  if (kind === "P" || kind === "H") {
    const loops = kind === "P" ? [primitive[1] as number[]] : primitive[1] as number[][];
    if (loops.reduce((sum, points) => sum + points.length, 0) <= (SEGMENTS_PER_PART + 1) * 2) return [primitive];
    const result: unknown[][] = [];
    for (const points of loops) {
      for (let start = 0; start + 3 < points.length; start += SEGMENTS_PER_PART * 2)
        result.push(["P", points.slice(start, start + (SEGMENTS_PER_PART + 1) * 2), false]);
      if ((kind === "H" || primitive[2] === true) && points.length >= 4)
        result.push(["L", points[points.length - 2], points[points.length - 1], points[0], points[1]]);
    }
    return result;
  }
  if (kind === "M") {
    const points = primitive[1] as number[], triangles = primitive[2] as number[];
    if (triangles.length <= SEGMENTS_PER_PART * 3) return [primitive];
    const result: unknown[][] = [];
    for (let start = 0; start < triangles.length; start += SEGMENTS_PER_PART * 3) {
      const vertices: number[] = [], indices: number[] = [];
      for (let index = start; index + 2 < Math.min(start + SEGMENTS_PER_PART * 3, triangles.length); index += 3) {
        const source = triangles.slice(index, index + 3).map(value => Number(value) * 2);
        if (!source.every(offset => offset >= 0 && offset + 1 < points.length)) continue;
        for (const offset of source) { indices.push(vertices.length / 2); vertices.push(points[offset]!, points[offset + 1]!); }
      }
      if (indices.length) result.push(["M", vertices, indices]);
    }
    return result;
  }
  // Filled polygons must retain their complete contour and winding rule.
  return [primitive];
}
