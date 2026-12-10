import type { CadCameraBounds } from "./CadViewerCamera";
import type { CadView } from "./CadViewerRenderPolicy";

export type CadSelectionScreenRange = { left: number; top: number; width: number; height: number };
const EDGE_PIXELS = 2;

/** A viewport zoom indicator, not a physical drawing scale or pixels-per-drawing-unit percentage. */
export function cadRelativeZoomLabel(viewScale: number, fitScale: number): string {
  if (![viewScale, fitScale].every(value => Number.isFinite(value) && value > 0)) return "—";
  const percentage = viewScale / fitScale * 100;
  return Number.isFinite(percentage) ? percentage < 1 ? "<1%" : percentage >= 1000
    ? `${Number((percentage / 100).toFixed(1))}×` : `${Math.round(percentage)}%` : "—";
}

/** Project original world bounds; a small pixel edge keeps point/line selections visible at every unit scale. */
export function cadSelectionScreenRange(bounds: CadCameraBounds, view: CadView): CadSelectionScreenRange | null {
  if (!bounds.every(Number.isFinite) || bounds[2] < bounds[0] || bounds[3] < bounds[1]
    || !Object.values(view).every(Number.isFinite) || view.scale <= 0) return null;
  const left = view.x + bounds[0] * view.scale - EDGE_PIXELS,
    top = view.y - bounds[3] * view.scale - EDGE_PIXELS,
    width = (bounds[2] - bounds[0]) * view.scale + EDGE_PIXELS * 2,
    height = (bounds[3] - bounds[1]) * view.scale + EDGE_PIXELS * 2;
  return [left, top, width, height].every(Number.isFinite) ? { left, top, width, height } : null;
}
