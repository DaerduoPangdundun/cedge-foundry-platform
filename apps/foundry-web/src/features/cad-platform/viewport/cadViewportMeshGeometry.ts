import {cadRecordViewportGeometryBounds} from './cadViewportGeometryBounds';
import {cadPinViewportSurfaceOpacity} from './cadViewportSurfaceOpacity';
import type {CadViewportBufferMesh} from './cadViewportDisplayModel';
import * as THREE from "three";
import type {CadModelMesh} from "../modeling/cadModelingContracts";

import {cadCaptureViewportArrayIdentity,cadCreateViewportConstructionScope,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import type {CadViewportQueryOptions} from './cadViewportQueryWork';

function geometryOptions(mesh:CadModelMesh|CadViewportBufferMesh,options:CadViewportQueryOptions):CadViewportQueryOptions{
 const opacity=cadPinViewportSurfaceOpacity(()=>'positions' in mesh?mesh.surfaceOpacity:undefined);
 const check=cadCaptureViewportArrayIdentity(()=>'positions' in mesh?[mesh.positions,mesh.indices,mesh.normals]:[mesh.vertices,mesh.triangles],true);
 return {...options,assertCurrent:()=>{options.assertCurrent?.();opacity();check();}};
}
/** Three's all-position box-center sphere algorithm, cooperatively scanned.
 * No BVH prewarm. Cache creation avoids first-render / first-fit full vertex scans. */
function* boundsSteps(geometry:THREE.BufferGeometry):Generator<number,void,void>{
 const attribute=geometry.getAttribute('position'),box=new THREE.Box3(),point=new THREE.Vector3();
 for(let i=0;i<attribute.count;i++){box.expandByPoint(point.fromBufferAttribute(attribute,i));if((i+1)%1024===0)yield 1024;}
 const sphere=new THREE.Sphere();box.getCenter(sphere.center);let maxRadiusSquared=0;
 for(let i=0;i<attribute.count;i++){point.fromBufferAttribute(attribute,i);maxRadiusSquared=Math.max(maxRadiusSquared,sphere.center.distanceToSquared(point));if((i+1)%1024===0)yield 1024;}
 sphere.radius=Math.sqrt(maxRadiusSquared);if(!Number.isFinite(sphere.radius))throw Error('Invalid CAD display mesh bounding sphere.');geometry.boundingBox=box;geometry.boundingSphere=sphere;cadRecordViewportGeometryBounds(geometry,box);
}
/** Same packing and normal algorithm for synchronous compatibility and staged admission.
 * Typed-array allocation and Three.computeVertexNormals remain indivisible CPU work. */
function* meshSteps(mesh:CadModelMesh,cacheBounds=false):Generator<number,THREE.BufferGeometry,void>{
 const scope=cadCreateViewportConstructionScope();let chunk=0;
 try{
  const positions=new Float32Array(mesh.vertices.length*3);
  for(let i=0;i<mesh.vertices.length;i++){positions.set(mesh.vertices[i],i*3);if(++chunk%1024===0)yield 1024;}
  let needsUint32=false;
  for(const face of mesh.triangles){if(face.some(index=>index>=65535)){needsUint32=true;break;}if(++chunk%1024===0)yield 1024;}
  const indices=needsUint32?new Uint32Array(mesh.triangles.length*3):new Uint16Array(mesh.triangles.length*3);
  for(let i=0;i<mesh.triangles.length;i++){indices.set(mesh.triangles[i],i*3);if(++chunk%1024===0)yield 1024;}
  const geometry=scope.geometry(new THREE.BufferGeometry());geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setIndex(new THREE.BufferAttribute(indices,1));
  yield 2048;geometry.computeVertexNormals();yield 2048;
  if(cacheBounds){yield* boundsSteps(geometry);yield 2048;}scope.commit();return geometry;
 }finally{scope.dispose();}
}
function* bufferSteps(mesh:CadViewportBufferMesh,cacheBounds=false):Generator<number,THREE.BufferGeometry,void>{
 const scope=cadCreateViewportConstructionScope();
 try{
  const geometry=scope.geometry(new THREE.BufferGeometry());geometry.setAttribute('position',new THREE.BufferAttribute(mesh.positions,3));geometry.setIndex(new THREE.BufferAttribute(mesh.indices,1));
  if(mesh.normals)geometry.setAttribute('normal',new THREE.BufferAttribute(mesh.normals,3));else{yield 2048;geometry.computeVertexNormals();yield 2048;}
  if(cacheBounds){yield* boundsSteps(geometry);yield 2048;}scope.commit();return geometry;
 }finally{scope.dispose();}
}
export function cadMeshGeometry(mesh:CadModelMesh):THREE.BufferGeometry{return cadRunViewportConstruction(meshSteps(mesh));}
export function cadMeshGeometryAsync(mesh:CadModelMesh,options:CadViewportQueryOptions={}):Promise<THREE.BufferGeometry>{return cadRunViewportConstructionAsync(meshSteps(mesh,true),geometryOptions(mesh,options));}
/** Reuse accepted owned typed arrays; no tuple packing or position/index copy. */
export function cadBufferMeshGeometry(mesh:CadViewportBufferMesh):THREE.BufferGeometry{return cadRunViewportConstruction(bufferSteps(mesh));}
export function cadBufferMeshGeometryAsync(mesh:CadViewportBufferMesh,options:CadViewportQueryOptions={}):Promise<THREE.BufferGeometry>{return cadRunViewportConstructionAsync(bufferSteps(mesh,true),geometryOptions(mesh,options));}
/** Worker outlines share the exact accepted surface attribute, never duplicate edge XYZ. */
export function cadBufferMeshEdges(surface:THREE.BufferGeometry,edgeIndices:Uint16Array|Uint32Array):THREE.BufferGeometry{
 const scope=cadCreateViewportConstructionScope();try{const geometry=scope.geometry(new THREE.BufferGeometry());geometry.setAttribute('position',surface.getAttribute('position'));geometry.setIndex(new THREE.BufferAttribute(edgeIndices,1));if(surface.boundingBox)geometry.boundingBox=surface.boundingBox.clone();if(surface.boundingSphere)geometry.boundingSphere=surface.boundingSphere.clone();scope.commit();return geometry;}finally{scope.dispose();}
}
