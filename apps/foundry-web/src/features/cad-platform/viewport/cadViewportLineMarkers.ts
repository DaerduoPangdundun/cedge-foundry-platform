import * as THREE from 'three';

export const CAD_VIEWPORT_LINE_MARKER_BLOCK_ENDPOINTS=256;
const CHUNK_ENDPOINTS=65_536;
type Position=THREE.BufferAttribute|THREE.InterleavedBufferAttribute;
export interface CadViewportLineMarkerBatch {readonly position:Position}
export interface CadViewportLineMarkerSource {
 readonly id:string;readonly batch:CadViewportLineMarkerBatch;readonly start:number;readonly count:number;
 readonly bounds:THREE.Box3;readonly blocks:readonly THREE.Box3[];
}
interface Span {source:CadViewportLineMarkerSource;from:number;count:number}
interface Fragment {batch:CadViewportLineMarkerBatch;spans:Span[];count:number;bounds:THREE.Box3}
interface Plan {normal:Fragment[];preview:Fragment|null}
interface Slot {geometry:THREE.BufferGeometry;index:THREE.BufferAttribute;capacity:number;encoded?:Fragment}
type Filter=ReadonlySet<string>|null;
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((id,index)=>id===b[index]);

/** Collection-owned marker wrappers share accepted position attributes. Every
 * wrapper/index/material (including inactive growth slots) retires with the base
 * collection, never on deselection. Selection stages; present flushes once. */
