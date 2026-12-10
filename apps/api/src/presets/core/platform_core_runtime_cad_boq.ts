import { createHash } from "node:crypto";
import { cadBoqQuantityInterpretation, cadBoqUnknownQuantitySemantics, nativeSegmentMeasurementInstruction } from "./platform_core_runtime_cad_boq_measurement_basis.js";
import type { NativeSegmentSpecKind } from "./platform_core_runtime_cad_boq_measurement_basis.js";

type Row = Record<string, unknown>;
export interface CadBoqPage {
  rows: Row[];
  page?: { offset: number; returnedRows: number; totalRows: number; nextOffset: number | null; snapshotId: string; sourceSha256?: string };
}

/** Reads every native segment page before aggregating quantities. No geometry or approval inference. */
export async function readCadBoqCandidates(fetch: (offset: number, snapshot?: string) => Promise<CadBoqPage>) {
  const {rows,snapshotId,sourceSha256}=await readCadBoqSourceRows(fetch);
  return aggregateCadBoqSegments(rows,snapshotId,sourceSha256);
}

export async function readCadBoqSourceRows(
  fetch: (offset: number, snapshot?: string) => Promise<CadBoqPage>,
  options: { rowSourceBinding?: "evidenceJson" | "drawingSourceSha256" | "drawingId" } = {}
) {
  const rows: Row[] = [];
  let snapshot: string | undefined, sourceSha256: string | undefined, total: number | undefined, offset = 0;
  for (;;) {
    const result = await fetch(offset, snapshot), page = result.page;
    if (!page || !page.snapshotId || page.offset !== offset || page.returnedRows !== result.rows.length
      || !Number.isSafeInteger(page.totalRows) || page.totalRows < 0
      || (snapshot !== undefined && snapshot !== page.snapshotId)
      || (total !== undefined && total !== page.totalRows)
      || offset + result.rows.length > page.totalRows
      || (!result.rows.length && offset < page.totalRows)) throw new Error("Incomplete or inconsistent CAD BoQ source pages");
    if (typeof page.sourceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(page.sourceSha256))
      throw new Error("CAD BoQ source page is missing a valid source SHA256; the connector must publish source-bound pages");
    if (sourceSha256 !== undefined && sourceSha256 !== page.sourceSha256)
      throw new Error("CAD BoQ source SHA256 changed between pages");
    for (const row of result.rows) {
      // Native INSERT ownership rows carry a drawing ID; the governed page
      // supplies the full source SHA and is pinned across all continuations.
      if (options.rowSourceBinding === "drawingId") {
        if (row.drawingId !== `cad-drawing:${page.sourceSha256.slice(0,32)}`)
          throw new Error("CAD BoQ row drawing identity does not match its source page");
        continue;
      }
      const rowSha256 = options.rowSourceBinding === "drawingSourceSha256"
        ? row.drawingSourceSha256
        : (JSON.parse(text(row, "evidenceJson")) as Row).sourceDrawingSha256;
      if (rowSha256 !== page.sourceSha256)
        throw new Error("CAD BoQ row source SHA256 does not match its source page");
    }
    snapshot = page.snapshotId; sourceSha256 = page.sourceSha256; total = page.totalRows;
    rows.push(...result.rows);
    offset += result.rows.length;
    const next = offset < total ? offset : null;
    if (page.nextOffset !== next) throw new Error("Inconsistent CAD BoQ continuation");
    if (next === null) break;
  }
  return {rows,snapshotId:snapshot!,sourceSha256:sourceSha256!};
}

function text(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing CAD BoQ ${key}`);
  return value;
}
function quantity(row: Row, key: string): number {
  const raw = row[key];
  if (raw === null || raw === undefined || (typeof raw === "string" && !raw.trim())) throw new Error(`Unknown CAD BoQ ${key}`);
  if (typeof raw !== "string" && typeof raw !== "number") throw new Error(`Invalid CAD BoQ ${key}`);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid CAD BoQ ${key}`);
  return value;
}

