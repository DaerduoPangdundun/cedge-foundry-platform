import {CadRegionCurveError,cadRegionLocalPoint,cadRegionTransformFrameAtOrigin,cadRegionCircleFrameTransformCertificate} from '#shared/cad-region';
import type {CadRegionFrame,CadRegionPoint,CadRegionCircleStartInterval} from '#shared/cad-region';
import {CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR,cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingProducerScalarMath as math} from './cadDrawingProducerPrecision';
import {cadDrawingValidateEllipseGeometry} from './cadDrawingEllipse';
import type {CadDrawingEllipseGeometry} from './cadDrawingEllipse';

/** Preserve the caller's stable point arithmetic, including small-angle pivot
 * offsets which a rounded rotation matrix at the pivot can absorb. */
export function cadDrawingEllipseWorldTransformFrame(
  point:(point:[number,number])=>[number,number],
  vector:(point:readonly[number,number])=>[number,number],
  fallbackOrigin:[number,number]=[0,0],
):CadRegionFrame {
  const dense=(value:readonly number[])=>Array.isArray(value)&&value.length===2&&Object.hasOwn(value,0)&&Object.hasOwn(value,1);
  let origin:[number,number]=[0,0],anchor=point([0,0]);
  if(!dense(anchor))throw new CadRegionCurveError('invalid_geometry','World transform point must return a dense XY tuple');
  if(!anchor.every(Number.isFinite)){
    if(!dense(fallbackOrigin)||!fallbackOrigin.every(Number.isFinite))throw new CadRegionCurveError('numeric_range','World transform reference cannot be represented');
    origin=[...fallbackOrigin];anchor=point([...origin]);
  }
  const xAxis=vector([1,0]),yAxis=vector([0,1]);
  if(!dense(xAxis)||!dense(yAxis)||![...anchor,...xAxis,...yAxis].every(Number.isFinite))
    throw new CadRegionCurveError('numeric_range','World transform frame cannot be represented');
  return {origin,anchor:[...anchor],xAxis:[...xAxis],yAxis:[...yAxis]};
}

function startInterval(angle:number):CadRegionCircleStartInterval {
  let argument=math.base(angle);
  if(angle>Math.PI){
    const low=2.4492935982947064e-16;
    argument=math.sub(argument,math.add(math.base(Math.PI*2),math.base(low,cadDrawingCoordinateUlp(low))));
  }
  const cosine=math.trig(argument,true),sine=math.trig(argument);
  if(!math.good(cosine)||!math.good(sine))throw new CadRegionCurveError('numeric_range','Ellipse transform start angle cannot be certified');
  const cosValue=Math.cos(angle),sinValue=Math.sin(angle);
  const cosDifference=math.sub(math.base(cosine.value),math.base(cosValue));
  const sinDifference=math.sub(math.base(sine.value),math.base(sinValue));
  return {cosValue,sinValue,
    cosError:math.upperSum(cosine.error,Math.abs(cosDifference.value),cosDifference.error),
    sinError:math.upperSum(sine.error,Math.abs(sinDifference.value),sinDifference.error)};
}

/** Callers supply the original stable world point/vector transform as a frame.
 * Prefer origin=[0,0], anchor=point([0,0]), axes=vector(unit axes). The supplied
 * ordinary frame preserves existing normal-case arithmetic and serialization. */
export function cadDrawingEllipseTransformFrame(geometry:CadDrawingEllipseGeometry,worldTransform:CadRegionFrame,ordinaryFrame:CadRegionFrame):CadRegionFrame {
  cadDrawingValidateEllipseGeometry(geometry);
  cadRegionLocalPoint(worldTransform,worldTransform.anchor);
  if(worldTransform.xAxis[0]===1&&worldTransform.xAxis[1]===0&&worldTransform.yAxis[0]===0&&worldTransform.yAxis[1]===1
      &&worldTransform.origin[0]===worldTransform.anchor[0]&&worldTransform.origin[1]===worldTransform.anchor[1])return geometry.frame;
  const start=startInterval(geometry.startAngle);
  const radial:[number,number]=[geometry.center[0]+geometry.radius*start.cosValue,geometry.center[1]+geometry.radius*start.sinValue];
  const finiteRadial=radial.every(Number.isFinite);
  const reference:CadRegionPoint=finiteRadial?radial:geometry.frame.origin;
  const certificate=(frame:CadRegionFrame)=>cadRegionCircleFrameTransformCertificate(geometry,worldTransform,frame,start,CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR,reference);
  try{
    if(certificate(ordinaryFrame).acceptable)return ordinaryFrame;
  }catch(error){
    if(!(error instanceof CadRegionCurveError))throw error;
  }
  if(finiteRadial){
    try{
      const candidate=cadRegionTransformFrameAtOrigin(geometry.frame,worldTransform,radial);
      const precision=(frame:CadRegionFrame)=>Math.max(...frame.anchor.map(cadDrawingCoordinateUlp));
      if(precision(candidate)<precision(ordinaryFrame)&&certificate(candidate).acceptable)return candidate;
    }catch(error){
      if(!(error instanceof CadRegionCurveError))throw error;
    }
  }
  throw new CadRegionCurveError('numeric_range','Ellipse world transform cannot be preserved at this precision. No geometry was changed.');
}
