import {cadDrawingBulgeSpline} from './cadDrawingBulgeSpline';
import type {CadDrawingBulgeSourceReconstruction} from './cadDrawingBulgeSourceReconstruction';
import type {CadDrawingSourceHatchReconstruction} from './cadDrawingSourceHatchEdgeLoops';
import type {CadDrawingRegionSourceReconstruction} from './cadDrawingRegionSourceReconstruction';
import {cadDrawingSourceEllipseFrame} from './cadDrawingSourceEllipseFrame';
import {cadDrawingSourceSplineFrame} from './cadDrawingSourceSplineFrame';
import {cadReconstructDrawingSourceFitSpline} from './cadDrawingSourceFitSplineReconstruction';
import type {CadDrawingSourceControlSpline} from './cadDrawingSourceSplineEvidence';
import type {CadDrawingSplineSourceReconstruction} from './cadDrawingDocument';
import {cadDrawingSourceText,type CadDrawingSourceTextCandidate} from './cadDrawingSourceText';
import {CadRegionCurveError,CadRegionTopologyError,cadRegionLocalBounds,cadRegionWorldPoint,cadRegionTopology,type CadRegionLoop} from '#shared/cad-region';
import {cadSceneCompletenessScope} from '#shared/agents';
import {cadCreateDrawingSourceSkippedDiagnostics,type CadDrawingSourceSkipMetadata,type CadDrawingSourceSkipReason,type CadDrawingSourceCopySkippedDiagnostics} from './cadDrawingSourceCopyDiagnostics';
import type { CadPreviewArtifact } from '../../../shared/cad-preview/contracts';
import { cadCreatePlacedSpatialPlaneWriter, cadWalkPlacedSpatialScene, type CadPlacedSpatialEntity, type CadDeferredSpatialMesh } from '../../../shared/cad-preview/CadSpatialScene';
import { cadAdmitSourceDisplayScene } from '../source/cadAdmitSourceDisplayScene';
import type { CadSourceDisplayBinding } from '../source/cadSourceDisplayContracts';
import {cadDrawingProjectSourcePath} from './cadDrawingSourcePath';
import type {CadDrawingSourceEvidenceResult} from './cadDrawingSourceEvidence';
import {cadDrawingBlockSourceKey} from './cadDrawingBlockSourceEvidence';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingProducerScalarMath} from './cadDrawingProducerPrecision';
import { cadDrawingNormalizeAngle } from './cadDrawingArc';
import { cadDrawingLimits, cadValidateDrawingDocument, cadValidateDrawingEntity, type CadDrawingDocument, type CadDrawingEntity, type CadDrawingSourceCopy } from './cadDrawingDocument';

export type CadDrawingSourceCopyOptions = { planeZMetres?: number; originMetres?: [number, number, number] };
export type CadDrawingSourceCopyReport = {
  exactSourceRegionEntities?:number;
  reconstructedSourceRegionEntities?:number;
  reconstructedSourceSplineEntities?:number;
  sourceRegionMaxDeviationMetres?:number;
  kind: 'derived-source-copy-report.v1'; sourceLeafCount: number; convertedEntities: number; copiedLayerCount: number;
  hiddenLeaves: number; unsupportedLeaves: number; nonCoplanarLeaves: number; nonUniformCurveLeaves: number; degenerateLeaves: number;
  /** Placed annotation leaves are excluded, including geometry inside dimension INSERTs. */
  exactSourcePathEntities?: number; sampledPolylineEntities?: number; copiedTextAnnotations?: number;
  annotationLeaves?: number; sourceModelEntityCount?: number; sourceReachableEntityCount?: number;
  skippedDiagnostics?: CadDrawingSourceCopySkippedDiagnostics;
  skippedLeaves: number; skipReasons: Record<string, number>; partial: boolean; planeZMetres: number;
  planeSelection: 'requested' | 'zero' | 'first_coplanar'; originMetres: [number, number, number]; warnings: string[];
};
export type CadPreparedDrawingSourceCopy = { document: CadDrawingDocument; report: CadDrawingSourceCopyReport };
type XYZ = [number, number, number];
type SourcePathCandidate={kind:'sourcePath';constantWidth?:number;points:XYZ[];uv:[number,number][];bulges:number[];closed:boolean;plane:number;frame:{x:XYZ;y:XYZ};write:(u:number,v:number)=>XYZ};
type SourceRegionCandidate={kind:'sourceRegion';sourceReconstruction?:CadDrawingSourceHatchReconstruction;sourceMaxDeviation?:number;anchor:XYZ;relativeAnchor:(reference:XYZ)=>XYZ;originUV:readonly[number,number];loops:readonly CadRegionLoop[];hatchStyle:0|1|2;sourcePattern?:{name:string;solid:boolean};frame:{x:XYZ;y:XYZ};plane:number};
type SourcePointCandidate={kind:'sourcePoint';anchor:XYZ;relativePoint:(reference:XYZ)=>XYZ;plane:number};

type SourceEllipseCandidate = {
  kind: 'sourceEllipse'; anchor: XYZ; relativeCenter: (reference: XYZ) => XYZ;
  center: [number, number]; radius: number; startAngle: number; sweepAngle: number;
  frame: {x: XYZ; y: XYZ}; plane: number;
};
type SourceSplineCandidate = {
  kind: 'sourceSpline'; anchor: XYZ; relativeAnchor: (reference: XYZ) => XYZ;
  originUV: [number, number]; controlPoints: [number, number][];
  degree: number; knots: readonly number[]; weights?: readonly number[];
  closed: boolean; periodic: boolean; frame: {x: XYZ; y: XYZ}; plane: number;
  sourceReconstruction?: CadDrawingSplineSourceReconstruction;
  sourceBulgeReconstruction?: Pick<CadDrawingBulgeSourceReconstruction, 'method' | 'maxDeviationSourceUnits' | 'sourceEdgeCount' | 'bezierSpanCount'>;
};
type Candidate = SourceSplineCandidate | SourceEllipseCandidate | SourcePointCandidate | CadDrawingSourceTextCandidate | SourcePathCandidate | SourceRegionCandidate | { kind: 'line' | 'polyline'; points: XYZ[]; closed: boolean; plane: number; ellipseParameterPrecisionLimited?: boolean; splineParameterPrecisionLimited?: boolean } | { kind: 'circle' | 'arc'; center: XYZ; anchor: XYZ; radius: number; startAngle: number; sweepAngle: number; plane: number };
type SourceReference=Pick<CadPlacedSpatialEntity,'ancestorLayers'|'ancestorInstances'|'sourceInstanceKey'|'primitivePath'|'createSourcePlaneWriter'>&{entity:Pick<CadPlacedSpatialEntity['entity'],0|1|2|3>};
const sourceMeshReference=(mesh:CadDeferredSpatialMesh):SourceReference=>({...mesh,entity:mesh.header});
type Classification = { candidate: Candidate } | { reason: CadDrawingSourceSkipReason; message?: string };
const TAU = Math.PI * 2, PLANE_TOLERANCE_METRES = 1e-8;
class SourceNumericRangeError extends Error {}
function sourcePointInRange(point:[number,number]):[number,number] {
  if(point.some(value=>!Number.isFinite(value)||Math.abs(value)>cadDrawingLimits.coordinate))throw new SourceNumericRangeError('Source point exceeds the drawing coordinate range');
  return point;
}
function sourceGeometryFailureReason(error:unknown):CadDrawingSourceSkipReason {
  if(error instanceof SourceNumericRangeError||(error instanceof CadRegionTopologyError||error instanceof CadRegionCurveError)&&error.reason==='numeric_range')return 'numeric_range';
  if(error instanceof CadRegionTopologyError&&error.reason==='work_budget')return 'topology_budget';
  return 'degenerate';
}
// Native entity semantics and placed ancestry are authoritative here. Block
// names are deliberately irrelevant: a legitimate business block may be *D1.
const ANNOTATION_ENTITY_TYPES = new Set(['DIMENSION', 'ARC_DIMENSION', 'LARGE_RADIAL_DIMENSION', 'TEXT', 'MTEXT', 'LEADER', 'MLEADER', 'MULTILEADER', 'ATTRIB', 'ATTDEF', 'TOLERANCE', 'TABLE', 'ACAD_TABLE']);
function isAnnotation(entityType: string, ancestors: readonly { entityType: string }[]): boolean {
  return [entityType, ...ancestors.map(instance => instance.entityType)].some(type => ANNOTATION_ENTITY_TYPES.has(type.trim().toUpperCase()));
}

