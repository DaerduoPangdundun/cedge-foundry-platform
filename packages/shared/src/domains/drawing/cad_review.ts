/** User-authored review geometry. It never replaces sealed parser quantities or CAD entities. */
export type CadReviewPoint = [number, number];
export type CadReviewKind = "length" | "area" | "count" | "note";
export type CadReviewCategory = {id: string; name: string; kind: CadReviewKind; color: string; hidden?: boolean};
/** A locator into immutable tool results, never an editable parser quantity. The host validates its seals and row. */
export type CadReviewSource = {kind: "cad" | "document"; resultId: string; resultSha256: string; rowId: string;
  handle?: string; pageNumber?: number; pageFingerprint?: string; nativeQuantity: string | null; nativeUnit: string;
  geometryResultId?: string; geometryResultSha256?: string; geometryRowId?: string};
export type CadReviewCoordinateFrame = {coordinateSystem: "page-points-y-up"; pageNumber: number; pageFingerprint: string;
  width: number; height: number; rotation: 0 | 90 | 180 | 270; cropBox: [number, number, number, number]};
export type CadReviewMark = {id: string; categoryId: string; kind: CadReviewKind; points: CadReviewPoint[]; text: string; tags: string[]; source?: CadReviewSource};
export type CadReviewCalibration = {points: [CadReviewPoint, CadReviewPoint]; distanceMeters: number};
export type CadReviewSnapshot = {categories: CadReviewCategory[]; marks: CadReviewMark[]; calibration?: CadReviewCalibration};
export type CadReviewDocument = {schemaVersion: 1; sourceSha256: string; coordinateFrame?: CadReviewCoordinateFrame; current: CadReviewSnapshot;
  versions: Array<{id: string; name: string; createdAt: string; snapshot: CadReviewSnapshot}>};
