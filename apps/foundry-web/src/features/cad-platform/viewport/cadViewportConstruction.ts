import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';
import type * as THREE from 'three';

/** Shared exact steps: synchronous compatibility and cooperative admission execute one policy. */
export function cadRunViewportConstruction<T>(steps:Generator<number,T,void>):T{
 try{for(;;){const next=steps.next();if(next.done)return next.value;}}finally{steps.return(undefined as T);}
}
export async function cadRunViewportConstructionAsync<T>(steps:Generator<number,T,void>,options:CadViewportQueryOptions={}):Promise<T>{
 const work=cadCreateViewportQueryWork(options);let processed=0;
 try{
  await work.pause({phase:'build',stage:'init',processed:0,total:0});
  for(;;){work.check();const next=steps.next();if(next.done)return next.value;processed+=next.value;if(work.due(next.value))await work.pause({phase:'build',stage:'collect',processed,total:0});}
 }finally{steps.return(undefined as T);}
}

/** Register immediately, before the next fallible operation. Success transfers ownership. */
export function cadCreateViewportConstructionScope(){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),objects=new Set<THREE.Object3D>();let committed=false;
 return {
  geometry<T extends THREE.BufferGeometry>(value:T):T{geometries.add(value);return value;},
  material<T extends THREE.Material>(value:T):T{materials.add(value);return value;},
  object<T extends THREE.Object3D>(value:T):T{objects.add(value);return value;},
  commit(){committed=true;geometries.clear();materials.clear();objects.clear();},
  dispose(){if(committed)return;/* Rollback listener errors must not replace the original request reason. */for(const object of objects)try{object.removeFromParent();}catch{}objects.clear();for(const geometry of geometries)try{geometry.dispose();}catch{}geometries.clear();for(const material of materials)try{material.dispose();}catch{}materials.clear();}
 };
}

/** Cheap metadata seal; does not promise detection of arbitrary in-place scalar mutation. */
export function cadCaptureViewportArrayIdentity(read:()=>readonly (ArrayLike<unknown>|undefined)[],fixedBuffers=false):()=>void{
 const arrays=read(),lengths=arrays.map(value=>value?.length),buffers=arrays.map(value=>ArrayBuffer.isView(value)?{buffer:value.buffer,bytes:value.byteLength,offset:value.byteOffset}:undefined);
 return ()=>{const current=read();for(let i=0;i<arrays.length;i++){let invalid=current[i]!==arrays[i]||current[i]?.length!==lengths[i];const pin=buffers[i];if(pin){const value=current[i] as Float32Array|Uint16Array|Uint32Array;invalid ||=value.buffer!==pin.buffer||value.byteLength!==pin.bytes||value.byteOffset!==pin.offset||fixedBuffers&&(!(pin.buffer instanceof ArrayBuffer)||pin.offset!==0||pin.bytes!==pin.buffer.byteLength||(pin.buffer as ArrayBuffer&{resizable?:boolean}).resizable===true);if(!invalid)try{new Uint8Array(pin.buffer);}catch{invalid=true;}}if(invalid){const error=new Error('CAD arrays changed during display construction.');error.name='CadViewportDisplayConstructionInvalidatedError';throw error;}}};
}
