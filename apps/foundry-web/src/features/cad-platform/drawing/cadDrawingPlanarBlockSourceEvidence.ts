import {loadCadMcpEntityGeometryEvidence, type LoadCadMcpEntityGeometryEvidenceInput, type CadMcpEntityGeometryRecord} from '../native/cadMcpEntityGeometryEvidence';
import {cadReadDrawingSourceSplineTransportGeometry, type CadDrawingSourceSplineEvidence, type CadDrawingSourceSplineGeometry} from './cadDrawingSourceSplineEvidence';
import {cadDrawingLimits} from './cadDrawingDocument';
import {cadReadDrawingSourceHatchGeometry, type CadDrawingSourceHatchEvidence, type CadDrawingSourceHatchGeometry} from './cadDrawingSourceHatchEvidence';
import {cadReadDrawingSourceRegionGeometry, type CadDrawingSourceRegionEvidence, type CadDrawingSourceRegionGeometry} from './cadDrawingSourceRegionEvidence';
import {cadReadDrawingSourceEllipseEligibility, type CadDrawingSourceEllipseEvidence, type CadDrawingSourceEllipseGeometry} from './cadDrawingSourceEllipseEligibility';
import {cadDrawingBlockSourceKey} from './cadDrawingBlockSourceEvidence';
import {cadDrawingSourceEvidenceMap, type CadDrawingSourceEvidenceUnsupported} from './cadDrawingSourceEvidence';

type BlockIdentity = {
  readonly rootInsertHandle: string;
  readonly rootEntityId: string;
  readonly definitionBlockName: string;
  readonly definitionEntityId: string;
};
export type CadDrawingSourceBlockSplineEvidence = CadDrawingSourceSplineEvidence & BlockIdentity;
export type CadDrawingSourceBlockRegionEvidence = CadDrawingSourceRegionEvidence & BlockIdentity;
export type CadDrawingSourceBlockEllipseEvidence = CadDrawingSourceEllipseEvidence & BlockIdentity;
export type CadDrawingSourceBlockHatchEvidence = CadDrawingSourceHatchEvidence & BlockIdentity;
export type CadDrawingPlanarSourceGeometry = CadDrawingSourceHatchGeometry | CadDrawingSourceRegionGeometry | CadDrawingSourceEllipseGeometry | CadDrawingSourceSplineGeometry | CadDrawingSourceEvidenceUnsupported;


export function cadReadDrawingPlanarBlockGeometry(record:CadMcpEntityGeometryRecord):CadDrawingPlanarSourceGeometry {
  const entityType=record.entityType??'HATCH';
  return entityType==='SPLINE' ? cadReadDrawingSourceSplineTransportGeometry(record.geometryJson) : entityType==='REGION'
    ? cadReadDrawingSourceRegionGeometry(record.geometryJson,{handle:record.definitionHandle,layer:record.definitionLayer})
    : entityType==='ELLIPSE' ? cadReadDrawingSourceEllipseEligibility(record.geometryJson)
    : cadReadDrawingSourceHatchGeometry(record.geometryJson);
}
export function cadDrawingPlanarBlockSourceEntry(record:CadMcpEntityGeometryRecord,geometry:Exclude<CadDrawingPlanarSourceGeometry,CadDrawingSourceEvidenceUnsupported>,binding:LoadCadMcpEntityGeometryEvidenceInput['binding']) {
  return Object.freeze({
    ...geometry, handle:record.definitionHandle,entityId:record.definitionEntityId,layer:record.definitionLayer,
    scaleToMetres:binding.scaleToMetres,unitSource:binding.unitSource,quantityIds:Object.freeze([] as string[]),
    rootInsertHandle:record.rootInsertHandle,rootEntityId:record.rootEntityId,
    definitionBlockName:record.definitionBlockName,definitionEntityId:record.definitionEntityId,
  });
}

/** One identity-bound metadata/hydration pass covers all requested planar
 * source kinds. The scene walker owns occurrence placement. */
