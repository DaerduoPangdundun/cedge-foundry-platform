import {cadNormalizeViewportBoxRect,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import * as THREE from 'three';
import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';

interface Node {bounds:THREE.Box3;start:number;end:number;left?:Node;right?:Node}
interface Index {attribute:THREE.BufferAttribute|THREE.InterleavedBufferAttribute;version:number;count:number;segments:Uint32Array;root:Node}
interface Entry {attribute:Index['attribute'];array:ArrayLike<number>;version:number;count:number;length:number;itemSize:number;normalized:boolean;stride:number;offset:number;controller:AbortController;completed?:Index}
const cache=new WeakMap<THREE.BufferGeometry,Entry>(),listeners=new WeakSet<THREE.BufferGeometry>();
export type CadViewportLineIndexOptions=CadViewportQueryOptions;
export class CadViewportLineIndexInvalidatedError extends Error {constructor(){super('CAD line selection geometry changed during its query.');this.name='CadViewportLineIndexInvalidatedError';}}
type Work=ReturnType<typeof cadCreateViewportQueryWork>;
const versionOf=(a:Index['attribute'])=>'isInterleavedBufferAttribute' in a?a.data.version:a.version;
const arrayOf=(a:Index['attribute'])=>'isInterleavedBufferAttribute' in a?a.data.array:a.array;
const strideOf=(a:Index['attribute'])=>'isInterleavedBufferAttribute' in a?a.data.stride:a.itemSize;
const offsetOf=(a:Index['attribute'])=>'isInterleavedBufferAttribute' in a?a.offset:0;
const matches=(geometry:THREE.BufferGeometry,e:Entry)=>{const a=geometry.getAttribute('position');return !e.controller.signal.aborted&&a===e.attribute&&arrayOf(a)===e.array&&arrayOf(a).length===e.length&&versionOf(a)===e.version&&a.count===e.count&&a.itemSize===e.itemSize&&a.normalized===e.normalized&&strideOf(a)===e.stride&&offsetOf(a)===e.offset;};
function entryFor(geometry:THREE.BufferGeometry,attribute:Index['attribute']):Entry{
 const previous=cache.get(geometry);if(previous&&matches(geometry,previous))return previous;
 if(previous){previous.controller.abort(new CadViewportLineIndexInvalidatedError());previous.completed=undefined;}
 const entry:Entry={attribute,array:arrayOf(attribute),version:versionOf(attribute),count:attribute.count,length:arrayOf(attribute).length,itemSize:attribute.itemSize,normalized:attribute.normalized,stride:strideOf(attribute),offset:offsetOf(attribute),controller:new AbortController()};cache.set(geometry,entry);
 // Registered before any async allocation/wait, including an unfinished cold build.
 if(!listeners.has(geometry)){const dispose=()=>{const current=cache.get(geometry);current?.controller.abort(new CadViewportLineIndexInvalidatedError());if(current)current.completed=undefined;cache.delete(geometry);listeners.delete(geometry);geometry.removeEventListener('dispose',dispose);};geometry.addEventListener('dispose',dispose);listeners.add(geometry);}return entry;
}
function assertEntry(geometry:THREE.BufferGeometry,entry:Entry):void{if(!matches(geometry,entry)){entry.controller.abort(new CadViewportLineIndexInvalidatedError());entry.completed=undefined;if(cache.get(geometry)===entry)cache.delete(geometry);throw entry.controller.signal.reason;}}


/** Display geometry is immutable between attribute version updates. The cache dies with its geometry. */
function indexFor(geometry:THREE.BufferGeometry):Index{
 const attribute=geometry.getAttribute('position'),entry=entryFor(geometry,attribute),version=entry.version;
 if(entry.completed)return entry.completed;
 const count=Math.floor(attribute.count/2),segments=new Uint32Array(count);
 for(let i=0;i<count;i++)segments[i]=i*2;
 const a=new THREE.Vector3(),b=new THREE.Vector3();
 const center=(i:number,axis:number)=>(attribute.getComponent(i,axis)+attribute.getComponent(i+1,axis))/2;
 const build=(start:number,end:number):Node=>{
  const bounds=new THREE.Box3();
  for(let j=start;j<end;j++){bounds.expandByPoint(a.fromBufferAttribute(attribute,segments[j]));bounds.expandByPoint(b.fromBufferAttribute(attribute,segments[j]+1));}
  const node:Node={bounds,start,end};if(end-start<=32)return node;
  const size=bounds.getSize(a),axis=size.x>=size.y&&size.x>=size.z?0:size.y>=size.z?1:2;
  const split=(bounds.min.getComponent(axis)+bounds.max.getComponent(axis))/2;
  let low=start,high=end-1;
  while(low<=high){if(center(segments[low],axis)<split)low++;else{const value=segments[low];segments[low]=segments[high];segments[high--]=value;}}
  // Avoid a deep tree for coincident centroids or very uneven source distributions.
  const mid=low-start<(end-start)/8||end-low<(end-start)/8?start+Math.floor((end-start)/2):low;
  node.left=build(start,mid);node.right=build(mid,end);return node;
 };
 const index={attribute,version,count:attribute.count,segments,root:build(0,count)};
 assertEntry(geometry,entry);entry.completed=index;return index;
}


function createIntersects(world:THREE.Matrix4,projection:THREE.Matrix4,region:CadViewportBoxRect,radius:number){
 const matrix=new THREE.Matrix4().multiplyMatrices(projection,world),corner=new THREE.Vector4();
 return (bounds:THREE.Box3)=>{
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let i=0;i<8;i++){
   corner.set(i&1?bounds.max.x:bounds.min.x,i&2?bounds.max.y:bounds.min.y,i&4?bounds.max.z:bounds.min.z,1).applyMatrix4(matrix);
   if(!Number.isFinite(corner.x)||!Number.isFinite(corner.y)||!Number.isFinite(corner.z)||!Number.isFinite(corner.w)||corner.w<=0)return true;
   const x=(corner.x/corner.w+1)*region.width/2,y=(1-corner.y/corner.w)*region.height/2;if(!Number.isFinite(x)||!Number.isFinite(y))return true;
   minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
  }
  const padding=radius+32*Number.EPSILON*Math.max(1,Math.abs(minX),Math.abs(maxX),Math.abs(minY),Math.abs(maxY),region.width,region.height);
  return region.right>=minX-padding&&region.left<=maxX+padding&&region.bottom>=minY-padding&&region.top<=maxY+padding;
 };
}