export function cadCreateViewportLineMarkers(parent:THREE.Group,sources:readonly CadViewportLineMarkerSource[]){
 const root=new THREE.Group(),geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();root.visible=false;
 const normalSlots=new Map<CadViewportLineMarkerBatch,Slot[]>(),previewSlots=new Map<CadViewportLineMarkerBatch,Slot>();
 let palette:THREE.LineBasicMaterial[]|null=null,request={ids:[] as string[],active:'',enabled:false,refresh:false};
 let lastIds:string[]=[],lastPreview='',lastActive='',plan:Plan|null=null,shown=false,disposed=false;
 let previewObject:THREE.LineSegments|null=null,indexBytes=0;
 const scratch=new THREE.Vector3();
 const rangeBounds=(source:CadViewportLineMarkerSource,from:number,count:number,out:THREE.Box3)=>{
  if(from===0&&count===source.count){out.union(source.bounds);return;}
  const end=from+count,block=CAD_VIEWPORT_LINE_MARKER_BLOCK_ENDPOINTS;
  let cursor=from;
  while(cursor<end&&cursor%block){out.expandByPoint(scratch.fromBufferAttribute(source.batch.position,source.start+cursor));cursor++;}
  while(cursor+block<=end){out.union(source.blocks[cursor/block]);cursor+=block;}
  while(cursor<end){out.expandByPoint(scratch.fromBufferAttribute(source.batch.position,source.start+cursor));cursor++;}
 };
 const makePlan=(selected:readonly CadViewportLineMarkerSource[],preview:string):Plan=>{
  const normal:Fragment[]=[],result:Plan={normal,preview:null};let chunkCount=0,chunkBounds=new THREE.Box3(),last:Fragment|undefined;
  for(const source of selected){
   if(source.id===preview){result.preview={batch:source.batch,spans:[{source,from:0,count:source.count}],count:source.count,bounds:source.bounds.clone()};continue;}
   for(let from=0;from<source.count;){
    const count=Math.min(source.count-from,CHUNK_ENDPOINTS-chunkCount);
    if(!last||last.batch!==source.batch||last.bounds!==chunkBounds){last={batch:source.batch,spans:[],count:0,bounds:chunkBounds};normal.push(last);}
    last.spans.push({source,from,count});last.count+=count;rangeBounds(source,from,count,chunkBounds);from+=count;chunkCount+=count;
    if(chunkCount===CHUNK_ENDPOINTS){chunkCount=0;chunkBounds=new THREE.Box3();last=undefined;}
   }
  }
  return result;
 };
 const ensurePalette=()=>{
  if(palette)return palette;
  const next:THREE.LineBasicMaterial[]=[];
  try{
   for(const hex of [0xd9ae62,0xe89736]){
    const color=new THREE.Color(hex);color.setRGB(Math.fround(color.r),Math.fround(color.g),Math.fround(color.b));
    const material=new THREE.LineBasicMaterial({color,depthTest:true,depthWrite:false,transparent:true,opacity:.95,toneMapped:false});materials.add(material);next.push(material);
   }
  }catch(cause){for(const material of next){try{material.dispose();}catch{}materials.delete(material);}throw cause;}
  palette=next;
  return palette;
 };
 const allocate=(fragment:Fragment,old:Slot|undefined):Slot=>{
  if(old&&old.capacity>=fragment.count)return old;
  const maximum=fragment.batch.position.count;let capacity=2;while(capacity<fragment.count&&capacity<maximum)capacity=Math.min(maximum,capacity*2);
  const geometry=new THREE.BufferGeometry();geometries.add(geometry);geometry.setAttribute('position',fragment.batch.position);
  const array=maximum>=65_536?new Uint32Array(capacity):new Uint16Array(capacity),index=new THREE.BufferAttribute(array,1);geometry.setIndex(index);indexBytes+=array.byteLength;
  return {geometry,index,capacity};
 };
 const groupsFor=(fragment:Fragment,active:string)=>{
  const groups:Array<{start:number;count:number;materialIndex:number}>=[];let start=0;
  for(const span of fragment.spans){const materialIndex=span.source.id===active?1:0,last=groups.at(-1);if(last?.materialIndex===materialIndex)last.count+=span.count;else groups.push({start,count:span.count,materialIndex});start+=span.count;}
  return groups;
 };
 const fill=(fragment:Fragment,slot:Slot)=>{let cursor=0;for(const span of fragment.spans)for(let index=0;index<span.count;index++)slot.index.setX(cursor++,span.source.start+span.from+index);slot.index.needsUpdate=true;};
 const detach=()=>{for(const child of root.children)child.parent=null;root.children=[];previewObject=null;root.visible=false;shown=false;};
 return {
  setSelection(ids:readonly string[],active:string,enabled:boolean,refreshObjects=false){if(disposed)return;request={ids:[...ids],active,enabled,refresh:request.refresh||refreshObjects};},
  present(filter:Filter,previewId:string,matrix:THREE.Matrix4|null){
   if(disposed)return;
   if(!request.enabled){if(shown)detach();request.refresh=false;return;}
   const wanted=new Set(request.ids),selected=sources.filter(source=>wanted.has(source.id)&&(filter===null||filter.has(source.id))),ids=selected.map(source=>source.id);
   const preview=matrix&&wanted.has(previewId)&&ids.includes(previewId)?previewId:'',changed=!plan||!same(lastIds,ids)||lastPreview!==preview;
   if(!ids.length){if(shown)detach();lastIds=[];lastPreview='';plan=null;request.refresh=false;return;}
   if(!changed&&lastActive===request.active&&!request.refresh&&shown){if(previewObject&&matrix){previewObject.matrix.copy(matrix);previewObject.matrixWorldNeedsUpdate=true;}return;}
   const next=changed?makePlan(selected,preview):plan!,palette=ensurePalette(),cursors=new Map<CadViewportLineMarkerBatch,number>();
   const bindings:Array<{fragment:Fragment;slot:Slot;fresh:boolean;preview:boolean;object:THREE.LineSegments;groups:ReturnType<typeof groupsFor>;box:THREE.Box3;sphere:THREE.Sphere}>=[];
   const bind=(fragment:Fragment,isPreview:boolean)=>{
    let old:Slot|undefined,slot:Slot;
    if(isPreview){old=previewSlots.get(fragment.batch);slot=allocate(fragment,old);previewSlots.set(fragment.batch,slot);}
    else{const index=cursors.get(fragment.batch)??0;cursors.set(fragment.batch,index+1);let slots=normalSlots.get(fragment.batch);if(!slots){slots=[];normalSlots.set(fragment.batch,slots);}old=slots[index];slot=allocate(fragment,old);slots[index]=slot;}
    const object=new THREE.LineSegments(slot.geometry,palette);object.renderOrder=12;
    if(isPreview){object.userData.componentId=preview;object.matrixAutoUpdate=false;object.matrix.copy(matrix!);}
    const box=fragment.bounds.clone(),sphere=new THREE.Sphere(box.getCenter(new THREE.Vector3()),box.getSize(new THREE.Vector3()).length()/2);
    bindings.push({fragment,slot,fresh:old!==slot,preview:isPreview,object,groups:groupsFor(fragment,request.active),box,sphere});
   };
   // Allocate every fallible wrapper/object before changing a reused draw buffer.
   for(const fragment of next.normal)bind(fragment,false);if(next.preview)bind(next.preview,true);
   for(const binding of bindings){const {slot,fragment}=binding;if(slot.encoded!==fragment){fill(fragment,slot);slot.encoded=fragment;}slot.geometry.groups=binding.groups;slot.geometry.setDrawRange(0,fragment.count);slot.geometry.boundingBox=binding.box;slot.geometry.boundingSphere=binding.sphere;}
   detach();if(root.parent!==parent)parent.add(root);root.children=bindings.map(binding=>binding.object);for(const object of root.children)object.parent=root;root.visible=true;shown=true;previewObject=bindings.find(binding=>binding.preview)?.object??null;
   lastIds=ids;lastPreview=preview;lastActive=request.active;plan=next;request.refresh=false;
  },
  indexBytes:()=>indexBytes,
  dispose(){
   if(disposed)return [] as unknown[];disposed=true;detach();const errors:unknown[]=[];try{root.removeFromParent();}catch(cause){errors.push(cause);}
   // Every borrowed position belongs to this same retiring collection. These
   // wrappers cannot be independently disposed while the base is still live.
   for(const geometry of geometries)try{geometry.dispose();}catch(cause){errors.push(cause);}
   for(const material of materials)try{material.dispose();}catch(cause){errors.push(cause);}
   geometries.clear();materials.clear();normalSlots.clear();previewSlots.clear();palette=null;plan=null;lastIds=[];request={ids:[],active:'',enabled:false,refresh:false};indexBytes=0;return errors;
  },
 };
}
