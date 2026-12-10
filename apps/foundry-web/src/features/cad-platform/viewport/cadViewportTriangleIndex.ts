import {cadTryReserveViewportTriangleScratch} from './cadViewportTriangleScratch';
import * as THREE from 'three';
import {cadNormalizeViewportBoxRect,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import {cadCreateViewportQueryWork,type CadViewportQueryOptions,type CadViewportQueryProgress} from './cadViewportQueryWork';
export type CadViewportTriangleIndexProgress=CadViewportQueryProgress;
export type CadViewportTriangleIndexOptions=CadViewportQueryOptions;
export class CadViewportTriangleIndexInvalidatedError extends Error {constructor(){super('CAD triangle selection geometry changed during its query.');this.name='CadViewportTriangleIndexInvalidatedError';}}
type Attribute=THREE.BufferAttribute|THREE.InterleavedBufferAttribute;
interface Node {bounds:THREE.Box3;first:number;last:number;minimum:number;maximum:number;left?:Node;right?:Node}
interface Tree {ordinals:Uint32Array;root:Node}
interface Entry {position:Attribute;positionArray:ArrayLike<number>;positionVersion:number;positionCount:number;positionArrayLength:number;positionItemSize:number;positionNormalized:boolean;positionStride:number;positionOffset:number;index:THREE.BufferAttribute|null;indexArray:ArrayLike<number>|null;indexVersion:number;indexCount:number;indexArrayLength:number;indexItemSize:number;indexNormalized:boolean;controller:AbortController;phases:Map<number,Tree>}
const cache=new WeakMap<THREE.BufferGeometry,Entry>(),listeners=new WeakSet<THREE.BufferGeometry>();
const version=(a:Attribute)=>'isInterleavedBufferAttribute' in a?a.data.version:a.version;
const array=(a:Attribute)=>'isInterleavedBufferAttribute' in a?a.data.array:a.array;
const stride=(a:Attribute)=>'isInterleavedBufferAttribute'in a?a.data.stride:a.itemSize;
const offset=(a:Attribute)=>'isInterleavedBufferAttribute'in a?a.offset:0;
const valid=(geometry:THREE.BufferGeometry,e:Entry)=>{const p=geometry.getAttribute('position'),i=geometry.getIndex();return !e.controller.signal.aborted&&p===e.position&&array(p)===e.positionArray&&version(p)===e.positionVersion&&p.count===e.positionCount&&array(p).length===e.positionArrayLength&&p.itemSize===e.positionItemSize&&p.normalized===e.positionNormalized&&stride(p)===e.positionStride&&offset(p)===e.positionOffset&&i===e.index&&(i?.array??null)===e.indexArray&&(i?.version??0)===e.indexVersion&&(i?.count??0)===e.indexCount&&(i?.array.length??0)===e.indexArrayLength&&(i?.itemSize??0)===e.indexItemSize&&(i?.normalized??false)===e.indexNormalized;};
function entryFor(geometry:THREE.BufferGeometry):Entry{
 const previous=cache.get(geometry);if(previous&&valid(geometry,previous))return previous;
 if(previous){previous.controller.abort(new CadViewportTriangleIndexInvalidatedError());previous.phases.clear();}
 const p=geometry.getAttribute('position'),i=geometry.getIndex(),entry:Entry={position:p,positionArray:array(p),positionVersion:version(p),positionCount:p.count,positionArrayLength:array(p).length,positionItemSize:p.itemSize,positionNormalized:p.normalized,positionStride:stride(p),positionOffset:offset(p),index:i,indexArray:i?.array??null,indexVersion:i?.version??0,indexCount:i?.count??0,indexArrayLength:i?.array.length??0,indexItemSize:i?.itemSize??0,indexNormalized:i?.normalized??false,controller:new AbortController(),phases:new Map()};cache.set(geometry,entry);
 if(!listeners.has(geometry)){const dispose=()=>{const entry=cache.get(geometry);entry?.controller.abort(new CadViewportTriangleIndexInvalidatedError());entry?.phases.clear();cache.delete(geometry);listeners.delete(geometry);geometry.removeEventListener('dispose',dispose);};geometry.addEventListener('dispose',dispose);listeners.add(geometry);}return entry;
}
type TriangleWork=ReturnType<typeof cadCreateViewportQueryWork>;
async function treeFor(entry:Entry,phase:number,{check,due,pause}:TriangleWork):Promise<Tree>{
 const position=entry.position,count=entry.index?.count??position.count,a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
 const read=(ordinal:number)=>{const index=entry.index,ai=index?index.getX(ordinal):ordinal,bi=index?index.getX(ordinal+1):ordinal+1,ci=index?index.getX(ordinal+2):ordinal+2;
  if(!Number.isSafeInteger(ai)||!Number.isSafeInteger(bi)||!Number.isSafeInteger(ci)||ai<0||bi<0||ci<0||ai>=position.count||bi>=position.count||ci>=position.count)return false;
  a.fromBufferAttribute(position,ai);b.fromBufferAttribute(position,bi);c.fromBufferAttribute(position,ci);return Number.isFinite(a.x)&&Number.isFinite(a.y)&&Number.isFinite(a.z)&&Number.isFinite(b.x)&&Number.isFinite(b.y)&&Number.isFinite(b.z)&&Number.isFinite(c.x)&&Number.isFinite(c.y)&&Number.isFinite(c.z);
 };
 let tree=entry.phases.get(phase);
 if(!tree){
  const capacity=Math.max(0,Math.floor((count-phase)/3)),ordinals=new Uint32Array(capacity),lease=cadTryReserveViewportTriangleScratch(capacity);let length=0,work=0;
  try{
  // Keep original F64 values/centroid arithmetic. Above the shared budget retain
  // the old source-reread build, never a scalar picking or result-count fallback.
  const triangleBounds=lease?new Float64Array(capacity*6):undefined,centroids=lease?new Float64Array(capacity*3):undefined;
  for(let ordinal=phase;ordinal+2<count;ordinal+=3){if(read(ordinal)){
   ordinals[length++]=ordinal;
   if(triangleBounds&&centroids){const slot=(ordinal-phase)/3,k=slot*6,j=slot*3;triangleBounds[k]=Math.min(a.x,b.x,c.x);triangleBounds[k+1]=Math.min(a.y,b.y,c.y);triangleBounds[k+2]=Math.min(a.z,b.z,c.z);triangleBounds[k+3]=Math.max(a.x,b.x,c.x);triangleBounds[k+4]=Math.max(a.y,b.y,c.y);triangleBounds[k+5]=Math.max(a.z,b.z,c.z);centroids[j]=a.x/3+b.x/3+c.x/3;centroids[j+1]=a.y/3+b.y/3+c.y/3;centroids[j+2]=a.z/3+b.z/3+c.z/3;}
  }if(due())await pause({phase:'build',stage:'collect',processed:Math.floor((ordinal-phase)/3)+1,total:capacity});}

  const build=async(first:number,last:number):Promise<Node>=>{
   const bounds=new THREE.Box3();let minimum=Infinity,maximum=-Infinity;
   for(let j=first;j<last;j++){const ordinal=ordinals[j];if(triangleBounds){const k=(ordinal-phase)/3*6;a.fromArray(triangleBounds,k);b.fromArray(triangleBounds,k+3);bounds.expandByPoint(a).expandByPoint(b);}else{read(ordinal);bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);}minimum=Math.min(minimum,ordinal);maximum=Math.max(maximum,ordinal);work++;if(due())await pause({phase:'build',stage:'bounds',processed:work,total:0});}
   const node:Node={bounds,first,last,minimum,maximum};if(last-first<=32)return node;
   const x=bounds.max.x-bounds.min.x,y=bounds.max.y-bounds.min.y,z=bounds.max.z-bounds.min.z,axis=x>=y&&x>=z?0:y>=z?1:2,split=bounds.min.getComponent(axis)/2+bounds.max.getComponent(axis)/2;
   let low=first,high=last-1;
   while(low<=high){let center:number;if(centroids)center=centroids[(ordinals[low]-phase)/3*3+axis];else{read(ordinals[low]);center=a.getComponent(axis)/3+b.getComponent(axis)/3+c.getComponent(axis)/3;}if(center<split)low++;else{const swap=ordinals[low];ordinals[low]=ordinals[high];ordinals[high--]=swap;}work++;if(due())await pause({phase:'build',stage:'partition',processed:work,total:0});}
   const mid=low-first<(last-first)/8||last-low<(last-first)/8?first+Math.floor((last-first)/2):low;
   node.left=await build(first,mid);node.right=await build(mid,last);return node;
  };
  const root=await build(0,length);check();tree={root,ordinals};entry.phases.set(phase,tree);
  }finally{lease?.release();}
 }
 return tree;
}

