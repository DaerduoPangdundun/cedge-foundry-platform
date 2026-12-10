import {cadNormalizeViewportBoxRect,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import * as THREE from 'three';
import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';

interface Node {minX:number;minY:number;minZ:number;maxX:number;maxY:number;maxZ:number;uncullable:boolean;start:number;end:number;left?:Node;right?:Node}
type Position=THREE.BufferAttribute|THREE.InterleavedBufferAttribute;
interface PointIndex {attribute:Position;version:number;count:number;indices:Uint32Array;root:Node}
interface Entry {attribute:Position;array:ArrayLike<number>;version:number;count:number;length:number;itemSize:number;normalized:boolean;stride:number;offset:number;controller:AbortController;completed?:PointIndex}
const cache=new WeakMap<THREE.BufferGeometry,Entry>(),listeners=new WeakSet<THREE.BufferGeometry>();
export type CadViewportPointIndexOptions=CadViewportQueryOptions;
export class CadViewportPointIndexInvalidatedError extends Error {constructor(){super('CAD point selection geometry changed during its query.');this.name='CadViewportPointIndexInvalidatedError';}}
type Work=ReturnType<typeof cadCreateViewportQueryWork>;
const versionOf=(attribute:Position)=>'isInterleavedBufferAttribute' in attribute?attribute.data.version:attribute.version;
const arrayOf=(a:Position)=>'isInterleavedBufferAttribute' in a?a.data.array:a.array;
const strideOf=(a:Position)=>'isInterleavedBufferAttribute' in a?a.data.stride:a.itemSize;
const offsetOf=(a:Position)=>'isInterleavedBufferAttribute' in a?a.offset:0;
const matches=(geometry:THREE.BufferGeometry,e:Entry)=>{const a=geometry.getAttribute('position');return !e.controller.signal.aborted&&a===e.attribute&&arrayOf(a)===e.array&&arrayOf(a).length===e.length&&versionOf(a)===e.version&&a.count===e.count&&a.itemSize===e.itemSize&&a.normalized===e.normalized&&strideOf(a)===e.stride&&offsetOf(a)===e.offset;};
function entryFor(geometry:THREE.BufferGeometry,attribute:Position):Entry{
 const previous=cache.get(geometry);if(previous&&matches(geometry,previous))return previous;
 if(previous){previous.controller.abort(new CadViewportPointIndexInvalidatedError());previous.completed=undefined;}
 const entry:Entry={attribute,array:arrayOf(attribute),version:versionOf(attribute),count:attribute.count,length:arrayOf(attribute).length,itemSize:attribute.itemSize,normalized:attribute.normalized,stride:strideOf(attribute),offset:offsetOf(attribute),controller:new AbortController()};cache.set(geometry,entry);
 // Registered before any async allocation/wait, including an unfinished cold build.
 if(!listeners.has(geometry)){const dispose=()=>{const current=cache.get(geometry);current?.controller.abort(new CadViewportPointIndexInvalidatedError());if(current)current.completed=undefined;cache.delete(geometry);listeners.delete(geometry);geometry.removeEventListener('dispose',dispose);};geometry.addEventListener('dispose',dispose);listeners.add(geometry);}return entry;
}
function assertEntry(geometry:THREE.BufferGeometry,entry:Entry):void{if(!matches(geometry,entry)){entry.controller.abort(new CadViewportPointIndexInvalidatedError());entry.completed=undefined;if(cache.get(geometry)===entry)cache.delete(geometry);throw entry.controller.signal.reason;}}


/** Lazy immutable-position BVH. Cold construction is synchronous O(n log n) and uses
 * an additional Uint32 index plus tree objects, outside the display-position budget.
 * All-coincident queries still visit O(n) points; this is not a total heap bound.
 */
function indexFor(geometry:THREE.BufferGeometry,attribute:Position):PointIndex{
 const entry=entryFor(geometry,attribute),version=entry.version;
 if(entry.completed)return entry.completed;
 const indices=new Uint32Array(attribute.count);for(let i=0;i<indices.length;i++)indices[i]=i;
 const build=(start:number,end:number):Node=>{
  const node:Node={minX:Infinity,minY:Infinity,minZ:Infinity,maxX:-Infinity,maxY:-Infinity,maxZ:-Infinity,uncullable:false,start,end};
  for(let j=start;j<end;j++){
   const i=indices[j],x=attribute.getX(i),y=attribute.getY(i),z=attribute.getZ(i);
   if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z)){node.uncullable=true;continue;}
   node.minX=Math.min(node.minX,x);node.maxX=Math.max(node.maxX,x);node.minY=Math.min(node.minY,y);node.maxY=Math.max(node.maxY,y);node.minZ=Math.min(node.minZ,z);node.maxZ=Math.max(node.maxZ,z);
  }
  if(end-start<=32)return node;
  const sx=node.maxX-node.minX,sy=node.maxY-node.minY,sz=node.maxZ-node.minZ,axis=sx>=sy&&sx>=sz?0:sy>=sz?1:2;
  const min=axis===0?node.minX:axis===1?node.minY:node.minZ,max=axis===0?node.maxX:axis===1?node.maxY:node.maxZ,split=min/2+max/2;
  let low=start,high=end-1;
  while(low<=high){if(attribute.getComponent(indices[low],axis)<split)low++;else{const value=indices[low];indices[low]=indices[high];indices[high--]=value;}}
  // A midpoint fallback bounds depth even for coincident or very skewed positions.
  const mid=low-start<(end-start)/8||end-low<(end-start)/8?start+Math.floor((end-start)/2):low;
  node.left=build(start,mid);node.right=build(mid,end);return node;
 };
 const index={attribute,version,count:attribute.count,indices,root:build(0,attribute.count)};
 assertEntry(geometry,entry);entry.completed=index;return index;
}


