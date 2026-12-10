import {CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR,cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingProducerCircleSupport,cadDrawingProducerScalarMath as math,type CadDrawingProducerScalar} from './cadDrawingProducerPrecision';
type Point=readonly[number,number];

type Scalar=CadDrawingProducerScalar;
export type CadDrawingSourceHatchArcInput={
 sourceCenter:Point;
 radius:number;
 startRadians:Scalar;
 sweepRadians:Scalar;
 start:Point;
 end:Point;
};
export type CadDrawingSourceHatchArcReconstruction=
 |{ok:true;bulge:number;method:'analytic-circle-bulge.v1';maxDeviationSourceUnits:number}
 |{ok:false;reason:'invalid-input'|'numeric-range'|'uncertain-angle-interval'|'reconstruction-bound-exceeded';message:string};
const unsupported=(reason:Extract<CadDrawingSourceHatchArcReconstruction,{ok:false}>['reason'],message:string):CadDrawingSourceHatchArcReconstruction=>({ok:false,reason,message});
const upper=(value:Scalar)=>math.upperSum(value.value,value.error);
const absoluteUpper=(value:Scalar)=>math.upperSum(Math.abs(value.value),value.error);
function lower(value:Scalar){const result=value.value-value.error;return result-cadDrawingCoordinateUlp(result);}
function scalar(value:unknown):value is Scalar{
 return!!value&&typeof value==='object'&&math.good(value as Scalar);
}
function point(value:unknown):value is Point{
 return Array.isArray(value)&&value.length===2&&[0,1].every(index=>Object.hasOwn(value,index)&&Number.isFinite(value[index]));
}
function reduced(angle:Scalar):Scalar{
 const turns=Math.round(angle.value/(2*Math.PI));
 if(!Number.isFinite(turns))return{value:NaN,error:Infinity};
 const period=math.mul(math.base(Math.PI,cadDrawingCoordinateUlp(Math.PI)),math.base(2));
 return math.sub(angle,math.mul(period,math.base(turns)));
}
function direction(angle:Scalar){
 const value=reduced(angle);
 return{x:math.trig(value,true),y:math.trig(value)};
}

/** Exact authored endpoints remain unchanged. Scalar receipts enclose the actual
 * dyadic-bulge circle and independently evaluated source circle parameters.
 * Corresponding t gives a bidirectional Hausdorff bound without curve sampling. */