export async function loadCadDrawingPlanarBlockSourceEvidence(input: LoadCadMcpEntityGeometryEvidenceInput) {
  const binding = structuredClone(input.binding);
  if (!Number.isFinite(binding.scaleToMetres) || binding.scaleToMetres <= 0
    || !Number.isInteger(binding.unitsCode) || binding.unitsCode < 1 || binding.unitsCode > 24
    || !['insunits', 'project_default', 'project_source_override'].includes(binding.unitSource)) throw Error('Invalid source planar unit binding');
  const result = await loadCadMcpEntityGeometryEvidence(input);
  input.signal?.throwIfAborted();
  const hatches = new Map<string, CadDrawingSourceBlockHatchEvidence>();
  const regions = new Map<string, CadDrawingSourceBlockRegionEvidence>();
  const ellipses = new Map<string, CadDrawingSourceBlockEllipseEvidence>();
  const splines = new Map<string, CadDrawingSourceBlockSplineEvidence>();
  const splineUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
  const hatchUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
  const regionUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
  const ellipseUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
  const definitions = new Map<string, {json: string; entityType: string; geometry: CadDrawingPlanarSourceGeometry}>();
  let vertices = 0;
  for (const [key, record] of result.records) {
    const entityType = record.entityType ?? input.entityType ?? 'HATCH';
    const prior = definitions.get(record.definitionEntityId);
    if (prior && (prior.json !== record.geometryJson || prior.entityType !== entityType)) throw Error('Source planar definition changed across occurrences');
    const geometry = prior?.geometry ?? cadReadDrawingPlanarBlockGeometry({...record,entityType});
    if (!prior) definitions.set(record.definitionEntityId, {json: record.geometryJson, entityType, geometry});
    if (key !== cadDrawingBlockSourceKey(record.rootInsertHandle, record.definitionHandle, record.definitionBlockName)) throw Error('Source planar member identity changed');
    if ('reason' in geometry) {
      const unsupported = entityType === 'SPLINE' ? splineUnsupported : entityType === 'REGION' ? regionUnsupported : entityType === 'ELLIPSE' ? ellipseUnsupported : hatchUnsupported;
      unsupported.set(key, geometry);
      continue;
    }
    if ('sourceSpline' in geometry) vertices += geometry.sourceSpline.controlPoints.length;
    if ('sourceFitSpline' in geometry) vertices += geometry.sourceFitSpline.fitPoints.length;
    if ('loops' in geometry) vertices += geometry.loops.reduce((sum, loop) => sum + loop.points.length, 0);
    if (vertices > cadDrawingLimits.vertices) throw Error('Source planar members exceed the drawing vertex budget');
    const evidence = cadDrawingPlanarBlockSourceEntry(record,geometry,binding);
    if ('sourceSpline' in evidence || 'sourceFitSpline' in evidence) splines.set(key, evidence);
    else if ('sourceEllipse' in evidence) ellipses.set(key, evidence);
    else if ('sourceDxf' in evidence) regions.set(key, evidence);
    else hatches.set(key, evidence);
  }
  return Object.freeze({
    evidenceBytes: result.evidenceBytes,
    ...(splines.size ? {splines: cadDrawingSourceEvidenceMap(splines)} : {}),
    ...(splineUnsupported.size ? {splineUnsupported: cadDrawingSourceEvidenceMap(splineUnsupported)} : {}),
    hatches: cadDrawingSourceEvidenceMap(hatches), regions: cadDrawingSourceEvidenceMap(regions), ellipses: cadDrawingSourceEvidenceMap(ellipses),
    hatchUnsupported: cadDrawingSourceEvidenceMap(hatchUnsupported), regionUnsupported: cadDrawingSourceEvidenceMap(regionUnsupported), ellipseUnsupported: cadDrawingSourceEvidenceMap(ellipseUnsupported),
  });
}

export type CadDrawingPlanarBlockSourceEvidenceResult=Awaited<ReturnType<typeof loadCadDrawingPlanarBlockSourceEvidence>>;