function createIntersects(world:THREE.Matrix4,projection:THREE.Matrix4,region:CadViewportBoxRect,radius:number){
 const matrix=new THREE.Matrix4().multiplyMatrices(projection,world),corner=new THREE.Vector4();
 return (node:Node)=>{
  if(node.uncullable)return true;let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let i=0;i<8;i++){
   corner.set(i&1?node.maxX:node.minX,i&2?node.maxY:node.minY,i&4?node.maxZ:node.minZ,1).applyMatrix4(matrix);
   if(!Number.isFinite(corner.x)||!Number.isFinite(corner.y)||!Number.isFinite(corner.z)||!Number.isFinite(corner.w)||corner.w<=0)return true;
   const x=(corner.x/corner.w+1)*region.width/2,y=(1-corner.y/corner.w)*region.height/2;if(!Number.isFinite(x)||!Number.isFinite(y))return true;
   minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  const padding=radius+32*Number.EPSILON*Math.max(1,Math.abs(minX),Math.abs(maxX),Math.abs(minY),Math.abs(maxY),region.width,region.height);
  return region.right>=minX-padding&&region.left<=maxX+padding&&region.bottom>=minY-padding&&region.top<=maxY+padding;
 };
}

/** Rectangle and pointer queries share this cached source-ordinal domain.
 * Render index buffers are not interpreted. Cross-eye/nonfinite projections
 * conservatively descend; exact clipped sprite testing is caller-owned. */
function visitRegion(points:THREE.Points,projection:THREE.Matrix4,rect:CadViewportBoxRect,radius:number,visit:(index:number)=>void):void{
 const region=cadNormalizeViewportBoxRect(rect);if(!region||!Number.isFinite(radius)||radius<0)return;
 const attribute=points.geometry.getAttribute('position');if(!attribute||attribute.itemSize<3)return;
 const first=Math.max(0,Math.min(attribute.count,Math.ceil(points.geometry.drawRange.start))),last=Math.max(first,Math.min(attribute.count,Math.ceil(points.geometry.drawRange.start+points.geometry.drawRange.count)));if(!(first<last))return;
 if(last-first<=64){for(let i=first;i<last;i++)visit(i);return;}
 const index=indexFor(points.geometry,attribute),intersects=createIntersects(points.matrixWorld,projection,region,radius);
 const walk=(node:Node)=>{if(node.start===node.end||!intersects(node))return;if(node.left&&node.right){walk(node.left);walk(node.right);return;}for(let j=node.start;j<node.end;j++){const i=index.indices[j];if(i>=first&&i<last)visit(i);}};walk(index.root);
}
export function cadVisitViewportPointBoxCandidates(points:THREE.Points,projection:THREE.Matrix4,rect:CadViewportBoxRect,radius:number,visit:(index:number)=>void):void{visitRegion(points,projection,rect,radius,visit);}
export function cadVisitViewportPointCandidates(points:THREE.Points,projection:THREE.Matrix4,pointer:{x:number;y:number;width:number;height:number},radius:number,visit:(index:number)=>void):void{
 if(!Number.isFinite(radius)||radius<0)return;visitRegion(points,projection,{left:pointer.x-radius,top:pointer.y-radius,right:pointer.x+radius,bottom:pointer.y+radius,width:pointer.width,height:pointer.height},0,visit);
}

