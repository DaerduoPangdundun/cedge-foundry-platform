export type CadPlanarPoint=readonly[number,number];
type Binary={mantissa:bigint;exponent:number};
const bits=new DataView(new ArrayBuffer(8));
function binary(value:number):Binary{
 bits.setFloat64(0,value,false);const hi=bits.getUint32(0,false),lo=bits.getUint32(4,false),exponent=(hi>>>20)&2047;
 let mantissa=(BigInt(hi&1048575)<<32n)|BigInt(lo);if(exponent)mantissa|=1n<<52n;if(hi>>>31)mantissa=-mantissa;
 return {mantissa,exponent:exponent?exponent-1075:-1074};
}
/** Exact fallback on the received IEEE-754 values. No metric epsilon, snapping,
 * scale conversion or near-equal coordinate flattening is permitted here. */
export function createCadPlanarPredicates(){
 const cache=new Map<number,Binary>();
 const parts=(n:number)=>{let p=cache.get(n);if(!p){p=binary(n);cache.set(n,p);}return p;};
 const integers=(values:readonly number[])=>{const p=values.map(parts),base=Math.min(...p.filter(v=>v.mantissa!==0n).map(v=>v.exponent));return p.map(v=>v.mantissa===0n?0n:v.mantissa<<BigInt(v.exponent-base));};
 const sign=(n:bigint)=>n<0n?-1:n>0n?1:0;
 function orientation(a:CadPlanarPoint,b:CadPlanarPoint,c:CadPlanarPoint){
  const left=(b[0]-a[0])*(c[1]-a[1]),right=(b[1]-a[1])*(c[0]-a[0]),det=left-right,bound=Number.EPSILON*8*(Math.abs(left)+Math.abs(right));
  if(Number.isFinite(det)&&Math.abs(det)>bound)return Math.sign(det);
  const [ax,ay,bx,by,cx,cy]=integers([...a,...b,...c]);return sign((bx!-ax!)*(cy!-ay!)-(by!-ay!)*(cx!-ax!));
 }
 function areaSign(points:readonly CadPlanarPoint[]){
  const origin=points[0]!,terms=points.map((p,i)=>{const q=points[(i+1)%points.length]!,left=(p[0]-origin[0])*(q[1]-origin[1]),right=(p[1]-origin[1])*(q[0]-origin[0]);return {value:left-right,magnitude:Math.abs(left)+Math.abs(right)};}),sum=terms.reduce((a,b)=>a+b.value,0),bound=Number.EPSILON*8*points.length*terms.reduce((a,b)=>a+b.magnitude,0);
  if(Number.isFinite(sum)&&Math.abs(sum)>bound)return Math.sign(sum);
  const exact=integers(points.flat()),x=exact[0]!,y=exact[1]!;let total=0n;
  for(let i=0;i<points.length;i++){const j=(i+1)%points.length;total+=(exact[2*i]!-x)*(exact[2*j+1]!-y)-(exact[2*i+1]!-y)*(exact[2*j]!-x);}return sign(total);
 }
 /** Exact zero of a*(to.u-from.u)+b*(to.v-from.v) on finite received doubles.
  * A shared dyadic scale makes both products integers, without rounded float
  * subtraction, underflow or overflowing intermediate products. */
 function linearDeltaIsZero(a:number,b:number,from:CadPlanarPoint,to:CadPlanarPoint):boolean{
  const [aa,bb,u0,v0,u1,v1]=integers([a,b,...from,...to]);
  return aa!*(u1!-u0!)+bb!*(v1!-v0!)===0n;
 }
 return {orientation,areaSign,linearDeltaIsZero};
}
