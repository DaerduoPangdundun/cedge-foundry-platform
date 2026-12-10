import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';
export type CadDrawingProducerScalar={value:number;error:number};
type Scalar=CadDrawingProducerScalar;
export type CadDrawingProducerPointReceipt={point:Point;errors:Point};
const base=(value:number,error=0):Scalar=>({value,error});
/** Basic IEEE-754 operations round to nearest. Subnormal half-ULPs are rounded
 * outward to the smallest positive double; error arithmetic itself is outward. */
const round=(value:number)=>Math.max(Number.MIN_VALUE,cadDrawingCoordinateUlp(value)/2);
const up=(value:number)=>Number.isFinite(value)&&value>=0?value+cadDrawingCoordinateUlp(value):Infinity;
const upperSum=(...values:number[])=>{let sum=0;for(const value of values)sum=up(sum+value);return sum;};
const upperProduct=(a:number,b:number)=>up(a*b);
function add(a:Scalar,b:Scalar):Scalar{const value=a.value+b.value,opposite=a.value<0&&b.value>0||a.value>0&&b.value<0,small=Math.min(Math.abs(a.value),Math.abs(b.value)),large=Math.max(Math.abs(a.value),Math.abs(b.value));
 const exact=a.value===0||b.value===0||opposite&&large<=2*small;return{value,error:upperSum(a.error,b.error,exact?0:round(value))};}
const neg=(a:Scalar):Scalar=>({value:-a.value,error:a.error});
const sub=(a:Scalar,b:Scalar)=>add(a,neg(b));
function mul(a:Scalar,b:Scalar):Scalar{const value=a.value*b.value;return{value,error:upperSum(upperProduct(Math.abs(a.value),b.error),upperProduct(Math.abs(b.value),a.error),upperProduct(a.error,b.error),a.value===0||b.value===0||Math.abs(a.value)===1||Math.abs(b.value)===1?0:round(value))};}
function div(a:Scalar,b:Scalar):Scalar{const value=a.value/b.value,rawLower=Math.abs(b.value)-b.error,lower=rawLower-cadDrawingCoordinateUlp(rawLower),r=round(value);return{value,error:lower>0?upperSum(up(upperSum(a.error,upperProduct(upperSum(Math.abs(value),r),b.error))/lower),r):Infinity};}
function squareRoot(a:Scalar):Scalar{const value=Math.sqrt(a.value);if(!(value>0)||a.value-a.error<0)return base(value,Infinity);const square=mul(base(value),base(value)),residual=sub(square,a);return base(value,up(upperSum(Math.abs(residual.value),residual.error)/value));}
function hypot(a:Scalar,b:Scalar):Scalar{const value=Math.hypot(a.value,b.value);if(value===0)return base(0,a.value===0&&b.value===0?upperSum(a.error,b.error):Infinity);if(!(value>0))return base(value,Infinity);const nominal=add(mul(a,a),mul(b,b)),square=mul(base(value),base(value)),residual=sub(square,nominal);return base(value,up(upperSum(Math.abs(residual.value),residual.error)/value));}
/** A posteriori transcendental check, independent of a libm ULP guarantee.
 * Taylor's remainder is bounded on |x|<=PI; basic arithmetic carries outward
 * absolute roundoff. Input uncertainty uses |sin'|,|cos'|<=1. */
function trig(a:Scalar,cosine=false):Scalar{
 const x=base(a.value);if(Math.abs(a.value)>Math.PI)return base(NaN,Infinity);
 const minusSquare=neg(mul(x,x));let term=cosine?base(1):x,sum=term;
 for(let n=1;n<=28;n++){term=div(mul(term,minusSquare),base(cosine?(2*n-1)*(2*n):(2*n)*(2*n+1)));sum=add(sum,term);}
 const n=29,next=div(mul(term,minusSquare),base(cosine?(2*n-1)*(2*n):(2*n)*(2*n+1))),remainder=upperSum(Math.abs(next.value),next.error);
 const value=cosine?Math.cos(a.value):Math.sin(a.value);return base(value,upperSum(up(Math.abs(value-sum.value)),sum.error,remainder,a.error));
}
/** Reference atan uses two exact half-angle identities, placing the series
 * argument below .2; its alternating next-term remainder is rigorous. PI's
 * known enclosing adjacent-double interval is used only for reciprocal input. */
function atan(a:Scalar):Scalar{
 const negative=a.value<0,absolute=base(Math.abs(a.value),a.error),reciprocal=absolute.value>1;
 let x=reciprocal?div(base(1),absolute):absolute;
 for(let i=0;i<2;i++)x=div(x,add(base(1),squareRoot(add(base(1),mul(x,x)))));
 if(!good(x)||Math.abs(x.value)+x.error>=1)return base(Math.atan(a.value),Infinity);
 const square=mul(x,x);let power=x,sum=x;
 for(let n=1;n<=24;n++){power=mul(power,square);const term=div(power,base(2*n+1));sum=n%2?sub(sum,term):add(sum,term);}
 const next=div(mul(power,square),base(51));sum.error=upperSum(sum.error,Math.abs(next.value),next.error);let reference=mul(sum,base(4));
 if(reciprocal)reference=sub(div(base(Math.PI,cadDrawingCoordinateUlp(Math.PI)),base(2)),reference);
 if(negative)reference=neg(reference);const value=Math.atan(a.value);return base(value,upperSum(up(Math.abs(value-reference.value)),reference.error));
}
function tangent(a:Scalar):Scalar{const reference=div(trig(a),trig(a,true)),value=Math.tan(a.value);return base(value,upperSum(up(Math.abs(value-reference.value)),reference.error));}
const good=(a:Scalar)=>Number.isFinite(a.value)&&Number.isFinite(a.error)&&a.error>=0;
export function cadDrawingProducerCircleSupport(a:CadDrawingProducerPointReceipt,b:CadDrawingProducerPointReceipt,bulge:Scalar){
 const ax=base(a.point[0],a.errors[0]),ay=base(a.point[1],a.errors[1]),bx=base(b.point[0],b.errors[0]),by=base(b.point[1],b.errors[1]);
 const dx=sub(bx,ax),dy=sub(by,ay),chord=hypot(dx,dy),factor=div(sub(div(base(1),bulge),bulge),base(4)),offset=mul(chord,factor);
 const x=sub(add(ax,div(dx,base(2))),mul(dy,factor)),y=add(add(ay,div(dy,base(2))),mul(dx,factor)),radius=hypot(div(chord,base(2)),offset);
 return{x,y,radius};
}

/** Producer-only arithmetic. This is not a generic geometry welding tolerance. */
export const cadDrawingProducerScalarMath={base,round,up,upperSum,upperProduct,add,neg,sub,mul,div,squareRoot,hypot,trig,atan,tangent,good} as const;
