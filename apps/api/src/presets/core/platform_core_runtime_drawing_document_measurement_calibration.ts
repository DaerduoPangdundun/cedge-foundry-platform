import type {DrawingDocumentCalibrationDistance, DrawingDocumentCalibrationEvidence, DrawingDocumentIndexRecord,
  DrawingDocumentVectorRecord as DrawingDocumentIndexVector, DrawingDocumentMeasurementUnit, DrawingDocumentPoint, DrawingDocumentScaleContext} from "#shared/applications";
import {pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {DrawingDocumentMeasurementError as Failure, PDF_MEASUREMENT_LIMITS as LIMITS} from "./platform_core_runtime_drawing_document_measurement_contract.js";
import {MeasurementGeometryBudget, measurementPrimitives, pointInsideRoi, primitiveInsideRoi, primitiveIntersectsRoi,
  validateMeasurementRoi, type MeasurementPrimitive} from "./platform_core_runtime_drawing_document_measurement_geometry.js";

export const measurementMetersPerUnit: Record<DrawingDocumentMeasurementUnit, number> = {mm: .001, cm: .01, m: 1, in: .0254, ft: .3048};
function measuredDistance(value: DrawingDocumentCalibrationDistance, rows: Map<string, DrawingDocumentIndexRecord>,
  context: DrawingDocumentScaleContext, budget: MeasurementGeometryBudget) {
  const pagePoints = value.anchors.map(anchor => {
    const row = rows.get(anchor.record.id);
    if (!row || row.ordinal !== anchor.record.ordinal || row.kind !== "vector")
      throw new Failure("invalid_anchor", "Calibration anchors must reference endpoints in the sealed native vector index.");
    measurementPrimitives(row);
    if (row.shape === "bezier" && anchor.pointIndex !== 0 && anchor.pointIndex !== 3 || !row.points[anchor.pointIndex])
      throw new Failure("invalid_anchor", "A Bézier control point cannot be treated as a visible calibration endpoint.");
    const p = row.points[anchor.pointIndex]!;
    if (!pointInsideRoi(p, context.roi)) throw new Failure("anchor_outside_context", "A calibration anchor lies outside its declared scale context.");
    return p;
  }) as [DrawingDocumentPoint, DrawingDocumentPoint];
  const connector: DrawingDocumentIndexVector = {kind: "vector", id: "calibration-connector", ordinal: 0,
    bounds: [0, 0, 0, 0], layer: "", nativeSequence: 0, clipLevel: 0, contextIds: [], quantityEligible: false,
    pathId: "calibration", segmentIndex: 0, shape: "line", points: pagePoints,
    style: {type: "s", stroke: null, fill: null, width: 0, strokeOpacity: 1, fillOpacity: 1, dash: "", lineCap: [], lineJoin: 0, closePath: false, evenOdd: false}};
  if (!primitiveInsideRoi(measurementPrimitives(connector)[0]!, context.roi, budget))
    throw new Failure("anchor_outside_context", "The calibration baseline crosses outside its declared scale context.");
  const pageDistance = Math.hypot(pagePoints[1][0] - pagePoints[0][0], pagePoints[1][1] - pagePoints[0][1]);
  if (pageDistance <= 1e-6) throw new Failure("invalid_anchor", "Calibration needs two distinct native endpoints.");
  if (value.distanceTextRef) {
    const text = rows.get(value.distanceTextRef.id);
    if (!text || text.ordinal !== value.distanceTextRef.ordinal || text.kind !== "text" || !text.text.trim())
      throw new Failure("invalid_distance_text", "The optional dimension annotation must be an original native text record.");
  }
  return {...value, pagePoints, pageDistance};
}
export function validateMeasurementCalibration(context: DrawingDocumentScaleContext, rows: Map<string, DrawingDocumentIndexRecord>,
  frame: {width: number; height: number}, bindingFingerprint: string, budget: MeasurementGeometryBudget): DrawingDocumentCalibrationEvidence {
  validateMeasurementRoi(context.roi, frame, budget);
  const primary = measuredDistance(context.primary, rows, context, budget), secondary = measuredDistance(context.secondary, rows, context, budget);
  const [a, b] = primary.pagePoints, [c, d] = secondary.pagePoints;
  const equal = (p: DrawingDocumentPoint, q: DrawingDocumentPoint) => p[0] === q[0] && p[1] === q[1];
  if (equal(a, c) && equal(b, d) || equal(a, d) && equal(b, c))
    throw new Failure("independent_cross_check_required", "The second known distance must be an independent baseline.");
  const primaryScale = primary.knownDistance * measurementMetersPerUnit[primary.unit] / primary.pageDistance,
    secondaryScale = secondary.knownDistance * measurementMetersPerUnit[secondary.unit] / secondary.pageDistance;
  const difference = Math.abs(primaryScale - secondaryScale) / primaryScale;
  const sin = Math.abs((b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])) / (primary.pageDistance * secondary.pageDistance);
  const angle = Math.asin(Math.min(1, Math.max(0, sin))) * 180 / Math.PI;
  if (angle < LIMITS.minCrossCheckAngleDegrees)
    throw new Failure("independent_cross_check_required", "The second baseline must differ in direction by at least 15 degrees to check uniform scale.");
  if (!Number.isFinite(primaryScale) || primaryScale <= 1e-12 || primaryScale > 1e6 || difference > LIMITS.crossCheckRelativeDifference)
    throw new Failure("calibration_mismatch", "The two known distances disagree with the bounded uniform-scale policy.");
  const geometry = {contextId: context.id, roi: context.roi, primary, secondary,
    uniformScaleAssumptionAcknowledged: true, metersPerPagePoint: primaryScale};
  return {contextId: context.id, roi: context.roi, metersPerPagePoint: primaryScale, outputUnit: primary.unit, primary, secondary,
    crossCheckRelativeDifference: difference, crossCheckAngleDegrees: angle,
    maxCrossCheckRelativeDifference: LIMITS.crossCheckRelativeDifference,
    fingerprint: pdfIndexSha(JSON.stringify(["drawing-document-uniform-calibration.v1", bindingFingerprint, geometry])),
    status: "manually_declared_uniform_candidate"};
}
export function requireSingleMeasurementScale(primitives: MeasurementPrimitive[], selected: DrawingDocumentCalibrationEvidence,
  contexts: DrawingDocumentCalibrationEvidence[], budget: MeasurementGeometryBudget) {
  for (const p of primitives) {
    if (!primitiveInsideRoi(p, selected.roi, budget))
      throw new Failure("outside_scale_context", "The selected geometry crosses outside its calibrated scale context; split the measurement.");
    for (const other of contexts) if (other.contextId !== selected.contextId
      && Math.abs(other.metersPerPagePoint - selected.metersPerPagePoint) / selected.metersPerPagePoint > LIMITS.crossCheckRelativeDifference
      && primitiveIntersectsRoi(p, other.roi))
      throw new Failure("mixed_scale_context", "The selected geometry intersects another declared scale context with a different scale.");
  }
}
