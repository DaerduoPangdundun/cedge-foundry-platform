export type CadDrawingCircleSelectionPoint={key:string;point:[number,number]};
type Point=[number,number];
type Scalar={value:number;error:number};
const MAX_CANDIDATES=120000;
function point(value:unknown):Point {
  if(!Array.isArray(value)||value.length!==2||![0,1].every(i=>Object.hasOwn(value,i)&&typeof value[i]==='number'&&Number.isFinite(value[i])))throw Error('Circle selection requires dense finite screen XY tuples');
  return [value[0],value[1]];
}
// A conservative IEEE-754 operation-error enclosure, not a selection tolerance.
// Uncertain, subnormal or overflowing calculations fall back to exact dyadics.
const scalar=(value:number):Scalar=>({value,error:0});
const rounding=(value:number)=>Number.EPSILON*Math.abs(value)+Number.MIN_VALUE;
const add=(a:Scalar,b:Scalar):Scalar=>{const value=a.value+b.value;return{value,error:2*(a.error+b.error+rounding(value))};};
const sub=(a:Scalar,b:Scalar):Scalar=>add(a,{value:-b.value,error:b.error});
const mul=(a:Scalar,b:Scalar):Scalar=>{const value=a.value*b.value;return{value,error:4*(Math.abs(a.value)*b.error+Math.abs(b.value)*a.error+a.error*b.error+rounding(value))};};
const sign=(a:Scalar):number|null=>Number.isFinite(a.value)&&Number.isFinite(a.error)?a.value>a.error?1:a.value< -a.error?-1:null:null;
/** Screen-space capsule hits, including its boundary. Candidate order is kept.
 * The caller owns permissions, canonical selection and document/history state.
 * No world-coordinate bounds, sampling, welding or fuzzy boundary is applied. */
export function cadDrawingCircleSelectionHits(candidates:readonly CadDrawingCircleSelectionPoint[],from:Point,to:Point,radius:number):string[] {
  const a=point(from),b=point(to);
  if(typeof radius!=='number'||!Number.isFinite(radius)||radius<=0)throw Error('Circle selection radius must be finite and positive');
  if(!Array.isArray(candidates)||candidates.length>MAX_CANDIDATES)throw Error('Circle selection exceeds the bounded candidate limit');
  const keys=new Set<string>(),admitted:CadDrawingCircleSelectionPoint[]=[];
  for(let i=0;i<candidates.length;i++){
    if(!Object.hasOwn(candidates,i))throw Error('Circle selection candidates must be dense');
    const item=candidates[i];
    if(!item||typeof item!=='object'||typeof item.key!=='string'||keys.has(item.key))throw Error('Circle selection candidate keys must be distinct strings');
    keys.add(item.key);admitted.push({key:item.key,point:point(item.point)});
  }
  const ax=scalar(a[0]),ay=scalar(a[1]),bx=scalar(b[0]),by=scalar(b[1]);
  const dx=sub(bx,ax),dy=sub(by,ay),den=add(mul(dx,dx),mul(dy,dy)),rr=mul(scalar(radius),scalar(radius));
  const zero=a[0]===b[0]&&a[1]===b[1],bits=new DataView(new ArrayBuffer(8));
  function exact(p:Point):boolean {
    const parts=[...a,...b,...p,radius].map(value=>{bits.setFloat64(0,value,false);const hi=bits.getUint32(0,false),lo=bits.getUint32(4,false),exponent=(hi>>>20)&2047;let m=(BigInt(hi&1048575)<<32n)|BigInt(lo);if(exponent)m|=1n<<52n;if(hi>>>31)m=-m;return{m,e:exponent?exponent-1075:-1074};});
    // Positive radius guarantees at least one nonzero input.
    let base=Infinity;for(const part of parts)if(part.m!==0n)base=Math.min(base,part.e);
    const ints=parts.map(part=>part.m===0n?0n:part.m<<BigInt(part.e-base));
    const [x0,y0,x1,y1,x,y,r]=ints as [bigint,bigint,bigint,bigint,bigint,bigint,bigint];
    const vx=x1-x0,vy=y1-y0,ux=x-x0,uy=y-y0,d=vx*vx+vy*vy,t=ux*vx+uy*vy,r2=r*r;
    if(d===0n||t<=0n)return ux*ux+uy*uy<=r2;
    if(t>=d){const ex=x-x1,ey=y-y1;return ex*ex+ey*ey<=r2;}
    const cross=ux*vy-uy*vx;return cross*cross<=r2*d;
  }
  function hit(p:Point):boolean {
    const ux=sub(scalar(p[0]),ax),uy=sub(scalar(p[1]),ay);
    const endpoint=(x:Scalar,y:Scalar):boolean=>{const result=sign(sub(add(mul(x,x),mul(y,y)),rr));return result===null?exact(p):result<0;};
    if(zero)return endpoint(ux,uy);
    const t=add(mul(ux,dx),mul(uy,dy)),first=sign(t),last=sign(sub(t,den));
    if(first===-1)return endpoint(ux,uy);
    if(last===1)return endpoint(sub(scalar(p[0]),bx),sub(scalar(p[1]),by));
    if(first!==1||last!==-1)return exact(p);
    const cross=sub(mul(ux,dy),mul(uy,dx)),result=sign(sub(mul(cross,cross),mul(rr,den)));
    return result===null?exact(p):result<0;
  }
  const result:string[]=[];for(const item of admitted)if(hit(item.point))result.push(item.key);return result;
}
