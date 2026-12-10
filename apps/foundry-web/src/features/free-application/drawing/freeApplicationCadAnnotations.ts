import { cadNativeStationPath, cadNativeReviewPoints, cadSourceEvidencePrimitive, type CadNativeReviewSeed, type CadDrawingAnnotations, type CadEvidencePreview } from "../../agent-studio/editor/CadAnnotationGeometry";
import {cadReviewNativeRow,parseCadReviewDocument,type CadReviewDocument} from "#shared/applications";

const maxResultReferences = 128;
const maxAnnotationRows = 2048;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function json(value: unknown): Record<string, unknown> { try { return record(JSON.parse(String(value))); } catch { return {}; } }
function label(value: unknown, max = 160): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid CAD annotation label."); return value;
}
function ids(value: unknown, max: number): string[] {
  if (!Array.isArray(value) || value.length > max || value.some(v => typeof v !== "string" || !v || v.length > 180)
    || new Set(value).size !== value.length) throw new Error("Invalid CAD annotation references."); return value;
}
function handle(value: unknown): string | undefined { return typeof value === "string" && /^[a-f0-9]{1,16}$/iu.test(value) ? value.toUpperCase() : undefined; }
function number(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
}
function sourceSha(result: Record<string, unknown>): unknown {
  return result.sourceSha256 ?? record(result.page).sourceSha256 ?? record(result.drawing).sourceSha256;
}
/** Optional review derivation must use retained host-authorized result seals, never iframe-supplied native quantities. */
export function assertCadReviewSourceSeals(doc:CadReviewDocument,results:Map<string,Record<string,unknown>>,seals:Map<string,string>):void{
  const parsed=parseCadReviewDocument(doc),fail=():never=>{throw new Error("Review source is outside its sealed native evidence.");};
  for(const snapshot of [parsed.current,...parsed.versions.map(v=>v.snapshot)])for(const mark of snapshot.marks){
    const s=mark.source;if(!s)continue;
    if(s.kind!=="cad"||!s.geometryResultId||!s.geometryRowId||seals.get(s.resultId)!==s.resultSha256||seals.get(s.geometryResultId)!==s.geometryResultSha256)return fail();
    const result=results.get(s.resultId),geometryResult=results.get(s.geometryResultId);
    if(!result||result.ok!==true||result.kind!=="agent_cad"||sourceSha(result)!==parsed.sourceSha256||!geometryResult||geometryResult.ok!==true||geometryResult.kind!=="agent_cad"||sourceSha(geometryResult)!==parsed.sourceSha256
      ||!["measure","boq_candidates"].includes(String(result.operation))&&!(result.operation==="query_evidence"&&result.table==="spec_segments")
      ||geometryResult.operation!=="query_evidence"||geometryResult.table!=="entities"||!Array.isArray(geometryResult.rows))return fail();
    const rows=result.lines??result.rows;if(!Array.isArray(rows))return fail();
    const matching=rows.map(record).filter(row=>(row.segmentId??row.lineId??row.summaryId)===s.rowId);if(matching.length!==1)return fail();
    const row=matching[0]!,native=cadReviewNativeRow(row),geometries=geometryResult.rows.map(record).filter(row=>row.entityId===s.geometryRowId&&handle(row.handle)===s.handle);
    if(!native||native.kind!==mark.kind||native.handle!==s.handle||native.nativeQuantity!==s.nativeQuantity||native.nativeUnit!==s.nativeUnit||geometries.length!==1)return fail();
    const geometryRow=geometries[0]!,seed:CadNativeReviewSeed={kind:native.kind,source:s,geometry:json(geometryRow.geometryJson)};
    if(row.segmentId){if(row.targetEntityId!==geometryRow.entityId||row.targetLayer!==geometryRow.layer)return fail();const start=number(row.startStationRaw),end=number(row.endStationRaw),expected=number(row.targetLengthRaw);
      if(start===null||end===null||expected===null)return fail();seed.startStation=start;seed.endStation=end;seed.expectedLength=expected;}
    if(!cadNativeReviewPoints(seed))return fail();
  }
}
/** Iframe labels/colors are presentation only. Geometry and membership must come from its sealed, same-drawing tool results. */
export function freeApplicationCadAnnotations(value: unknown, results: Map<string, Record<string, unknown>>, expectedSha?: string, resultSeals?: Map<string,string>) {
  const request = record(value), rowsIds = ids(request.resultIds, maxResultReferences), geometryIds = ids(request.geometryResultIds ?? [], maxResultReferences);
  if (!rowsIds.length) throw new Error("CAD annotation source evidence is required.");
  let sha = expectedSha;
  function own(id: string) {
    const result = results.get(id);
    if (!result || result.kind !== "agent_cad" || result.ok !== true) throw new Error("Annotations are outside this application's successful CAD results.");
    const candidateSha = sourceSha(result);
    if (typeof candidateSha !== "string" || !/^[a-f0-9]{64}$/u.test(candidateSha) || sha && candidateSha !== sha)
      throw new Error("CAD annotations and drawing source do not match.");
    sha = candidateSha; return result;
  }
  const rows = new Map<string, Record<string, unknown>>(), rowResults=new Map<string,string>();
  for (const id of rowsIds) {
    const result = own(id);
    if (!(["boq_candidates", "measure"].includes(String(result.operation))
      || result.operation === "query_evidence" && result.table === "spec_segments")) throw new Error("Unsupported CAD annotation evidence.");
    const source = result.lines ?? result.rows;
    if (!Array.isArray(source)) throw new Error("Missing CAD annotation rows.");
    for (const value of source) {
      const row = record(value), key = row.segmentId ?? row.lineId ?? row.summaryId;
      if (typeof key !== "string") continue;
      if (rows.has(key) && JSON.stringify(rows.get(key)) !== JSON.stringify(row)) throw new Error("Conflicting CAD annotation membership.");
      rows.set(key, row);if(!rowResults.has(key))rowResults.set(key,id);
    }
    if (rows.size > maxAnnotationRows) throw new Error("Too many CAD annotations. Narrow the source scope.");
  }
  const geometries = new Map<string, Record<string, unknown>>(), geometryResults=new Map<string,string>();
  for (const id of geometryIds) {
    const result = own(id);
    if (result.operation !== "query_evidence" || result.table !== "entities" || !Array.isArray(result.rows)) throw new Error("Unsupported CAD source geometry.");
    for (const value of result.rows) {
      const row = record(value), h = handle(row.handle);
      if (!h) continue;
      const old = geometries.get(h);
      if (old && (old.entityId !== row.entityId || old.geometryJson !== row.geometryJson)) throw new Error("Ambiguous CAD source handle.");
      geometries.set(h, row);if(!geometryResults.has(h))geometryResults.set(h,id);
    }
    if (geometries.size > 10000) throw new Error("Too much CAD source geometry. Narrow the source scope.");
  }
  if (!Array.isArray(request.groups) || !request.groups.length || request.groups.length > maxAnnotationRows) throw new Error("Invalid CAD annotation groups.");
  const groups = new Set<string>(), assigned = new Set<string>(), annotations: CadDrawingAnnotations = {
    marks: [], hiddenGroupIds: ids(request.hiddenGroupIds ?? [], maxAnnotationRows), focusIds: ids(request.focusIds ?? [], maxAnnotationRows),
    labels: { unmapped: label(record(request.labels).unmapped), blocked: label(record(request.labels).blocked) }
  };
  const selectedGeometry = new Map<string, Record<string, unknown>>();
  function reviewSeed(rowId:string,row:Record<string,unknown>,h:string):CadNativeReviewSeed|undefined{
    const native=cadReviewNativeRow(row),geometryRow=geometries.get(h),resultId=rowResults.get(rowId),geometryResultId=geometryResults.get(h);
    const resultSha256=resultId&&resultSeals?.get(resultId),geometryResultSha256=geometryResultId&&resultSeals?.get(geometryResultId);
    if(!native||native.handle!==h||!geometryRow||typeof geometryRow.entityId!=="string"||!resultId||!geometryResultId
      ||!resultSha256||!/^[a-f0-9]{64}$/u.test(resultSha256)||!geometryResultSha256||!/^[a-f0-9]{64}$/u.test(geometryResultSha256))return undefined;
    const geometry=json(geometryRow.geometryJson),seed:CadNativeReviewSeed={kind:native.kind,source:{kind:"cad",resultId,resultSha256,rowId,handle:h,
      nativeQuantity:native.nativeQuantity,nativeUnit:native.nativeUnit,geometryResultId,geometryResultSha256,geometryRowId:geometryRow.entityId},geometry};
    if(row.segmentId){if(geometryRow.entityId!==row.targetEntityId||geometryRow.layer!==row.targetLayer)return undefined;
      const start=number(row.startStationRaw),end=number(row.endStationRaw),expected=number(row.targetLengthRaw);
      if(start===null||end===null||expected===null)return undefined;seed.startStation=start;seed.endStation=end;seed.expectedLength=expected;}
    return cadNativeReviewPoints(seed) ? seed : undefined;
  }
  for (const entry of request.groups) {
    const group = record(entry), id = label(group.id, 180), groupLabel = label(group.label);
    if (groups.has(id) || typeof group.color !== "string" || !/^#[a-f0-9]{6}$/iu.test(group.color)) throw new Error("Invalid CAD annotation color or identity.");
    groups.add(id);
    for (const rowId of ids(group.recordIds, maxAnnotationRows)) {
      const row = rows.get(rowId); if (!row || assigned.has(rowId)) throw new Error("CAD annotation membership is outside its source results."); assigned.add(rowId);
      if (row.segmentId) {
        const evidence = json(row.evidenceJson), h = handle(evidence.targetHandle);
        if (!h || evidence.sourceDrawingSha256 !== sha || !["candidate_segment", "blocked_target"].includes(String(row.rowKind)))
          throw new Error("Invalid native CAD segment provenance.");
        const geometryRow = geometries.get(h), geometry = json(geometryRow?.geometryJson);
        const aligned = geometryRow?.entityId === row.targetEntityId && geometryRow?.layer === row.targetLayer;
        const start = number(row.startStationRaw), end = number(row.endStationRaw), length = number(row.targetLengthRaw), blocked = row.rowKind === "blocked_target";
        const path = aligned && !blocked && start !== null && end !== null && length !== null ? cadNativeStationPath(geometry, start, end, length) : null;
        if (aligned) selectedGeometry.set(h, geometryRow!);
        annotations.marks.push({ id: rowId, groupId: id, color: group.color, handle: h, label: groupLabel,
          ...(reviewSeed(rowId,row,h) ? {reviewSeed:reviewSeed(rowId,row,h)} : {}),
          stationBased: !blocked, ...(path ? { path } : {}), ...(start !== null ? { startStation: start } : {}),
          ...(end !== null ? { endStation: end } : {}), ...(blocked ? { blocked: true } : {}) });
      } else {
        const source = row.sourceHandles ?? (() => { try { return JSON.parse(String(row.evidenceEntityIdsJson)); } catch { return []; } })();
        if (!Array.isArray(source)) throw new Error("Invalid CAD group membership.");
        for (const value of source) {
          const h = handle(value) ?? (typeof value === "string" ? handle(value.split(":").at(-1)) : undefined);
          if (h) {const seed=reviewSeed(rowId,row,h);annotations.marks.push({ id: rowId, groupId: id, color: group.color, handle: h, label: groupLabel,...(seed ? {reviewSeed:seed} : {}) });}
        }
      }
    }
  }
  if (annotations.hiddenGroupIds.some(id => !groups.has(id)) || annotations.focusIds.some(id => !assigned.has(id))) throw new Error("CAD annotation selection is outside its groups.");
  const layers: string[] = [], model: CadEvidencePreview["scene"]["model"] = [];
  for (const [h, row] of selectedGeometry) {
    // Definition-space fragments have no independent model-space placement authority.
    if (row.containerType !== "layout" || row.containerName !== "Model") continue;
    const primitive = cadSourceEvidencePrimitive(json(row.geometryJson)); if (!primitive) continue;
    const layer = String(row.layer); let index = layers.indexOf(layer); if (index < 0) { index = layers.length; layers.push(layer); }
    model.push([h, String(row.entityType), index, 7, primitive]);
  }
  return { annotations, sourceSha256: sha!, scene: { version: "cad-scene.v1" as const, layers, model, blocks: [] as [] },
    groupCount: groups.size, recordCount: assigned.size, blockedCount: annotations.marks.filter(m => m.blocked).length,
    unavailableCount: annotations.marks.filter(m => m.stationBased && !m.path).length };
}
