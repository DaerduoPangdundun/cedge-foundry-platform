import * as THREE from 'three';
type OwnedArray=Float32Array|Uint16Array|Uint32Array;
interface AttributePin {attribute:THREE.BufferAttribute;array:OwnedArray;buffer:ArrayBuffer;bytes:number;offset:number;length:number;count:number;itemSize:number;normalized:boolean;version:number;constructor:unknown;getX:unknown;getY:unknown;getZ:unknown;getComponent:unknown}
interface Certificate {box:THREE.Box3;attributes:THREE.BufferGeometry['attributes'];position:AttributePin;index:AttributePin|null;getAttribute:unknown;getIndex:unknown;remove:()=>void}
const certificates=new WeakMap<THREE.BufferGeometry,Certificate>();
const finiteBox=(box:THREE.Box3)=>[box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].every(Number.isFinite)&&box.min.x<=box.max.x&&box.min.y<=box.max.y&&box.min.z<=box.max.z;
function pin(attribute:THREE.BufferAttribute|THREE.InterleavedBufferAttribute|undefined,isPosition:boolean):AttributePin|undefined{
 if(!attribute||!('isBufferAttribute' in attribute)||attribute.isBufferAttribute!==true||'isInterleavedBufferAttribute' in attribute)return;
 const a=attribute as THREE.BufferAttribute,array=a.array;
 if(!(array instanceof Float32Array||array instanceof Uint16Array||array instanceof Uint32Array))return;
 if(isPosition?!(array instanceof Float32Array):!(array instanceof Uint16Array||array instanceof Uint32Array))return;
 const buffer=array.buffer;if(!(buffer instanceof ArrayBuffer)||(buffer as ArrayBuffer&{resizable?:boolean}).resizable===true||array.byteOffset!==0||array.byteLength!==buffer.byteLength)return;
 try{new Uint8Array(buffer);}catch{return;}
 if(!Number.isSafeInteger(a.count)||a.count<0||a.itemSize!==(isPosition?3:1)||a.count*a.itemSize!==array.length||!Number.isSafeInteger(a.version)||a.version<0)return;
 return {attribute:a,array,buffer,bytes:array.byteLength,offset:array.byteOffset,length:array.length,count:a.count,itemSize:a.itemSize,normalized:a.normalized,version:a.version,constructor:a.constructor,getX:a.getX,getY:a.getY,getZ:a.getZ,getComponent:a.getComponent};
}
function unchanged(current:THREE.BufferAttribute|THREE.InterleavedBufferAttribute|undefined,entry:AttributePin):boolean{
 if(current!==entry.attribute||current.isBufferAttribute!==true||'isInterleavedBufferAttribute' in current)return false;const a=entry.attribute,array=a.array;
 if(a.constructor!==entry.constructor||a.getX!==entry.getX||a.getY!==entry.getY||a.getZ!==entry.getZ||a.getComponent!==entry.getComponent||array!==entry.array||array.buffer!==entry.buffer||array.byteLength!==entry.bytes||array.byteOffset!==entry.offset||array.length!==entry.length||entry.buffer.byteLength!==entry.bytes||(entry.buffer as ArrayBuffer&{resizable?:boolean}).resizable===true||a.count!==entry.count||a.itemSize!==entry.itemSize||a.normalized!==entry.normalized||a.version!==entry.version)return false;
 try{new Uint8Array(entry.buffer);}catch{return false;}return true;
}
/** Only completed owned admission scans may issue this performance certificate. No coordinate/index scan occurs here. */
export function cadRecordViewportGeometryBounds(geometry:THREE.BufferGeometry,box:THREE.Box3):void{
 certificates.get(geometry)?.remove();certificates.delete(geometry);
 if(!finiteBox(box))return;const position=pin(geometry.getAttribute('position'),true),indexAttribute=geometry.getIndex(),index=indexAttribute?pin(indexAttribute,false):null;if(!position||position.count===0||indexAttribute&&!index)return;
 const remove=()=>{geometry.removeEventListener('dispose',remove);certificates.delete(geometry);};
 certificates.set(geometry,{box:new THREE.Box3(new THREE.Vector3(box.min.x,box.min.y,box.min.z),new THREE.Vector3(box.max.x,box.max.y,box.max.z)),attributes:geometry.attributes,position,index:index??null,getAttribute:geometry.getAttribute,getIndex:geometry.getIndex,remove});geometry.addEventListener('dispose',remove);
}
const linearNorm=(e:readonly number[])=>Math.max(Math.abs(e[0])+Math.abs(e[4])+Math.abs(e[8]),Math.abs(e[1])+Math.abs(e[5])+Math.abs(e[9]),Math.abs(e[2])+Math.abs(e[6])+Math.abs(e[10]));
/** False alone proves miss under the same local-ray broadphase as TriangleIndex. Unknown always falls back. */
export function cadViewportOwnedBoundsMayIntersect(geometry:THREE.BufferGeometry,worldMatrix:THREE.Matrix4,worldRay:THREE.Ray):boolean|undefined{
 const entry=certificates.get(geometry);if(!entry)return;
 try{
  if(geometry.attributes!==entry.attributes||geometry.getAttribute!==entry.getAttribute||geometry.getIndex!==entry.getIndex||!unchanged(geometry.getAttribute('position'),entry.position))return;
  const index=geometry.getIndex();if(entry.index?!unchanged(index??undefined,entry.index):index!==null)return;
  const world=worldMatrix.clone(),e=world.elements;if(!e.every(Number.isFinite)||e[3]!==0||e[7]!==0||e[11]!==0||e[15]!==1)return;
  const determinant=world.determinant();if(!Number.isFinite(determinant)||determinant===0)return;
  if(![worldRay.origin.x,worldRay.origin.y,worldRay.origin.z,worldRay.direction.x,worldRay.direction.y,worldRay.direction.z].every(Number.isFinite)||!Number.isFinite(worldRay.direction.lengthSq())||worldRay.direction.lengthSq()===0)return;
  const inverse=world.clone().invert(),ie=inverse.elements,condition=linearNorm(e)*linearNorm(ie);if(!ie.every(Number.isFinite)||!Number.isFinite(condition)||condition>1e10)return;
  const reconstruction=new THREE.Matrix4().multiplyMatrices(world,inverse).elements;for(let i=0;i<16;i++)if(!Number.isFinite(reconstruction[i])||Math.abs(reconstruction[i]-(i%5===0?1:0))>1e-8)return;
  const ray=new THREE.Ray().copy(worldRay).applyMatrix4(inverse);if(![ray.origin.x,ray.origin.y,ray.origin.z,ray.direction.x,ray.direction.y,ray.direction.z].every(Number.isFinite)||!Number.isFinite(ray.direction.lengthSq())||ray.direction.lengthSq()===0)return;
  const box=entry.box,scale=Math.max(1,Math.abs(box.min.x),Math.abs(box.min.y),Math.abs(box.min.z),Math.abs(box.max.x),Math.abs(box.max.y),Math.abs(box.max.z),Math.abs(ray.origin.x),Math.abs(ray.origin.y),Math.abs(ray.origin.z));
  const padded=box.clone().expandByScalar(64*Number.EPSILON*scale);if(!finiteBox(padded))return;return ray.intersectsBox(padded);
 }catch{return;}
}
