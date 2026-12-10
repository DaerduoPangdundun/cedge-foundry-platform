import {cadDxfAffinePlacement} from '#shared/cad-dxf-affine';
import type {CadDxfPair} from '#shared/cad-text-dxf-writer';
import {cadDrawingAppendAffineDxf} from './cadDrawingAffineDxf';
import type {CadDrawingAffineDxfPlan,CadDrawingAffineDxfWriter} from './cadDrawingAffineDxf';
import {cadDrawingEllipseClosed,cadDrawingValidateEllipseGeometry} from './cadDrawingEllipse';
import type {CadDrawingEllipseGeometry} from './cadDrawingEllipse';
import {cadDrawingEllipseNativeDxfSupport} from './cadDrawingEllipseNativeDxf';

export type CadDrawingEllipseDxfPlan = CadDrawingAffineDxfPlan & {
  ellipseHandle:string;
  entityType:'CIRCLE'|'ARC'|'ELLIPSE';
  reflectedLocalY:boolean;
  sourceSweepAngle:number;
  leafSweepAngle:number;
};

const pair=(code:number,value:number|string):CadDxfPair=>[code,String(Object.is(value,-0)?0:value)];

/** Intrinsic circles retain source-local center/radius inside affine blocks.
 * A local Y reflection carries negative traversal through a positive DXF ARC.
 * The start phase has its own certified INSERT so tiny sweeps are never added
 * to a large start angle before serialization. */
export function cadDrawingAppendEllipseDxf(geometry:CadDrawingEllipseGeometry,layer:string,writer:CadDrawingAffineDxfWriter):CadDrawingEllipseDxfPlan {
  const original=cadDrawingValidateEllipseGeometry(geometry);
  const reflected=original.sweepAngle<0;
  const frame=reflected?{
    origin:[original.frame.origin[0],-original.frame.origin[1]] as const,
    anchor:original.frame.anchor,
    xAxis:original.frame.xAxis,
    yAxis:[-original.frame.yAxis[0],-original.frame.yAxis[1]] as const,
  }:original.frame;
  const center=reflected?[original.center[0],-original.center[1]] as const:original.center;
  const start=reflected?-original.startAngle:original.startAngle;
  const sweep=Math.abs(original.sweepAngle),closed=cadDrawingEllipseClosed(original);
  const degrees=sweep*(180/Math.PI);
  const restored=degrees*(Math.PI/180);
  if(!closed&&(!Number.isFinite(degrees)||degrees<=0||degrees>=360||restored<=0||Math.abs(restored-sweep)>Math.abs(sweep)*Number.EPSILON*64))
    throw Error('Ellipse DXF sweep cannot be represented by a finite partial ARC');
  let placement;
  try{placement=cadDxfAffinePlacement(frame.xAxis,frame.yAxis);}
  catch(error){
    if(!(error instanceof Error)||error.message!=='Region DXF affine frame cannot be represented reliably')throw error;
    // The failed placement has allocated nothing. Writer errors below remain
    // outside this catch and cannot cause a second partially emitted attempt.
    const parameterStart=closed?0:start,parameterEnd=closed?Math.PI*2:start+sweep;
    if(!Number.isFinite(parameterEnd)||parameterEnd-parameterStart!==sweep)
      throw Error('Ellipse DXF native parameter interval cannot preserve its original sweep');
    const native=cadDrawingEllipseNativeDxfSupport({...original,frame,center,startAngle:start,sweepAngle:sweep});
    const result=cadDrawingAppendAffineDxf(native.frame,layer,writer,'ELLIPSE',header=>[
      ...header,pair(100,'AcDbEllipse'),pair(10,center[0]),pair(20,center[1]),pair(30,0),
      pair(11,native.major[0]),pair(21,native.major[1]),pair(31,0),pair(40,native.ratio),
      pair(41,parameterStart),pair(42,parameterEnd),pair(210,0),pair(220,0),pair(230,native.normalZ),
    ],{blockPrefix:'CEDGE_ELLIPSE_',label:'Ellipse',placement:native.placement});
    return{...result,ellipseHandle:result.leafHandle,entityType:'ELLIPSE',reflectedLocalY:reflected,sourceSweepAngle:original.sweepAngle,leafSweepAngle:sweep};
  }
  const phase=start===0?undefined:{center,placement:cadDxfAffinePlacement([Math.cos(start),Math.sin(start)],[-Math.sin(start),Math.cos(start)])};
  const entityType=closed?'CIRCLE':'ARC';
  const result=cadDrawingAppendAffineDxf(frame,layer,writer,entityType,header=>[
    ...header,pair(100,'AcDbCircle'),pair(10,center[0]),pair(20,center[1]),pair(30,0),pair(40,original.radius),
    ...(closed?[]:[pair(100,'AcDbArc'),pair(50,0),pair(51,degrees)]),
  ],{blockPrefix:'CEDGE_ELLIPSE_',label:'Ellipse',placement,...(phase?{phase}:{})});
  return {...result,ellipseHandle:result.leafHandle,entityType,reflectedLocalY:reflected,sourceSweepAngle:original.sweepAngle,leafSweepAngle:sweep};
}