/** Cooperative local-space BVH. No source tuples, geometry or world matrices are mutated.
 * Every input/bounds/partition/traversal loop yields at <=2048 operations or a
 * sampled ~4ms slice (not a hard realtime bound). Construction is additional heap;
 * coincident/eye-crossing data may still visit every triangle. Progress total=0
 * means unknown global operation count, not zero work or a completion percentage.
 * Content mutation follows Three's needsUpdate contract. Identity/array/count are
 * independently checked. A complete phase tree alone is published to the cache. */
export async function cadVisitViewportTriangleBoxCandidates(mesh:THREE.Mesh,projection:THREE.Matrix4,rect:CadViewportBoxRect,visit:(ordinal:number)=>boolean|void,options:CadViewportTriangleIndexOptions={}):Promise<boolean>{
 const signal=options.signal;if(signal?.aborted)throw signal.reason;
 const region=cadNormalizeViewportBoxRect(rect),geometry=mesh.geometry,position=geometry.getAttribute('position');if(!region||!position||position.itemSize<3)return false;
 const entry=entryFor(geometry),rawStart=geometry.drawRange.start,rawCount=geometry.drawRange.count,count=entry.index?.count??position.count,start=Math.max(0,Math.ceil(rawStart)),end=Math.min(count,rawStart+rawCount);
 if(!Number.isFinite(start)||Number.isNaN(end)||start+2>=end)return false;
 const matrix=new THREE.Matrix4().multiplyMatrices(projection,mesh.matrixWorld),corner=new THREE.Vector4();
 const assertGeometry=()=>{if(signal?.aborted)throw signal.reason;if(mesh.geometry!==geometry)throw new CadViewportTriangleIndexInvalidatedError();if(entry.controller.signal.aborted)throw entry.controller.signal.reason;if(!valid(geometry,entry)){entry.controller.abort(new CadViewportTriangleIndexInvalidatedError());entry.phases.clear();if(cache.get(geometry)===entry)cache.delete(geometry);throw entry.controller.signal.reason;}if(!Object.is(geometry.drawRange.start,rawStart)||!Object.is(geometry.drawRange.count,rawCount))throw new CadViewportTriangleIndexInvalidatedError();};
 const {check,due,pause}=cadCreateViewportQueryWork(options,assertGeometry,[entry.controller.signal],'mesh');
 // Always give the event loop a chance before cold work, including pre-abort checks.
 await pause({phase:entry.phases.has(start%3)?'query':'build',stage:'collect',processed:0,total:Math.floor(count/3)});
 if(count<=64*3){for(let ordinal=start;ordinal+2<end;ordinal+=3){check();if(visit(ordinal)===true){check();return true;}if(due())await pause({phase:'query',stage:'traverse',processed:ordinal,total:count});}check();return false;}
 const phase=start%3,tree=entry.phases.get(phase)??await treeFor(entry,phase,{check,due,pause});
 const overlaps=(bounds:THREE.Box3)=>{
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(let i=0;i<8;i++){corner.set(i&1?bounds.max.x:bounds.min.x,i&2?bounds.max.y:bounds.min.y,i&4?bounds.max.z:bounds.min.z,1).applyMatrix4(matrix);if(!Number.isFinite(corner.x)||!Number.isFinite(corner.y)||!Number.isFinite(corner.z)||!Number.isFinite(corner.w)||corner.w<=0)return true;
   const px=(corner.x/corner.w+1)*region.width/2,py=(1-corner.y/corner.w)*region.height/2;if(!Number.isFinite(px)||!Number.isFinite(py))return true;left=Math.min(left,px);right=Math.max(right,px);top=Math.min(top,py);bottom=Math.max(bottom,py);
  }
  const padding=32*Number.EPSILON*Math.max(1,Math.abs(left),Math.abs(right),Math.abs(top),Math.abs(bottom),region.width,region.height);return right+padding>=region.left&&left-padding<=region.right&&bottom+padding>=region.top&&top-padding<=region.bottom;
 };
 let processed=0;const stack:Node[]=[tree.root];
 while(stack.length){const node=stack.pop()!;processed++;if(due())await pause({phase:'query',stage:'traverse',processed,total:0});if(node.first===node.last||node.maximum<start||node.minimum+2>=end||!overlaps(node.bounds))continue;
  if(node.left&&node.right){stack.push(node.right,node.left);continue;}
  for(let j=node.first;j<node.last;j++){const ordinal=tree.ordinals[j];if(ordinal>=start&&ordinal+2<end){check();if(visit(ordinal)===true){check();return true;}}processed++;if(due())await pause({phase:'query',stage:'traverse',processed,total:0});}
 }
 check();return false;
}

