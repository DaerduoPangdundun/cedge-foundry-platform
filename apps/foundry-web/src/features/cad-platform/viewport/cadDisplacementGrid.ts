import {Quaternion, Vector3} from 'three';
import {cadDisplacementLimits, type CadDisplacementDicing} from '../materials/cadShaderGraph';
import type {CadDisplacementProgram} from '../materials/cadShaderProgram';
import type {CadDisplacementJob} from './cadDisplacementMesh';
import type {CadSceneCamera} from './cadViewportSceneSettings';

export type CadDisplacementView = Readonly<{camera:CadSceneCamera;width:number;height:number}>;
export type CadDisplacementFrame = CadDisplacementView & {quality:'viewport'|'render'};
export type CadDisplacementBudget = Readonly<{faces:number;vertices:number}>;
export type CadDisplacementGrid = CadDisplacementBudget & {
  count:number; level:number;
  adaptive?:{levels:Uint8Array; edges:Uint8Array; weld:Uint32Array};
};
export const cadDisplacementGridSize = 2**cadDisplacementLimits.subdivisions[1];
const pointStride=cadDisplacementGridSize+1;
export const cadDisplacementPoint=(u:number,v:number)=>u*pointStride+v;
export const cadDisplacementU=(point:number)=>Math.floor(point/pointStride);
export const cadDisplacementV=(point:number)=>point%pointStride;

/** Insert dyadic points only on patch boundaries. Internal edges stay intact. */
export function cadTriangulateDisplacementTransition(steps:readonly [number,number,number],
  emit:(a:number,b:number,c:number)=>void) {
  const size=cadDisplacementGridSize;
  const [ab,bc,ca]=steps.map(segments=>size/segments);
  const midpoint=(a:number,b:number)=>(a+b)/2;
  function splitEdge(a:number,b:number) {
    const u=cadDisplacementU(a),v=cadDisplacementV(a),s=cadDisplacementU(b),t=cadDisplacementV(b);
    return (v===0&&t===0&&Math.abs(u-s)>ab!)||(u+v===size&&s+t===size&&Math.abs(u-s)>bc!)
      ||(u===0&&s===0&&Math.abs(v-t)>ca!);
  }
  function single(a:number,b:number,c:number) {
    const middle=midpoint(a,b);
    triangle(a,middle,c);triangle(middle,b,c);
  }
  function pair(a:number,b:number,c:number) {
    const left=midpoint(a,b),right=midpoint(b,c);
    triangle(a,left,c);triangle(left,right,c);triangle(left,b,right);
  }
  function triangle(a:number,b:number,c:number) {
    const flags=Number(splitEdge(a,b))+2*Number(splitEdge(b,c))+4*Number(splitEdge(c,a));
    switch(flags) {
      case 0: emit(a,b,c);break;
      case 1: single(a,b,c);break;
      case 2: single(b,c,a);break;
      case 4: single(c,a,b);break;
      case 3: pair(a,b,c);break;
      case 6: pair(b,c,a);break;
      case 5: pair(c,a,b);break;
      default: {
        const p=midpoint(a,b),q=midpoint(b,c),r=midpoint(c,a);
        triangle(a,p,r);triangle(p,b,q);triangle(r,q,c);triangle(p,q,r);
      }
    }
  }
  return triangle;
}

function measurements(grid: Omit<CadDisplacementGrid,'faces'|'vertices'>): CadDisplacementGrid {
  const {adaptive,count,level}=grid;
  if(!adaptive) {
    const steps=2**level;
    return {...grid,faces:count*steps*steps,vertices:count*(steps+1)*(steps+2)/2};
  }
  let faces=0,vertices=0;
  for(let triangle=0;triangle<count;triangle++) {
    const steps=2**Math.min(level,adaptive.levels[triangle]!);
    const edge=triangle*3;
    // Splitting a boundary segment adds one vertex and one triangle.
    const added=2**Math.min(level,adaptive.edges[edge]!)+2**Math.min(level,adaptive.edges[edge+1]!)
      +2**Math.min(level,adaptive.edges[edge+2]!)-3*steps;
    faces+=steps*steps+added;
    vertices+=(steps+1)*(steps+2)/2+added;
  }
  return {...grid,faces,vertices};
}

const degrees=Math.PI/180;