/** Mirrors native dxf_ocs.cpp (not a guessed XY projection): normalize using
 * sqrt(dot) with max-component fallback for extreme magnitudes, Y helper only when both normalized XY components are <1/64,
 * then X=normalize(helper cross N), Y=N cross X. Native spatial_payload emits
 * G3 origin=N*elevation and these same axes; its P payload is display-only. */
function nativeOcsFrame(extrusion:readonly[number,number,number],elevation:number):{origin:XYZ;x:XYZ;y:XYZ}|null{
 if(!Array.isArray(extrusion)||extrusion.length!==3||!extrusion.every(Number.isFinite)||!Number.isFinite(elevation))return null;
 const normalize=(v:XYZ):XYZ|null=>{
  const length=Math.sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]);
  if(Number.isFinite(length)&&length>1e-15)return[v[0]/length,v[1]/length,v[2]/length];
  const scale=Math.max(Math.abs(v[0]),Math.abs(v[1]),Math.abs(v[2]));
  if(!Number.isFinite(scale)||scale===0)return null;
  const scaled:XYZ=[v[0]/scale,v[1]/scale,v[2]/scale];
  const scaledLength=Math.hypot(...scaled);
  if(!Number.isFinite(scaledLength))return null;
  return[scaled[0]/scaledLength,scaled[1]/scaledLength,scaled[2]/scaledLength];
 },cross=(a:XYZ,b:XYZ):XYZ=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],normal=normalize([extrusion[0],extrusion[1],extrusion[2]]);
 if(!normal)return null;const helper:XYZ=Math.abs(normal[0])<1/64&&Math.abs(normal[1])<1/64?[0,1,0]:[0,0,1],x=normalize(cross(helper,normal));if(!x)return null;const y=cross(normal,x),origin:XYZ=[normal[0]*elevation,normal[1]*elevation,normal[2]*elevation];return[...origin,...x,...y].every(Number.isFinite)?{origin,x,y}:null;
}
/** Component-local ULP admission accommodates native/JS arithmetic order. No
 * absolute floor may erase a meaningful near-axis component or source shift. */
function sourceFrameComponentMatches(actual:number,expected:number){return actual===expected||Number.isFinite(actual)&&Number.isFinite(expected)&&Math.abs(actual-expected)<=4*Math.max(cadDrawingCoordinateUlp(actual),cadDrawingCoordinateUlp(expected));}
function matchesNativeOcsPrimitive(primitive:readonly unknown[],expected:NonNullable<ReturnType<typeof nativeOcsFrame>>,closed:boolean):boolean{
 if(primitive[0]!=='G3'||!Array.isArray(primitive[4])||primitive[4][0]!=='P'||primitive[4][2]!==closed)return false;
 return[expected.origin,expected.x,expected.y].every((basis,index)=>{const actual=primitive[index+1];return Array.isArray(actual)&&actual.length===3&&basis.every((value,axis)=>typeof actual[axis]==='number'&&sourceFrameComponentMatches(actual[axis],value));});
}

/** Build a detached editable derivative from complete, bound, analytic source leaves.
 * Admission is consistency checking, not a new access credential or native quantity claim.
 */
