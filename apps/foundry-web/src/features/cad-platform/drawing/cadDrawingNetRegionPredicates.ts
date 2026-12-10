import type {CadDrawingPoint} from './cadDrawingDocument';
type Point=CadDrawingPoint;
type Binary={mantissa:bigint;exponent:number};
/** Exact predicates on the received finite IEEE-754 values, not epsilon-based
 * snapping. A common dyadic scale makes squared distances and products integers.
 */
export function createCadDrawingNetCirclePredicates(){
 const bits=new DataView(new ArrayBuffer(8)),cache=new Map<number,Binary>();
 function binary(value:number):Binary{let result=cache.get(value);if(result)return result;bits.setFloat64(0,value,false);const hi=bits.getUint32(0,false),lo=bits.getUint32(4,false),exponent=(hi>>>20)&2047;let mantissa=(BigInt(hi&1048575)<<32n)|BigInt(lo);if(exponent)mantissa|=1n<<52n;if(hi>>>31)mantissa=-mantissa;result={mantissa,exponent:exponent?exponent-1075:-1074};cache.set(value,result);return result;}
 function integers(values:readonly number[]){const parts=values.map(binary);let base=Infinity;for(const part of parts)if(part.mantissa!==0n)base=Math.min(base,part.exponent);return parts.map(part=>part.mantissa===0n?0n:part.mantissa<<BigInt(part.exponent-base));}
 const sign=(value:bigint)=>value<0n?-1:value>0n?1:0;
 function pointCircle(point:Point,center:Point,radius:number){const [x,y,cx,cy,r]=integers([...point,...center,radius]) as [bigint,bigint,bigint,bigint,bigint];return sign((x-cx)**2n+(y-cy)**2n-r*r);}
 /** -1 means first contains second; +1 means second contains first; zero disjoint.
  * Boundary intersection/contact/coincidence is rejected, never inferred a hole.
  */
 function circles(a:{center:Point;radius:number},b:{center:Point;radius:number}):-1|0|1{
  const [x,y,cx,cy,r,s]=integers([...a.center,...b.center,a.radius,b.radius]) as [bigint,bigint,bigint,bigint,bigint,bigint],distance=(x-cx)**2n+(y-cy)**2n,outer=distance-(r+s)**2n,inner=distance-(r-s)**2n;
  if(outer>0n)return 0;
  if(outer===0n||inner>=0n)throw Error('Net regions reject intersecting, tangent or coincident circle boundaries');
  return r>s?-1:1;
 }
 function segmentTouchesCircle(a:Point,b:Point,center:Point,radius:number):boolean{
  const [ax,ay,bx,by,cx,cy,r]=integers([...a,...b,...center,radius]) as [bigint,bigint,bigint,bigint,bigint,bigint,bigint];
  const vx=bx-ax,vy=by-ay,wx=cx-ax,wy=cy-ay,length=vx*vx+vy*vy,projection=wx*vx+wy*vy,aSide=wx*wx+wy*wy-r*r,bSide=(bx-cx)**2n+(by-cy)**2n-r*r;
  const minimum=projection<=0n?aSide:projection>=length?bSide:aSide*length-projection*projection;
  if(minimum>0n)return false;
  if(minimum===0n)return true;
  return aSide>=0n||bSide>=0n;
 }
 return{pointCircle,circles,segmentTouchesCircle};
}
