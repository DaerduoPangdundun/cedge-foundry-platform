import type {CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingArcGeometry as Arc} from './cadDrawingArc';
/** Binade spacing of the received coordinate (not EPS*value). */
export const CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR=1e-7;
const coordinateBits=new DataView(new ArrayBuffer(8));
export function cadDrawingCoordinateUlp(value:number):number{const a=Math.abs(value);if(!Number.isFinite(a))return Infinity;coordinateBits.setFloat64(0,a,false);const exponent=(coordinateBits.getUint32(0,false)>>>20)&2047;return exponent===0?Number.MIN_VALUE:2**(exponent-1075);}
/** World subtraction between nearby same-sign coordinates is exact by Sterbenz.
 * Normal offset and centre+radius additions need at most two coordinate ULPs;
 * Euclidean norm combines their two components. Small radius arithmetic gets
 * a relative term. An unconditioned bound is disabled, never clipped into a
 * user welding tolerance. */
export function cadDrawingArcRoundoffEnvelope(arcs:readonly Arc[],points:readonly Point[]):number{
 if(!arcs.length)return 0;let spacing=0,radius=0,cap=Infinity;
 for(const point of points)for(const coordinate of point)spacing=Math.max(spacing,cadDrawingCoordinateUlp(coordinate));
 for(const arc of arcs){for(const coordinate of arc.center)spacing=Math.max(spacing,cadDrawingCoordinateUlp(coordinate));radius=Math.max(radius,arc.radius);cap=Math.min(cap,CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*arc.radius,CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*arc.radius*Math.abs(arc.sweepAngle));}
 const bound=2*Math.SQRT2*spacing+Number.EPSILON*16*radius;return Number.isFinite(bound)&&bound<=cap?bound:0;
}
type Edge={start:Point;end:Point;arc?:Arc};
const equal=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
/** Error certificate for two adjacent same-direction bulge arcs. Shared Q is
 * counted once with its correlated coefficient, not as two independent errors.
 * C=(A+B)/2+k*R90(B-A), k=cot(theta/2)/2.
 * For C_next-C_prev, Q's coefficient is -(k_prev+k_next)R90.
 * Radius derivatives use g=r/chord and the actual chord unit directions.
 * Only callers with same-path adjacency may apply this construction receipt. */
export function cadDrawingAdjacentArcSupportError(first:Edge,second:Edge):{center:number;radius:number}|null{
 let a=first,b=second;if(!equal(a.end,b.start)){if(equal(b.end,a.start))[a,b]=[b,a];else return null;}
 if(!a.arc||!b.arc||Math.sign(a.arc.sweepAngle)!==Math.sign(b.arc.sweepAngle))return null;
 const x=a.arc,y=b.arc,la=Math.hypot(a.end[0]-a.start[0],a.end[1]-a.start[1]),lb=Math.hypot(b.end[0]-b.start[0],b.end[1]-b.start[1]);
 const k=(t:number)=>Math.abs(t)===Math.PI?0:.5/Math.tan(t/2),ka=k(x.sweepAngle),kb=k(y.sweepAngle),ga=x.radius/la,gb=y.radius/lb;
 const pointError=(p:Point)=>Math.SQRT2*.5*Math.max(...p.map(cadDrawingCoordinateUlp)),ea=pointError(a.start),eq=pointError(a.end),eb=pointError(b.end);
 const centerInput=Math.hypot(.5,ka)*ea+Math.abs(ka+kb)*eq+Math.hypot(.5,kb)*eb;
 const cx=Math.max(...x.center.map(cadDrawingCoordinateUlp)),cy=Math.max(...y.center.map(cadDrawingCoordinateUlp)),r=Math.max(x.radius,y.radius);
 const center=centerInput+Math.SQRT2*(cx+cy)+Number.EPSILON*16*r;
 const ua:Point=[(a.end[0]-a.start[0])/la,(a.end[1]-a.start[1])/la],ub:Point=[(b.end[0]-b.start[0])/lb,(b.end[1]-b.start[1])/lb];
 const radius=ga*ea+Math.hypot(ga*ua[0]+gb*ub[0],ga*ua[1]+gb*ub[1])*eq+gb*eb+Number.EPSILON*16*r;
 const cap=CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*Math.min(x.radius,y.radius,x.radius*Math.abs(x.sweepAngle),y.radius*Math.abs(y.sweepAngle));
 return Number.isFinite(center)&&Number.isFinite(radius)&&center<=cap&&radius<=cap?{center,radius}:null;
}
