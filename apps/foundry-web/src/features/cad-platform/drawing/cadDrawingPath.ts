import {cadDrawingLimits,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcBounds,cadDrawingArcPoint,cadDrawingNormalizeAngle,cadDrawingValidateArcGeometry,type CadDrawingArcGeometry} from './cadDrawingArc';
export type CadDrawingAnalyticPath=Extract<CadDrawingEntity,{kind:'path'}>;
export type CadDrawingAnalyticEdge={start:CadDrawingPoint;end:CadDrawingPoint;arc?:CadDrawingArcGeometry};
const point=(p:CadDrawingPoint):CadDrawingPoint=>{if(!Array.isArray(p)||p.length!==2||![0,1].every(i=>Object.hasOwn(p,i))||!p.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=100000))throw Error('Invalid analytic path point');return[p[0],p[1]];};
/** True signed circular arc from DXF-style tan(sweep/4). Endpoints remain the
 * path's stored shared vertices; no polyline tessellation enters this contract. */
export function cadDrawingArcFromBulge(start:CadDrawingPoint,end:CadDrawingPoint,bulge:number):CadDrawingArcGeometry{
 const a=point(start),b=point(end),dx=b[0]-a[0],dy=b[1]-a[1],chord=Math.hypot(dx,dy);
 if(typeof bulge!=='number'||!Number.isFinite(bulge)||bulge===0||chord<=1e-9)throw Error('Arc bulge requires finite nonzero curvature and distinct endpoints');
 const factor=(1/bulge-bulge)/4,offset=chord*factor,center:CadDrawingPoint=[a[0]+dx/2-dy*factor,a[1]+dy/2+dx*factor],radius=Math.hypot(chord/2,offset),sweepAngle=4*Math.atan(bulge),startAngle=cadDrawingNormalizeAngle(Math.atan2(a[1]-center[1],a[0]-center[0]));
 const arc=cadDrawingValidateArcGeometry({center,radius,startAngle,sweepAngle}),tolerance=Number.EPSILON*64*Math.max(...a.map(Math.abs),...b.map(Math.abs))+chord*1e-9;
 const midpoint:CadDrawingPoint=[a[0]+dx/2+dy*bulge/2,a[1]+dy/2-dx*bulge/2];
 for(const [p,ratio] of [[a,0],[midpoint,.5],[b,1]] as const){const actual=cadDrawingArcPoint(arc,ratio);if(Math.hypot(actual[0]-p[0],actual[1]-p[1])>tolerance)throw Error('Bulge arc loses endpoint precision');}
 const bounds=cadDrawingArcBounds(arc);if([...bounds.min,...bounds.max].some(v=>!Number.isFinite(v)||Math.abs(v)>100000))throw Error('Analytic path arc exceeds supported bounds');return arc;
}
/** Local edge read; full document/layer/provenance admission belongs to commits. */
export function cadDrawingPathEdge(path:CadDrawingAnalyticPath,index:number):CadDrawingAnalyticEdge{
 if(path.kind!=='path'||!Array.isArray(path.points)||!Array.isArray(path.bulges)||typeof path.closed!=='boolean'||path.points.length<2||path.points.length>cadDrawingLimits.vertices||path.bulges.length!==path.points.length-(path.closed?0:1)||!Number.isInteger(index)||index<0||index>=path.bulges.length||!Object.hasOwn(path.bulges,index))throw Error('Invalid analytic path edge');
 const start=point(path.points[index]!),end=point(path.points[(index+1)%path.points.length]!),bulge=path.bulges[index]!;
 if(typeof bulge!=='number'||!Number.isFinite(bulge)
  ||(start[0]===end[0]&&start[1]===end[1])
  ||(bulge!==0&&Math.hypot(end[0]-start[0],end[1]-start[1])<=1e-9))throw Error('Invalid analytic path edge geometry');
 return{start,end,...(bulge!==0?{arc:cadDrawingArcFromBulge(start,end,bulge)}:{})};
}
export function cadDrawingPathEdges(path:CadDrawingAnalyticPath):CadDrawingAnalyticEdge[]{const result=[cadDrawingPathEdge(path,0)];for(let i=1;i<path.bulges.length;i++)result.push(cadDrawingPathEdge(path,i));return result;}
class Sum{private sum=0;private error=0;add(v:number){const next=this.sum+v;this.error+=Math.abs(this.sum)>=Math.abs(v)?this.sum-next+v:v-next+this.sum;this.sum=next;}value(){return this.sum+this.error;}}
const correction=(r:number,t:number)=>{if(Math.abs(t)>.1)return r*r*(t-Math.sin(t))/2;const q=t*t,l=r*t;return l*l*t*(1/12+q*(-1/240+q*(1/10080+q*(-1/725760+q/79833600))));};
export function cadDrawingPathMetrics(path:CadDrawingAnalyticPath):{length:number;perimeter:number;area:number|null}{
 const edges=cadDrawingPathEdges(path),origin=edges[0]!.start,lengthSum=new Sum(),areaSum=new Sum();
 for(const {start:a,end:b,arc} of edges){lengthSum.add(arc?arc.radius*Math.abs(arc.sweepAngle):Math.hypot(b[0]-a[0],b[1]-a[1]));if(path.closed){areaSum.add(((a[0]-origin[0])*(b[1]-origin[1])-(b[0]-origin[0])*(a[1]-origin[1]))/2);if(arc)areaSum.add(correction(arc.radius,arc.sweepAngle));}}
 const length=lengthSum.value(),area=path.closed?Math.abs(areaSum.value()):null;if(!Number.isFinite(length)||area!==null&&!Number.isFinite(area))throw Error('Analytic path measurement is not finite');return{length,perimeter:path.closed?length:0,area};
}
export function cadDrawingPathBounds(path:CadDrawingAnalyticPath):{min:CadDrawingPoint;max:CadDrawingPoint}{const min:CadDrawingPoint=[Infinity,Infinity],max:CadDrawingPoint=[-Infinity,-Infinity];for(const {start,end,arc} of cadDrawingPathEdges(path)){const bounds=arc?cadDrawingArcBounds(arc):{min:[Math.min(start[0],end[0]),Math.min(start[1],end[1])],max:[Math.max(start[0],end[0]),Math.max(start[1],end[1])]};for(const axis of [0,1] as const){min[axis]=Math.min(min[axis],bounds.min[axis]!,start[axis],end[axis]);max[axis]=Math.max(max[axis],bounds.max[axis]!,start[axis],end[axis]);}}return{min,max};}

