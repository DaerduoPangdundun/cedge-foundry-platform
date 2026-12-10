import type {CadDrawingPoint as Point} from './cadDrawingDocument';
/** Exact signs of circle discriminants on received doubles; no metric epsilon. */
export function createCadDrawingBoundaryPredicates(){
 const bits=new DataView(new ArrayBuffer(8));
 function ints(values:number[]){const parts=values.map(value=>{bits.setFloat64(0,value);const hi=bits.getUint32(0),lo=bits.getUint32(4),e=(hi>>>20)&2047;let m=(BigInt(hi&1048575)<<32n)|BigInt(lo);if(e)m|=1n<<52n;if(hi>>>31)m=-m;return{m,e:e?e-1075:-1074};});const base=Math.min(...parts.filter(p=>p.m!==0n).map(p=>p.e));return parts.map(p=>p.m===0n?0n:p.m<<BigInt(p.e-base));}
 const sign=(x:bigint)=>x<0n?-1:x>0n?1:0;
 return{
  pointCircle(p:Point,c:Point,r:number){const [x,y,cx,cy,rr]=ints([...p,...c,r]) as [bigint,bigint,bigint,bigint,bigint];return sign((x-cx)**2n+(y-cy)**2n-rr*rr);},
  lineCircle(a:Point,b:Point,c:Point,r:number){const [ax,ay,bx,by,cx,cy,rr]=ints([...a,...b,...c,r]) as [bigint,bigint,bigint,bigint,bigint,bigint,bigint];const dx=bx-ax,dy=by-ay,cross=dx*(cy-ay)-dy*(cx-ax);return sign(rr*rr*(dx*dx+dy*dy)-cross*cross);},
  circles(a:Point,r:number,b:Point,s:number){const [ax,ay,rr,bx,by,ss]=ints([...a,r,...b,s]) as [bigint,bigint,bigint,bigint,bigint,bigint];const d=(bx-ax)**2n+(by-ay)**2n;return{outer:sign(d-(rr+ss)**2n),inner:sign(d-(rr-ss)**2n)};}
 };
}
