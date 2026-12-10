import * as THREE from 'three';
/** Collect before detach/dispose callbacks can mutate children; finish every resource. */
export function cadRetireViewportConstructionGroups(groups:readonly THREE.Group[],extra:readonly THREE.BufferGeometry[]=[]):unknown[]{
 const geometries=new Set(extra),materials=new Set<THREE.Material>(),errors:unknown[]=[];
 for(const group of groups)group.traverse(object=>{if(object instanceof THREE.Mesh||object instanceof THREE.LineSegments||object instanceof THREE.Points){geometries.add(object.geometry);for(const material of Array.isArray(object.material)?object.material:[object.material])materials.add(material);}});
 for(const group of groups)try{group.clear();}catch(cause){errors.push(cause);}
 for(const geometry of geometries)try{geometry.dispose();}catch(cause){errors.push(cause);}
 for(const material of materials)try{material.dispose();}catch(cause){errors.push(cause);}
 return errors;
}
