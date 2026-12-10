/** Additional build-only F64 bounds/centroid reservation, shared by every query/phase.
 * Does not bound the existing tree, ordinals, source/GPU data or GC retention. */
export const CAD_VIEWPORT_TRIANGLE_SCRATCH_BYTES=16*1024*1024;
export const CAD_VIEWPORT_TRIANGLE_SCRATCH_BYTES_PER_TRIANGLE=9*Float64Array.BYTES_PER_ELEMENT;
let reserved=0;
export function cadViewportTriangleScratchBytesInUse():number{return reserved;}
export function cadTryReserveViewportTriangleScratch(triangles:number):Readonly<{bytes:number;release():void}>|undefined{
 if(!Number.isSafeInteger(triangles)||triangles<0)return;
 const bytes=triangles*CAD_VIEWPORT_TRIANGLE_SCRATCH_BYTES_PER_TRIANGLE;
 if(!Number.isSafeInteger(bytes)||bytes>CAD_VIEWPORT_TRIANGLE_SCRATCH_BYTES-reserved)return;
 reserved+=bytes;let released=false;
 return Object.freeze({bytes,release(){if(released)return;released=true;reserved-=bytes;}});
}
