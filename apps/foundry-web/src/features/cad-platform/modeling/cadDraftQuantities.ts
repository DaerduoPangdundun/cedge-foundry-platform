import { Vector3 } from "three";
import type { CadModelComponent, CadWall } from "./cadModelingContracts";
import { cadTransformMatrix, cadValidTransform } from "./cadObjectTransform";
import { cadSketchFootprint, cadSketchWallOpeningsValid, cadSketchOutline, cadSketchValidation, type CadSketchPoint } from "./cadSketchGeometry";
import { cadDraftCircle } from "./cadDraftCircle";

export type CadDraftQuantities =
  | { ok: true; basis: "gross-plan-geometry"; areaM2: number; perimeterM: number; centerlineLengthM?: number }
  | { ok: false; reason: "unsupported-component" | "invalid-geometry" | "non-horizontal" };

/** Geometric drafting quantities, not a professional BoQ. Openings are not deducted.
 * Quantities include the object's authored transform; tilted profiles are never
 * silently flattened into a smaller apparent area. No solid volume is inferred.
 */
export function cadDraftQuantities(component: CadModelComponent): CadDraftQuantities {
  if (component.kind === "primitive") {
    const circle = cadDraftCircle(component);
    if (!circle) return { ok: false, reason: "unsupported-component" };
    const areaM2 = Math.PI * circle.radius ** 2;
    const perimeterM = 2 * Math.PI * circle.radius;
    if (!(areaM2 > 0) || !Number.isFinite(areaM2) || !Number.isFinite(perimeterM)) {
      return { ok: false, reason: "invalid-geometry" };
    }
    return { ok: true, basis: "gross-plan-geometry", areaM2, perimeterM };
  }
  const points = cadSketchFootprint(component);
  if (cadSketchValidation(points) || component.kind === "slab" && (!(component.width > 0) || !(component.depth > 0)) || !Number.isFinite(component.base) || component.transform && !cadValidTransform(component.transform)) {
    return { ok: false, reason: "invalid-geometry" };
  }
  // Work in the drawing plane relative to one vertex, before applying scale and rotation.
  const matrix = cadTransformMatrix(component.transform).setPosition(0, 0, 0);
  const [originX, originY] = points[0]!;
  const transformOffset = ([x, y]: CadSketchPoint) => new Vector3(x, y, 0).applyMatrix4(matrix);
  const transformed = points.map(([x, y]) => transformOffset([x - originX, y - originY]));
  if (transformed.some(point => ![point.x, point.y, point.z].every(Number.isFinite))) return { ok: false, reason: "invalid-geometry" };
  const extent = Math.max(1, ...transformed.map(point => point.distanceTo(transformed[0]!)));
  if (transformed.some(point => Math.abs(point.z - transformed[0]!.z) > extent * 1e-10)) return { ok: false, reason: "non-horizontal" };
  let twiceArea = 0, correction = 0, perimeterM = 0;
  for (let index = 0; index < transformed.length; index++) {
    const a = transformed[index]!, b = transformed[(index + 1) % transformed.length]!;
    perimeterM += a.distanceTo(b);
    const term = a.x * b.y - b.x * a.y;
    const corrected = term - correction, sum = twiceArea + corrected;
    correction = (sum - twiceArea) - corrected; twiceArea = sum;
  }
  const areaM2 = Math.abs(twiceArea) / 2;
  if (!(areaM2 > 0) || !Number.isFinite(areaM2) || !Number.isFinite(perimeterM)) return { ok: false, reason: "invalid-geometry" };
  if (component.kind === "wall") {
    const [start, end] = cadSketchOutline(component);
    const centerlineLengthM = transformOffset([end![0] - start![0], end![1] - start![1]]).length();
    return { ok: true, basis: "gross-plan-geometry", areaM2, perimeterM, centerlineLengthM };
  }
  return { ok: true, basis: "gross-plan-geometry", areaM2, perimeterM };
}

/** Areas on the plane of one long wall face, excluding the thickness faces and reveals. */
export function cadDraftWallFaceQuantities(wall:CadWall){
  const openings=wall.openings??[];
  const dx=wall.end[0]-wall.start[0],dy=wall.end[1]-wall.start[1];
  const length=Math.hypot(dx,dy);
  if(!(wall.height>0)||!(length>0)||!cadSketchWallOpeningsValid(wall)||wall.transform&&!cadValidTransform(wall.transform))return;
  const matrix=cadTransformMatrix(wall.transform).setPosition(0,0,0);
  const tangent=new Vector3(dx/length,dy/length,0).applyMatrix4(matrix);
  const vertical=new Vector3(0,0,1).applyMatrix4(matrix);
  const faceScale=tangent.cross(vertical).length();
  const grossM2=length*wall.height*faceScale;
  const openingM2=openings.reduce((total,opening)=>total+opening.width*opening.height,0)*faceScale;
  if(!Number.isFinite(grossM2)||!Number.isFinite(openingM2)||grossM2<=0||openingM2>grossM2)return;
  return {grossM2,openingM2,netM2:grossM2-openingM2};
}
