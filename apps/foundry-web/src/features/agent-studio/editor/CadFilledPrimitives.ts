import type { CadMatrix } from "./CadInsertTransform";
type FillContext = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "closePath" | "arc" | "fill">;

/** Match Canvas fill rules in local coordinates, including reflected or sheared instances. */
export function cadFilledPrimitiveContains(primitive: unknown[], matrix: CadMatrix, worldX: number, worldY: number): boolean {
  const [a, b, c, d, tx, ty] = matrix;
  const determinant = a*d - b*c;
  if (determinant === 0) return false;
  const x = (d*(worldX-tx) - c*(worldY-ty))/determinant;
  const y = (a*(worldY-ty) - b*(worldX-tx))/determinant;
  if (primitive[0] === "R") {
    const radius = Math.hypot(x - Number(primitive[1]), y - Number(primitive[2]));
    return radius >= Number(primitive[4]) && radius <= Number(primitive[3]);
  }
  if (primitive[0] !== "F") return false;
  const points = primitive[1] as number[];
  let winding = 0;
  for (let end = 0, start = points.length-2; end < points.length; start=end, end+=2) {
    const ax=points[start]!, ay=points[start+1]!, bx=points[end]!, by=points[end+1]!;
    if ((ay > y) === (by > y)) continue;
    const crossing = ax + (y-ay)*(bx-ax)/(by-ay);
    if (crossing > x) winding += by > ay ? 1 : -1;
  }
  return winding !== 0;
}

/** Called after beginPath, with the owning entity's complete affine transform. */
export function cadFillPrimitive(context: FillContext, primitive: unknown[]): boolean {
  if (primitive[0] === "F") {
    const points = primitive[1];
    if (!Array.isArray(points) || points.length < 6 || points.length % 2 !== 0
      || !points.every(p => typeof p === "number" && Number.isFinite(p))) return false;
    context.moveTo(points[0]!, points[1]!);
    for (let i = 2; i < points.length; i += 2) context.lineTo(points[i]!, points[i + 1]!);
    context.closePath(); context.fill(); return true;
  }
  if (primitive[0] === "R") {
    const values = primitive.slice(1);
    if (values.length !== 4 || !values.every(v => typeof v === "number" && Number.isFinite(v))) return false;
    const [x, y, outer, inner] = values as number[];
    if (!(outer! > 0 && inner! >= 0 && inner! < outer!)) return false;
    context.moveTo(x! + outer!, y!); context.arc(x!, y!, outer!, 0, Math.PI * 2); context.closePath();
    if (inner! > 0) {
      context.moveTo(x! + inner!, y!); context.arc(x!, y!, inner!, 0, Math.PI * 2); context.closePath();
    }
    context.fill("evenodd"); return true;
  }
  return false;
}