export function cadDrawingReconstructSourceHatchArc(input:CadDrawingSourceHatchArcInput):CadDrawingSourceHatchArcReconstruction{
 if(!point(input.sourceCenter)||!point(input.start)||!point(input.end)||!Number.isFinite(input.radius)||input.radius<=0||!scalar(input.startRadians)||!scalar(input.sweepRadians))return unsupported('invalid-input','Finite circle parameters, authored endpoints and angle error receipts are required.');
 const sweepMagnitude=math.base(Math.abs(input.sweepRadians.value),input.sweepRadians.error);
 const period=math.mul(math.base(Math.PI,cadDrawingCoordinateUlp(Math.PI)),math.base(2));
 if(!(lower(sweepMagnitude)>0)||!(upper(sweepMagnitude)<lower(period)))return unsupported('uncertain-angle-interval','A partial source arc must have an unambiguous nonzero sweep below a full turn.');
 const produced=math.tangent(math.div(input.sweepRadians,math.base(4))),bulge=produced.value;
 if(!math.good(produced)||bulge===0||!Number.isFinite(bulge)||Math.sign(bulge)!==Math.sign(input.sweepRadians.value))return unsupported('numeric-range','The source sweep has no certified finite bulge.');
 const delta=math.mul(math.atan(math.base(bulge)),math.base(4));
 if(!math.good(delta)||Math.sign(delta.value)!==Math.sign(input.sweepRadians.value))return unsupported('uncertain-angle-interval','Reconstructed arc orientation is uncertain.');
 const actualMagnitude=math.base(Math.abs(delta.value),delta.error);
 if(!(lower(actualMagnitude)>0)||!(upper(actualMagnitude)<lower(period)))return unsupported('uncertain-angle-interval','The reconstructed angular interval crosses a degenerate or full-turn branch.');

 const raw=[input.start,input.end].map(p=>p.map((coordinate,axis)=>math.sub(math.base(coordinate),math.base(input.sourceCenter[axis]!))));
 if(raw.flat().some(value=>!math.good(value)))return unsupported('numeric-range','Source-relative endpoints exceed the arithmetic certificate range.');
 const largest=Math.max(input.radius,...raw.flat().map(value=>Math.abs(value.value)));
 const exponent=Math.max(-1022,Math.min(1023,Math.floor(Math.log2(largest)))),scale=2**-exponent,unscale=2**exponent;
 const normalized=raw.map(p=>p.map(value=>math.mul(value,math.base(scale))));
 const a=normalized[0]!,b=normalized[1]!;
 const radius=math.mul(math.base(input.radius),math.base(scale));
 const support=cadDrawingProducerCircleSupport({point:[a[0]!.value,a[1]!.value],errors:[a[0]!.error,a[1]!.error]},{point:[b[0]!.value,b[1]!.value],errors:[b[0]!.error,b[1]!.error]},math.base(bulge));
 if([...normalized.flat(),radius,support.x,support.y,support.radius].some(value=>!math.good(value))||lower(support.radius)<=0||lower(radius)<=0)return unsupported('numeric-range','The reconstructed circular support cannot be enclosed reliably.');

 const sourceStart=direction(input.startRadians),sourceEnd=direction(math.add(input.startRadians,input.sweepRadians));
 if([sourceStart.x,sourceStart.y,sourceEnd.x,sourceEnd.y].some(value=>!math.good(value)))return unsupported('numeric-range','The source angular directions have no finite trigonometric certificate.');
 const unitX=math.div(math.sub(a[0]!,support.x),support.radius),unitY=math.div(math.sub(a[1]!,support.y),support.radius);
 const unitDifference=upper(math.hypot(math.sub(unitX,sourceStart.x),math.sub(unitY,sourceStart.y)));
 const centerDifference=upper(math.hypot(support.x,support.y)),radiusDifference=absoluteUpper(math.sub(support.radius,radius)),sweepDifference=absoluteUpper(math.sub(delta,input.sweepRadians));
 const maximumRadius=Math.max(upper(support.radius),upper(radius));
 // |R(td)ud-R(ts)us| <= |ud-us| + |td-ts| for unit radial directions.
 const paired=math.upperSum(centerDifference,radiusDifference,math.upperProduct(maximumRadius,math.upperSum(unitDifference,sweepDifference)));
 const endpoint=(p:Scalar[],u:{x:Scalar;y:Scalar})=>upper(math.hypot(math.sub(p[0]!,math.mul(radius,u.x)),math.sub(p[1]!,math.mul(radius,u.y))));
 const deviation=Math.max(paired,endpoint(a,sourceStart),endpoint(b,sourceEnd));
 const radiusLower=lower(radius),arcLengthLower=lower(math.mul(math.base(radiusLower),math.base(lower(sweepMagnitude))));
 const cap=lower(math.mul(math.base(CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR),math.base(Math.min(radiusLower,arcLengthLower))));
 if(!Number.isFinite(deviation)||!(cap>0))return unsupported('numeric-range','A finite relative reconstruction bound is unavailable.');
 if(deviation>cap)return unsupported('reconstruction-bound-exceeded','Authored endpoints and reconstructed circular support exceed the bounded source arc deviation.');
 const maxDeviationSourceUnits=upper(math.mul(math.base(deviation),math.base(unscale)));
 if(!Number.isFinite(maxDeviationSourceUnits)||maxDeviationSourceUnits<=0||upper(math.mul(math.base(maxDeviationSourceUnits),math.base(scale)))>cap)return unsupported('numeric-range','The reported source-unit bound cannot preserve the accepted relative certificate.');
 return{ok:true,bulge,method:'analytic-circle-bulge.v1',maxDeviationSourceUnits};
}
