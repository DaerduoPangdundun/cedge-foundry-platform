import {cadCreatePlacedSpatialPlaneWriter,type CadPlacedSpatialPrimitive,type CadSpatialPlaneWriterFactory} from '../../../shared/cad-preview/CadSpatialScene';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';

type XYZ=[number,number,number];
export type CadSourcePlanarDisplayPlan=
 |{readonly kind:'point';readonly bufferBytes:12;materialize():{coords:number[]}}
 |{readonly kind:'segments';readonly segments:number;readonly bufferBytes:number;materialize():{coords:number[];endpoints:number[]}};
const budgetFailure=():never=>{throw Error('The 3D source display exceeds its buffer budget.');};
const precisionFailure=():never=>{throw Error('A source planar edge loses placed coordinate precision.');};

/** Existing native planar vertices only: no curve sampling, inferred fill or
 * INSERT recomposition. Count placed nonzero edges with constant scratch memory
 * before allocating their endpoint map. A polyline retains a compact visible
 * vertex chain; independent L/S pairs remain disconnected. */
export function cadPlanSourcePlanarDisplay(primitive:CadPlacedSpatialPrimitive,maxBufferBytes:number,createWriter?:CadSpatialPlaneWriterFactory):CadSourcePlanarDisplayPlan|null{
 if(primitive[0]!=='G3')return null;
 const data=primitive[4],kind=data[0];if(kind!=='D'&&kind!=='L'&&kind!=='P'&&kind!=='S')return null;
 if(!Number.isSafeInteger(maxBufferBytes)||maxBufferBytes<0)return budgetFailure();
 const uv=(kind==='P'||kind==='S'?data[1]:data.slice(1)) as readonly number[];
 if(!Array.isArray(uv)||!uv.every(value=>typeof value==='number'&&Number.isFinite(value))
  ||kind==='D'&&uv.length!==2||kind==='L'&&uv.length!==4
  ||kind==='P'&&(uv.length<4||uv.length%2!==0||typeof data[2]!=='boolean')
  ||kind==='S'&&(uv.length<4||uv.length%4!==0))throw Error('Invalid native planar source vertices.');
 const anchor:readonly[number,number]=[uv[0],uv[1]],write=createWriter?createWriter(anchor):cadCreatePlacedSpatialPlaneWriter(primitive,anchor);
 if(kind==='D'){
  if(maxBufferBytes<12)return budgetFailure();
  return{kind:'point',bufferBytes:12,materialize:()=>{const coords=new Array<number>(3);write(uv[0],uv[1],0,0,coords,0);return{coords};}};
 }
 const {orientation,linearDeltaIsZero}=createCadPlanarPredicates(),x=primitive[2],y=primitive[3];
 const injective=([[0,1],[1,2],[2,0]] as const).some(([a,b])=>orientation([0,0],[x[a],x[b]],[y[a],y[b]])!==0);
 const walk=(consume?:(a:XYZ,b:XYZ)=>void)=>{
  let count=0;
  const emit=(a:XYZ,b:XYZ,au:number,av:number,bu:number,bv:number)=>{
   if(a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]){
    if(au!==bu||av!==bv){
     // A rank-deficient frame can still carry a real edge. Hide only an
     // exact nullspace displacement, never a nonzero edge rounded away at
     // the placed origin. The exact test uses the received finite doubles.
     if(injective||x.some((value,i)=>!linearDeltaIsZero(value,y[i],[au,av],[bu,bv])))return precisionFailure();
    }
    return;
   }
   if(++count*24>maxBufferBytes)return budgetFailure();
   consume?.(a,b);
  };
  let previous:XYZ=[0,0,0],current:XYZ=[0,0,0];
  if(kind==='P'){
   const first:XYZ=[0,0,0];write(uv[0],uv[1],0,0,first,0);previous[0]=first[0];previous[1]=first[1];previous[2]=first[2];
   for(let i=2;i<uv.length;i+=2){write(uv[i],uv[i+1],0,0,current,0);emit(previous,current,uv[i-2],uv[i-1],uv[i],uv[i+1]);const swap=previous;previous=current;current=swap;}
   if(data[2])emit(previous,first,uv[uv.length-2],uv[uv.length-1],uv[0],uv[1]);
  }else for(let i=0;i<uv.length;i+=4){write(uv[i],uv[i+1],0,0,previous,0);write(uv[i+2],uv[i+3],0,0,current,0);emit(previous,current,uv[i],uv[i+1],uv[i+2],uv[i+3]);}
  return count;
 };
 const segments=walk();
 return{kind:'segments',segments,bufferBytes:segments*24,materialize:()=>{
  const compact=kind==='P',coords=new Array<number>(compact?(segments?segments+1:0)*3:segments*6),endpoints=new Array<number>(segments*2);let index=0;
  const actual=walk((a,b)=>{
   if(index>=segments)throw Error('The planar source changed during display staging.');
   if(compact){
    if(index===0){coords[0]=a[0];coords[1]=a[1];coords[2]=a[2];}
    const p=(index+1)*3;coords[p]=b[0];coords[p+1]=b[1];coords[p+2]=b[2];endpoints[index*2]=index;endpoints[index*2+1]=index+1;
   }else{
    const p=index*6;coords[p]=a[0];coords[p+1]=a[1];coords[p+2]=a[2];coords[p+3]=b[0];coords[p+4]=b[1];coords[p+5]=b[2];endpoints[index*2]=index*2;endpoints[index*2+1]=index*2+1;
   }
   index++;
  });
  if(actual!==segments)throw Error('The planar source changed during display staging.');
  return{coords,endpoints};
 }};
}