async function indexForAsync(geometry:THREE.BufferGeometry,entry:Entry,work:Work):Promise<PointIndex>{
 if(entry.completed)return entry.completed;
 const attribute=entry.attribute,version=entry.version,indices=new Uint32Array(attribute.count);let processed=0;
 for(let i=0;i<indices.length;i++){indices[i]=i;if(work.due())await work.pause({phase:'build',stage:'init',processed:i+1,total:indices.length});}
 const build=async(start:number,end:number):Promise<Node>=>{
  const node:Node={minX:Infinity,minY:Infinity,minZ:Infinity,maxX:-Infinity,maxY:-Infinity,maxZ:-Infinity,uncullable:false,start,end};
  for(let j=start;j<end;j++){
   const i=indices[j],x=attribute.getX(i),y=attribute.getY(i),z=attribute.getZ(i);
   if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))node.uncullable=true;
   else{node.minX=Math.min(node.minX,x);node.maxX=Math.max(node.maxX,x);node.minY=Math.min(node.minY,y);node.maxY=Math.max(node.maxY,y);node.minZ=Math.min(node.minZ,z);node.maxZ=Math.max(node.maxZ,z);}
   processed++;if(work.due())await work.pause({phase:'build',stage:'bounds',processed,total:0});
  }
  if(end-start<=32)return node;
  const sx=node.maxX-node.minX,sy=node.maxY-node.minY,sz=node.maxZ-node.minZ,axis=sx>=sy&&sx>=sz?0:sy>=sz?1:2,min=axis===0?node.minX:axis===1?node.minY:node.minZ,max=axis===0?node.maxX:axis===1?node.maxY:node.maxZ,split=min/2+max/2;
  let low=start,high=end-1;while(low<=high){if(attribute.getComponent(indices[low],axis)<split)low++;else{const value=indices[low];indices[low]=indices[high];indices[high--]=value;}processed++;if(work.due())await work.pause({phase:'build',stage:'partition',processed,total:0});}
  const mid=low-start<(end-start)/8||end-low<(end-start)/8?start+Math.floor((end-start)/2):low;
  node.left=await build(start,mid);node.right=await build(mid,end);return node;
 };
 const root=await build(0,attribute.count);work.check();const index={attribute,version,count:attribute.count,indices,root};if(!entry.completed)entry.completed=index;return entry.completed;
}
/** Cooperative exact-candidate enumeration over original point ordinals. Render
 * index streams never participate. The owner snapshots matrices/membership. */
export async function cadVisitViewportPointBoxCandidatesAsync(points:THREE.Points,projection:THREE.Matrix4,rect:CadViewportBoxRect,radius:number,visit:(index:number)=>boolean|void,options:CadViewportPointIndexOptions={}):Promise<boolean>{
 if(options.signal?.aborted)throw options.signal.reason;
 const region=cadNormalizeViewportBoxRect(rect),geometry=points.geometry,attribute=geometry.getAttribute('position');if(!region||!Number.isFinite(radius)||radius<0||!attribute||attribute.itemSize<3)return false;
 const rawStart=geometry.drawRange.start,rawCount=geometry.drawRange.count,first=Math.max(0,Math.min(attribute.count,Math.ceil(rawStart))),last=Math.max(first,Math.min(attribute.count,Math.ceil(rawStart+rawCount)));if(!(first<last))return false;
 const entry=entryFor(geometry,attribute),intersects=createIntersects(points.matrixWorld,projection,region,radius),small=last-first<=64;
 const work=cadCreateViewportQueryWork(options,()=>{if(points.geometry!==geometry||!Object.is(geometry.drawRange.start,rawStart)||!Object.is(geometry.drawRange.count,rawCount))throw new CadViewportPointIndexInvalidatedError();assertEntry(geometry,entry);},[entry.controller.signal],'point');
 work.check();if(!small&&!entry.completed)await work.pause({phase:'build',stage:'init',processed:0,total:attribute.count});
 if(small){for(let i=first;i<last;i++){work.check();if(visit(i)===true){work.check();return true;}}work.check();return false;}
 const index=entry.completed??await indexForAsync(geometry,entry,work),stack:Node[]=[index.root];let processed=0;
 while(stack.length){const node=stack.pop()!;processed++;if(work.due())await work.pause({phase:'query',stage:'traverse',processed,total:0});if(node.start===node.end||!intersects(node))continue;
  if(node.left&&node.right){stack.push(node.right,node.left);continue;}
  for(let j=node.start;j<node.end;j++){const i=index.indices[j];if(i>=first&&i<last){work.check();if(visit(i)===true){work.check();return true;}}processed++;if(work.due())await work.pause({phase:'query',stage:'traverse',processed,total:0});}
 }
 work.check();return false;
}