/** Rectangle broadphase shares the original immutable-position BVH and source
 * endpoint ordinals. Cross-eye/nonfinite boxes always descend; exact clipping is caller-owned. */
function visitRegion(line:THREE.LineSegments,projection:THREE.Matrix4,rect:CadViewportBoxRect,radius:number,visit:(endpoint:number)=>void):void{
 const region=cadNormalizeViewportBoxRect(rect);if(!region||!Number.isFinite(radius)||radius<0)return;
 const positions=line.geometry.getAttribute('position');if(!positions||positions.itemSize<3)return;
 if(positions.count<=64){for(let i=0;i+1<positions.count;i+=2)visit(i);return;}
 const index=indexFor(line.geometry),intersects=createIntersects(line.matrixWorld,projection,region,radius);
 const walk=(node:Node)=>{if(node.start===node.end||!intersects(node.bounds))return;if(node.left&&node.right){walk(node.left);walk(node.right);return;}for(let j=node.start;j<node.end;j++)visit(index.segments[j]);};walk(index.root);
}
export function cadVisitViewportLineBoxCandidates(line:THREE.LineSegments,projection:THREE.Matrix4,rect:CadViewportBoxRect,radius:number,visit:(endpoint:number)=>void):void{visitRegion(line,projection,rect,radius,visit);}
/** Existing CSS pointer query is the same rectangle broadphase, with its square
 * radius window; exact circular CSS distance/depth testing remains unchanged. */
export function cadVisitViewportLineCandidates(line:THREE.LineSegments,projection:THREE.Matrix4,pointer:{x:number;y:number;width:number;height:number},radius:number,visit:(endpoint:number)=>void):void{
 if(!Number.isFinite(radius)||radius<0)return;visitRegion(line,projection,{left:pointer.x-radius,top:pointer.y-radius,right:pointer.x+radius,bottom:pointer.y+radius,width:pointer.width,height:pointer.height},0,visit);
}

