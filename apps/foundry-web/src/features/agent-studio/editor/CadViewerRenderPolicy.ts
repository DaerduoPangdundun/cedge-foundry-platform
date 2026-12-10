export type CadView = { scale: number; x: number; y: number };
export type CadRenderMatrix = [number, number, number, number, number, number];

export type CadViewPresentationTransform = {
  scale: number;
  x: number;
  y: number;
};

/**
 * Maps pixels rendered for one camera onto another camera. This lets pointer
 * and wheel interaction move the already completed canvas immediately while a
 * full-quality vector redraw catches up off the main interaction path.
 */
export function cadViewPresentationTransform(rendered: CadView, requested: CadView): CadViewPresentationTransform {
  const scale = requested.scale / Math.max(rendered.scale, 1e-12);
  return {
    scale,
    x: requested.x - rendered.x * scale,
    y: requested.y - rendered.y * scale
  };
}

/** Keeps the drawing coordinate under the pointer fixed while zooming. */
export function cadZoomViewAtPoint(
  view: CadView,
  factor: number,
  x: number,
  y: number,
  minScale: number,
  maxScale: number
): CadView {
  // Explicit source focus can be outside the ordinary overview-relative limits.
  // Include that valid camera so a zoom-in never jumps out, and vice versa.
  const scale = Math.min(Math.max(view.scale * factor, Math.min(minScale, view.scale)), Math.max(maxScale, view.scale));
  const appliedFactor = scale / Math.max(view.scale, 1e-12);
  return {
    scale,
    x: x - (x - view.x) * appliedFactor,
    y: y - (y - view.y) * appliedFactor
  };
}

/**
 * Returns the largest CSS-pixel scale applied by a Canvas 2D transform.
 *
 * DWG block references can carry their own scale in addition to the camera
 * zoom. Canvas transforms lineWidth with both. Keeping the requested stroke
 * width in local coordinates without accounting for the block scale turns
 * ordinary block geometry into very thick bands.
 */
export function cadRenderScreenScale(matrix: CadRenderMatrix): number {
  const xAxisScale = Math.hypot(matrix[0], matrix[1]);
  const yAxisScale = Math.hypot(matrix[2], matrix[3]);
  return Math.max(xAxisScale, yAxisScale, 1e-8);
}

export function cadRenderLocalLengthForPixels(matrix: CadRenderMatrix, pixels: number): number {
  return Math.max(pixels, 0) / cadRenderScreenScale(matrix);
}

export type CadSegmentVisibilityPolicy = {
  allow: (x1: number, y1: number, x2: number, y2: number, color: number) => boolean;
  metrics: () => {
    accepted: number;
    rejectedDuplicate: number;
    rejectedDensity: number;
    rejectedInvalid: number;
  };
};

export function createCadSegmentVisibilityPolicy(view: CadView): CadSegmentVisibilityPolicy {
  const overview = view.scale < 0.01;
  const segmentKeys = new Set<string>();
  const tinyCells = new Map<string, number>();
  let accepted = 0,
    rejectedDuplicate = 0,
    rejectedDensity = 0,
    rejectedInvalid = 0;

  return {
    allow(x1, y1, x2, y2, color) {
      const first = [view.x + x1 * view.scale, view.y - y1 * view.scale] as const;
      const second = [view.x + x2 * view.scale, view.y - y2 * view.scale] as const;
      if (![...first, ...second].every(Number.isFinite)) {
        rejectedInvalid += 1;
        return false;
      }
      if (!overview) {
        accepted += 1;
        return true;
      }

      const quantum = 1.5;
      const a = `${Math.round(first[0] / quantum)},${Math.round(first[1] / quantum)}`;
      const b = `${Math.round(second[0] / quantum)},${Math.round(second[1] / quantum)}`;
      const key = a < b ? `${color}:${a}:${b}` : `${color}:${b}:${a}`;
      if (segmentKeys.has(key)) {
        rejectedDuplicate += 1;
        return false;
      }
      segmentKeys.add(key);

      const length = Math.hypot(second[0] - first[0], second[1] - first[1]);
      if (length < 4) {
        const cell = `${color}:${Math.round((first[0] + second[0]) / 4)},${Math.round((first[1] + second[1]) / 4)}`;
        const count = tinyCells.get(cell) ?? 0;
        if (count >= 3) {
          rejectedDensity += 1;
          return false;
        }
        tinyCells.set(cell, count + 1);
      }
      accepted += 1;
      return true;
    },
    metrics: () => ({
      accepted,
      rejectedDuplicate,
      rejectedDensity,
      rejectedInvalid
    })
  };
}
