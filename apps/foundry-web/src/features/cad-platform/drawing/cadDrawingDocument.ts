import {cadDrawingValidateBezierHandles,type CadDrawingBezierHandleTypes} from './cadDrawingBezierHandles';
import {cadDrawingValidateBulgeSourceReconstruction, type CadDrawingBulgeSourceReconstruction} from './cadDrawingBulgeSourceReconstruction';
import {cadDrawingValidateRegionSourceReconstruction, type CadDrawingRegionSourceReconstruction} from './cadDrawingRegionSourceReconstruction';
import {cadDrawingValidateEllipseGeometry, cadDrawingEllipseBounds, type CadDrawingEllipseGeometry} from './cadDrawingEllipse';
import {cadDrawingValidateSplineGeometry, cadDrawingSplineBounds, type CadDrawingSplineGeometry} from './cadDrawingSpline';
import {cadValidateRegionGeometry,cadRegionAnalyze,type CadRegionGeometry} from '#shared/cad-region';
import {cadDrawingValidateTextGeometry,cadDrawingTextQuad,cadDrawingTextWorldHeight,CAD_DRAWING_TEXT_LENGTH_LIMIT} from './cadDrawingText';
import {cadDrawingRadialDimensionLayout} from './cadDrawingRadialDimensionLayout';
import {cadDrawingValidateDimensionTolerance,type CadDrawingDimensionTolerance} from './cadDrawingDimensionTolerance';
import { cadDrawingPathEdge, cadDrawingPathStrokeBounds } from './cadDrawingPath';
import {cadDrawingArcLengthDimensionGeometry} from './cadDrawingArcLengthDimension';
import {cadDrawingArcSweepDimensionGeometry} from './cadDrawingArcSweepDimension';
import { cadDrawingAngularGeometryFromEntity } from './cadDrawingAngularDimension';
import { cadDrawingArcBounds, cadDrawingArcPoint, cadDrawingValidateArcGeometry } from './cadDrawingArc';
/** Native two-dimensional drawing data. Drawing-space positions and ordinary radii use metres. Region loops and ellipse supports use intrinsic coordinates mapped by their frame. Angles are radians. */
export type CadDrawingPoint = [number, number];
export type CadDrawingLayer = { id: string; name: string; visible: boolean; locked: boolean };
export type CadDrawingSourceRef = { handle: string; entityType: string; sourceInstanceKey: string; primitivePath: number[] };
/** Creation-time import quality snapshot; editing the derivative does not recompute these counts. */
export type CadDrawingSourceGeometryQuality = { exactSourcePathEntities: number; exactSourceRegionEntities?: number; reconstructedSourceRegionEntities?: number; reconstructedSourceSplineEntities?: number; sourceRegionMaxDeviationMetres?: number; sampledPolylineEntities: number; skippedSourceLeaves: number };
/** Creation-time reconstruction provenance survives later edits to the curve. */
export type CadDrawingSplineSourceReconstruction = {
  kind: 'native-fit-point-reconstruction';
  method: string;
  authorControlPoints: false;
  constructionParameterization: 'source-chord-length';
  parameterization: 'piecewise-unit-bezier';
  endpointConditions: {start: 'natural' | 'clamped'; end: 'natural' | 'clamped'};
  fitPointCount: number;
} | CadDrawingBulgeSourceReconstruction;
export type CadDrawingSourceCopy = {
  kind: 'derived-source-copy.v1';
  source: { projectId: string; resourceId: string; resourceType: 'upload-files'; fileId: string; fileName: string; sourceSha256: string; catalogSha256: string; unitPolicySha256: string; engineRevision: string; payloadSha256: string; metadataSnapshotId: string };
  scaleToMetres: number; unitsCode: number; unitSource: 'insunits' | 'project_default' | 'project_source_override';
  geometryQuality?: CadDrawingSourceGeometryQuality;
};
export type CadDrawingEntity = { id: string; layerId: string; name?: string; sourceRef?: CadDrawingSourceRef; sourceRefs?: CadDrawingSourceRef[] } & (
  | ({kind:'ellipse'} & CadDrawingEllipseGeometry)
  | ({kind:'spline';closed:boolean;periodic:boolean;sourceReconstruction?:CadDrawingSplineSourceReconstruction;bezierHandles?:CadDrawingBezierHandleTypes[]} & CadDrawingSplineGeometry)
  | ({kind:'region';sourcePattern?:{name:string;solid:boolean};sourceReconstruction?:CadDrawingRegionSourceReconstruction} & CadRegionGeometry)
  | { kind: 'text'; text: string; anchor: CadDrawingPoint; height: number; xAxis: CadDrawingPoint; yAxis: CadDrawingPoint; widthFactor?: number; horizontalAlign?: 0|1|2|4; verticalAlign?: 0|1|2|3; referenceWidth?: number; attachmentPoint?: 1|2|3|4|5|6|7|8|9 }
  | { kind: 'point'; position: CadDrawingPoint }
  | { kind: 'line'; start: CadDrawingPoint; end: CadDrawingPoint }
  | { kind: 'polyline'; points: CadDrawingPoint[]; closed: boolean }
  | { kind: 'path'; points: CadDrawingPoint[]; bulges: number[]; closed: boolean; constantWidth?: number }
  | { kind: 'circle'; center: CadDrawingPoint; radius: number }
  | { kind: 'arc'; center: CadDrawingPoint; radius: number; startAngle: number; sweepAngle: number }
);
export type CadDrawingDimension = {
  id: string; kind: 'aligned' | 'diameter' | 'radius' | 'angle' | 'arc-length' | 'arc-sweep'; entityId: string; edgeIndex?: number; edgeCount?: number; vertexIndex?: number; reflex?: boolean; axis?: 'x' | 'y'; offset: number; textOffset?: number;
  tolerance?: CadDrawingDimensionTolerance;
};
import {cadReadBlocks,type CadDrawingBlock} from './cadDrawingBlocks';
export type CadDrawingDocument = {
  blocks?: CadDrawingBlock[];
  version: 1; units: 'm'; displayUnit?: 'm' | 'cm' | 'mm';
  layers: CadDrawingLayer[]; entities: CadDrawingEntity[]; dimensions: CadDrawingDimension[];
  originMetres?: [number, number, number]; sourceCopy?: CadDrawingSourceCopy;
};
export const cadDrawingLimits = { entities: 20000, vertices: 250000, layers: 1000, dimensions: 10000, coordinate: 100000, sourceRefs: 100000, refsPerEntity: 10000, textLength: CAD_DRAWING_TEXT_LENGTH_LIMIT, totalTextLength: 1000000 } as const;
export function cadEmptyDrawingDocument(): CadDrawingDocument {
  return { version: 1, units: 'm', layers: [{ id: '0', name: '0', visible: true, locked: false }], entities: [], dimensions: [] };
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid drawing record');
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw Error('Unknown drawing field');
}
function identifier(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\u0000-\u001f\u007f]/u.test(value)) throw Error('Invalid drawing identifier');
  return value;
}
function boundedText(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u001f\u007f]/u.test(value)) throw Error('Invalid drawing source identity');
  return value;
}
function sourceRef(value: unknown): CadDrawingSourceRef {
  const record = object(value); keys(record, ['handle', 'entityType', 'sourceInstanceKey', 'primitivePath']);
  if (!Array.isArray(record.primitivePath) || record.primitivePath.length > 32) throw Error('Invalid source primitive path');
  const primitivePath = Array.from(record.primitivePath, value => { if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid source primitive path'); return value as number; });
  return { handle: boundedText(record.handle, 512), entityType: boundedText(record.entityType, 128), sourceInstanceKey: boundedText(record.sourceInstanceKey, 8192), primitivePath };
}
function sourceCopy(value: unknown): CadDrawingSourceCopy {
  const record = object(value); keys(record, ['kind', 'source', 'scaleToMetres', 'unitsCode', 'unitSource', 'geometryQuality']);
  const source = object(record.source), fields = ['projectId', 'resourceId', 'resourceType', 'fileId', 'fileName', 'sourceSha256', 'catalogSha256', 'unitPolicySha256', 'engineRevision', 'payloadSha256', 'metadataSnapshotId'];
  keys(source, fields);
  if (record.kind !== 'derived-source-copy.v1' || source.resourceType !== 'upload-files' || typeof record.scaleToMetres !== 'number' || !Number.isFinite(record.scaleToMetres) || record.scaleToMetres <= 0
    || typeof record.unitsCode !== 'number' || !Number.isInteger(record.unitsCode) || record.unitsCode < 1 || record.unitsCode > 24
    || !['insunits', 'project_default', 'project_source_override'].includes(record.unitSource as string)) throw Error('Invalid source copy units or contract');
  const accepted: Record<string, string> = {};
  for (const field of fields) {
    const value = boundedText(source[field], 512);
    if (['sourceSha256', 'catalogSha256', 'unitPolicySha256', 'engineRevision', 'payloadSha256'].includes(field) && !/^[a-f0-9]{64}$/u.test(value)) throw Error('Invalid source copy digest');
    accepted[field] = value;
  }
  let geometryQuality: CadDrawingSourceGeometryQuality | undefined;
  if (record.geometryQuality !== undefined) {
    const quality = object(record.geometryQuality), fields = ['exactSourcePathEntities', 'sampledPolylineEntities', 'skippedSourceLeaves'];
    keys(quality, [...fields, 'exactSourceRegionEntities', 'reconstructedSourceRegionEntities', 'reconstructedSourceSplineEntities', 'sourceRegionMaxDeviationMetres']);
    const reconstructedSplines = quality.reconstructedSourceSplineEntities;
    if (reconstructedSplines !== undefined && (!Number.isSafeInteger(reconstructedSplines)
        || Number(reconstructedSplines) < 1 || Number(reconstructedSplines) > 10000000)) throw Error('Invalid reconstructed source spline count');
    const reconstructed = quality.reconstructedSourceRegionEntities;
    const deviation = quality.sourceRegionMaxDeviationMetres;
    if (reconstructed !== undefined || deviation !== undefined) {
      if (!Number.isSafeInteger(reconstructed) || Number(reconstructed) < 1 || Number(reconstructed) > 10000000
        || typeof deviation !== 'number' || !Number.isFinite(deviation) || deviation <= 0) throw Error('Invalid reconstructed source region quality snapshot');
    }
    if(quality.exactSourceRegionEntities!==undefined&&(!Number.isSafeInteger(quality.exactSourceRegionEntities)||Number(quality.exactSourceRegionEntities)<0||Number(quality.exactSourceRegionEntities)>10000000))throw Error('Invalid exact source region count');
    for (const field of fields) if (!Object.hasOwn(quality, field) || !Number.isSafeInteger(quality[field]) || Number(quality[field]) < 0 || Number(quality[field]) > 10000000) throw Error('Invalid source geometry quality snapshot');
    geometryQuality = { ...(reconstructedSplines !== undefined ? {reconstructedSourceSplineEntities: reconstructedSplines as number} : {}), ...(reconstructed !== undefined ? {reconstructedSourceRegionEntities: reconstructed as number, sourceRegionMaxDeviationMetres: deviation as number} : {}), ...(quality.exactSourceRegionEntities!==undefined?{exactSourceRegionEntities:quality.exactSourceRegionEntities as number}:{}), exactSourcePathEntities: quality.exactSourcePathEntities as number, sampledPolylineEntities: quality.sampledPolylineEntities as number, skippedSourceLeaves: quality.skippedSourceLeaves as number };
  }
  return { ...(geometryQuality ? { geometryQuality } : {}), kind: 'derived-source-copy.v1', source: accepted as CadDrawingSourceCopy['source'], scaleToMetres: record.scaleToMetres, unitsCode: record.unitsCode, unitSource: record.unitSource as CadDrawingSourceCopy['unitSource'] };
}
export function cadDrawingValidatePoint(value: unknown): CadDrawingPoint {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)
    || !value.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= cadDrawingLimits.coordinate)) throw Error('Invalid drawing coordinates');
  return [value[0] as number, value[1] as number];
}
export function cadValidateDrawingEntity(value: unknown): CadDrawingEntity {
  const record = object(value), id = identifier(record.id), layerId = identifier(record.layerId);
  let name: string | undefined;
  if (record.name !== undefined) {
    if (typeof record.name !== 'string' || /\p{Cc}/u.test(record.name)) throw Error('Invalid drawing entity name');
    name = record.name.trim(); if (!name || name.length > 160) throw Error('Drawing entity name must contain 1 to 160 characters');
  }
  const primary = record.sourceRef !== undefined ? sourceRef(record.sourceRef) : undefined;
  let refs: CadDrawingSourceRef[] | undefined;
  if (record.sourceRefs !== undefined) {
    if (!Array.isArray(record.sourceRefs) || record.sourceRefs.length < 1 || record.sourceRefs.length > cadDrawingLimits.refsPerEntity) throw Error('Invalid entity source reference collection');
    const seen = new Set<string>(primary ? [JSON.stringify([primary.handle, primary.entityType, primary.sourceInstanceKey, primary.primitivePath])] : []);
    refs = Array.from(record.sourceRefs, value => {
      const reference = sourceRef(value), identity = JSON.stringify([reference.handle, reference.entityType, reference.sourceInstanceKey, reference.primitivePath]);
      if (seen.has(identity)) throw Error('Duplicate entity source reference'); seen.add(identity); return reference;
    });
    if (refs.length + (primary ? 1 : 0) > cadDrawingLimits.refsPerEntity) throw Error('Entity source references exceed supported budget');
  }
  const provenance = { ...(primary ? { sourceRef: primary } : {}), ...(refs ? { sourceRefs: refs } : {}), ...(name !== undefined ? { name } : {}) };
  const different = (a: CadDrawingPoint, b: CadDrawingPoint) => a[0] !== b[0] || a[1] !== b[1];
  if (record.kind === 'spline') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'frame', 'degree', 'knots', 'controlPoints', 'weights', 'closed', 'periodic', 'sourceReconstruction', 'bezierHandles']);
    let sourceReconstruction: CadDrawingSplineSourceReconstruction | undefined;
    if (record.sourceReconstruction !== undefined) {
      const reconstruction = object(record.sourceReconstruction);
      if (reconstruction.kind === 'source-bulge-reconstruction') {
        sourceReconstruction = cadDrawingValidateBulgeSourceReconstruction(reconstruction, cadDrawingLimits.vertices);
      } else {
        keys(reconstruction, ['kind', 'method', 'authorControlPoints', 'constructionParameterization', 'parameterization', 'endpointConditions', 'fitPointCount']);
        const endpoints = object(reconstruction.endpointConditions);
        keys(endpoints, ['start', 'end']);
        if (reconstruction.kind !== 'native-fit-point-reconstruction' || reconstruction.authorControlPoints !== false
            || reconstruction.constructionParameterization !== 'source-chord-length' || reconstruction.parameterization !== 'piecewise-unit-bezier'
            || !['natural', 'clamped'].includes(endpoints.start as string) || !['natural', 'clamped'].includes(endpoints.end as string)
            || !Number.isSafeInteger(reconstruction.fitPointCount) || Number(reconstruction.fitPointCount) < 2
            || Number(reconstruction.fitPointCount) > cadDrawingLimits.vertices) throw Error('Invalid source spline reconstruction provenance');
        sourceReconstruction = {
          kind: 'native-fit-point-reconstruction', method: boundedText(reconstruction.method, 128), authorControlPoints: false,
          constructionParameterization: 'source-chord-length', parameterization: 'piecewise-unit-bezier',
          endpointConditions: {start: endpoints.start as 'natural' | 'clamped', end: endpoints.end as 'natural' | 'clamped'},
          fitPointCount: reconstruction.fitPointCount as number,
        };
      }
    }
    if (typeof record.closed !== 'boolean' || typeof record.periodic !== 'boolean') throw Error('Spline closure and periodicity must be explicit');
    if (!Array.isArray(record.controlPoints) || record.controlPoints.length > cadDrawingLimits.vertices) throw Error('Spline exceeds the drawing control-point budget');
    const geometry = cadDrawingValidateSplineGeometry(record);
    const bounds = cadDrawingSplineBounds(geometry);
    if ([...bounds.min, ...bounds.max].some(value => !Number.isFinite(value) || Math.abs(value) > cadDrawingLimits.coordinate)) {
      throw Error('Spline exceeds supported world bounds');
    }
    const bezierHandles = record.bezierHandles === undefined ? undefined : cadDrawingValidateBezierHandles(record.bezierHandles, {...geometry, closed: record.closed, periodic: record.periodic});
    return {id, layerId, ...provenance, kind: 'spline', ...geometry, closed: record.closed, periodic: record.periodic,
      ...(sourceReconstruction ? {sourceReconstruction} : {}), ...(bezierHandles ? {bezierHandles} : {})};
  }
  if (record.kind === 'ellipse') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'frame', 'center', 'radius', 'startAngle', 'sweepAngle']);
    const geometry = cadDrawingValidateEllipseGeometry(record);
    const bounds = cadDrawingEllipseBounds(geometry);
    if ([...bounds.min, ...bounds.max].some(value => !Number.isFinite(value) || Math.abs(value) > cadDrawingLimits.coordinate)) {
      throw Error('Ellipse exceeds supported world bounds');
    }
    return {id, layerId, ...provenance, kind: 'ellipse', ...geometry};
  }
  if(record.kind==='region'){
    keys(record,['id','layerId','name','sourceRef','sourceRefs','kind','frame','loops','hatchStyle','sourcePattern','sourceReconstruction']);
    const geometry=cadValidateRegionGeometry({frame:record.frame,loops:record.loops,hatchStyle:record.hatchStyle});
    const analysis=cadRegionAnalyze(geometry);
    if([...analysis.bounds.min,...analysis.bounds.max].some(value=>!Number.isFinite(value)||Math.abs(value)>cadDrawingLimits.coordinate))throw Error('Filled region exceeds supported world bounds');
    let sourcePattern:{name:string;solid:boolean}|undefined;
    if(record.sourcePattern!==undefined){
      const pattern=object(record.sourcePattern);keys(pattern,['name','solid']);
      if(typeof pattern.solid!=='boolean')throw Error('Invalid source fill pattern');
      sourcePattern={name:boundedText(pattern.name,128),solid:pattern.solid};
    }
    const sourceReconstruction = record.sourceReconstruction === undefined ? undefined
      : cadDrawingValidateRegionSourceReconstruction(record.sourceReconstruction, cadDrawingLimits.vertices);
    return {id,layerId,...provenance,kind:'region',...geometry,...(sourcePattern?{sourcePattern}:{}),
      ...(sourceReconstruction ? {sourceReconstruction} : {})};
  }
  if (record.kind === 'text') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'text', 'anchor', 'height', 'xAxis', 'yAxis', 'widthFactor', 'horizontalAlign', 'verticalAlign', 'referenceWidth', 'attachmentPoint']);
    const entity: Extract<CadDrawingEntity,{kind:'text'}> = {id,layerId,...provenance,kind:'text',...cadDrawingValidateTextGeometry(record)};
    const worldHeight = cadDrawingTextWorldHeight(entity), quad = cadDrawingTextQuad(entity);
    if (!Number.isFinite(worldHeight) || worldHeight <= 0 || quad.some(point => point.some(value => !Number.isFinite(value) || Math.abs(value) > cadDrawingLimits.coordinate))) throw Error('Drawing text exceeds supported bounds or loses visible height');
    const x: CadDrawingPoint = [quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]], y: CadDrawingPoint = [quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]];
    const xLength = Math.hypot(...x), yLength = Math.hypot(...y), independent = x[0] / xLength * (y[1] / yLength) - x[1] / xLength * (y[0] / yLength);
    if (!Number.isFinite(independent) || independent === 0) throw Error('Drawing text layout loses floating-point precision');
    return entity;
  }
  if (record.kind === 'point') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'position']);
    return { id, layerId, ...provenance, kind: 'point', position: cadDrawingValidatePoint(record.position) };
  }
  if (record.kind === 'line') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'start', 'end']);
    const start = cadDrawingValidatePoint(record.start), end = cadDrawingValidatePoint(record.end);
    if (!different(start, end)) throw Error('Line requires distinct endpoints');
    return { id, layerId, ...provenance, kind: 'line', start, end };
  }
  if (record.kind === 'path') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'points', 'bulges', 'closed', 'constantWidth']);
    if (typeof record.closed !== 'boolean' || !Array.isArray(record.points) || record.points.length < 2 || record.points.length > cadDrawingLimits.vertices
      || !Array.isArray(record.bulges) || record.bulges.length !== record.points.length - (record.closed ? 0 : 1)) throw Error('Invalid analytic path vertices or bulges');
    const points = Array.from(record.points, cadDrawingValidatePoint), bulges = Array.from(record.bulges, value => { if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Invalid analytic path bulge'); return value; });
    const constantWidth = record.constantWidth;
    if (constantWidth !== undefined && (typeof constantWidth !== 'number' || !Number.isFinite(constantWidth) || constantWidth < 0)) throw Error('Invalid analytic path width');
    const path: Extract<CadDrawingEntity, { kind: 'path' }> = { id, layerId, ...provenance, kind: 'path', points, bulges, closed: record.closed, ...(constantWidth !== undefined ? { constantWidth: constantWidth as number } : {}) };
    for (let index = 0; index < bulges.length; index++) cadDrawingPathEdge(path, index);
    if (path.constantWidth) {
      const bounds = cadDrawingPathStrokeBounds(path);
      if ([...bounds.min, ...bounds.max].some(value => !Number.isFinite(value) || Math.abs(value) > cadDrawingLimits.coordinate)) throw Error('Analytic path width exceeds supported bounds');
    }
    return path;
  }
  if (record.kind === 'polyline') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'points', 'closed']);
    if (typeof record.closed !== 'boolean' || !Array.isArray(record.points) || record.points.length < (record.closed ? 3 : 2)
      || record.points.length > cadDrawingLimits.vertices) throw Error('Invalid polyline vertices');
    const points = Array.from(record.points, cadDrawingValidatePoint);
    if (points.some((point, index) => index > 0 && !different(points[index - 1]!, point))
      || record.closed && !different(points[0]!, points[points.length - 1]!)) throw Error('Polyline contains a zero length edge');
    return { id, layerId, ...provenance, kind: 'polyline', points, closed: record.closed };
  }
  if (record.kind === 'circle') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'center', 'radius']);
    const center = cadDrawingValidatePoint(record.center), radius = record.radius;
    if (typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 1e-9
      || center.some(v => Math.abs(v) + radius > cadDrawingLimits.coordinate)) throw Error('Invalid circle radius or bounds');
    return { id, layerId, ...provenance, kind: 'circle', center, radius };
  }
  if (record.kind === 'arc') {
    keys(record, ['id', 'layerId', 'name', 'sourceRef', 'sourceRefs', 'kind', 'center', 'radius', 'startAngle', 'sweepAngle']);
    const radius = record.radius, startAngle = record.startAngle, sweepAngle = record.sweepAngle, rawCenter = record.center;
    // An arc's construction centre may lie outside the workspace; only its real
    // swept curve is subject to coordinate limits.
    if (!Array.isArray(rawCenter) || rawCenter.length !== 2 || !Object.hasOwn(rawCenter, 0) || !Object.hasOwn(rawCenter, 1)
      || !rawCenter.every(value => typeof value === 'number' && Number.isFinite(value))
      || typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 1e-9
      || typeof startAngle !== 'number' || !Number.isFinite(startAngle) || startAngle < 0 || startAngle >= Math.PI * 2
      || typeof sweepAngle !== 'number' || !Number.isFinite(sweepAngle) || sweepAngle === 0 || Math.abs(sweepAngle) >= Math.PI * 2) throw Error('Invalid arc geometry');
    const center: CadDrawingPoint = [rawCenter[0] as number, rawCenter[1] as number];
    cadDrawingValidateArcGeometry({ center, radius, startAngle, sweepAngle });
    const bounds = cadDrawingArcBounds({ center, radius, startAngle, sweepAngle });
    if ([...bounds.min, ...bounds.max].some(value => !Number.isFinite(value) || Math.abs(value) > cadDrawingLimits.coordinate)) throw Error('Arc exceeds supported bounds');
    return { id, layerId, ...provenance, kind: 'arc', center, radius, startAngle, sweepAngle };
  }
  throw Error('Unsupported drawing entity');
}
/** Reject malformed/unknown data and return detached arrays, suitable for scene persistence. */
export function cadValidateDrawingDocument(value: unknown): CadDrawingDocument {
  const record = object(value);
  keys(record, ['version', 'units', 'displayUnit', 'layers', 'entities', 'dimensions', 'blocks', 'originMetres', 'sourceCopy']);
  if (record.version !== 1 || record.units !== 'm' || record.displayUnit !== undefined && (typeof record.displayUnit !== 'string' || !['m', 'cm', 'mm'].includes(record.displayUnit))) throw Error('Unsupported drawing units or version');
  if (!Array.isArray(record.layers) || !record.layers.length || record.layers.length > cadDrawingLimits.layers
    || !Array.isArray(record.entities) || record.entities.length > cadDrawingLimits.entities
    || !Array.isArray(record.dimensions) || record.dimensions.length > cadDrawingLimits.dimensions) throw Error('Drawing exceeds supported limits');
  const layerIds = new Set<string>();
  const layers = Array.from(record.layers, value => {
    const layer = object(value); keys(layer, ['id', 'name', 'visible', 'locked']);
    const id = identifier(layer.id);
    if (layerIds.has(id) || typeof layer.name !== 'string' || !layer.name.trim() || layer.name.length > 255
      || /[\u0000-\u001f\u007f]/u.test(layer.name) || typeof layer.visible !== 'boolean' || typeof layer.locked !== 'boolean') throw Error('Invalid drawing layer');
    layerIds.add(id); return { id, name: layer.name, visible: layer.visible, locked: layer.locked };
  });
  const entityMap = new Map<string, CadDrawingEntity>(); let vertices = 0, totalReferences = 0, totalTextLength = 0, reconstructionJoins = 0;
  const entities = Array.from(record.entities, value => {
    const entity = cadValidateDrawingEntity(value);
    // Creation-time evidence has an independent quota, including after edits.
    if (entity.kind === 'region') reconstructionJoins += entity.sourceReconstruction?.lineJoins?.length ?? 0;
    if (reconstructionJoins > cadDrawingLimits.vertices) throw Error('Drawing reconstruction evidence budget exceeded');
    if (entity.kind === 'text') { totalTextLength += entity.text.length; if (totalTextLength > cadDrawingLimits.totalTextLength) throw Error('Drawing text character budget exceeded'); }
    vertices += entity.kind === 'spline' ? entity.controlPoints.length : entity.kind === 'region' ? entity.loops.reduce((sum,loop)=>sum+loop.points.length,0) : entity.kind === 'polyline' || entity.kind === 'path' ? entity.points.length : entity.kind === 'line' ? 2 : 1;
    totalReferences += (entity.sourceRef ? 1 : 0) + (entity.sourceRefs?.length ?? 0);
    if (totalReferences > cadDrawingLimits.sourceRefs) throw Error('Drawing source reference budget exceeded');
    if (!layerIds.has(entity.layerId) || entityMap.has(entity.id) || vertices > cadDrawingLimits.vertices) throw Error('Invalid entity layer, duplicate id, or vertex budget');
    entityMap.set(entity.id, entity); return entity;
  });
  const dimensionIds = new Set<string>();
  const dimensions = Array.from(record.dimensions, value => {
    const dimension = object(value); keys(dimension, ['id', 'kind', 'entityId', 'edgeIndex', 'edgeCount', 'vertexIndex', 'reflex', 'offset', 'axis', 'textOffset', 'tolerance']);
    const id = identifier(dimension.id), entityId = identifier(dimension.entityId), entity = entityMap.get(entityId);
    if (entity?.kind === 'point') throw Error('Point objects cannot be linked dimension geometry');
    if (entity?.kind === 'text') throw Error('Text objects cannot be linked dimension geometry');
    const kind = dimension.kind, offset = dimension.offset, edgeIndex = dimension.edgeIndex;
    if (dimensionIds.has(id) || !entity || typeof kind !== 'string' || !['aligned', 'diameter', 'radius', 'angle', 'arc-length', 'arc-sweep'].includes(kind)
      || typeof offset !== 'number' || !Number.isFinite(offset) || Math.abs(offset) > cadDrawingLimits.coordinate || offset === 0) throw Error('Invalid linked drawing dimension');
    const edgeCount = dimension.edgeCount;
    if (edgeCount !== undefined && ((kind !== 'arc-length' && kind !== 'arc-sweep') || entity.kind !== 'path'
      || typeof edgeCount !== 'number' || !Number.isSafeInteger(edgeCount) || edgeCount < 1 || edgeCount > entity.bulges.length)) {
      throw Error('An arc dimension range requires a positive count of linked path edges');
    }
    const textOffset=dimension.textOffset;
    if(textOffset!==undefined&&((kind!=='radius'&&kind!=='diameter')||typeof textOffset!=='number'||!Number.isFinite(textOffset)||Math.abs(textOffset)>cadDrawingLimits.coordinate))throw Error('Text offset is exclusive to radial dimensions and must be finite');
    const tolerance = cadDrawingValidateDimensionTolerance(dimension.tolerance, kind as CadDrawingDimension['kind'], cadDrawingLimits.coordinate);
    if (dimension.axis !== undefined && (kind !== 'aligned' || dimension.axis !== 'x' && dimension.axis !== 'y')) throw Error('Dimension axis is exclusive to aligned dimensions and must be x or y');
    if (kind !== 'angle' && (dimension.vertexIndex !== undefined || dimension.reflex !== undefined)) throw Error('Angular fields are exclusive to angle dimensions');
    if (kind === 'angle') {
      cadDrawingAngularGeometryFromEntity(entity, { id, entityId, kind: 'angle', offset, ...(edgeIndex !== undefined ? { edgeIndex: edgeIndex as number } : {}), vertexIndex: dimension.vertexIndex as number, ...(dimension.reflex !== undefined ? { reflex: dimension.reflex as boolean } : {}) });
    } else if (kind === 'arc-sweep') {
      cadDrawingArcSweepDimensionGeometry(entity,{id,entityId,kind:'arc-sweep',offset,...(edgeIndex!==undefined?{edgeIndex:edgeIndex as number}:{}),...(edgeCount!==undefined?{edgeCount:edgeCount as number}:{})});
    } else if (kind === 'arc-length') {
      cadDrawingArcLengthDimensionGeometry(entity,{id,entityId,kind:'arc-length',offset,...(edgeIndex!==undefined?{edgeIndex:edgeIndex as number}:{}),...(edgeCount!==undefined?{edgeCount:edgeCount as number}:{})});
    } else if (kind === 'aligned') {
      const count = entity.kind === 'line' ? 1 : entity.kind === 'polyline' || entity.kind === 'path' ? entity.points.length - (entity.closed ? 0 : 1) : 0;
      if (!count || edgeIndex !== undefined && (typeof edgeIndex !== 'number' || !Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= count)) throw Error('Invalid aligned dimension edge');
      if (entity.kind === 'path' && entity.bulges[(edgeIndex as number | undefined) ?? 0] !== 0) throw Error('Aligned dimensions require a straight path edge');
    } else if ((kind === 'radius' || kind === 'diameter') && entity.kind === 'path') {
      if (typeof edgeIndex !== 'number' || !Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= entity.bulges.length || !cadDrawingPathEdge(entity, edgeIndex).arc) throw Error('Path radial dimension requires an explicit curved edge');
    } else if (edgeIndex !== undefined || entity.kind !== 'circle' && entity.kind !== 'arc') throw Error('Radial dimension requires a compatible circle or arc');
    if(textOffset!==undefined){
      const arc=entity.kind==='path'?cadDrawingPathEdge(entity,edgeIndex as number).arc:entity.kind==='arc'?entity:undefined;
      const center=entity.kind==='circle'?entity.center:arc!.center,end:CadDrawingPoint=entity.kind==='circle'?[center[0]+entity.radius,center[1]]:cadDrawingArcPoint(arc!,.5);
      const start:CadDrawingPoint=kind==='diameter'?(entity.kind==='circle'?[center[0]-entity.radius,center[1]]:[center[0]-(end[0]-center[0]),center[1]-(end[1]-center[1])]):[...center];
      cadDrawingRadialDimensionLayout(start,end,offset,textOffset as number);
    }
    dimensionIds.add(id);
    return { id, entityId, kind: kind as CadDrawingDimension['kind'], offset, ...(edgeCount !== undefined ? {edgeCount: edgeCount as number} : {}), ...(textOffset!==undefined?{textOffset:Object.is(textOffset,-0)?0:textOffset as number}:{}), ...(tolerance ? {tolerance} : {}), ...(dimension.axis !== undefined ? { axis: dimension.axis as 'x' | 'y' } : {}), ...(edgeIndex !== undefined ? { edgeIndex: edgeIndex as number } : {}), ...(kind === 'angle' ? { vertexIndex: dimension.vertexIndex as number, ...(dimension.reflex !== undefined ? { reflex: dimension.reflex as boolean } : {}) } : {}) };
  });
  let originMetres: [number, number, number] | undefined;
  if (record.originMetres !== undefined) {
    const origin = record.originMetres;
    if (!Array.isArray(origin) || origin.length !== 3 || ![0, 1, 2].every(index => Object.hasOwn(origin, index))
      || !origin.every(value => typeof value === 'number' && Number.isFinite(value))) throw Error('Invalid drawing world origin');
    originMetres = [...origin] as [number, number, number];
  }
  const provenance = record.sourceCopy !== undefined ? sourceCopy(record.sourceCopy) : undefined;
  if (provenance && !originMetres) throw Error('Source copies require an explicit world origin');
  return { version: 1, units: 'm', ...(record.displayUnit !== undefined ? { displayUnit: record.displayUnit as 'm' | 'cm' | 'mm' } : {}), layers, entities, dimensions,
    ...(record.blocks!==undefined ? {blocks:cadReadBlocks(record.blocks,entityMap)} : {}),
    ...(originMetres ? { originMetres } : {}), ...(provenance ? { sourceCopy: provenance } : {}) };
}
