import type {CadSourceLine} from './cadModelingContracts';
import {cadParseLengthMetres} from './cadLengthInput';
import {cadSourceEntityRestriction} from './cadSourceEntityRestriction';
import {cadSourcePreviewGeometry} from './cadSourcePreviewGeometry';
export type CadSourceCalibrationReference={entityId:string;fingerprint:string;measureKey:string};
export type CadSourceReferenceMeasure={key:string;kind:'line'|'edge'|'diameter';rawLength:number;edgeIndex?:number};
export type CadSourceScaleCalibration={entityId:string;handle:string;fingerprint:string;measure:CadSourceReferenceMeasure;referenceM:number;scale:number};
/** Exact source-unit lengths only. Display tessellation and inferred drawing units do not participate. */
export function cadSourceReferenceMeasures(line:CadSourceLine):CadSourceReferenceMeasure[]{
 if(cadSourceEntityRestriction(line))return [];
 const geometry=line.sourceGeometry,valid=(point:readonly number[])=>point.every(Number.isFinite);
 if(geometry?.type==='LINE'&&geometry.coordinateSpace==='source_xyz'&&valid(geometry.start)&&valid(geometry.end)){
  const rawLength=Math.hypot(geometry.end[0]-geometry.start[0],geometry.end[1]-geometry.start[1]);
  return Number.isFinite(rawLength)&&rawLength>0&&geometry.end[2]===geometry.start[2]?[{key:'line',kind:'line',rawLength}]:[];
 }
 if(geometry?.type==='CIRCLE'&&geometry.coordinateSpace==='source_ocs'&&line.sourceCircle?.horizontal===true&&valid(geometry.center)&&valid(geometry.extrusion)&&geometry.extrusion[0]===0&&geometry.extrusion[1]===0&&geometry.extrusion[2]!==0&&Number.isFinite(geometry.radius)&&geometry.radius>0&&Number.isFinite(geometry.radius*2))return [{key:'diameter',kind:'diameter',rawLength:geometry.radius*2}];
 if(geometry?.type!=='LWPOLYLINE'||geometry.coordinateSpace!=='source_ocs'||!geometry.closed||!Number.isFinite(geometry.elevation)||line.sourceProfile?.horizontal!==true||line.sourceProfile.curved!==false||line.sourceProfile.hasWidth!==false||geometry.points.length<3||geometry.points.length>257||!valid(geometry.extrusion)||geometry.extrusion[0]!==0||geometry.extrusion[1]!==0||geometry.extrusion[2]===0||!geometry.points.every(point=>point.length===2&&valid(point)))return [];
 return geometry.points.flatMap((point,index)=>{const next=geometry.points[(index+1)%geometry.points.length]!,rawLength=Math.hypot(next[0]-point[0],next[1]-point[1]);return Number.isFinite(rawLength)&&rawLength>0?[{key:`edge-${index}`,kind:'edge' as const,rawLength,edgeIndex:index}]:[];});
}
export function cadSourceCalibrateScale(line:CadSourceLine,key:string,reference:string):CadSourceScaleCalibration|null{
 const measure=cadSourceReferenceMeasures(line).find(item=>item.key===key),referenceM=cadParseLengthMetres(reference);
 if(!measure||referenceM===null||referenceM<=0)return null;
 const scale=referenceM/measure.rawLength;
 return Number.isFinite(scale)&&scale>=1e-9&&scale<=1000?{entityId:line.entityId,handle:line.handle,fingerprint:line.fingerprint,measure,referenceM,scale}:null;
}
/** Display highlight only; the calibration calculation above uses exact raw lengths. */
export function cadSourceReferenceSegment(line:CadSourceLine,key:string):[[number,number],[number,number]]|undefined{
 const measure=cadSourceReferenceMeasures(line).find(item=>item.key===key),geometry=cadSourcePreviewGeometry(line);if(!measure||!geometry)return;
 if(measure.kind==='diameter'&&geometry.circle){const {center,radius}=geometry.circle;return [[center[0]-radius,center[1]],[center[0]+radius,center[1]]];}
 const index=measure.edgeIndex??0,a=geometry.points[index],b=geometry.points[(index+1)%geometry.points.length];return a&&b?[[...a],[...b]]:undefined;
}