type CadBoqBlockedSegment = {
  sourceTable: "spec_segments";
  rowKind: "blocked_target" | "candidate_segment"; segmentId: string; targetEntityId: string; sourceLayer: string;
  reason: string; candidateQuantity: null; approvedQuantity: null;
  quantityStatus?: "source_unit_unresolved"; unit?: null; quantityUnit?: null;
  sourceSpecificationUnit?: string; unitSource?: "unknown"; specKind?: NativeSegmentSpecKind;
  valuePrimary?: string | number; valueSecondary?: string | number | null;
  candidateLengthRaw?: string | number; startStationRaw?: string | number; endStationRaw?: string | number; targetLengthRaw?: string | number;
  targetHandle?: string | null; sourceHandles?: string[];
  normalizationAvailable?: false; requiresHumanReview?: true; pricingEligible?: false;
};

function unresolvedSegment(row: Row, evidence: Row, kind: NativeSegmentSpecKind): CadBoqBlockedSegment {
  // Native nulls are intentionally encoded as empty preview cells. Missing,
  // partially populated or malformed normalized columns remain contract errors.
  const normalizedFields = ["candidateLengthNormalizedM", "startStationNormalizedM", "endStationNormalizedM", "targetLengthNormalizedM",
    "candidateStraightDuctSurfaceAreaM2"];
  for (const key of normalizedFields) {
    if (!Object.hasOwn(row, key) || (row[key] !== "" && row[key] !== null))
      throw new Error(`Inconsistent CAD BoQ unresolved-unit ${key}`);
  }
  for (const key of ["candidateLengthRaw", "startStationRaw", "endStationRaw", "targetLengthRaw"]) quantity(row, key);
  const targetHandle = typeof evidence.targetHandle === "string" && evidence.targetHandle.trim() ? evidence.targetHandle : null;
  return {
    sourceTable: "spec_segments", rowKind: "candidate_segment", segmentId: text(row, "segmentId"), targetEntityId: text(row, "targetEntityId"), sourceLayer: text(row, "targetLayer"),
    reason: "source_unit_unresolved", quantityStatus: "source_unit_unresolved", candidateQuantity: null, approvedQuantity: null,
    unit: null, quantityUnit: null, sourceSpecificationUnit: text(row, "unit"), unitSource: "unknown", specKind: kind,
    valuePrimary: row.valuePrimary as string | number, valueSecondary: kind === "section_size" ? row.valueSecondary as string | number : null,
    candidateLengthRaw: row.candidateLengthRaw as string | number, startStationRaw: row.startStationRaw as string | number,
    endStationRaw: row.endStationRaw as string | number, targetLengthRaw: row.targetLengthRaw as string | number,
    targetHandle, sourceHandles: targetHandle ? [targetHandle] : [], normalizationAvailable: false, requiresHumanReview: true, pricingEligible: false
  };
}

function validateUnresolvedIntervals(siblings: Row[]): void {
  siblings.sort((a, b) => Number(a.startStationRaw) - Number(b.startStationRaw));
  const targetLength = quantity(siblings[0]!, "targetLengthRaw");
  // This checks native interval metadata only; no scale or quantity is derived.
  const tolerance = Math.max(1, targetLength) * Number.EPSILON * 32;
  let end = 0;
  for (const row of siblings) {
    const start = quantity(row, "startStationRaw"), next = quantity(row, "endStationRaw");
    if (quantity(row, "targetLengthRaw") !== targetLength || start < end - tolerance || next < start
      || next > targetLength + tolerance || Math.abs(next - start - quantity(row, "candidateLengthRaw")) > tolerance)
      throw new Error("Overlapping or inconsistent CAD BoQ native raw intervals");
    end = next;
  }
}
function sum(values: number[]): number {
  const result = values.reduce((total, value) => total + Math.round(value * 1e6), 0);
  if (!Number.isSafeInteger(result)) throw new Error("CAD BoQ quantity overflow");
  return result / 1e6;
}