export interface CadViewportTriangleRayOptions extends CadViewportQueryOptions {range?:{start:number;end:number}}
/** Ray-only broadphase shares the Box tree/phase cache; no camera near/far or
 * frustum clipping is applied. Legacy mesh drawRange selects starts <end, even
 * when the draw count ends inside an otherwise complete triangle. */
export async function cadVisitViewportTriangleRayCandidates(mesh:THREE.Mesh,sourceRay:THREE.Ray,visit:(ordinal:number)=>boolean|void,options:CadViewportTriangleRayOptions={}):Promise<boolean>{
 if(options.signal?.aborted)throw options.signal.reason;
 const geometry=mesh.geometry,position=geometry.getAttribute('position');if(!position||position.itemSize<3)return false;
 const rawStart=geometry.drawRange.start,rawCount=geometry.drawRange.count,count=geometry.getIndex()?.count??position.count,start=Math.max(0,options.range?.start??rawStart),end=Math.min(count,options.range?.end??rawStart+rawCount);
 if(!Number.isSafeInteger(start)||!Number.isFinite(end)||start>=end||start+2>=count||![sourceRay?.origin?.x,sourceRay?.origin?.y,sourceRay?.origin?.z,sourceRay?.direction?.x,sourceRay?.direction?.y,sourceRay?.direction?.z,...mesh.matrixWorld.elements].every(Number.isFinite))return false;
 const world=mesh.matrixWorld.clone(),determinant=world.determinant();if(!Number.isFinite(determinant)||determinant===0||!Number.isFinite(sourceRay.direction.lengthSq())||sourceRay.direction.lengthSq()===0)return false;
 const ray=new THREE.Ray().copy(sourceRay).applyMatrix4(world.clone().invert());if(![ray.origin.x,ray.origin.y,ray.origin.z,ray.direction.x,ray.direction.y,ray.direction.z].every(Number.isFinite)||ray.direction.lengthSq()===0)return false;
 const entry=entryFor(geometry),phase=start%3,small=end-start<=64*3;
 const work=cadCreateViewportQueryWork(options,()=>{if(mesh.geometry!==geometry||!mesh.matrixWorld.equals(world)||!Object.is(geometry.drawRange.start,rawStart)||!Object.is(geometry.drawRange.count,rawCount))throw new CadViewportTriangleIndexInvalidatedError();if(!valid(geometry,entry)){entry.controller.abort(new CadViewportTriangleIndexInvalidatedError());entry.phases.clear();if(cache.get(geometry)===entry)cache.delete(geometry);throw entry.controller.signal.reason;}},[entry.controller.signal],'mesh');
 work.check();if(!small&&!entry.phases.has(phase))await work.pause({phase:'build',stage:'collect',processed:0,total:Math.floor(count/3)});
 if(small){for(let ordinal=start;ordinal<end&&ordinal+2<count;ordinal+=3){work.check();if(visit(ordinal)===true){work.check();return true;}}work.check();return false;}
 const tree=entry.phases.get(phase)??await treeFor(entry,phase,work),padded=new THREE.Box3(),stack:Node[]=[tree.root];let processed=0;
 const overlaps=(bounds:THREE.Box3)=>{const scale=Math.max(1,Math.abs(bounds.min.x),Math.abs(bounds.min.y),Math.abs(bounds.min.z),Math.abs(bounds.max.x),Math.abs(bounds.max.y),Math.abs(bounds.max.z),Math.abs(ray.origin.x),Math.abs(ray.origin.y),Math.abs(ray.origin.z));padded.copy(bounds).expandByScalar(64*Number.EPSILON*scale);if(![padded.min.x,padded.min.y,padded.min.z,padded.max.x,padded.max.y,padded.max.z].every(Number.isFinite))return true;return ray.intersectsBox(padded);};
 while(stack.length){const node=stack.pop()!;processed++;if(work.due())await work.pause({phase:'query',stage:'traverse',processed,total:0});if(node.first===node.last||node.maximum<start||node.minimum>=end||!overlaps(node.bounds))continue;if(node.left&&node.right){stack.push(node.right,node.left);continue;}
  for(let j=node.first;j<node.last;j++){const ordinal=tree.ordinals[j];if(ordinal>=start&&ordinal<end){work.check();if(visit(ordinal)===true){work.check();return true;}}processed++;if(work.due())await work.pause({phase:'query',stage:'traverse',processed,total:0});}
 }
 work.check();return false;
}