export const CAD_REVIEW_LIMITS = {marks: 200, categories: 48, pointsPerMark: 256, totalPoints: 4000, versions: 6, bytes: 96000} as const;
const kinds = new Set<CadReviewKind>(["length", "area", "count", "note"]);
const fail = (): never => {throw new Error("Invalid or oversized CAD review drawing.");};
function object(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !fields.includes(key))) return fail();
  return result;
}
function string(value: unknown, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || required && !value.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) return fail();
  return value;
}
function point(value: unknown): CadReviewPoint {
  if (!Array.isArray(value) || value.length !== 2 || value.some(p => typeof p !== "number" || !Number.isFinite(p) || Math.abs(p) > 1e12)) return fail();
  return [value[0] as number, value[1] as number];
}
/** Strict, bounded validation is used at both the iframe bridge and durable task boundary. */
export function parseCadReviewDocument(value: unknown, expectedSourceSha256?: string): CadReviewDocument {
  let bytes: number;
  try {bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;} catch {return fail();}
  if (bytes > CAD_REVIEW_LIMITS.bytes) return fail();
  const doc = object(value, ["schemaVersion", "sourceSha256", "coordinateFrame", "current", "versions"]);
  if (doc.schemaVersion !== 1 || typeof doc.sourceSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(doc.sourceSha256)
    || expectedSourceSha256 !== undefined && doc.sourceSha256 !== expectedSourceSha256) return fail();
  let coordinateFrame: CadReviewCoordinateFrame | undefined;
  const sha = (value: unknown): string => {if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) return fail();return value;};
  if (doc.coordinateFrame !== undefined) {
    const frame = object(doc.coordinateFrame, ["coordinateSystem", "pageNumber", "pageFingerprint", "width", "height", "rotation", "cropBox"]);
    if (frame.coordinateSystem !== "page-points-y-up" || !Number.isSafeInteger(frame.pageNumber) || Number(frame.pageNumber) < 1 || Number(frame.pageNumber) > 10000
      || typeof frame.width !== "number" || typeof frame.height !== "number" || ![frame.width, frame.height].every(n => Number.isFinite(n) && n > 0 && n <= 144000)
      || ![0,90,180,270].includes(Number(frame.rotation)) || typeof frame.rotation !== "number"
      || !Array.isArray(frame.cropBox) || frame.cropBox.length !== 4 || frame.cropBox.some(n => typeof n !== "number" || !Number.isFinite(n) || Math.abs(n)>144000)
      || frame.cropBox[2] <= frame.cropBox[0] || frame.cropBox[3] <= frame.cropBox[1]) return fail();
    coordinateFrame = {coordinateSystem:"page-points-y-up",pageNumber: Number(frame.pageNumber),pageFingerprint:sha(frame.pageFingerprint),
      width:frame.width,height:frame.height,rotation:frame.rotation as CadReviewCoordinateFrame["rotation"],cropBox:[...frame.cropBox] as CadReviewCoordinateFrame["cropBox"]};
  }
  function source(value: unknown): CadReviewSource {
    const input=object(value,["kind","resultId","resultSha256","rowId","handle","pageNumber","pageFingerprint","nativeQuantity","nativeUnit","geometryResultId","geometryResultSha256","geometryRowId"]);
    if (!["cad","document"].includes(String(input.kind))) return fail();
    const result:CadReviewSource={kind:input.kind as CadReviewSource["kind"],resultId:string(input.resultId,200,true),resultSha256:sha(input.resultSha256),
      rowId:string(input.rowId,200,true),nativeQuantity:input.nativeQuantity===null ? null : string(input.nativeQuantity,128,true),nativeUnit:string(input.nativeUnit,32)};
    if (result.nativeQuantity!==null && !/^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/u.test(result.nativeQuantity)) return fail();
    if(input.handle!==undefined){if(typeof input.handle!=="string" || !/^[a-f0-9]{1,16}$/iu.test(input.handle))return fail();result.handle=input.handle.toUpperCase();}
    if(result.kind==="cad" && (!result.handle || input.pageNumber!==undefined || input.pageFingerprint!==undefined || coordinateFrame))return fail();
    if(result.kind==="document"){
      if(!coordinateFrame || input.pageNumber!==coordinateFrame.pageNumber || input.pageFingerprint!==coordinateFrame.pageFingerprint || input.handle!==undefined)return fail();
      result.pageNumber=coordinateFrame.pageNumber;result.pageFingerprint=coordinateFrame.pageFingerprint;
    }
    const geometry=[input.geometryResultId,input.geometryResultSha256,input.geometryRowId];
    if(geometry.some(v=>v!==undefined)){
      if(geometry.some(v=>v===undefined))return fail();
      result.geometryResultId=string(input.geometryResultId,200,true);result.geometryResultSha256=sha(input.geometryResultSha256);result.geometryRowId=string(input.geometryRowId,200,true);
    }
    return result;
  }
  let totalPoints = 0;
  function snapshot(value: unknown): CadReviewSnapshot {
    const input = object(value, ["categories", "marks", "calibration"]);
    if (!Array.isArray(input.categories) || input.categories.length > CAD_REVIEW_LIMITS.categories
      || !Array.isArray(input.marks) || input.marks.length > CAD_REVIEW_LIMITS.marks) return fail();
    const categories = input.categories.map(value => {
      const category = object(value, ["id", "name", "kind", "color", "hidden"]);
      const id = string(category.id, 80, true), name = string(category.name, 120, true);
      if (!kinds.has(category.kind as CadReviewKind) || typeof category.color !== "string" || !/^#[a-fA-F0-9]{6}$/u.test(category.color)) return fail();
      if(category.hidden!==undefined && typeof category.hidden!=="boolean")return fail();
      return {id, name, kind: category.kind as CadReviewKind, color: category.color, ...(category.hidden===undefined ? {} : {hidden:category.hidden})};
    });
    const byId = new Map(categories.map(category => [category.id, category]));
    if (byId.size !== categories.length) return fail();
    const marks = input.marks.map(value => {
      const mark = object(value, ["id", "categoryId", "kind", "points", "text", "tags", "source"]);
      const id = string(mark.id, 80, true), categoryId = string(mark.categoryId, 80, true), category = byId.get(categoryId);
      if (!category || category.kind !== mark.kind || !Array.isArray(mark.points) || mark.points.length > CAD_REVIEW_LIMITS.pointsPerMark) return fail();
      const points = mark.points.map(point), minimum = mark.kind === "length" ? 2 : mark.kind === "area" ? 3 : 1;
      if (points.length < minimum || (mark.kind === "count" || mark.kind === "note") && points.length !== 1) return fail();
      totalPoints += points.length;
      if (totalPoints > CAD_REVIEW_LIMITS.totalPoints || !Array.isArray(mark.tags) || mark.tags.length > 8) return fail();
      return {id, categoryId, kind: mark.kind as CadReviewKind, points, text: string(mark.text, 1000), tags: mark.tags.map(tag => string(tag, 80, true)), ...(mark.source===undefined ? {} : {source:source(mark.source)})};
    });
    if (new Set(marks.map(mark => mark.id)).size !== marks.length) return fail();
    let calibration: CadReviewCalibration | undefined;
    if (input.calibration !== undefined) {
      const scale = object(input.calibration, ["points", "distanceMeters"]);
      if (!Array.isArray(scale.points) || scale.points.length !== 2 || typeof scale.distanceMeters !== "number"
        || !Number.isFinite(scale.distanceMeters) || scale.distanceMeters <= 0 || scale.distanceMeters > 1e9) return fail();
      const points: [CadReviewPoint, CadReviewPoint] = [point(scale.points[0]), point(scale.points[1])];
      if (Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]) <= 1e-12) return fail();
      totalPoints += 2; calibration = {points, distanceMeters: scale.distanceMeters};
    }
    return {categories, marks, ...(calibration ? {calibration} : {})};
  }
  const current = snapshot(doc.current);
  if (!Array.isArray(doc.versions) || doc.versions.length > CAD_REVIEW_LIMITS.versions) return fail();
  const versions = doc.versions.map(value => {
    const version = object(value, ["id", "name", "createdAt", "snapshot"]);
    const createdAt = string(version.createdAt, 40, true);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(createdAt) || !Number.isFinite(Date.parse(createdAt))) return fail();
    return {id: string(version.id, 80, true), name: string(version.name, 120, true), createdAt, snapshot: snapshot(version.snapshot)};
  });
  if (totalPoints > CAD_REVIEW_LIMITS.totalPoints || new Set(versions.map(version => version.id)).size !== versions.length) return fail();
  return {schemaVersion: 1, sourceSha256: doc.sourceSha256, ...(coordinateFrame ? {coordinateFrame} : {}), current, versions};
}
/** Polygon holes/curves need another representation. A simple straight review polygon must not self-intersect. */
export function cadReviewGeometryValid(mark: CadReviewMark): boolean {
  if(mark.points.some(p=>!p.every(Number.isFinite)))return false;
  if(mark.kind==="note"||mark.kind==="count")return mark.points.length===1;
  if(mark.kind==="length")return mark.points.length>=2 && mark.points.slice(1).every((p,i)=>Math.hypot(p[0]-mark.points[i]![0],p[1]-mark.points[i]![1])>1e-12);
  const points=mark.points,n=points.length;if(n<3)return false;
  const orient=(a:CadReviewPoint,b:CadReviewPoint,c:CadReviewPoint)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const on=(a:CadReviewPoint,b:CadReviewPoint,p:CadReviewPoint)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
  for(let i=0;i<n;i++){
    const a=points[i]!,b=points[(i+1)%n]!;if(Math.hypot(b[0]-a[0],b[1]-a[1])<=1e-12)return false;
    for(let j=i+1;j<n;j++){
      if(j===i+1||i===0&&j===n-1)continue;
      const c=points[j]!,d=points[(j+1)%n]!,abC=orient(a,b,c),abD=orient(a,b,d),cdA=orient(c,d,a),cdB=orient(c,d,b);
      if(abC===0&&on(a,b,c)||abD===0&&on(a,b,d)||cdA===0&&on(c,d,a)||cdB===0&&on(c,d,b)
        || (abC<0)!==(abD<0)&&(cdA<0)!==(cdB<0))return false;
    }
  }
  const origin=points[0]!,sum=points.reduce((sum,p,i)=>{const q=points[(i+1)%n]!;return sum+(p[0]-origin[0])*(q[1]-origin[1])-(q[0]-origin[0])*(p[1]-origin[1]);},0);
  return Number.isFinite(sum)&&Math.abs(sum)>1e-12;
}
export function cadReviewMeasurement(mark: CadReviewMark, calibration?: CadReviewCalibration): {quantity: number | null; unit: "m" | "m²" | "count" | ""} {
  if (mark.kind === "note") return {quantity: null, unit: ""};
  if (!cadReviewGeometryValid(mark)) return {quantity:null,unit:mark.kind==="area" ? "m²" : mark.kind==="count" ? "count" : "m"};
  if (mark.kind === "count") return {quantity: 1, unit: "count"};
  if (!calibration) return {quantity: null, unit: mark.kind === "area" ? "m²" : "m"};
  const [a,b] = calibration.points, scale = calibration.distanceMeters / Math.hypot(b[0]-a[0], b[1]-a[1]);
  if (mark.kind === "length") return {quantity: mark.points.slice(1).reduce((sum,p,i) => sum + Math.hypot(p[0]-mark.points[i]![0], p[1]-mark.points[i]![1]), 0) * scale, unit: "m"};
  // Translate to the first vertex before the shoelace sum, retaining small areas at survey-sized coordinates.
  const origin = mark.points[0]!;
  const doubleArea = mark.points.reduce((sum,p,i) => {const q = mark.points[(i+1)%mark.points.length]!;
    return sum + (p[0]-origin[0])*(q[1]-origin[1]) - (q[0]-origin[0])*(p[1]-origin[1]);}, 0);
  return {quantity: Math.abs(doubleArea)/2 * scale * scale, unit: "m²"};
}
export type CadReviewMeasurementRow = {markId:string;kind:CadReviewKind;categoryId:string;categoryName:string;color:string;hidden:boolean;text:string;tags:string[];
  quantity:string|null;unit:"m"|"m²"|"count"|"";basis:"manual"|"native_review_copy";quantityBasis:"calibrated_geometry"|"manual_count"|"uncalibrated"|"invalid_geometry"|"note";
  quantityEligible:boolean;sourceSha256:string;source?:CadReviewSource;sourceFingerprint:string};
