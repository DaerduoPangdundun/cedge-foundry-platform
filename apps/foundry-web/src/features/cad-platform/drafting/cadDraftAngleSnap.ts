import type {CadSketchPoint} from '../modeling/cadSketchGeometry';

const directions:readonly CadSketchPoint[]=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
function direction(origin:CadSketchPoint,point:CadSketchPoint){
 const octant=Math.round(Math.atan2(point[1]-origin[1],point[0]-origin[0])/(Math.PI/4));
 return directions[(octant+8)%8]!;
}
/** An exact geometry snap must lie on the active constraint, not any 45-degree line. */
export function cadDraftOnAngleLine(origin:CadSketchPoint,point:CadSketchPoint,target:CadSketchPoint){
 const [x,y]=direction(origin,point);
 return Math.abs((target[0]-origin[0])*y-(target[1]-origin[1])*x)/Math.hypot(x,y)<1e-8;
}
/** Snap to the nearest grid-line crossing on the constraint itself. Rounding both
 * coordinates then preserving its radius would move the endpoint off the grid. */
export function cadDraftAngleGridPoint(origin:CadSketchPoint,point:CadSketchPoint,step:number):CadSketchPoint{
 if(!Number.isFinite(step)||step<=0||![...origin,...point].every(Number.isFinite))return [...point];
 const [x,y]=direction(origin,point),candidates:CadSketchPoint[]=[];
 if(x){const px=Math.round(point[0]/step)*step;candidates.push([px,origin[1]+(px-origin[0])*y/x]);}
 if(y){const py=Math.round(point[1]/step)*step;candidates.push([origin[0]+(py-origin[1])*x/y,py]);}
 const valid=candidates.filter(candidate=>candidate.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000));
 valid.sort((a,b)=>Math.hypot(a[0]-point[0],a[1]-point[1])-Math.hypot(b[0]-point[0],b[1]-point[1]));
 return (valid[0]??point).map(value=>Object.is(value,-0)?0:value) as CadSketchPoint;
}
