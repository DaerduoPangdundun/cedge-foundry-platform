import * as THREE from 'three';

/** A render owner may also hold detached logical groups sharing its material/buffers. */
export function cadDisposeGroups(...groups:readonly THREE.Group[]){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
 for(const group of groups)group.traverse(object=>{
  if(object instanceof THREE.Mesh||object instanceof THREE.LineSegments||object instanceof THREE.Points){
   geometries.add(object.geometry);
   for(const material of Array.isArray(object.material)?object.material:[object.material])materials.add(material);
  }
 });
 for(const geometry of geometries)geometry.dispose();
 for(const material of materials)material.dispose();
 for(const group of groups)group.clear();
}
export function cadDisposeGroup(group:THREE.Group){cadDisposeGroups(group);}