export function cadPrepareDrawingSourceCopy(scene: unknown, preview: CadPreviewArtifact, binding: CadSourceDisplayBinding, options: CadDrawingSourceCopyOptions = {}, sourceEvidence?:CadDrawingSourceEvidenceResult): CadPreparedDrawingSourceCopy {
  cadAdmitSourceDisplayScene(scene, preview, binding);
  if (preview.kind !== 'cad_scene' || preview.complete !== true || preview.version !== 'cad-scene.v2' || typeof preview.completenessScope !== 'string' || cadSceneCompletenessScope(preview.completenessScope) === null) throw Error('Editable source copy requires a complete v2 source scene');
  if (options.planeZMetres !== undefined && !Number.isFinite(options.planeZMetres)) throw Error('Invalid source-copy plane');
  if (options.originMetres !== undefined && (!Array.isArray(options.originMetres) || options.originMetres.length !== 3 || ![0, 1, 2].every(index => Object.hasOwn(options.originMetres!, index)) || !options.originMetres.every(Number.isFinite))) throw Error('Invalid source-copy origin');
  const scale = binding.scaleToMetres, sourceLayers=scene.layers;
  // Definition identity is bound in the raw owning block, not the reflected /
  // scaled placed frame. Index once; an array can reuse one verified member.
  const roots=new Map<string,typeof scene.model>();for(const entity of scene.model){const list=roots.get(entity[0]);if(list)list.push(entity);else roots.set(entity[0],[entity]);}
  const blockNames=new Map<string,number>(),blocks=new Map(scene.blocks.map(block=>{blockNames.set(block[1],(blockNames.get(block[1])??0)+1);const members=new Map<string,typeof block[3]>();for(const entity of block[3]){const list=members.get(entity[0]);if(list)list.push(entity);else members.set(entity[0],[entity]);}return[block[0],{block,members}] as const;}));
  const directHandles=new Map<string,number>();
  cadWalkPlacedSpatialScene(scene,leaf=>{if(!leaf.ancestorInstances.length)directHandles.set(leaf.entity[0],(directHandles.get(leaf.entity[0])??0)+1);},{onDeferredMesh:mesh=>{if(!mesh.ancestorInstances.length)directHandles.set(mesh.header[0],(directHandles.get(mesh.header[0])??0)+1);}});
  function classifySourceRegion(leaf:SourceReference,primitiveSupported:boolean):Classification{
    if(isAnnotation(leaf.entity[1],leaf.ancestorInstances))return{reason:'annotation'};
    const sourceRegionType=leaf.entity[1].toUpperCase();
      const isRegion=sourceRegionType==='REGION';
      if(leaf.primitivePath.length)return{reason:'unsupported_curve_evidence'};
      const instance=leaf.ancestorInstances[0],owningInstance=leaf.ancestorInstances.at(-1),owner=owningInstance?blocks.get(owningInstance.blockName):undefined;
      const key=instance&&owner?cadDrawingBlockSourceKey(instance.handle,leaf.entity[0],owner.block[1]):undefined;
      const blockEvidence=key?(isRegion?sourceEvidence?.blockRegions?.get(key):sourceEvidence?.blockHatches?.get(key)):undefined;
      const evidence=instance?blockEvidence:isRegion?sourceEvidence?.regions?.get(leaf.entity[0]):sourceEvidence?.hatches?.get(leaf.entity[0]);
      if(!evidence){const unsupported=key?(isRegion?sourceEvidence?.blockRegionUnsupported?.get(key):sourceEvidence?.blockHatchUnsupported?.get(key)):sourceEvidence?.unsupported.get(leaf.entity[0]);return{reason:unsupported?.reason==='missing-evidence'?'missing_curve_evidence':'unsupported_curve_evidence',message:unsupported?.message};}
      if(instance){
        const root=roots.get(instance.handle),members=owner?.members.get(leaf.entity[0]);
        if(!blockEvidence||!owner||blockNames.get(owner.block[1])!==1||root?.length!==1||!leaf.ancestorInstances.every(ancestor=>['INSERT','MINSERT'].includes(ancestor.entityType.toUpperCase()))||root[0]![4][0]!=='I3'||root[0]![4][1]!==instance.blockName||members?.length!==1||members[0]![1].toUpperCase()!==sourceRegionType||!(isRegion?(members[0]![4][0]==='P3'&&members[0]![4][2]===true||members[0]![4][0]==='M3'):members[0]![4][0]==='H3')||sourceLayers[members[0]![2]]!==blockEvidence.layer||blockEvidence.rootInsertHandle!==instance.handle||blockEvidence.definitionBlockName!==owner.block[1])return{reason:'unsupported_curve_evidence'};
      }else if(directHandles.get(leaf.entity[0])!==1)return{reason:'unsupported_curve_evidence'};
      if(!primitiveSupported||!leaf.createSourcePlaneWriter||evidence.handle!==leaf.entity[0]||evidence.layer!==sourceLayers[leaf.entity[2]]||evidence.scaleToMetres!==scale||evidence.unitSource!==binding.unitSource)return{reason:'unsupported_curve_evidence'};
      const ocs=nativeOcsFrame(evidence.extrusion,evidence.elevationOcs[2]);
      if(!ocs||evidence.elevationOcs[0]!==0||evidence.elevationOcs[1]!==0)return{reason:'unsupported_curve_evidence'};
      try{
        cadRegionTopology(evidence.loops);
        const originUV=evidence.loops[0]!.points[0]!,translation=evidence.sourceCoordinateTranslation,writerAnchor=translation??originUV,sourceFrame={origin:ocs.origin,xAxis:ocs.x,yAxis:ocs.y},placed=leaf.createSourcePlaneWriter(sourceFrame,writerAnchor);
        // Keep the common OCS gauge separate from the intrinsic coordinates.
        // Adding them first can erase small circles next to large source centres.
        const writePoint=(writer:typeof placed,u:number,v:number):XYZ=>{const output:number[]=[];if(translation)writer.write(translation[0],translation[1],u,v,output,0);else writer.write(u,v,0,0,output,0);return output as XYZ;};
        const point=(u:number,v:number):XYZ=>writePoint(placed,u,v);
        const anchor=point(...originUV),plane=anchor[2]*scale,bounds=cadRegionLocalBounds(evidence.loops);
        if(!Number.isFinite(plane)||!anchor.every(Number.isFinite))return{reason:'degenerate'};
        const relativePlane=leaf.createSourcePlaneWriter(sourceFrame,writerAnchor,anchor);
        const relativePoint=(u:number,v:number):XYZ=>writePoint(relativePlane,u,v);
        if(relativePoint(...originUV)[2]!==0)return{reason:'non_coplanar'};
        const corners=[bounds.min,[bounds.max[0],bounds.min[1]],bounds.max,[bounds.min[0],bounds.max[1]]] as const;
        if(corners.some(uv=>{const p=relativePoint(uv[0],uv[1]);return!p.every(Number.isFinite)||Math.abs(p[2]*scale)>PLANE_TOLERANCE_METRES;}))return{reason:'non_coplanar'};
        const relativeAnchor=(reference:XYZ):XYZ=>writePoint(leaf.createSourcePlaneWriter!(sourceFrame,writerAnchor,reference),...originUV);
        return{candidate:{kind:'sourceRegion',sourceMaxDeviation:'sourceReconstruction' in evidence?evidence.sourceReconstruction?.maxDeviationSourceUnits:undefined,sourceReconstruction:'sourceReconstruction' in evidence?evidence.sourceReconstruction:undefined,anchor,relativeAnchor,originUV,loops:evidence.loops,hatchStyle:evidence.hatchStyle,...(!isRegion&&'sourcePattern' in evidence?{sourcePattern:evidence.sourcePattern}:{}),frame:{x:[...placed.xAxis],y:[...placed.yAxis]},plane}};
      }catch(error){return{reason:sourceGeometryFailureReason(error)};}
  }
  function classify(leaf: CadPlacedSpatialEntity): Classification {
    if(['TEXT','MTEXT'].includes(leaf.entity[1].toUpperCase())&&!isAnnotation('',leaf.ancestorInstances))return cadDrawingSourceText(leaf,scale);
    if (isAnnotation(leaf.entity[1], leaf.ancestorInstances)) return { reason: 'annotation' };
    const primitive = leaf.entity[4], tag = primitive[0];
    if(tag==='S3'&&primitive[1].length===0)return{reason:'hidden'};
    const sourceRegionType=leaf.entity[1].toUpperCase();
    if(sourceRegionType==='HATCH'||sourceRegionType==='REGION')return classifySourceRegion(leaf,sourceRegionType==='REGION'?tag==='P3'&&primitive[2]===true:tag==='H3');
    if(sourceRegionType==='POINT'){
      if(tag!=='D3'||leaf.primitivePath.length||!leaf.createSourcePlaneWriter)return{reason:'unsupported'};
      const root=leaf.ancestorInstances[0],owner=leaf.ancestorInstances.at(-1),definition=owner?blocks.get(owner.blockName):undefined;
      const rootRows=root?roots.get(root.handle):roots.get(leaf.entity[0]);
      if(rootRows?.length!==1)return{reason:'unsupported'};
      if(root&&(!leaf.ancestorInstances.every(instance=>['INSERT','MINSERT'].includes(instance.entityType.toUpperCase()))||rootRows[0]![4][0]!=='I3'||rootRows[0]![4][1]!==root.blockName))return{reason:'unsupported'};
      const members=definition?.members.get(leaf.entity[0]),raw=root?members?.length===1?members[0]:undefined:rootRows[0];
      if(root&&(!definition||blockNames.get(definition.block[1])!==1)||!raw||raw[1].toUpperCase()!=='POINT'||raw[2]!==leaf.entity[2]||raw[4][0]!=='D3')return{reason:'unsupported'};
      const frame={origin:[raw[4][1],raw[4][2],raw[4][3]] as XYZ,xAxis:[1,0,0] as XYZ,yAxis:[0,1,0] as XYZ};
      const evaluate=(reference?:XYZ):XYZ=>{const result:number[]=[];leaf.createSourcePlaneWriter!(frame,[0,0],reference).write(0,0,0,0,result,0);return result as XYZ;};
      const anchor=evaluate(),plane=anchor[2]*scale;
      if(!anchor.every(Number.isFinite)||!Number.isFinite(plane))return{reason:'degenerate'};
      return{candidate:{kind:'sourcePoint',anchor,plane,relativePoint:reference=>evaluate(reference)}};
    }
    let splineParameterPrecisionLimited = false;
    if (sourceRegionType === 'SPLINE' && tag === 'P3' && !leaf.primitivePath.length) {
      const instance = leaf.ancestorInstances[0], owningInstance = leaf.ancestorInstances.at(-1);
      const owner = owningInstance ? blocks.get(owningInstance.blockName) : undefined;
      const key = instance && owner ? cadDrawingBlockSourceKey(instance.handle, leaf.entity[0], owner.block[1]) : undefined;
      const blockEvidence = key ? sourceEvidence?.blockSplines?.get(key) : undefined;
      const evidence = instance ? blockEvidence : sourceEvidence?.splines?.get(leaf.entity[0]);
      if (evidence) {
        if (instance) {
          const root = roots.get(instance.handle), members = owner?.members.get(leaf.entity[0]);
          if (!blockEvidence || !owner || blockNames.get(owner.block[1]) !== 1 || root?.length !== 1
              || !leaf.ancestorInstances.every(ancestor => ['INSERT', 'MINSERT'].includes(ancestor.entityType.toUpperCase()))
              || root[0]![4][0] !== 'I3' || root[0]![4][1] !== instance.blockName || members?.length !== 1
              || members[0]![1].toUpperCase() !== 'SPLINE' || members[0]![4][0] !== 'P3'
              || sourceLayers[members[0]![2]] !== blockEvidence.layer || blockEvidence.rootInsertHandle !== instance.handle
              || blockEvidence.definitionBlockName !== owner.block[1]) return {reason: 'unsupported_curve_evidence'};
        } else if (directHandles.get(leaf.entity[0]) !== 1) return {reason: 'unsupported_curve_evidence'};
        if (evidence.handle !== leaf.entity[0] || evidence.layer !== sourceLayers[leaf.entity[2]]
            || evidence.scaleToMetres !== scale || evidence.unitSource !== binding.unitSource || !leaf.createSourcePlaneWriter) {
          return {reason: 'unsupported_curve_evidence'};
        }
        let source: CadDrawingSourceControlSpline | undefined;
        let sourceReconstruction: CadDrawingSplineSourceReconstruction | undefined;
        if ('sourceFitSpline' in evidence) {
          const rebuilt = cadReconstructDrawingSourceFitSpline(evidence.sourceFitSpline);
          if ('reason' in rebuilt) {
            splineParameterPrecisionLimited = rebuilt.reason === 'numeric_range';
          } else {
            const {geometry, reconstruction} = rebuilt;
            source = {...evidence.sourceFitSpline, ...geometry, basis: 'control-points',
              domain: [geometry.knots[geometry.degree]!, geometry.knots[geometry.controlPoints.length]!]};
            sourceReconstruction = {
              kind: reconstruction.kind, method: reconstruction.method, authorControlPoints: false,
              constructionParameterization: reconstruction.constructionParameterization,
              parameterization: reconstruction.parameterization,
              endpointConditions: {...reconstruction.endpointConditions},
              fitPointCount: evidence.sourceFitSpline.fitPoints.length,
            };
          }
        } else {
          source = evidence.sourceSpline;
        }
        let intrinsic: ReturnType<typeof cadDrawingSourceSplineFrame> | undefined;
        try {
          if (source) intrinsic = cadDrawingSourceSplineFrame({sourceSpline: source});
        } catch (error) {
          if (!(error instanceof CadRegionCurveError) || error.reason !== 'numeric_range') throw error;
          splineParameterPrecisionLimited = true;
        }
        if (intrinsic && source) {
          const sourceFrame = intrinsic.frame;
          const placed = leaf.createSourcePlaneWriter(sourceFrame, [0, 0]);
          const anchor: number[] = [];
          placed.write(0, 0, 0, 0, anchor, 0);
          if (anchor.length !== 3 || !anchor.every(Number.isFinite)) return {reason: 'numeric_range'};
          const relativePlane = leaf.createSourcePlaneWriter(sourceFrame, [0, 0], anchor as XYZ);
          for (const point of intrinsic.controlPoints) {
            const relative: number[] = [];
            relativePlane.write(point[0], point[1], -intrinsic.originUV[0], -intrinsic.originUV[1], relative, 0);
            if (!relative.every(Number.isFinite)) return {reason: 'numeric_range'};
            if (Math.abs(relative[2]! * scale) > PLANE_TOLERANCE_METRES) return {reason: 'non_coplanar'};
          }
          const relativeAnchor = (reference: XYZ): XYZ => {
            const result: number[] = [];
            leaf.createSourcePlaneWriter!(sourceFrame, [0, 0], reference).write(0, 0, 0, 0, result, 0);
            return result as XYZ;
          };
          return {candidate: {
            kind: 'sourceSpline', anchor: anchor as XYZ, relativeAnchor, originUV: intrinsic.originUV,
            controlPoints: intrinsic.controlPoints, degree: source.degree, knots: source.knots,
            ...(source.weights ? {weights: source.weights} : {}), closed: source.closed, periodic: source.periodic,
            frame: {x: [...placed.xAxis], y: [...placed.yAxis]}, plane: anchor[2]! * scale,
            ...(sourceReconstruction ? {sourceReconstruction} : {}),
          }};
        }
      }
    }
    let ellipseClosed:boolean|undefined;
    let ellipseParameterPrecisionLimited = false;
    if(sourceRegionType==='ELLIPSE'){
      if(tag!=='P3'||leaf.primitivePath.length)return{reason:'unsupported_curve_evidence'};
      const instance=leaf.ancestorInstances[0],owningInstance=leaf.ancestorInstances.at(-1),owner=owningInstance?blocks.get(owningInstance.blockName):undefined;
      const key=instance&&owner?cadDrawingBlockSourceKey(instance.handle,leaf.entity[0],owner.block[1]):undefined;
      const blockEvidence=key?sourceEvidence?.blockEllipses?.get(key):undefined;
      const evidence=instance?blockEvidence:sourceEvidence?.ellipses?.get(leaf.entity[0]);
      if(!evidence){const unsupported=key?sourceEvidence?.blockEllipseUnsupported?.get(key):sourceEvidence?.unsupported.get(leaf.entity[0]);return{reason:unsupported?.reason==='missing-evidence'?'missing_curve_evidence':'unsupported_curve_evidence',message:unsupported?.message};}
      if(instance){
        const root=roots.get(instance.handle),members=owner?.members.get(leaf.entity[0]);
        if(!blockEvidence||!owner||blockNames.get(owner.block[1])!==1||root?.length!==1||!leaf.ancestorInstances.every(ancestor=>['INSERT','MINSERT'].includes(ancestor.entityType.toUpperCase()))||root[0]![4][0]!=='I3'||root[0]![4][1]!==instance.blockName||members?.length!==1||members[0]![1].toUpperCase()!=='ELLIPSE'||members[0]![4][0]!=='P3'||sourceLayers[members[0]![2]]!==blockEvidence.layer||blockEvidence.rootInsertHandle!==instance.handle||blockEvidence.definitionBlockName!==owner.block[1])return{reason:'unsupported_curve_evidence'};
      }else if(directHandles.get(leaf.entity[0])!==1)return{reason:'unsupported_curve_evidence'};
      if(evidence.handle!==leaf.entity[0]||evidence.layer!==sourceLayers[leaf.entity[2]]||evidence.scaleToMetres!==scale||evidence.unitSource!==binding.unitSource)return{reason:'unsupported_curve_evidence'};
      const representableInterval = evidence.sourceEllipse.closed || evidence.sourceEllipse.sweepRadians !== TAU;
      ellipseParameterPrecisionLimited = !!evidence.analyticSupport && !representableInterval;
      if (evidence.analyticSupport && representableInterval) {
        if (!leaf.createSourcePlaneWriter) return {reason: 'unsupported_curve_evidence'};
        let intrinsic: ReturnType<typeof cadDrawingSourceEllipseFrame> | undefined;
        try {
          intrinsic = cadDrawingSourceEllipseFrame({...evidence, analyticSupport: evidence.analyticSupport});
        } catch (error) {
          if (!(error instanceof CadRegionCurveError) || error.reason !== 'numeric_range') throw error;
          ellipseParameterPrecisionLimited = true;
        }
        if (intrinsic) {
          const sourceFrame = intrinsic.frame;
          const placed = leaf.createSourcePlaneWriter(sourceFrame, [0, 0]);
          const xLength = Math.hypot(...placed.xAxis), yLength = Math.hypot(...placed.yAxis);
          if (!(xLength > 0) || !(yLength > 0)) return {reason: 'numeric_range'};
          if (Math.abs(placed.xAxis[2]) > xLength * Number.EPSILON * 128
            || Math.abs(placed.yAxis[2]) > yLength * Number.EPSILON * 128
            || Math.max(Math.abs(placed.xAxis[2]), Math.abs(placed.yAxis[2])) * scale > PLANE_TOLERANCE_METRES) {
            return {reason: 'non_coplanar'};
          }
          const anchor: number[] = [];
          placed.write(0, 0, Math.cos(intrinsic.startAngle), Math.sin(intrinsic.startAngle), anchor, 0);
          if (anchor.length !== 3 || !anchor.every(Number.isFinite)) return {reason: 'numeric_range'};
          const relativeCenter = (reference: XYZ): XYZ => {
            const result: number[] = [];
            leaf.createSourcePlaneWriter!(sourceFrame, [0, 0], reference).write(0, 0, 0, 0, result, 0);
            return result as XYZ;
          };
          return {candidate: {
            kind: 'sourceEllipse', anchor: anchor as XYZ, relativeCenter,
            center: [0, 0], radius: 1, startAngle: intrinsic.startAngle, sweepAngle: intrinsic.sweepAngle,
            frame: {x: [...placed.xAxis], y: [...placed.yAxis]}, plane: anchor[2]! * scale,
          }};
        }
      }
      ellipseClosed=evidence.sourceEllipse.closed;
    }
    if(leaf.entity[1].toUpperCase()==='LWPOLYLINE'&&(tag==='P3'||tag==='G3'&&primitive[4][0]==='P')){
      const nested=leaf.ancestorInstances.length>1,instance=leaf.ancestorInstances[0],owningInstance=leaf.ancestorInstances.at(-1),owner=owningInstance?blocks.get(owningInstance.blockName):undefined,key=instance&&owner?cadDrawingBlockSourceKey(instance.handle,leaf.entity[0],owner.block[1]):undefined;
      const memberEvidence=nested?sourceEvidence?.nestedPolylines:sourceEvidence?.blockPolylines;
      const evidence=instance?key?memberEvidence?.get(key):undefined:sourceEvidence?.polylines.get(leaf.entity[0]);
      if(evidence){
        let rawPrimitive:readonly unknown[]=primitive;
        if(instance){
          const root=roots.get(instance.handle),members=owner?.members.get(leaf.entity[0]),entry=memberEvidence?.get(key!);
          if(!entry||!owner||blockNames.get(owner.block[1])!==1||root?.length!==1||!['INSERT','MINSERT'].includes(root[0]![1].toUpperCase())||!leaf.ancestorInstances.every(ancestor=>['INSERT','MINSERT'].includes(ancestor.entityType.toUpperCase()))||root[0]![4][0]!=='I3'||root[0]![4][1]!==instance.blockName||members?.length!==1||members[0]![1].toUpperCase()!=='LWPOLYLINE'||sourceLayers[members[0]![2]]!==entry.layer||entry.rootInsertHandle!==instance.handle||entry.definitionBlockName!==owner.block[1]||entry.handle!==leaf.entity[0]||!leaf.createPlaneWriter)return {reason:'unsupported_curve_evidence'};
          rawPrimitive=members[0]![4];
          if(nested&&(!('rootEntityId'in entry)||!/^cad-entity:[a-f0-9]{32}$/u.test(entry.rootEntityId)||!/^cad-entity:[a-f0-9]{32}$/u.test(entry.definitionEntityId)||entry.entityId!==entry.definitionEntityId))return {reason:'unsupported_curve_evidence'};
        }else if(directHandles.get(leaf.entity[0])!==1)return {reason:'unsupported_curve_evidence'};
        if(leaf.primitivePath.length||sourceLayers[leaf.entity[2]]!==evidence.layer||evidence.scaleToMetres!==scale||evidence.unitSource!==binding.unitSource||evidence.handle!==leaf.entity[0])return {reason:'unsupported_curve_evidence'};
        const expected=nativeOcsFrame(evidence.extrusion,evidence.elevation);
        if(tag!=='G3'||!expected||!matchesNativeOcsPrimitive(rawPrimitive,expected,evidence.closed))return {reason:'unsupported_curve_evidence'};
        const uv:[number,number][]=evidence.points.map(point=>[point.x,point.y]);if(!uv.length)return {reason:'degenerate'};
        const placed=leaf.createPlaneWriter?leaf.createPlaneWriter(uv[0]!):cadCreatePlacedSpatialPlaneWriter(primitive,uv[0]!),write=(u:number,v:number):XYZ=>{const out:number[]=[];placed(u,v,0,0,out,0);return out as XYZ;},points:XYZ[]=uv.map(point=>write(point[0],point[1])),frame={x:[...primitive[2]] as XYZ,y:[...primitive[3]] as XYZ};
        // Native boundaryWcs/display P are never fitted, inverted or substituted
        // for these authoritative OCS vertices and their original bulges.
        const bulges=evidence.points.slice(0,evidence.closed?undefined:-1).map(point=>point.bulge),plane=points[0]![2]*scale;
        if(!Number.isFinite(plane)||points.some(point=>!point.every(Number.isFinite)))return {reason:'degenerate'};
        const check=cadDrawingProjectSourcePath({points:uv,bulges,closed:evidence.closed,constantWidth:evidence.constantWidth,frame,write,scaleToMetres:scale,originRaw:points[0]!});
        if (!check.ok && check.reason === 'non_uniform_curve' && !(evidence.constantWidth ?? 0) && leaf.createSourcePlaneWriter) {
          const rebuilt = cadDrawingBulgeSpline(uv, bulges, evidence.closed);
          if ('reason' in rebuilt) return {reason: rebuilt.reason === 'budget_exceeded' ? 'topology_budget' : rebuilt.reason === 'numeric_range' ? 'numeric_range' : 'degenerate'};
          const sourceFrame = {origin: expected.origin, xAxis: expected.x, yAxis: expected.y};
          const originUV = uv[0]!;
          const placedSource = leaf.createSourcePlaneWriter(sourceFrame, originUV);
          const evaluate = (reference?: XYZ): XYZ => {
            const result: number[] = [];
            leaf.createSourcePlaneWriter!(sourceFrame, originUV, reference).write(originUV[0], originUV[1], 0, 0, result, 0);
            return result as XYZ;
          };
          const anchor = evaluate();
          if (!anchor.every(Number.isFinite)) return {reason: 'numeric_range'};
          const relativePlane = leaf.createSourcePlaneWriter(sourceFrame, originUV, anchor);
          const zBound = cadDrawingProducerScalarMath.upperProduct(rebuilt.reconstruction.maxDeviationSourceUnits,
            cadDrawingProducerScalarMath.upperSum(Math.abs(placedSource.xAxis[2] * scale), Math.abs(placedSource.yAxis[2] * scale)));
          for (const control of rebuilt.geometry.controlPoints) {
            const relative: number[] = [];
            relativePlane.write(control[0], control[1], 0, 0, relative, 0);
            if (!relative.every(Number.isFinite)) return {reason: 'numeric_range'};
            if (Math.abs(relative[2]! * scale) + zBound > PLANE_TOLERANCE_METRES) return {reason: 'non_coplanar'};
          }
          return {candidate: {kind: 'sourceSpline', anchor, relativeAnchor: reference => evaluate(reference),
            originUV, controlPoints: rebuilt.geometry.controlPoints.map(point => [point[0], point[1]]), degree: rebuilt.geometry.degree,
            knots: rebuilt.geometry.knots, weights: rebuilt.geometry.weights, closed: rebuilt.closed, periodic: false,
            frame: {x: [...placedSource.xAxis], y: [...placedSource.yAxis]}, plane: anchor[2] * scale,
            sourceBulgeReconstruction: rebuilt.reconstruction}};
        }
        if(!check.ok)return {reason:check.reason==='non_coplanar'?'non_coplanar':check.reason==='non_uniform_curve'?'non_uniform_curve':check.reason==='numeric_range'?'numeric_range':'degenerate'};
        return {candidate:{kind:'sourcePath',points,uv,bulges,closed:evidence.closed,constantWidth:evidence.constantWidth,plane,frame,write}};
      }
      if(tag==='G3'||instance){const unsupported=instance&&key?(nested?sourceEvidence?.nestedPolylineUnsupported:sourceEvidence?.blockUnsupported)?.get(key):sourceEvidence?.unsupported.get(leaf.entity[0]);return {reason:unsupported&&unsupported.reason!=='missing-evidence'?'unsupported_curve_evidence':'missing_curve_evidence',message:unsupported?.message};}
    }
    if(tag==='G3'&&primitive[4][0]==='P'&&leaf.entity[1].toUpperCase()==='POLYLINE')return {reason:'missing_curve_evidence'};
    let points: XYZ[] = [], closed = false;
    if (tag === 'L3') points = [[primitive[1], primitive[2], primitive[3]], [primitive[4], primitive[5], primitive[6]]];
    else if (tag === 'P3') { if (primitive[1].length > cadDrawingLimits.vertices * 3) throw Error('Source polyline exceeds drawing vertex budget'); points = Array.from({ length: primitive[1].length / 3 }, (_, i) => [primitive[1][i * 3]!, primitive[1][i * 3 + 1]!, primitive[1][i * 3 + 2]!] as XYZ); closed = ellipseClosed??primitive[2]; }
    else if (tag === 'S3' && primitive[1].length === 0) return { reason: 'hidden' };
    else if (tag === 'G3') {
      const data = primitive[4], kind = data[0];
      if (kind !== 'L' && kind !== 'P' && kind !== 'C' && kind !== 'A') return { reason: 'unsupported' };
      const values = kind === 'P' ? data[1] as number[] : data.slice(1) as number[];
      const anchor: [number, number] = [values[0]!, values[1]!];
      const write = leaf.createPlaneWriter ? leaf.createPlaneWriter(anchor) : cadCreatePlacedSpatialPlaneWriter(primitive, anchor);
      const point = (u: number, v: number): XYZ => { const result: number[] = []; write(u, v, 0, 0, result, 0); return result as XYZ; };
      if (kind === 'L' || kind === 'P') {
        if (values.length > cadDrawingLimits.vertices * 2) throw Error('Source polyline exceeds drawing vertex budget');
        points = Array.from({ length: values.length / 2 }, (_, i) => point(values[i * 2]!, values[i * 2 + 1]!)); closed = kind === 'P' && data[2] === true;
      } else {
        const x = primitive[2], y = primitive[3], lx = Math.hypot(...x), ly = Math.hypot(...y), rawRadius = data[3] as number;
        if (!(lx > 0) || !(ly > 0) || !(rawRadius > 0)) return { reason: 'degenerate' };
        if (Math.abs(x[2]) > lx * Number.EPSILON * 128 || Math.abs(y[2]) > ly * Number.EPSILON * 128
          || rawRadius * Math.max(Math.abs(x[2]), Math.abs(y[2])) * scale > PLANE_TOLERANCE_METRES) return { reason: 'non_coplanar' };
        const dot = x.reduce((sum, value, axis) => sum + value / lx * (y[axis]! / ly), 0);
        if (Math.abs(lx - ly) > Math.max(lx, ly) * Number.EPSILON * 128 || Math.abs(dot) > Number.EPSILON * 128) {
          const instance = leaf.ancestorInstances.at(-1);
          const owner = instance ? blocks.get(instance.blockName) : undefined;
          const originals = instance ? owner?.members.get(leaf.entity[0]) : roots.get(leaf.entity[0]);
          if (!leaf.createSourcePlaneWriter || originals?.length !== 1) return {reason: 'unsupported_curve_evidence'};
          const original = originals[0]![4];
          if (original[0] !== 'G3' || !Array.isArray(original[4]) || original[4][0] !== kind) return {reason: 'unsupported_curve_evidence'};
          const circle = original[4] as unknown[];
          const centerUV: [number, number] = [Number(circle[1]), Number(circle[2])];
          const sourceRadius = Number(circle[3]);
          const sourceStart = kind === 'C' ? 0 : Number(circle[4]);
          const sourceEnd = kind === 'C' ? TAU : Number(circle[5]);
          const interval = sourceEnd - sourceStart;
          if (![...centerUV, sourceRadius, sourceStart, sourceEnd, interval].every(Number.isFinite) || sourceRadius <= 0 || interval > TAU) return {reason: 'unsupported_curve_evidence'};
          const sweepAngle = kind === 'C' || interval === TAU ? TAU : cadDrawingNormalizeAngle(interval);
          if (sweepAngle === 0) return {reason: 'hidden'};
          const sourceFrame = {origin: original[1] as XYZ, xAxis: original[2] as XYZ, yAxis: original[3] as XYZ};
          const placed = leaf.createSourcePlaneWriter(sourceFrame, centerUV);
          const angle = cadDrawingNormalizeAngle(sourceStart);
          const anchor: number[] = [];
          placed.write(centerUV[0], centerUV[1], sourceRadius * Math.cos(angle), sourceRadius * Math.sin(angle), anchor, 0);
          if (anchor.length !== 3 || !anchor.every(Number.isFinite)) return {reason: 'numeric_range'};
          const relativeCenter = (reference: XYZ): XYZ => {
            const relative = leaf.createSourcePlaneWriter!(sourceFrame, centerUV, reference);
            const result: number[] = [];
            relative.write(centerUV[0], centerUV[1], 0, 0, result, 0);
            return result as XYZ;
          };
          return {candidate: {
            kind: 'sourceEllipse', anchor: anchor as XYZ, relativeCenter, center: centerUV,
            radius: sourceRadius, startAngle: angle, sweepAngle,
            frame: {x: [...placed.xAxis], y: [...placed.yAxis]}, plane: anchor[2]! * scale,
          }};
        }
        const center = point(data[1] as number, data[2] as number), radius = rawRadius * lx;
        const rawStart = kind === 'C' ? 0 : data[4] as number, rawEnd = kind === 'C' ? TAU : data[5] as number, rawSweep = rawEnd - rawStart;
        if (!Number.isFinite(radius) || !Number.isFinite(rawSweep) || !center.every(Number.isFinite)) return { reason: 'degenerate' };
        const full = kind === 'C' || rawSweep >= TAU, sweep = full ? TAU : cadDrawingNormalizeAngle(rawSweep);
        if (sweep === 0) return { reason: 'hidden' };
        const cos = Math.cos(rawStart), sin = Math.sin(rawStart), orientation = Math.sign(x[0] / lx * (y[1] / ly) - x[1] / lx * (y[0] / ly));
        if (!orientation) return { reason: 'degenerate' };
        const startAngle = cadDrawingNormalizeAngle(Math.atan2(x[1] / lx * cos + y[1] / ly * sin, x[0] / lx * cos + y[0] / ly * sin));
        const anchor: number[] = [];
        if (full) anchor.push(...center); else write(data[1] as number, data[2] as number, rawRadius * cos, rawRadius * sin, anchor, 0);
        return { candidate: { kind: full ? 'circle' : 'arc', center, anchor: anchor as XYZ, radius, startAngle, sweepAngle: sweep * orientation, plane: center[2] * scale } };
      }
    } else return { reason: 'unsupported' };
    if (!points.length) return { reason: 'hidden' };
    if (!points.every(point => point.every(Number.isFinite))) return { reason: 'degenerate' };
    const samePoint = (a: XYZ, b: XYZ) => a.every((value, axis) => value === b[axis]);
    if (closed && points.length > 2 && samePoint(points[0]!, points[points.length - 1]!)) points.pop();
    if (points.length < 2 || points.every(point => samePoint(point, points[0]!))) return { reason: 'hidden' };
    if (points.some((point, index) => index > 0 && samePoint(point, points[index - 1]!))) return { reason: 'degenerate' };
    const plane = points[0]![2] * scale;
    if (!Number.isFinite(plane) || points.some(point => Math.abs(point[2] * scale - plane) > PLANE_TOLERANCE_METRES)) return { reason: 'non_coplanar' };
    return { candidate: { kind: tag === 'L3' || tag === 'G3' && primitive[4][0] === 'L' ? 'line' : 'polyline', points, closed, plane, ...(ellipseParameterPrecisionLimited ? {ellipseParameterPrecisionLimited: true} : {}), ...(splineParameterPrecisionLimited ? {splineParameterPrecisionLimited: true} : {}) } };
  }
  // First pass selects a plane without retaining every candidate or truncating
  // valid leaves on another plane. The shared walker validates complete traversal.
  let firstPlane: number | undefined, hasZero = false;
  const selectPlane=(result:Classification)=>{if('candidate' in result){firstPlane??=result.candidate.plane;if(Math.abs(result.candidate.plane)<=PLANE_TOLERANCE_METRES)hasZero=true;}};
  cadWalkPlacedSpatialScene(scene,leaf=>selectPlane(classify(leaf)),{planarWriters:true,onDeferredMesh:mesh=>{if(mesh.header[1].toUpperCase()==='REGION')selectPlane(classifySourceRegion(sourceMeshReference(mesh),true));}});
  const planeZMetres = options.planeZMetres ?? (hasZero ? 0 : firstPlane ?? 0);
  const planeSelection = options.planeZMetres !== undefined ? 'requested' : hasZero || firstPlane === undefined ? 'zero' : 'first_coplanar';
  if (options.originMetres && Math.abs(options.originMetres[2] - planeZMetres) > PLANE_TOLERANCE_METRES) throw Error('Source-copy origin Z must equal the selected plane');
  const report: CadDrawingSourceCopyReport = { kind: 'derived-source-copy-report.v1', sourceLeafCount: 0, sourceModelEntityCount: preview.modelEntityCount, sourceReachableEntityCount: preview.reachableEntityCount, annotationLeaves: 0, copiedTextAnnotations: 0, exactSourcePathEntities:0, sampledPolylineEntities:0, convertedEntities: 0, copiedLayerCount: 0, hiddenLeaves: 0, unsupportedLeaves: 0, nonCoplanarLeaves: 0, nonUniformCurveLeaves: 0, degenerateLeaves: 0, skippedLeaves: 0, skipReasons: {}, partial: false, planeZMetres, planeSelection, originMetres: options.originMetres ? [...options.originMetres] : [0, 0, planeZMetres], warnings: ['This is an editable derived copy, not a native measurement or professional quantity certification.', 'Dimension auxiliary geometry is excluded from geometric quantities. Text labels carry zero geometric quantities.', 'Source scene layer names are retained; layer visibility and locking flags are not encoded by this v2 scene.'] };
  let ellipsePrecisionFallback = false;
  let splinePrecisionFallback = false;
  if (planeSelection !== 'requested') report.warnings.push(`Automatically selected XY-parallel plane Z=${planeZMetres} metres (${planeSelection}).`);
  const entities: CadDrawingEntity[] = [], usedLayers = new Map<number, string>();
  let originRaw: XYZ | undefined = options.originMetres ? [options.originMetres[0] / scale, options.originMetres[1] / scale, planeZMetres / scale] : undefined, vertices = 0,textLength = 0;
  const diagnostics = cadCreateDrawingSourceSkippedDiagnostics(new Map(scene.blocks.map(block => [block[0],block[1]])));
  const metadata = (leaf: Pick<CadPlacedSpatialEntity,'sourceInstanceKey'|'primitivePath'|'ancestorInstances'>,handle:string,entityType:string):CadDrawingSourceSkipMetadata => ({handle,entityType,sourceInstanceKey:leaf.sourceInstanceKey,primitivePath:leaf.primitivePath,ancestorInstances:leaf.ancestorInstances});
  const skip = (reason: CadDrawingSourceSkipReason,source:CadDrawingSourceSkipMetadata,message?:string) => {
    diagnostics.record(reason,source,message);
    report.skippedLeaves++; report.skipReasons[reason] = (report.skipReasons[reason] ?? 0) + 1;
    if (reason === 'annotation') { report.annotationLeaves = (report.annotationLeaves ?? 0) + 1; report.unsupportedLeaves++; }
    else if (reason === 'hidden') report.hiddenLeaves++; else if (reason === 'unsupported'||reason==='missing_curve_evidence'||reason==='unsupported_curve_evidence'||reason==='topology_budget'||reason==='numeric_range') report.unsupportedLeaves++; else if (reason === 'non_coplanar') report.nonCoplanarLeaves++; else if (reason === 'non_uniform_curve') report.nonUniformCurveLeaves++; else report.degenerateLeaves++;
  };
  function admitSource(leaf:SourceReference,result:Classification){
    report.sourceLeafCount++;
    if ('reason' in result) { skip(result.reason,metadata(leaf,leaf.entity[0],leaf.entity[1]),result.message); return; }
    const candidate = result.candidate;
    if (Math.abs(candidate.plane - planeZMetres) > PLANE_TOLERANCE_METRES) { skip('non_coplanar',metadata(leaf,leaf.entity[0],leaf.entity[1])); return; }
    const anchor = 'points' in candidate ? candidate.points[0]! : candidate.anchor;
    if (!originRaw) { originRaw = [anchor[0], anchor[1], planeZMetres / scale]; report.originMetres = [anchor[0] * scale, anchor[1] * scale, planeZMetres]; }
    if (!report.originMetres.every(Number.isFinite) || !originRaw.every(Number.isFinite)) throw Error('Source-copy origin cannot be represented');
    const local = (point: XYZ): [number, number] => [(point[0] - originRaw![0]) * scale, (point[1] - originRaw![1]) * scale];
    let index = leaf.entity[2];
    if (sourceLayers[index] === '0') for (const parent of [...leaf.ancestorLayers].reverse()) if (sourceLayers[parent] !== '0') { index = parent; break; }
    if (!Number.isInteger(index) || index < 0 || index >= sourceLayers.length) throw Error('Invalid source layer identity');
    const layerId = `source-layer-${index}`;
    const identity = { id: `source-entity-${entities.length}`, layerId, sourceRef: { handle: leaf.entity[0], entityType: leaf.entity[1], sourceInstanceKey: leaf.sourceInstanceKey, primitivePath: [...leaf.primitivePath] } };
    let entity: CadDrawingEntity;
    let sourceRegionMaxDeviationMetres:number|undefined;
    try {
      if(candidate.kind==='sourceRegion'){
        const scaleAxis=(axis:XYZ):[number,number]=>{const result:[number,number]=[axis[0]*scale,axis[1]*scale];if(result.some((value,index)=>!Number.isFinite(value)||value===0&&axis[index]!==0))throw Error('Source region basis cannot retain its scaled components');return result;};
        // Plane admission retains native Z. Its inverse metre conversion can
        // round, so only XY uses the common raw document reference here.
        const relative=candidate.relativeAnchor([originRaw[0],originRaw[1],candidate.anchor[2]]),anchor:[number,number]=[relative[0]*scale,relative[1]*scale];
        if(relative[2]!==0||anchor.some((value,index)=>!Number.isFinite(value)||value===0&&relative[index]!==0))throw Error('Source region relative placement cannot be represented');
        const xAxis=scaleAxis(candidate.frame.x),yAxis=scaleAxis(candidate.frame.y);
        let sourceReconstruction: CadDrawingRegionSourceReconstruction | undefined;
        if(candidate.sourceMaxDeviation!==undefined){
          // The entrywise absolute sum bounds the induced Euclidean norm,
          // including reflection, shear and nonuniform instance placement.
          const norm=cadDrawingProducerScalarMath.upperSum(...[...xAxis,...yAxis].map(Math.abs));
          sourceRegionMaxDeviationMetres=cadDrawingProducerScalarMath.upperProduct(candidate.sourceMaxDeviation,norm);
          if(!Number.isFinite(sourceRegionMaxDeviationMetres)||sourceRegionMaxDeviationMetres<=0)throw Error('Source region reconstruction bound cannot be represented in metres');
          const reconstruction = candidate.sourceReconstruction;
          if (!reconstruction) throw Error('Source region reconstruction evidence is missing');
          sourceReconstruction = {
            kind: 'source-hatch-boundary-reconstruction', snapshot: 'creation-time', method: reconstruction.method,
            sourceCoordinateUnits: 'drawing-units', sourceUnitScaleToMetres: scale,
            maxDeviationSourceUnits: candidate.sourceMaxDeviation, frameAtCreation: {xAxis, yAxis},
            frameNormUpperBound: norm, maxDeviationMetres: sourceRegionMaxDeviationMetres,
            ...(reconstruction.lineJoins ? {lineJoins: reconstruction.lineJoins.map(join => ({
              sourcePathIndex: join.loopIndex, sourceEdgeIndex: join.sourceEdgeIndex,
              startDisplacementSourceUnits: join.startDisplacementSourceUnits,
            }))} : {}),
          };
        }
        entity=cadValidateDrawingEntity({...identity,kind:'region',loops:candidate.loops,hatchStyle:candidate.hatchStyle,...(sourceReconstruction?{sourceReconstruction}:{}),...(candidate.sourcePattern?{sourcePattern:candidate.sourcePattern}:{}),frame:{origin:candidate.originUV,anchor,xAxis,yAxis}});
      }
      else if (candidate.kind === 'sourceSpline') {
        const relative = candidate.relativeAnchor([originRaw[0], originRaw[1], candidate.anchor[2]]);
        const anchor: [number, number] = [relative[0] * scale, relative[1] * scale];
        const xAxis: [number, number] = [candidate.frame.x[0] * scale, candidate.frame.x[1] * scale];
        const yAxis: [number, number] = [candidate.frame.y[0] * scale, candidate.frame.y[1] * scale];
        if (![...relative, ...anchor, ...xAxis, ...yAxis].every(Number.isFinite)
            || Math.abs(relative[2] * scale) > PLANE_TOLERANCE_METRES
            || anchor.some((value, index) => value === 0 && relative[index] !== 0)
            || xAxis.some((value, index) => value === 0 && candidate.frame.x[index] !== 0)
            || yAxis.some((value, index) => value === 0 && candidate.frame.y[index] !== 0)) {
          throw new SourceNumericRangeError('Source spline metre placement cannot be represented');
        }
        let sourceReconstruction = candidate.sourceReconstruction;
        if (candidate.sourceBulgeReconstruction) {
          const reconstruction = candidate.sourceBulgeReconstruction;
          const frameNormUpperBound = cadDrawingProducerScalarMath.upperSum(...[...xAxis, ...yAxis].map(Math.abs));
          const maxDeviationMetres = cadDrawingProducerScalarMath.upperProduct(reconstruction.maxDeviationSourceUnits, frameNormUpperBound);
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const point of candidate.controlPoints) {
            const [x, y] = cadRegionWorldPoint({origin: candidate.originUV, anchor: [0, 0], xAxis, yAxis}, point);
            minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
          }
          const feature = Math.hypot(maxX - minX, maxY - minY);
          if (!Number.isFinite(maxDeviationMetres) || maxDeviationMetres <= 0 || !Number.isFinite(feature)
              || feature <= 0 || maxDeviationMetres > feature * 1e-7) {
            throw new SourceNumericRangeError('Source bulge reconstruction exceeds its placed relative precision budget');
          }
          sourceReconstruction = {kind: 'source-bulge-reconstruction', snapshot: 'creation-time',
            ...reconstruction, authorControlPoints: false, parameterization: 'piecewise-unit-bezier',
            sourceCoordinateUnits: 'drawing-units', sourceUnitScaleToMetres: scale,
            frameAtCreation: {xAxis, yAxis}, frameNormUpperBound, maxDeviationMetres};
        }
        entity = cadValidateDrawingEntity({...identity, kind: 'spline', frame: {origin: candidate.originUV, anchor, xAxis, yAxis},
          degree: candidate.degree, knots: candidate.knots, controlPoints: candidate.controlPoints,
          ...(sourceReconstruction ? {sourceReconstruction} : {}),
          ...(candidate.weights ? {weights: candidate.weights} : {}), closed: candidate.closed, periodic: candidate.periodic});
      }
      else if (candidate.kind === 'sourceEllipse') {
        const relative = candidate.relativeCenter([originRaw[0], originRaw[1], candidate.anchor[2]]);
        const anchor: [number, number] = [relative[0] * scale, relative[1] * scale];
        const xAxis: [number, number] = [candidate.frame.x[0] * scale, candidate.frame.x[1] * scale];
        const yAxis: [number, number] = [candidate.frame.y[0] * scale, candidate.frame.y[1] * scale];
        if (anchor.some((value, index) => value === 0 && relative[index] !== 0)
          || xAxis.some((value, index) => value === 0 && candidate.frame.x[index] !== 0)
          || yAxis.some((value, index) => value === 0 && candidate.frame.y[index] !== 0)) {
          throw new SourceNumericRangeError('Source ellipse metre frame underflowed');
        }
        if (![...relative, ...anchor, ...xAxis, ...yAxis].every(Number.isFinite) || Math.abs(relative[2] * scale) > PLANE_TOLERANCE_METRES) {
          throw new SourceNumericRangeError('Source ellipse placement cannot be represented');
        }
        entity = cadValidateDrawingEntity({...identity, kind: 'ellipse', center: candidate.center,
          radius: candidate.radius, startAngle: candidate.startAngle, sweepAngle: candidate.sweepAngle,
          frame: {origin: candidate.center, anchor, xAxis, yAxis}});
      }
      else if(candidate.kind==='sourcePoint'){
        const relative=candidate.relativePoint([originRaw[0],originRaw[1],candidate.anchor[2]]),position:[number,number]=[relative[0]*scale,relative[1]*scale];
        if(relative[2]!==0||position.some((value,index)=>!Number.isFinite(value)||value===0&&relative[index]!==0))throw Error('Source point relative placement cannot be represented');
        entity=cadValidateDrawingEntity({...identity,kind:'point',position:sourcePointInRange(position)});
      }
      else if(candidate.kind==='sourceText')entity=cadValidateDrawingEntity({...identity,kind:'text',...candidate.geometry,anchor:local(candidate.anchor)});
      else if(candidate.kind==='sourcePath'){
        const projected=cadDrawingProjectSourcePath({points:candidate.uv,bulges:candidate.bulges,closed:candidate.closed,constantWidth:candidate.constantWidth,frame:candidate.frame,write:candidate.write,scaleToMetres:scale,originRaw});
        if(!projected.ok){if(projected.reason==='numeric_range')throw new SourceNumericRangeError(projected.message);throw Error(projected.message);}
        entity=cadValidateDrawingEntity({...identity,...projected.shape});
      }else entity = cadValidateDrawingEntity('points' in candidate ? candidate.kind === 'line' ? { ...identity, kind: 'line', start: sourcePointInRange(local(candidate.points[0]!)), end: sourcePointInRange(local(candidate.points[1]!)) }
        : { ...identity, kind: 'polyline', points: candidate.points.map(point=>sourcePointInRange(local(point))), closed: candidate.closed }
        : candidate.kind === 'circle' ? { ...identity, kind: 'circle', center: local(candidate.center), radius: candidate.radius * scale }
          : { ...identity, kind: 'arc', center: local(candidate.center), radius: candidate.radius * scale, startAngle: candidate.startAngle, sweepAngle: candidate.sweepAngle });
    } catch (error) {
      if (!options.originMetres && entities.length === 0) { originRaw = undefined; report.originMetres = [0, 0, planeZMetres]; }
      skip(sourceGeometryFailureReason(error),metadata(leaf,leaf.entity[0],leaf.entity[1])); return;
    }
    if(candidate.kind==='sourceText')report.copiedTextAnnotations!++;
    if(candidate.kind==='sourceRegion'){
      if(sourceRegionMaxDeviationMetres!==undefined){report.reconstructedSourceRegionEntities=(report.reconstructedSourceRegionEntities??0)+1;report.sourceRegionMaxDeviationMetres=Math.max(report.sourceRegionMaxDeviationMetres??0,sourceRegionMaxDeviationMetres);}
      else report.exactSourceRegionEntities=(report.exactSourceRegionEntities??0)+1;
    }
    if (candidate.kind === 'sourceSpline' && (candidate.sourceReconstruction || candidate.sourceBulgeReconstruction)) {
      report.reconstructedSourceSplineEntities = (report.reconstructedSourceSplineEntities ?? 0) + 1;
    } else if(candidate.kind==='sourcePath'||candidate.kind==='sourceSpline')report.exactSourcePathEntities!++;else if(entity.kind==='polyline')report.sampledPolylineEntities!++;
    if (candidate.kind === 'polyline' && candidate.ellipseParameterPrecisionLimited) ellipsePrecisionFallback = true;
    if (candidate.kind === 'polyline' && candidate.splineParameterPrecisionLimited) splinePrecisionFallback = true;
    vertices += entity.kind==='spline'?entity.controlPoints.length:entity.kind==='region'?entity.loops.reduce((sum,loop)=>sum+loop.points.length,0):entity.kind === 'polyline'||entity.kind==='path' ? entity.points.length : entity.kind === 'line' ? 2 : 1;
    if (entities.length >= cadDrawingLimits.entities || vertices > cadDrawingLimits.vertices) throw Error('Source copy exceeds drawing entity or vertex budget');
    if(entity.kind==='text')textLength+=entity.text.length;
    if(textLength>cadDrawingLimits.totalTextLength)throw Error('Source text exceeds the drawing text budget');
    usedLayers.set(index, layerId); entities.push(entity);
  }
  cadWalkPlacedSpatialScene(scene,leaf=>admitSource(leaf,classify(leaf)),{planarWriters:true,onDeferredMesh:mesh=>{const reference=sourceMeshReference(mesh);admitSource(reference,mesh.header[1].toUpperCase()==='REGION'?classifySourceRegion(reference,true):{reason:isAnnotation(mesh.header[1],mesh.ancestorInstances)?'annotation':'unsupported'});}});
  if(report.copiedTextAnnotations)report.warnings.push('Source labels use plain text and the workspace font.');
  if(report.exactSourceRegionEntities)report.warnings.push('Source region boundaries retain authoritative analytic source geometry, units and fill style. Patterned HATCH fills are displayed as derived solid regions. Native quantities and source boundary associativity are separate evidence.');
  if(report.reconstructedSourceRegionEntities)report.warnings.push(`Some source HATCH boundaries use analytically bounded reconstruction, including circular bulges and source LINE endpoint joins. The maximum paired-point deviation is ${report.sourceRegionMaxDeviationMetres} metres. Their editable-region quantities are derived from the reconstructed geometry. Native source quantities remain separate evidence.`);
  if (ellipsePrecisionFallback) report.warnings.push('Some original ELLIPSE parameters exceed the analytic representation precision budget. Their sampled display geometry was retained and its quantities may be approximate.');
  if (report.reconstructedSourceSplineEntities) report.warnings.push('Some source curves were reconstructed from fit points or authoritative circular bulges. Creation-time provenance records each method and its source parameters. Quantities use the editable reconstructed curves.');
  if (splinePrecisionFallback) report.warnings.push('Some original SPLINE planes exceed the representation precision budget. Their sampled display geometry was retained and its quantities may be approximate.');
  if(report.sampledPolylineEntities)report.warnings.push('Some source polylines have only sampled display vertices. Their curves are linearized and length or area may be approximate.');
  if(report.skippedLeaves>0)report.skippedDiagnostics=diagnostics.snapshot();
  report.convertedEntities = entities.length; report.copiedLayerCount = usedLayers.size; report.partial = report.skippedLeaves > 0;
  const source: CadDrawingSourceCopy['source'] = { projectId: binding.projectId, resourceId: binding.resourceId, resourceType: 'upload-files', fileId: binding.fileId, fileName: binding.fileName, sourceSha256: binding.sourceSha256, catalogSha256: binding.catalogSha256, unitPolicySha256: binding.unitPolicySha256, engineRevision: binding.engineRevision, payloadSha256: binding.payloadSha256, metadataSnapshotId: binding.metadataSnapshotId };
  const layers = [...usedLayers].map(([index, id]) => ({ id, name: scene.layers[index]!, visible: true, locked: false }));
  const document = cadValidateDrawingDocument({ version: 1, units: 'm', layers: layers.length ? layers : [{ id: '0', name: '0', visible: true, locked: false }], entities, dimensions: [], originMetres: report.originMetres, sourceCopy: { kind: 'derived-source-copy.v1', source, scaleToMetres: scale, unitsCode: binding.unitsCode, unitSource: binding.unitSource,geometryQuality:{...(report.reconstructedSourceSplineEntities?{reconstructedSourceSplineEntities:report.reconstructedSourceSplineEntities}:{}),...(report.reconstructedSourceRegionEntities?{reconstructedSourceRegionEntities:report.reconstructedSourceRegionEntities,sourceRegionMaxDeviationMetres:report.sourceRegionMaxDeviationMetres}:{}),...(report.exactSourceRegionEntities?{exactSourceRegionEntities:report.exactSourceRegionEntities}:{}),exactSourcePathEntities:report.exactSourcePathEntities??0,sampledPolylineEntities:report.sampledPolylineEntities??0,skippedSourceLeaves:report.skippedLeaves} } });
  return { document, report };
}