async function indexForAsync(geometry:THREE.BufferGeometry,entry:Entry,work:Work):Promise<Index>{
 if(entry.completed)return entry.completed;
 const attribute=entry.attribute,version=entry.version,count=Math.floor(attribute.count/2),segments=new Uint32Array(count);let processed=0;
 for(let i=0;i<count;i++){segments[i]=i*2;if(work.due())await work.pause({phase:'build',stage:'init',processed:i+1,total:count});}
 const a=new THREE.Vector3(),b=new THREE.Vector3(),center=(i:number,axis:number)=>(attribute.getComponent(i,axis)+attribute.getComponent(i+1,axis))/2;
 const build=async(start:number,end:number):Promise<Node>=>{
  const bounds=new THREE.Box3();for(let j=start;j<end;j++){bounds.expandByPoint(a.fromBufferAttribute(attribute,segments[j]));bounds.expandByPoint(b.fromBufferAttribute(attribute,segments[j]+1));processed++;if(work.due())await work.pause({phase:'build',stage:'bounds',processed,total:0});}
  const node:Node={bounds,start,end};if(end-start<=32)return node;
  const size=bounds.getSize(a),axis=size.x>=size.y&&size.x>=size.z?0:size.y>=size.z?1:2,split=(bounds.min.getComponent(axis)+bounds.max.getComponent(axis))/2;
  let low=start,high=end-1;while(low<=high){if(center(segments[low],axis)<split)low++;else{const value=segments[low];segments[low]=segments[high];segments[high--]=value;}processed++;if(work.due())await work.pause({phase:'build',stage:'partition',processed,total:0});}
  const mid=low-start<(end-start)/8||end-low<(end-start)/8?start+Math.floor((end-start)/2):low;
  node.left=await build(start,mid);node.right=await build(mid,end);return node;
 };
 const root=await build(0,count);work.check();const index={attribute,version,count:attribute.count,segments,root};
 // A sync reader may have completed this same signature while we yielded.
 // Publish only a complete valid tree; never expose this request's partial root.
 if(!entry.completed)entry.completed=index;return entry.completed;
}
/** Cooperative sister of the synchronous broadphase. Endpoint starts retain their
 * original even ordinals. The caller owns exact testing and world snapshots.
 * Completed cache is shared; cold arrays/tree are private until validated. */
export async function cadVisitViewportLineBoxCandidatesAsync(line:THREE.LineSegments,projection:THREE.Matrix4,rect:CadViewportBoxRect,radius:number,visit:(endpoint:number)=>boolean|void,options:CadViewportLineIndexOptions={}):Promise<boolean>{
 if(options.signal?.aborted)throw options.signal.reason;
 const region=cadNormalizeViewportBoxRect(rect),geometry=line.geometry,attribute=geometry.getAttribute('position');if(!region||!Number.isFinite(radius)||radius<0||!attribute||attribute.itemSize<3)return false;
 const entry=entryFor(geometry,attribute),intersects=createIntersects(line.matrixWorld,projection,region,radius),small=attribute.count<=64;
 const work=cadCreateViewportQueryWork(options,()=>{if(line.geometry!==geometry)throw new CadViewportLineIndexInvalidatedError();assertEntry(geometry,entry);},[entry.controller.signal],'line');
 work.check();if(!small&&!entry.completed)await work.pause({phase:'build',stage:'init',processed:0,total:Math.floor(attribute.count/2)});
 if(small){for(let i=0;i+1<attribute.count;i+=2){work.check();if(visit(i)===true){work.check();return true;}}work.check();return false;}
 const index=entry.completed??await indexForAsync(geometry,entry,work),stack:Node[]=[index.root];let processed=0;
 while(stack.length){const node=stack.pop()!;processed++;if(work.due())await work.pause({phase:'query',stage:'traverse',processed,total:0});if(node.start===node.end||!intersects(node.bounds))continue;
  if(node.left&&node.right){stack.push(node.right,node.left);continue;}
  for(let j=node.start;j<node.end;j++){work.check();if(visit(index.segments[j])===true){work.check();return true;}processed++;if(work.due())await work.pause({phase:'query',stage:'traverse',processed,total:0});}
 }
 work.check();return false;
}
