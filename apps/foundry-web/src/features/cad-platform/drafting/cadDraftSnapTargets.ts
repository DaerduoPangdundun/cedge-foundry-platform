import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftDistanceToSegment} from './cadDraftGeometry';
export type CadDraftSnapTarget={point:CadSketchPoint;kind:'vertex'|'midpoint'|'intersection'|'center'|'quadrant'|'edge'};
export type CadDraftSnapPath={outline:readonly CadSketchPoint[];closed:boolean;openings?:readonly{outline:readonly CadSketchPoint[]}[];circle?:{center:CadSketchPoint;radius:number}};
export type CadDraftSnapDiagnostics={intersectionLimited:boolean;intersectionComparisons:number;nearbySegmentCount:number;nearbyCircleCount:number};
export const CAD_DRAFT_SNAP_MAX_INTERSECTION_COMPARISONS=100000;
type Point=CadSketchPoint;
type Box={minX:number;maxX:number;minY:number;maxY:number};
type Segment=Box&{a:Point;b:Point;key:string};
type Circle=Box&{center:Point;radius:number;key:string};
const finite=(p:Point)=>Array.isArray(p)&&p.length===2&&p.every(v=>typeof v==='number'&&Number.isFinite(v));
const EPS=Number.EPSILON;
/** Exact signs only near floating error bounds. No metric epsilon turns a
 * near-miss into a tangent, including circles much smaller than one metre. */
function exact(){
 const view=new DataView(new ArrayBuffer(8));
 const ints=(values:number[])=>{const parts=values.map(v=>{view.setFloat64(0,v,false);const h=view.getUint32(0,false),l=view.getUint32(4,false),e=(h>>>20)&2047;let m=(BigInt(h&1048575)<<32n)|BigInt(l);if(e)m|=1n<<52n;if(h>>>31)m=-m;return{m,e:e?e-1075:-1074};});let base=Infinity;for(const p of parts)if(p.m)base=Math.min(base,p.e);return parts.map(p=>p.m?p.m<<BigInt(p.e-base):0n);};
 const sign=(v:bigint)=>v<0n?-1:v>0n?1:0;
 return{
  lineCircle(a:Point,b:Point,c:Circle){const [x,y,u,v,cx,cy,r]=ints([...a,...b,...c.center,c.radius]) as [bigint,bigint,bigint,bigint,bigint,bigint,bigint],dx=u-x,dy=v-y,qx=cx-x,qy=cy-y;return sign((dx*dx+dy*dy)*r*r-(dx*qy-dy*qx)**2n);},
  circles(a:Circle,b:Circle){const [x,y,u,v,r,s]=ints([...a.center,...b.center,a.radius,b.radius]) as [bigint,bigint,bigint,bigint,bigint,bigint],d=(x-u)**2n+(y-v)**2n;return{outer:sign(d-(r+s)**2n),inner:sign(d-(r-s)**2n)};},
 };
}
const overlap=(a:Box,b:Box)=>a.minX<=b.maxX&&a.maxX>=b.minX&&a.minY<=b.maxY&&a.maxY>=b.minY;
/** Clip only broad-phase bounds, never the geometry used for intersections. */
function localBox(a:Point,b:Point,query:Box):Box|undefined{
 let low=0,high=1;const delta:[number,number]=[b[0]-a[0],b[1]-a[1]];
 for(const axis of [0,1] as const){const min=axis===0?query.minX:query.minY,max=axis===0?query.maxX:query.maxY;if(delta[axis]===0){if(a[axis]<min||a[axis]>max)return undefined;continue;}const p=(min-a[axis])/delta[axis],q=(max-a[axis])/delta[axis];low=Math.max(low,Math.min(p,q));high=Math.min(high,Math.max(p,q));if(low>high)return undefined;}
 const x=a[0]+low*delta[0],y=a[1]+low*delta[1],u=a[0]+high*delta[0],v=a[1]+high*delta[1],padding=EPS*32*Math.max(Math.abs(a[0]),Math.abs(a[1]),Math.abs(b[0]),Math.abs(b[1]),Math.abs(query.minX),Math.abs(query.maxX),Math.abs(query.minY),Math.abs(query.maxY));return{minX:Math.min(x,u)-padding,maxX:Math.max(x,u)+padding,minY:Math.min(y,v)-padding,maxY:Math.max(y,v)+padding};
}
/** Pointer-local analytic snaps. All endpoint/midpoint discovery remains intact.
 * Exact repeated primitives are deduplicated; no input prefix is discarded.
 * If the shared pair budget is exceeded, ALL intersection results are withheld
 * and diagnostics reports the limit, rather than exposing an arbitrary prefix.
 */
