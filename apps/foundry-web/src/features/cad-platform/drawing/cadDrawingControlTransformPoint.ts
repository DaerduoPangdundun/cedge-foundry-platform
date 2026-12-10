import type {CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingControlTransformSpec} from './cadDrawingControlTransform';

/** Shared numeric endpoint-edit formula for admitted cohort preview and plan.
 * No document scans, cloning, ownership admission or publication occur here.
 * Callers admit the spec/pivot once and validate output before committing.
 * Stored path bulges are deliberately outside this point-only operation. */
export function cadDrawingControlTransformPoint(point:Point,pivot:Point,spec:CadDrawingControlTransformSpec):Point{
 if(spec.mode==='translate')return[point[0]+(spec.axis==='y'?0:spec.delta[0]),point[1]+(spec.axis==='x'?0:spec.delta[1])];
 if(spec.pivot.mode==='individual')return[...point];
 if(spec.mode==='rotate'){
  const x=point[0]-pivot[0],y=point[1]-pivot[1],c=-2*Math.sin(spec.radians/2)**2,s=Math.sin(spec.radians);
  return[point[0]+c*x-s*y,point[1]+s*x+c*y];
 }
 return[point[0]+(spec.axis==='y'?0:(spec.factor-1)*(point[0]-pivot[0])),point[1]+(spec.axis==='x'?0:(spec.factor-1)*(point[1]-pivot[1]))];
}
