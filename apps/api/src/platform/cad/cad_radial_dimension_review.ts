import {finiteModelPoint,readCadModelDimensionOwners,type CadModelGeometryRead,type CadModelGeometrySource,type CadModelPoint} from './cad_source_model_geometry.js';

const calloutPattern = /^(RADIUS|RAD\.?|R|半径|DIAMETER|DIA\.?|%%C|[Øø⌀Φφ]|直径)[ \t]*[:：]?[ \t]*(<>|(?:\d{1,15}(?:\.\d{1,12})?|\.\d{1,12}))(?:[ \t]*(MM|毫米|IN\.?|英寸))?$/iu;
const radiusWord = /^(RADIUS|RAD\.?|R|半径)$/iu;
const wrapDegrees = (degrees: number) => (degrees % 360 + 360) % 360;
const distance = (a: CadModelPoint, b: CadModelPoint) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

function parseJson(value: string | undefined) {
  if(!value || value.length > 131072)return;
  try { return JSON.parse(value); } catch { return undefined; }
}

export function readCadRadialDimensions(rows: readonly Record<string,string>[], geometryRows: readonly (string|undefined)[]) {
  return rows.flatMap((row,index) => {
    if(row.containerName !== 'Model' || !/^[0-9A-F]{1,32}$/iu.test(row.handle ?? '') ||
      !/^cad-entity:[0-9a-f]{32}$/u.test(row.entityId ?? '') || !/^\d{1,3}$/u.test(row.dimensionType ?? ''))return [];
    const type = Number(row.dimensionType) & 15;
    if(type !== 3 && type !== 4)return [];
    const rawText = row.text ?? '', match = calloutPattern.exec(rawText.trim());
    const kind = type === 4 ? 'radius' as const : 'diameter' as const;
    const labelKind = match ? radiusWord.test(match[1]!) ? 'radius' : 'diameter' : null;
    const value = match?.[2];
    const unit = match?.[3];
    const geometry = parseJson(geometryRows[index]);
    const first: unknown = geometry?.points?.defpoint, second: unknown = geometry?.points?.defpoint4;
    const definitionPoints = geometry?.type === 'DIMENSION' && geometry.dimensionType === Number(row.dimensionType) &&
      geometry.extrusion === undefined && finiteModelPoint(first) && finiteModelPoint(second) && first[2] === second[2] &&
      distance(first,second) > 0 ? [first,second] as const : null;
    return [{handle:row.handle!,entityId:row.entityId!,layer:row.layer,rawText,kind,labelKind,
      declaredValue:value === '<>' ? null : value ?? null, usesMeasurementPlaceholder:value === '<>',
      declaredUnit:unit ? /^(MM|毫米)$/iu.test(unit) ? 'mm' : 'in' : null,
      nativeMeasurement:row.measurement || null,definitionPoints}];
  });
}

function curveWitness(entry: {row:Record<string,string>;length:number;primitiveCount:string}) {
  const {row,length,primitiveCount} = entry;
  const geom = parseJson(row.geometryJson);
  if(primitiveCount !== '1' || !geom || geom.type !== row.entityType || !finiteModelPoint(geom.center) ||
    geom.extrusion !== undefined || typeof geom.radius !== 'number' || !Number.isFinite(geom.radius) || geom.radius <= 0)return;
  const {center,radius} = geom as {center:CadModelPoint;radius:number};
  const start = row.entityType === 'CIRCLE' ? 0 : geom.startAngle;
  const sweep = row.entityType === 'CIRCLE' ? 360 : wrapDegrees(geom.endAngle - start);
  if(!Number.isFinite(start) || !Number.isFinite(sweep) || sweep <= 0 ||
    Math.abs(length-radius*sweep*Math.PI/180)>length*1e-6)return;
  return {handle:row.handle,entityId:row.entityId,ownerHandle:row.ownerHandle,entityType:row.entityType,
    layer:row.layer,centerRaw:center,radiusRaw:radius,startDegrees:start,sweepDegrees:sweep};
}

function liesOnCurve(point:CadModelPoint, curve:NonNullable<ReturnType<typeof curveWitness>>) {
  if(point[2] !== curve.centerRaw[2] || Math.abs(distance(point,curve.centerRaw)-curve.radiusRaw)>curve.radiusRaw*1e-7)return false;
  const angle = Math.atan2(point[1]-curve.centerRaw[1],point[0]-curve.centerRaw[0])*180/Math.PI;
  const offset = wrapDegrees(angle-curve.startDegrees);
  return offset <= curve.sweepDegrees + 1e-5 || offset >= 360 - 1e-5;
}

function radialLocation(dimension:ReturnType<typeof readCadRadialDimensions>[number],ownerHandle:string) {
  if(!dimension.definitionPoints)return;
  const [first,second]=dimension.definitionPoints;
  const diameter=dimension.kind==='diameter';
  const center:CadModelPoint=diameter?[first[0]/2+second[0]/2,first[1]/2+second[1]/2,first[2]]:first;
  return {center,radius:distance(first,second)/(diameter?2:1),ownerHandle};
}

