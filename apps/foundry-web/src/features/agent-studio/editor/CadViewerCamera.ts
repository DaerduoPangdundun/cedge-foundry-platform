import type { CadView } from "./CadViewerRenderPolicy";

export type CadCameraBounds = readonly [number, number, number, number];
export type CadCameraInsets = Readonly<{top?:number;right?:number;bottom?:number;left?:number}>;
const DEFAULT_BOUNDS: CadCameraBounds = [0, 0, 1, 1];
const EDGE_PIXELS = 16;
const MAX_FOCUS_MAGNIFICATION = 64;
const NUMERIC_MAX_SCALE = Number.MAX_VALUE / 4;

function validBounds(bounds: CadCameraBounds): boolean {
  return bounds.every(Number.isFinite) && bounds[2] >= bounds[0] && bounds[3] >= bounds[1]
    && Number.isFinite(bounds[2] - bounds[0]) && Number.isFinite(bounds[3] - bounds[1]);
}
function viewport(width: number, height: number, insets?:CadCameraInsets) {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const edge=(value:number|undefined)=>value!==undefined&&Number.isFinite(value)&&value>=0?value:EDGE_PIXELS;
  const pair=(length:number,leading:number,trailing:number)=>{
    const budget=length-Math.min(1,length);
    if(leading+trailing>budget){
      // Normalize before adding: two finite but huge insets can overflow their sum.
      const largest=Math.max(leading,trailing),total=leading/largest+trailing/largest;
      leading=budget*(leading/largest)/total;trailing=budget-leading;
    }
    return {leading,available:Math.max(Math.min(1,length),length-leading-trailing)};
  };
  const horizontal=pair(w,edge(insets?.left),edge(insets?.right)),vertical=pair(h,edge(insets?.top),edge(insets?.bottom));
  return {availableWidth:horizontal.available,availableHeight:vertical.available,centerX:horizontal.leading+horizontal.available/2,centerY:vertical.leading+vertical.available/2};
}
function centeredView(bounds: CadCameraBounds, requestedScale: number, centerX: number, centerY: number): CadView {
  // Halving first avoids overflowing the midpoint of finite coordinates.
  const cx = bounds[0] / 2 + bounds[2] / 2, cy = bounds[1] / 2 + bounds[3] / 2;
  const translationLimit = NUMERIC_MAX_SCALE / Math.max(1, Math.abs(cx), Math.abs(cy));
  const scale = Math.max(Number.MIN_VALUE, Math.min(requestedScale, translationLimit));
  return { scale, x: centerX - cx * scale, y: centerY + cy * scale };
}

/** Fit positive scene extents without assuming that one drawing unit is a pixel-sized minimum. */
export function cadFitView(bounds: CadCameraBounds, width: number, height: number, insets?:CadCameraInsets): CadView {
  const box = validBounds(bounds) ? bounds : DEFAULT_BOUNDS;
  const size = viewport(width, height, insets), dx = box[2] - box[0], dy = box[3] - box[1];
  let scale = Math.min(dx > 0 ? size.availableWidth / dx : Infinity, dy > 0 ? size.availableHeight / dy : Infinity);
  // An all-point scene has no intrinsic length; keep a finite centered camera.
  if (!Number.isFinite(scale)) scale = dx > 0 || dy > 0 ? NUMERIC_MAX_SCALE : 1;
  return centeredView(box, scale, size.centerX, size.centerY);
}

/** Fit resolved source extents; retain an overview-relative frame for numerically point-like targets. */
export function cadFocusView(target: CadCameraBounds, sceneBounds: CadCameraBounds, width: number, height: number, insets?:CadCameraInsets): CadView {
  const overview = cadFitView(sceneBounds, width, height, insets);
  if (!validBounds(target)) return overview;
  const size = viewport(width, height, insets), dx = target[2] - target[0], dy = target[3] - target[1];
  // A remote entity can expand the scene by many orders of magnitude. Capping every
  // source at 64 times the overview then leaves ordinary boundary rings below one
  // pixel. Bound only targets whose extent is close to coordinate round-off.
  const coordinateResolution = Math.max(Number.MIN_VALUE, Math.max(...target.map(Math.abs)) * Number.EPSILON * 256);
  const pointLike = Math.max(dx, dy) <= coordinateResolution;
  const maxScale = pointLike ? Math.min(NUMERIC_MAX_SCALE, overview.scale * MAX_FOCUS_MAGNIFICATION) : NUMERIC_MAX_SCALE;
  const minimumFrame = Math.min(size.availableWidth, size.availableHeight) / maxScale;
  const pad = Math.max(Math.max(dx, dy) * .6, minimumFrame / 2);
  const paddedWidth = dx + pad * 2, paddedHeight = dy + pad * 2;
  if (![paddedWidth, paddedHeight].every(value => Number.isFinite(value) && value > 0)) return overview;
  const scale = Math.min(size.availableWidth / paddedWidth, size.availableHeight / paddedHeight, maxScale);
  return centeredView(target, scale, size.centerX, size.centerY);
}

/** A comparison region must never shrink the page below its overview. The
 * ordinary source/evidence focus policy remains unchanged. */
export function cadComparisonFocusView(target: CadCameraBounds, pageBounds: CadCameraBounds, width: number, height: number, insets?:CadCameraInsets): CadView {
  const overview = cadFitView(pageBounds, width, height, insets);
  const focused = cadFocusView(target, pageBounds, width, height, insets);
  return focused.scale < overview.scale ? overview : focused;
}
