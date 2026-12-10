import type { CadModelComponent } from "./cadModelingContracts";
import { cadCopyTransform, cadTransformMatrix, cadValidTransform } from "./cadObjectTransform";
import type { CadSketchPoint } from "./cadSketchGeometry";

export type CadDraftCircle = { center: CadSketchPoint; radius: number; base: number; height: number; radialScale: number; verticalScale: number };

/** Exact horizontal section of a real, centred native cylinder. A tilted
 * cylinder or nonuniform XY scale is not silently treated as a circle. */
export function cadDraftCircle(component: CadModelComponent): CadDraftCircle | null {
  if (component.kind !== "primitive" || component.primitive !== "cylinder" || !Number.isFinite(component.radius) || !Number.isFinite(component.depth)
    || !(component.radius! > 0) || !(component.depth! > 0)) return null;
  const transform = cadCopyTransform(component.transform);
  if (!cadValidTransform(transform)) return null;
  const [radialScale, yScale, verticalScale] = transform.scale;
  const roundoff = Number.EPSILON * 64;
  if (Math.abs(radialScale - yScale) > Math.max(radialScale, yScale) * roundoff) return null;
  const matrix = cadTransformMatrix(transform).elements;
  if (Math.abs(matrix[2]!) > radialScale * roundoff || Math.abs(matrix[6]!) > yScale * roundoff) return null;
  const radius = component.radius! * radialScale, height = component.depth! * verticalScale;
  return { center: [transform.location[0], transform.location[1]], radius, height, base: transform.location[2] - height / 2, radialScale, verticalScale };
}
