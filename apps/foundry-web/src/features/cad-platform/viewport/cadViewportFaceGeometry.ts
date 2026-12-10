import * as THREE from 'three';
import type {CadFaceLayout} from '#shared/cad-model-preview';

type Span=readonly [firstTriangle:number,endTriangle:number];

export function cadViewportMaterialSpans(layout:CadFaceLayout,assignments:Readonly<Record<number,string>>) {
  const buckets=new Map<string|null,Span[]>();
  let first=0;
  layout.ends.forEach((end,face)=>{
    const id=assignments[face]??null;
    const spans=buckets.get(id)??[];
    const last=spans.at(-1);
    if(last?.[1]===first)spans[spans.length-1]=[last[0],end];
    else spans.push([first,end]);
    if(!buckets.has(id))buckets.set(id,spans);
    first=end;
  });
  return buckets;
}

export function cadViewportSelectedFaceSpans(layout:CadFaceLayout,faces:readonly number[]):readonly Span[] {
  const spans:Span[]=[];
  for(const face of faces)if(Number.isSafeInteger(face)&&face>=0&&face<layout.ends.length)
    spans.push([face?layout.ends[face-1]!:0,layout.ends[face]!]);
  return spans;
}

/** Occurrence-local indices and draw state over the admitted position/normal attributes. */
export function cadViewportFaceSubset(source:THREE.BufferGeometry,spans:readonly Span[]) {
  const indices=source.getIndex()?.array;
  if(!(indices instanceof Uint16Array||indices instanceof Uint32Array))return;
  const length=spans.reduce((total,[first,end])=>total+(end-first)*3,0);
  if(!length)return;
  const selected=indices instanceof Uint32Array?new Uint32Array(length):new Uint16Array(length);
  let offset=0;
  for(const [first,end] of spans){
    const run=indices.subarray(first*3,end*3);
    selected.set(run,offset);
    offset+=run.length;
  }
  const geometry=new THREE.BufferGeometry();
  for(const [name,attribute] of Object.entries(source.attributes))geometry.setAttribute(name,attribute);
  geometry.setIndex(new THREE.BufferAttribute(selected,1));
  if(source.boundingBox)geometry.boundingBox=source.boundingBox.clone();
  if(source.boundingSphere)geometry.boundingSphere=source.boundingSphere.clone();
  return geometry;
}

export function cadDisposeViewportFaceSubset(geometry:THREE.BufferGeometry) {
  // Three releases attributes on disposal. The accepted mesh still owns these attributes.
  for(const name of Object.keys(geometry.attributes))geometry.deleteAttribute(name);
  geometry.dispose();
}