export const CAD_DRAWING_PATH_MITER_LIMIT = 4;
/** Visible width geometry uses butt caps and finite miter joins. Measurement and
 * source topology continue to use the original analytic centreline edges. */
export function cadDrawingPathStrokeBounds(path: CadDrawingAnalyticPath): { min: CadDrawingPoint; max: CadDrawingPoint } {
  const width = path.constantWidth ?? 0;
  if (!Number.isFinite(width) || width < 0) throw Error('Invalid analytic path width');
  if (width === 0) return cadDrawingPathBounds(path);
  const halfWidth = width / 2, edges = cadDrawingPathEdges(path);
  const min: CadDrawingPoint = [Infinity, Infinity], max: CadDrawingPoint = [-Infinity, -Infinity];
  const include = (point: CadDrawingPoint) => {
    for (const axis of [0, 1] as const) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  };
  const tangent = (edge: CadDrawingAnalyticEdge, atEnd: boolean): CadDrawingPoint => {
    const point = atEnd ? edge.end : edge.start;
    const x = edge.arc ? -(point[1] - edge.arc.center[1]) * Math.sign(edge.arc.sweepAngle) : edge.end[0] - edge.start[0];
    const y = edge.arc ? (point[0] - edge.arc.center[0]) * Math.sign(edge.arc.sweepAngle) : edge.end[1] - edge.start[1];
    const length = Math.hypot(x, y);
    return [x / length, y / length];
  };
  for (const edge of edges) {
    if (edge.arc) {
      for (const radius of [edge.arc.radius - halfWidth, edge.arc.radius + halfWidth]) {
        if (radius === 0) { include(edge.arc.center); continue; }
        const arc = { ...edge.arc, radius: Math.abs(radius), startAngle: cadDrawingNormalizeAngle(edge.arc.startAngle + (radius < 0 ? Math.PI : 0)) };
        const bounds = cadDrawingArcBounds(arc);
        include(bounds.min); include(bounds.max);
      }
    }
    for (const [point, atEnd] of [[edge.start, false], [edge.end, true]] as const) {
      const direction = tangent(edge, atEnd);
      include([point[0] - direction[1] * halfWidth, point[1] + direction[0] * halfWidth]);
      include([point[0] + direction[1] * halfWidth, point[1] - direction[0] * halfWidth]);
    }
  }
  const joinCount = path.closed ? edges.length : edges.length - 1;
  for (let index = 0; index < joinCount; index++) {
    const incoming = edges[index]!, outgoing = edges[(index + 1) % edges.length]!;
    const a = tangent(incoming, true), b = tangent(outgoing, false), denominator = 1 + a[0] * b[0] + a[1] * b[1];
    if (denominator <= 0) continue;
    const x = -(a[1] + b[1]) / denominator, y = (a[0] + b[0]) / denominator;
    if (Math.hypot(x, y) > CAD_DRAWING_PATH_MITER_LIMIT) continue;
    include([incoming.end[0] + x * halfWidth, incoming.end[1] + y * halfWidth]);
    include([incoming.end[0] - x * halfWidth, incoming.end[1] - y * halfWidth]);
  }
  return { min, max };
}