function mayMatchLocation(row:Record<string,string>,locations:NonNullable<ReturnType<typeof radialLocation>>[]) {
  const owners=locations.filter(location=>!row.ownerHandle||location.ownerHandle===row.ownerHandle);
  if(!owners.length)return false;
  const geometry=parseJson(row.geometryJson);
  const center:unknown=geometry?.centerWcs??(geometry?.extrusion===undefined?geometry?.center:undefined);
  if(!finiteModelPoint(center)||typeof geometry?.radius!=='number'||!Number.isFinite(geometry.radius)||geometry.radius<=0)return true;
  const radius=geometry.radius;
  return owners.some(location=>center[2]===location.center[2]&&distance(center,location.center)<=radius*1e-7&&
    Math.abs(radius-location.radius)<=radius*2e-7);
}

export async function reviewCadRadialDimensions(dimensions:ReturnType<typeof readCadRadialDimensions>,sourceSha256:string,
  dimensionSnapshotId:string,source:CadModelGeometrySource,read:CadModelGeometryRead) {
  if(!dimensions.length)return;
  const handles = [...new Set(dimensions.filter(row=>row.definitionPoints).map(row=>row.handle))];
  const ownership = await readCadModelDimensionOwners(sourceSha256,read,handles);
  const locations=dimensions.flatMap(dimension=>{
    const owner=ownership?.byEntityId.get(dimension.entityId);
    const location=owner?.ownerHandle?radialLocation(dimension,owner.ownerHandle):undefined;
    return location?[location]:[];
  });
  const geometry = locations.length ? await source.readVisibleLengths(()=>true,['ARC','CIRCLE'],
    {selectGeometryRow:row=>mayMatchLocation(row,locations)}) : undefined;
  const layers = ownership?.byEntityId.size ? await source.readLayers() : undefined;
  const units = geometry?.entries.length ? await source.readDrawingUnits() : undefined;
  const scale = units && !units.unitConflictDetected && units.unitSource !== 'unknown' ? Number(units.scaleToMeters) : null;
  const candidates=geometry?.entries.map(entry=>({row:entry.row,curve:curveWitness(entry)}))??[];
  const items = dimensions.map(dimension=>{
    const owner = ownership?.byEntityId.get(dimension.entityId);
    if(!dimension.definitionPoints || !owner?.ownerHandle || owner.handle !== dimension.handle ||
      owner.layer !== dimension.layer || owner.layer?.includes('|') ||
      !layers?.rows.some(layer=>layer.name===owner.layer&&layer.isOff==='false'&&layer.isFrozen==='false') ||
      !geometry)return {dimension,status:'geometry_scope_unresolved'};
    const [first,second] = dimension.definitionPoints;
    const location=radialLocation(dimension,owner.ownerHandle)!;
    const relevant=candidates.filter(candidate=>mayMatchLocation(candidate.row,[location]));
    if(relevant.some(candidate=>!candidate.curve))return {dimension,status:'geometry_scope_unresolved'};
    const {center}=location;
    const matches = relevant.flatMap(candidate=>candidate.curve?[candidate.curve]:[]).filter(curve=>
      curve.ownerHandle===owner.ownerHandle && curve.centerRaw[2]===center[2] &&
      distance(center,curve.centerRaw)<=curve.radiusRaw*1e-7 && liesOnCurve(second,curve) &&
      (dimension.kind==='radius'||liesOnCurve(first,curve)));
    if(matches.length!==1)return {dimension,status:matches.length?'ambiguous_source_curves':'no_matching_source_curve',candidateCount:matches.length};
    const curve = matches[0]!;
    const geometryMeasurementRaw = curve.radiusRaw*(dimension.kind==='radius'?1:2);
    const converted = scale===null?NaN:geometryMeasurementRaw*(scale*1000);
    const geometryMeasurementMm = Number.isFinite(converted)&&converted>0?converted:null;
    const measured = dimension.nativeMeasurement === null ? NaN : Number(dimension.nativeMeasurement);
    const labelKindMatches = dimension.labelKind === null ? null : dimension.labelKind===dimension.kind;
    const declaredMm = dimension.declaredUnit && dimension.declaredValue !== null
      ?Number(dimension.declaredValue)*(dimension.declaredUnit==='in'?25.4:1):null;
    return {dimension,status:'matched_source_curve',curve,geometryMeasurementRaw,
      geometryMeasurementMm,
      nativeValueMatchesCurve:Number.isFinite(measured)?Math.abs(measured-geometryMeasurementRaw)<=geometryMeasurementRaw*1e-7:null,
      labelKindMatches,declaredValueMatchesCurve:labelKindMatches===true&&declaredMm!==null&&geometryMeasurementMm!==null
        ?Math.abs(declaredMm-geometryMeasurementMm)<=geometryMeasurementMm*1e-7:null};
  });
  return {sourceSha256,dimensionSnapshotId,ownershipSnapshotId:ownership?.snapshotId??null,
    geometrySnapshotId:geometry?.geometrySnapshotId??null,visibilitySnapshotId:geometry?.visibilitySnapshotId??null,
    unitWitness:units??null,items,quantityEligible:false};
}
