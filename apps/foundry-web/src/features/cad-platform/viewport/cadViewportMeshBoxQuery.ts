import * as THREE from 'three';
import {cadCreateViewportBoxGeometry,cadNormalizeViewportBoxRect,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import {cadVisitViewportTriangleBoxCandidates,type CadViewportTriangleIndexOptions} from './cadViewportTriangleIndex';
export type CadViewportMeshBoxQueryOptions=CadViewportTriangleIndexOptions;
export class CadViewportMeshBoxQueryInvalidatedError extends Error {
 constructor(){super('CAD box selection changed before the geometry query completed.');this.name='CadViewportMeshBoxQueryInvalidatedError';}
}
/** Exact existing clip predicates with a cooperative triangle candidate index.
 * Matrices remain snapshot-consistent across yields; no display attribute is copied or uploaded. */
export async function cadViewportBoxMeshAsync(camera:THREE.Camera,mesh:THREE.Mesh,rect:CadViewportBoxRect,options:CadViewportMeshBoxQueryOptions={}):Promise<boolean> {
 const assertSignal=()=>{if(options.signal?.aborted)throw options.signal.reason;options.assertCurrent?.();};assertSignal();
 const region=cadNormalizeViewportBoxRect(rect);if(!region)return false;
 camera.updateWorldMatrix(true,false);mesh.updateWorldMatrix(true,false);
 const world=mesh.matrixWorld.clone(),view=camera.matrixWorld.clone(),projection=camera.projectionMatrix.clone();
 const snapshot=new THREE.Camera().copy(camera,false);snapshot.matrixAutoUpdate=false;snapshot.matrix.copy(view);snapshot.matrixWorld.copy(view);snapshot.matrixWorldInverse.copy(camera.matrixWorldInverse);snapshot.projectionMatrix.copy(projection);
 const exact=cadCreateViewportBoxGeometry(snapshot,world,region),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
 const geometry=mesh.geometry,positions=geometry.getAttribute('position'),index=geometry.getIndex();
 const assertCurrent=()=>{assertSignal();camera.updateWorldMatrix(true,false);mesh.updateWorldMatrix(true,false);if(mesh.geometry!==geometry||!mesh.matrixWorld.equals(world)||!camera.matrixWorld.equals(view)||!camera.projectionMatrix.equals(projection))throw new CadViewportMeshBoxQueryInvalidatedError();};
 const exactTriangle=(start:number)=>{
  assertCurrent();
  const ai=index?index.getX(start):start,bi=index?index.getX(start+1):start+1,ci=index?index.getX(start+2):start+2;
  if(!Number.isSafeInteger(ai)||!Number.isSafeInteger(bi)||!Number.isSafeInteger(ci)||ai<0||bi<0||ci<0||ai>=positions.count||bi>=positions.count||ci>=positions.count)return false;
  a.fromBufferAttribute(positions,ai);b.fromBufferAttribute(positions,bi);c.fromBufferAttribute(positions,ci);return exact.triangle(a,b,c);
 };
 const count=index?.count??positions?.count??0,start=Math.max(0,Math.ceil(geometry.drawRange.start)),end=Math.min(count,geometry.drawRange.start+geometry.drawRange.count);
 if(!positions||positions.itemSize<3||!Number.isFinite(start)||Number.isNaN(end))return false;
 // Bounded tiny draw: avoid one timer/BVH per simple CAD object. The aggregate
 // owner still yields across many objects, so await-microtasks do not starve input.
 if(end-start<=64*3){for(let ordinal=start;ordinal+2<end;ordinal+=3)if(exactTriangle(ordinal))return true;assertCurrent();return false;}
 const hit=await cadVisitViewportTriangleBoxCandidates(mesh,new THREE.Matrix4().multiplyMatrices(projection,snapshot.matrixWorldInverse),region,exactTriangle,options);
 assertCurrent();return hit;
}

/** Abort races the scheduling promise; the original scheduler still owns its resources. */
export function cadYieldViewportBoxQuery(run:()=>Promise<void>,signal?:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{
  let settled=false;
  const finish=(error?:unknown,failed=false)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',aborted);if(failed)reject(error);else resolve();};
  const aborted=()=>finish(signal?.reason,true);
  if(signal?.aborted){aborted();return;}signal?.addEventListener('abort',aborted,{once:true});
  try{Promise.resolve(run()).then(()=>finish(),error=>finish(error,true));}catch(error){finish(error,true);}
 });
}
