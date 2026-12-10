export interface DrawingDocumentPointAlignment {
  schemaVersion: "drawing-document-point-alignment.v1";
  method: "two-pair-similarity-with-independent-check";
  matrix: [number, number, number, number, number, number];
  scale: number;
  rotationDegrees: number;
  baselines: {primaryPagePoints: number; secondaryPagePoints: number};
  check: {predictedPrimary: [number, number]; residualPagePoints: number; maxResidualPagePoints: number; withinTolerance: boolean};
  requiresHumanReview: true;
  quantityEligible: false;
}

/** Secondary page points -> primary page points. The third pair never participates
 * in fitting. This function is deliberately self-contained so the standalone UI
 * can embed this same compiled function without maintaining another solver. */
export function solveDrawingDocumentPointAlignment(input: unknown): DrawingDocumentPointAlignment {
  const helpers = {
  fail(message: string): never {throw new Error("Invalid drawing alignment: " + message);},
  object(value: unknown, keys: string[]): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return helpers.fail("expected an object");
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key))) return helpers.fail("unexpected or missing fields");
    return record;
  },
  finite(value: unknown, min: number, max: number): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) return helpers.fail("number outside its finite budget");
    return value;
  },
  frame(value: unknown): [number, number] {
    const item = helpers.object(value, ["width", "height"]);
    return [helpers.finite(item.width, Number.MIN_VALUE, 1_000_000), helpers.finite(item.height, Number.MIN_VALUE, 1_000_000)];
  },
  point(value: unknown, dimensions: [number, number]): [number, number] {
    if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)
      || Object.keys(value).length !== 2) return helpers.fail("expected two page coordinates");
    return [helpers.finite(value[0], 0, dimensions[0]), helpers.finite(value[1], 0, dimensions[1])];
  }
  };
  const {fail,object,finite,frame,point}=helpers;
  const data = object(input, ["primaryFrame", "secondaryFrame", "pairs", "maxCheckResidualPagePoints"]);
  const primaryFrame = frame(data.primaryFrame), secondaryFrame = frame(data.secondaryFrame);
  const tolerance = finite(data.maxCheckResidualPagePoints, 0, 100);
  if (!Array.isArray(data.pairs) || data.pairs.length !== 3 || Object.keys(data.pairs).length !== 3
    || [0,1,2].some(index => !Object.hasOwn(data.pairs as unknown[], index))) return fail("exactly three point pairs are required");
  const pairs = data.pairs.map(value => {
    const pair = object(value, ["primary", "secondary"]);
    return {primary: point(pair.primary, primaryFrame), secondary: point(pair.secondary, secondaryFrame)};
  });
  const p0 = pairs[0]!.primary, p1 = pairs[1]!.primary, p2 = pairs[2]!.primary;
  const s0 = pairs[0]!.secondary, s1 = pairs[1]!.secondary, s2 = pairs[2]!.secondary;
  const dx = s1[0]-s0[0], dy = s1[1]-s0[1], px = p1[0]-p0[0], py = p1[1]-p0[1];
  const primaryBaseline = Math.hypot(px, py), secondaryBaseline = Math.hypot(dx, dy);
  if (primaryBaseline < 1 || secondaryBaseline < 1) return fail("fit points must be at least one page point apart");
  for (const [check, fit] of [[p2,p0],[p2,p1],[s2,s0],[s2,s1]] as const) {
    if (Math.hypot(check[0]-fit[0], check[1]-fit[1]) < 1) return fail("the check point must be distinct from both fit points");
  }
  const denominator = dx*dx+dy*dy;
  const a = (px*dx+py*dy)/denominator, b = (py*dx-px*dy)/denominator;
  const scale = Math.hypot(a,b);
  if (!Number.isFinite(scale) || scale < 0.0001 || scale > 1000) return fail("scale outside the comparison budget");
  const e = p0[0]-a*s0[0]+b*s0[1], f = p0[1]-b*s0[0]-a*s0[1];
  const matrix: DrawingDocumentPointAlignment["matrix"] = [a,b,-b,a,e,f];
  if (matrix.some((value,index) => !Number.isFinite(value) || Math.abs(value) > (index < 4 ? 1000 : 1_000_000))
    || a*a+b*b < 1e-8) return fail("matrix outside the comparison budget");
  const predictedPrimary: [number, number] = [a*s2[0]-b*s2[1]+e,b*s2[0]+a*s2[1]+f];
  const residual = Math.hypot(predictedPrimary[0]-p2[0],predictedPrimary[1]-p2[1]);
  if (!Number.isFinite(residual)) return fail("nonfinite check residual");
  return {schemaVersion:"drawing-document-point-alignment.v1", method:"two-pair-similarity-with-independent-check", matrix,
    scale, rotationDegrees:Math.atan2(b,a)*180/Math.PI,
    baselines:{primaryPagePoints:primaryBaseline,secondaryPagePoints:secondaryBaseline},
    check:{predictedPrimary,residualPagePoints:residual,maxResidualPagePoints:tolerance,withinTolerance:residual<=tolerance},
    requiresHumanReview:true,quantityEligible:false};
}
