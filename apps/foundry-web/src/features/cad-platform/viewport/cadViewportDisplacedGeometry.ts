import * as THREE from 'three';
import type {CadDisplacedMesh} from './cadDisplacementMesh';

const displaced = new WeakMap<THREE.Mesh,THREE.BufferGeometry>();

export function cadCreateViewportDisplacedGeometry(mesh:CadDisplacedMesh) {
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(mesh.positions,3));
  geometry.setAttribute('normal',new THREE.BufferAttribute(mesh.normals,3));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices,1));
  const [x0,y0,z0,x1,y1,z1]=mesh.bounds;
  geometry.boundingBox=new THREE.Box3(new THREE.Vector3(x0,y0,z0),new THREE.Vector3(x1,y1,z1));
  geometry.boundingSphere=geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

export function cadSetViewportDisplacedGeometry(target:THREE.Mesh,geometry?:THREE.BufferGeometry) {
  if(geometry)displaced.set(target,geometry);
  else displaced.delete(target);
}

export const cadViewportRenderGeometry=(target:THREE.Mesh)=>displaced.get(target)??target.geometry;