export function cadDraftSnapTargets(paths:readonly CadDraftSnapPath[],pointer:Point,tolerance:number,enabled?:(kind:CadDraftSnapTarget['kind'])=>boolean,onDiagnostics?:(diagnostics:CadDraftSnapDiagnostics)=>void):CadDraftSnapTarget[]{
 const targets:CadDraftSnapTarget[]=[],seen=new Set<string>();let comparisons=0,segmentCount=0,circleCount=0;
 const finish=(limited=false)=>{onDiagnostics?.({intersectionLimited:limited,intersectionComparisons:comparisons,nearbySegmentCount:segmentCount,nearbyCircleCount:circleCount});return(limited?targets.filter(t=>t.kind!=='intersection'):targets).sort((a,b)=>Math.hypot(a.point[0]-pointer[0],a.point[1]-pointer[1])-Math.hypot(b.point[0]-pointer[0],b.point[1]-pointer[1]));};
 if(!finite(pointer)||!Number.isFinite(tolerance)||tolerance<0)return finish();
 if(enabled&&!(['vertex','midpoint','intersection','center','quadrant'] as const).some(enabled))return finish();
 const add=(point:Point,kind:CadDraftSnapTarget['kind'])=>{if(enabled&&!enabled(kind)||!finite(point)||Math.hypot(point[0]-pointer[0],point[1]-pointer[1])>tolerance)return;const key=`${point[0]},${point[1]}`;if(!seen.has(key)){seen.add(key);targets.push({point:[...point],kind});}};
 const snapPaths=paths.flatMap(path=>[path,...(path.openings??[]).map(opening=>({outline:opening.outline,closed:true}))]);
 for(const path of snapPaths)for(const point of path.outline)add(point,'vertex');
 for(const path of paths)for(const opening of path.openings??[]){if(opening.outline.length!==4||opening.outline.some(p=>!finite(p)))continue;const center=opening.outline.reduce<Point>((sum,p)=>[sum[0]+p[0]/4,sum[1]+p[1]/4],[0,0]);add(center,'center');}
 const circleMap=new Map<string,Circle>(),segmentMap=new Map<string,Segment>(),query:Box={minX:pointer[0]-tolerance,maxX:pointer[0]+tolerance,minY:pointer[1]-tolerance,maxY:pointer[1]+tolerance};
 for(const path of paths){const c=path.circle;if(!c||!finite(c.center)||!Number.isFinite(c.radius)||c.radius<=0)continue;add(c.center,'center');for(const [x,y] of [[c.radius,0],[0,c.radius],[-c.radius,0],[0,-c.radius]])add([c.center[0]+x!,c.center[1]+y!],'quadrant');if(Math.abs(Math.hypot(pointer[0]-c.center[0],pointer[1]-c.center[1])-c.radius)>tolerance)continue;const key=`${c.center[0]},${c.center[1]},${c.radius}`;circleMap.set(key,{...c,key,minX:Math.max(query.minX,c.center[0]-c.radius),maxX:Math.min(query.maxX,c.center[0]+c.radius),minY:Math.max(query.minY,c.center[1]-c.radius),maxY:Math.min(query.maxY,c.center[1]+c.radius)});}
 for(const path of snapPaths){const count=path.closed?path.outline.length:path.outline.length-1;for(let i=0;i<count;i++){let a=path.outline[i]!,b=path.outline[(i+1)%path.outline.length]!;if(!finite(a)||!finite(b)||a[0]===b[0]&&a[1]===b[1])continue;add([(a[0]+b[0])/2,(a[1]+b[1])/2],'midpoint');if(cadDraftDistanceToSegment(pointer,a,b)>tolerance)continue;if(a[0]>b[0]||a[0]===b[0]&&a[1]>b[1])[a,b]=[b,a];const box=localBox(a,b,query);if(!box)continue;const key=`${a[0]},${a[1]}:${b[0]},${b[1]}`;segmentMap.set(key,{a,b,key,...box});}}
 const nearby=[...segmentMap.values()].sort((a,b)=>a.minX-b.minX||a.minY-b.minY||a.key.localeCompare(b.key)),circles=[...circleMap.values()].sort((a,b)=>a.minX-b.minX||a.minY-b.minY||a.key.localeCompare(b.key));segmentCount=nearby.length;circleCount=circles.length;
 if(enabled&&!enabled('intersection'))return finish();const precise=exact(),tick=()=>++comparisons<=CAD_DRAFT_SNAP_MAX_INTERSECTION_COMPARISONS;
 for(let i=0;i<nearby.length;i++)for(let j=i+1;j<nearby.length;j++){
  const first=nearby[i]!,second=nearby[j]!;if(second.minX>first.maxX)break;if(!tick())return finish(true);if(!overlap(first,second))continue;
  const {a,b}=first,{a:c,b:d}=second,rx=b[0]-a[0],ry=b[1]-a[1],sx=d[0]-c[0],sy=d[1]-c[1],det=rx*sy-ry*sx;if(!Number.isFinite(det)||Math.abs(det)<=EPS*32*Math.hypot(rx,ry)*Math.hypot(sx,sy))continue;
  const dx=c[0]-a[0],dy=c[1]-a[1],t=(dx*sy-dy*sx)/det,u=(dx*ry-dy*rx)/det;if(t>=0&&t<=1&&u>=0&&u<=1)add([a[0]+t*rx,a[1]+t*ry],'intersection');
 }
 for(const circle of circles)for(const segment of nearby){
  if(segment.minX>circle.maxX)break;if(!tick())return finish(true);if(!overlap(circle,segment))continue;
  const {a,b}=segment,dx=b[0]-a[0],dy=b[1]-a[1],length2=dx*dx+dy*dy;if(!Number.isFinite(length2)||length2<=0)continue;
  const t=((circle.center[0]-a[0])*dx+(circle.center[1]-a[1])*dy)/length2,px=(circle.center[0]-a[0])-t*dx,py=(circle.center[1]-a[1])-t*dy,distance2=px*px+py*py,gap2=circle.radius**2-distance2,error=EPS*64*Math.max(circle.radius**2,distance2);
  if(![t,gap2,error].every(Number.isFinite))continue;let sign=gap2>error?1:gap2< -error?-1:precise.lineCircle(a,b,circle);if(sign<0)continue;if(sign>0&&gap2<=error)continue;
  const delta=sign===0?0:Math.sqrt(gap2/length2);for(const hit of delta===0?[t]:[t-delta,t+delta])if(hit>=0&&hit<=1)add([a[0]+hit*dx,a[1]+hit*dy],'intersection');
 }
 for(let i=0;i<circles.length;i++)for(let j=i+1;j<circles.length;j++){
  const first=circles[i]!,second=circles[j]!;if(second.minX>first.maxX)break;if(!tick())return finish(true);if(!overlap(first,second))continue;
  const dx=second.center[0]-first.center[0],dy=second.center[1]-first.center[1],distance=Math.hypot(dx,dy);if(!distance||!Number.isFinite(distance))continue;
  const sum=first.radius+second.radius,difference=Math.abs(first.radius-second.radius),error=EPS*64*Math.max(distance,sum);let tangent=false;
  if(distance>sum+error||distance<difference-error)continue;
  if(Math.abs(distance-sum)<=error||Math.abs(distance-difference)<=error){const classification=precise.circles(first,second);if(classification.outer>0||classification.inner<0)continue;tangent=classification.outer===0||classification.inner===0;}
  const along=((first.radius-second.radius)*(first.radius+second.radius)/distance+distance)/2,height2=(first.radius-along)*(first.radius+along);if(!Number.isFinite(height2)||!Number.isFinite(along)||!tangent&&height2<=EPS*64*Math.max(first.radius**2,along**2))continue;
  const height=tangent?0:Math.sqrt(height2),x=first.center[0]+along*dx/distance,y=first.center[1]+along*dy/distance;add([x-height*dy/distance,y+height*dx/distance],'intersection');if(height!==0)add([x+height*dy/distance,y-height*dx/distance],'intersection');
 }
 return finish();
}
