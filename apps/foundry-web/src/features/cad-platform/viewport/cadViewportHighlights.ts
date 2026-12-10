import * as THREE from 'three';

/** Overlay subtree ownership: materials and generated batch geometry are owned;
 * accepted geometry registered through borrowGeometry remains model-owned.
 * Borrow the exact geometry, not a disposable wrapper sharing its attributes:
 * Three removes shared GPU attributes when a wrapper geometry is disposed. */
export function cadCreateViewportHighlights(group:THREE.Group){
 const borrowed=new Set<THREE.BufferGeometry>();
 return {
  borrowGeometry<T extends THREE.BufferGeometry>(geometry:T):T{borrowed.add(geometry);return geometry;},
  clear(){
   const ownedGeometries=new Set<THREE.BufferGeometry>(),ownedMaterials=new Set<THREE.Material>();
   // Collect before detach/dispose: generated line highlights clear their nested
   // subtree in a material disposal listener and can rebuild their owned chunks.
   group.traverse(object=>{
    if(object instanceof THREE.Mesh||object instanceof THREE.LineSegments||object instanceof THREE.Points){
     if(!borrowed.has(object.geometry))ownedGeometries.add(object.geometry);
     for(const material of Array.isArray(object.material)?object.material:[object.material])ownedMaterials.add(material);
    }
   });
   group.clear();borrowed.clear();
   for(const geometry of ownedGeometries)geometry.dispose();
   for(const material of ownedMaterials)material.dispose();
  },
 };
}