export function aggregateCadBoqSegments(rows: Row[], snapshotId: string, expectedSourceSha256?: string) {
  if (expectedSourceSha256 !== undefined && !/^[a-f0-9]{64}$/.test(expectedSourceSha256))
    throw new Error("Invalid CAD BoQ source SHA256");
  const seen = new Set<string>(), targets = new Map<string, Row[]>(), unresolvedTargets = new Map<string, Row[]>(), groups = new Map<string, Row[]>();
  const nativeBlockedTargets = new Set<string>(), blocked: CadBoqBlockedSegment[] = [];
  let sourceSha256: string | null = expectedSourceSha256 ?? null;
  for (const row of rows) {
    const id = text(row, "segmentId"), target = text(row, "targetEntityId"), layer = text(row, "targetLayer");
    if (seen.has(id)) throw new Error("Duplicate CAD BoQ segment identity");
    seen.add(id);
    const evidence = JSON.parse(text(row, "evidenceJson")) as Row;
    const sha = text(evidence, "sourceDrawingSha256");
    if (!/^[a-f0-9]{64}$/.test(sha) || (sourceSha256 && sha !== sourceSha256)) throw new Error("Mixed CAD BoQ drawing evidence");
    sourceSha256 = sha;
    if (row.automaticPromotionAllowed !== false && row.automaticPromotionAllowed !== "false") throw new Error("Unexpected CAD BoQ promotion authority");
    if (row.rowKind === "blocked_target") {
      blocked.push({sourceTable: "spec_segments", rowKind: row.rowKind, segmentId: id, targetEntityId: target, sourceLayer: layer, reason: text(row, "disposition"), candidateQuantity: null, approvedQuantity: null});
      nativeBlockedTargets.add(target);
      continue;
    }
    if (row.rowKind !== "candidate_segment") throw new Error("Unknown CAD BoQ row kind");
    const kind = text(row, "specKind");
    if (kind !== "section_size" && kind !== "diameter_nominal" && kind !== "diameter_external") throw new Error("Unsupported CAD BoQ specification kind");
    quantity(row, "valuePrimary");
    if (kind === "section_size") quantity(row, "valueSecondary");
    if (evidence.unitSource === "unknown") {
      blocked.push(unresolvedSegment(row, evidence, kind));
      unresolvedTargets.set(target, [...(unresolvedTargets.get(target) ?? []), row]);
      continue;
    }
    quantity(row, "candidateLengthNormalizedM");
    quantity(row, "startStationNormalizedM"); quantity(row, "endStationNormalizedM"); quantity(row, "targetLengthNormalizedM");
    if (kind === "section_size") quantity(row, "candidateStraightDuctSurfaceAreaM2");
    const key = JSON.stringify([layer, kind, Number(row.valuePrimary), kind === "section_size" ? Number(row.valueSecondary) : null, text(row, "unit")]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
    targets.set(target, [...(targets.get(target) ?? []), row]);
  }
  for (const target of nativeBlockedTargets) if (targets.has(target) || unresolvedTargets.has(target))
    throw new Error("Blocked CAD target also has candidate segments");
  for (const [target, siblings] of unresolvedTargets) {
    if (targets.has(target)) throw new Error("Inconsistent CAD BoQ target normalization");
    validateUnresolvedIntervals(siblings);
  }
  for (const siblings of targets.values()) {
    siblings.sort((a, b) => Number(a.startStationNormalizedM) - Number(b.startStationNormalizedM));
    let end = 0;
    const targetLength = quantity(siblings[0]!, "targetLengthNormalizedM");
    for (const row of siblings) {
      const start = quantity(row, "startStationNormalizedM"), next = quantity(row, "endStationNormalizedM");
      if (quantity(row, "targetLengthNormalizedM") !== targetLength || start < end - 0.000003 || next < start
        || next > targetLength + 0.00001 || Math.abs(next - start - quantity(row, "candidateLengthNormalizedM")) > 0.000003)
        throw new Error("Overlapping or inconsistent CAD BoQ native intervals");
      end = next;
    }
  }
  const lines = [...groups.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, segments]) => {
    const first = segments[0]!, duct = first.specKind === "section_size";
    const specKind = first.specKind as NativeSegmentSpecKind;
    return {
      lineId: `boq-candidate:${createHash("sha256").update(snapshotId + key).digest("hex").slice(0, 24)}`,
      sourceLayer: first.targetLayer, specKind,
      specification: duct ? `${Number(first.valuePrimary)}×${Number(first.valueSecondary)} ${first.unit}` : `${specKind === "diameter_external" ? "De" : "DN"}${Number(first.valuePrimary)} ${first.unit}`,
      sourceSpecificationUnit: text(first, "unit"), quantityUnit: duct ? "m²" : "m",
      unit: duct ? "m²" : "m", candidateQuantity: sum(segments.map(row => quantity(row, duct ? "candidateStraightDuctSurfaceAreaM2" : "candidateLengthNormalizedM"))),
      candidateLengthM: sum(segments.map(row => quantity(row, "candidateLengthNormalizedM"))),
      approvedQuantity: null, quantityStatus: "candidate_review_required", approvedQuantityDisplay: "未确认",
      material: null, connectionMethod: null, installationScopeConfirmed: false,
      segmentCount: segments.length, sourceEntityCount: new Set(segments.map(row => row.targetEntityId)).size,
      segmentIds: segments.map(row => row.segmentId).sort(),
      midpointBoundarySegments: segments.filter(row => row.boundaryMethod === "midpoint_between_adjacent_different_spec_annotations").length
    };
  });
  const quantityInterpretation = {scope: "complete_native_candidate_table", candidateLineCount: lines.length,
    ...cadBoqQuantityInterpretation(rows, lines.map(line => line.specKind))};
  const layerCounts = new Map<string, {candidateLineCount: number; candidateSegmentCount: number; blockedTargets: Set<string>}>();
  const layerCount = (layer: string) => {
    let count = layerCounts.get(layer);
    if (!count) { count = {candidateLineCount: 0, candidateSegmentCount: 0, blockedTargets: new Set<string>()}; layerCounts.set(layer, count); }
    return count;
  };
  for (const line of lines) {
    const count = layerCount(String(line.sourceLayer));
    count.candidateLineCount++; count.candidateSegmentCount += line.segmentCount;
  }
  for (const entry of blocked) layerCount(entry.sourceLayer).blockedTargets.add(entry.targetEntityId);
  const blockedScope = {
    countUnit: "target", blockedTargetCount: new Set(blocked.map(entry => entry.targetEntityId)).size,
    blockedRecordCount: blocked.length, blockedQuantity: null, unannotatedQuantity: null,
    nativeBlockedTargetCount: nativeBlockedTargets.size, sourceUnitUnresolvedTargetCount: unresolvedTargets.size,
    sourceUnitUnresolvedSegmentCount: [...unresolvedTargets.values()].reduce((count, siblings) => count + siblings.length, 0),
    unknownQuantitySemantics: cadBoqUnknownQuantitySemantics,
    layerCoverage: "complete_native_candidate_table",
    bySourceLayer: [...layerCounts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sourceLayer, count]) => ({
      sourceLayer, candidateLineCount: count.candidateLineCount, candidateSegmentCount: count.candidateSegmentCount,
      blockedTargetCount: count.blockedTargets.size
    })), wholeLayerAbsenceEstablished: false
  };
  return {
    schema: "cad-boq-segment-candidates-v1", snapshotId, sourceSha256,
    sourceTable: "spec_segments", sourceRowsRead: rows.length, sourceTableReadComplete: true,
    quantityInterpretation, blockedScope, lines, blocked, approvedQuantity: null, approvedQuantityDisplay: "未确认",
    drawingBoqComplete: false, unassignedQuantity: null, automaticPromotionAllowed: false,
    coverage: "Complete native segment table only; unannotated geometry, equipment, fittings, insulation and installation scope are not established.",
    instruction: "Use candidateQuantity as a candidate subtotal only. " + cadBoqUnknownQuantitySemantics.instruction
      + " Empty lines do not establish an installed quantity. spec_segments.unit describes specification values; lines[].quantityUnit (legacy unit) describes the derived quantity. "
      + nativeSegmentMeasurementInstruction + " Unit sources are native declarations or inference, not independently confirmed calibration. "
      + "Annotation association and station boundaries remain candidates. A blocked target does not establish that its whole source layer is absent. "
      + "Candidate segments with unresolved drawing units remain in blocked with quantityStatus=source_unit_unresolved, candidateQuantity=null and pricingEligible=false. Their raw stations and specification units do not authorize conversion to m or m². "
      + "Query spec_segments by evidenceId using segmentIds for source details."
  };
}