function project(verts:CadDisplacementJob['mesh']['vertices'], frame:CadDisplacementFrame) {
  const {camera,width,height}=frame;
  const orthographic=camera.projection==='orthographic';
  const scale=orthographic?height/camera.frameHeight:height/(2*Math.tan(camera.fov*degrees/2));
  const eye=new Vector3(...camera.position), rotation=new Quaternion(...camera.orientation).invert();
  const screen=new Float64Array(verts.length*3), point=new Vector3();
  const weld=new Uint32Array(verts.length), ids=new Map<string,number>();
  for(let index=0;index<verts.length;index++) {
    const [x,y,z]=verts[index]!.map(Math.fround);
    const key=`${x}:${y}:${z}`;
    let id=ids.get(key);
    if(id===undefined){id=ids.size;ids.set(key,id);}
    weld[index]=id;
    point.set(x!,y!,z!).sub(eye).applyQuaternion(rotation);
    const depth=-point.z, pixels=orthographic?scale:scale/Math.max(1e-8,Math.abs(depth));
    const at=index*3;
    screen[at]=point.x*pixels;screen[at+1]=point.y*pixels;screen[at+2]=depth;
  }
  function edge(a:number,b:number) {
    const za=screen[a+2]!, zb=screen[b+2]!;
    const pixels=orthographic?scale:scale/Math.max(1e-8,Math.min(Math.abs(za),Math.abs(zb)));
    // Keep some longitudinal detail on grazing surfaces and off-camera shadow casters.
    return Math.hypot(screen[a]!-screen[b]!,screen[a+1]!-screen[b+1]!,.25*pixels*(za-zb));
  }
  function level(a:number,b:number,c:number,dicing:CadDisplacementDicing,max:number) {
    a*=3;b*=3;c*=3;
    const near=Math.min(screen[a+2]!,screen[b+2]!,screen[c+2]!);
    const far=Math.max(screen[a+2]!,screen[b+2]!,screen[c+2]!);
    if(!orthographic&&near<=0&&far>=0) return max;
    const outside=Math.max(0,
      Math.min(screen[a]!,screen[b]!,screen[c]!)-width/2,
      -Math.max(screen[a]!,screen[b]!,screen[c]!)-width/2,
      Math.min(screen[a+1]!,screen[b+1]!,screen[c+1]!)-height/2,
      -Math.max(screen[a+1]!,screen[b+1]!,screen[c+1]!)-height/2);
    const margin=far<0?1:Math.min(1,outside/(.5*Math.min(width,height)));
    const target=(frame.quality==='render'?dicing.renderPixels:dicing.viewportPixels)*(1+margin*(dicing.offscreenScale-1));
    return Math.min(max,Math.max(0,Math.ceil(Math.log2(Math.max(edge(a,b),edge(b,c),edge(c,a))/target)-1e-9)));
  }
  return {weld,level};
}

export function cadPlanDisplacementGrid(job: CadDisplacementJob,
  finishes:ReadonlyMap<string,{program:CadDisplacementProgram}>,frame?:CadDisplacementFrame):CadDisplacementGrid {
  const {mesh,level,faces,finish}=job, count=mesh.triangles.length;
  if(!frame||!job.adaptive) return measurements({count,level});
  const screen=project(mesh.vertices,frame);
  const levels=new Uint8Array(count), edges=new Uint8Array(count*3), shared=new Map<number,number>();
  const {weld}=screen, boundary=mesh.faceLayout?.ends;
  const key=(a:number,b:number)=>Math.min(weld[a]!,weld[b]!)*weld.length+Math.max(weld[a]!,weld[b]!);
  let face=0, program:CadDisplacementProgram|undefined;
  const choose=()=>finishes.get(faces?.[face]??finish??'')?.program;
  program=choose();
  for(let triangle=0;triangle<count;triangle++) {
    if(triangle===boundary?.[face]) {face++;program=choose();}
    const [a,b,c]=mesh.triangles[triangle]!;
    const max=Math.min(level,program?.subdivisions??0);
    const requested=program?.dicing?screen.level(a,b,c,program.dicing,max):max;
    levels[triangle]=requested;
    if(requested===0)continue;
    for(const edge of [key(a,b),key(b,c),key(c,a)]) if(requested>(shared.get(edge)??0))shared.set(edge,requested);
  }
  for(let triangle=0;triangle<count;triangle++) {
    const [a,b,c]=mesh.triangles[triangle]!, index=triangle*3;
    edges[index]=shared.get(key(a,b))??0;
    edges[index+1]=shared.get(key(b,c))??0;
    edges[index+2]=shared.get(key(c,a))??0;
  }
  return measurements({count,level,adaptive:{levels,edges,weld}});
}

export function cadFitDisplacementGrids(desired:readonly CadDisplacementGrid[],budget:CadDisplacementBudget) {
  const base=desired.reduce((sum,grid)=>sum+grid.count,0);
  let faces=budget.faces-base, vertices=budget.vertices-3*base;
  if(faces<0||vertices<0)return;
  const fits=desired.reduce((sum,grid)=>sum+grid.faces,0)<=budget.faces
    &&desired.reduce((sum,grid)=>sum+grid.vertices,0)<=budget.vertices;
  if(fits)return {grids:desired,reduced:false};
  const grids=desired.map((grid,index)=>{
    const remaining=desired.length-index, availableFaces=faces/remaining+grid.count, availableVertices=vertices/remaining+3*grid.count;
    let fitted=grid;
    while(fitted.faces>availableFaces||fitted.vertices>availableVertices) {
      fitted=measurements({count:grid.count,level:fitted.level-1,adaptive:grid.adaptive});
    }
    faces-=fitted.faces-grid.count;vertices-=fitted.vertices-3*grid.count;
    return fitted;
  });
  return {grids,reduced:true};
}