/** Only explicit, single-handle native measurements are candidates for a review copy. Aggregates stay immutable. */
export function cadReviewNativeRow(row: Record<string, unknown>): {kind:"length"|"area"|"count";nativeQuantity:string|null;nativeUnit:string;handle:string} | null {
  if(row.quantityEligible===false||row.quantityEligible==="false"||row.displayOnly===true||row.displayOnly==="true"||row.rowKind==="blocked_target")return null;
  let handles:unknown=row.sourceHandles;
  if(row.segmentId){try{handles=[(JSON.parse(String(row.evidenceJson)) as Record<string,unknown>).targetHandle];}catch{return null;}}
  else if(!Array.isArray(handles)){try{handles=JSON.parse(String(row.evidenceEntityIdsJson??"[]"));}catch{return null;}}
  if(!Array.isArray(handles)||handles.length!==1||typeof handles[0]!=="string")return null;
  const h=handles[0].split(":").at(-1)!;if(!/^[a-f0-9]{1,16}$/iu.test(h))return null;
  const nativeUnit=row.segmentId ? row.candidateLengthNormalizedM!==""&&row.candidateLengthNormalizedM!==undefined&&row.candidateLengthNormalizedM!==null ? "m" : "raw" : [row.candidateUnit,row.unit,row.normalizedUnit].find(value=>typeof value==="string"&&value.length>0) as string??"";
  const kind=row.segmentId ? "length" : ["length","area","count"].includes(String(row.metricKind)) ? row.metricKind as "length"|"area"|"count" : ({m:"length","m²":"area",count:"count"} as const)[nativeUnit as "m"|"m²"|"count"];
  if(!kind)return null;
  const q=row.segmentId ? nativeUnit==="m" ? row.candidateLengthNormalizedM : row.candidateLengthRaw : row.candidateQuantity??row.normalizedValue;
  // Decimal text is never routed through Number; missing source-unit evidence remains unavailable.
  const nativeQuantity=q===null||q===undefined||q==="" ? null : typeof q==="string"&&/^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/u.test(q)&&q.length<=128 ? q : undefined;
  return nativeQuantity===undefined||nativeUnit.length>32||kind==="count"&&nativeQuantity!==null&&!/^1(?:\.0+)?$/u.test(nativeQuantity) ? null : {kind,nativeQuantity,nativeUnit,handle:h.toUpperCase()};
}
/** The quantity basis is review geometry; exact native decimal strings are retained only as immutable references. */
export function cadReviewMeasurements(value: CadReviewDocument): CadReviewMeasurementRow[] {
  const doc=parseCadReviewDocument(value);
  return doc.current.marks.map(mark=>{
    const category=doc.current.categories.find(c=>c.id===mark.categoryId)!,measurement=cadReviewMeasurement(mark,doc.current.calibration);
    const quantityBasis:CadReviewMeasurementRow["quantityBasis"]=mark.kind==="note" ? "note" : !cadReviewGeometryValid(mark) ? "invalid_geometry" : mark.kind==="count" ? "manual_count" : !doc.current.calibration ? "uncalibrated" : "calibrated_geometry";
    const quantity=measurement.quantity===null||!Number.isFinite(measurement.quantity) ? null : String(measurement.quantity);
    // Fixed-order arrays are deterministic across JSONB key reordering. Labels/colors/comments do not change the measured source.
    const s=mark.source,sourceFingerprint=JSON.stringify([doc.sourceSha256,doc.coordinateFrame ? [doc.coordinateFrame.coordinateSystem,doc.coordinateFrame.pageNumber,doc.coordinateFrame.pageFingerprint,doc.coordinateFrame.width,doc.coordinateFrame.height,doc.coordinateFrame.rotation,doc.coordinateFrame.cropBox] : null,
      mark.id,mark.kind,mark.points,mark.kind==="area"||mark.kind==="length" ? doc.current.calibration ? [doc.current.calibration.points,doc.current.calibration.distanceMeters] : null : null,
      s ? [s.kind,s.resultId,s.resultSha256,s.rowId,s.handle??null,s.pageNumber??null,s.pageFingerprint??null,s.nativeQuantity,s.nativeUnit,s.geometryResultId??null,s.geometryResultSha256??null,s.geometryRowId??null] : null]);
    return {markId:mark.id,kind:mark.kind,categoryId:category.id,categoryName:category.name,color:category.color,hidden:category.hidden===true,text:mark.text,tags:[...mark.tags],quantity,unit:measurement.unit,
      basis:mark.source ? "native_review_copy" : "manual",quantityBasis,quantityEligible:quantity!==null&&mark.kind!=="note",sourceSha256:doc.sourceSha256,...(mark.source ? {source:structuredClone(mark.source)} : {}),sourceFingerprint};
  });
}
export function cadReviewPointFromScreen(x: number, y: number, view: {x: number; y: number; scale: number}): CadReviewPoint {
  return [(x-view.x)/view.scale, (view.y-y)/view.scale];
}
