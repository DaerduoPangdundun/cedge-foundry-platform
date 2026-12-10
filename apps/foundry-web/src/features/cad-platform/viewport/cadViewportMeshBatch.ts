import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {cadEmptyLightMask} from '../lighting/cadLightLinks';

export type CadViewportMeshPart = {mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; edge: THREE.LineSegments};

/** The render-only batches leave logical meshes available for picking and transforms. */
export function cadBatchViewportMeshes(parts: readonly CadViewportMeshPart[], bounds: THREE.Box3) {
  const byTile = new Map<string, CadViewportMeshPart[]>();
  const span = bounds.getSize(new THREE.Vector3()), center = new THREE.Vector3();
  const bands = span.toArray().map(length => length >= span.length() / 5 ? 4 : 1);
  for (const part of parts) {
    const material = part.mesh.material;
    if (material.transparent || material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0) continue;
    if (!part.mesh.geometry.boundingBox) part.mesh.geometry.computeBoundingBox();
    const box = part.mesh.geometry.boundingBox;
    if (!box) continue;
    box.getCenter(center);
    const tile = bands.map((band, axis) => {
      if (band === 1 || span.getComponent(axis) === 0) return 0;
      return THREE.MathUtils.clamp(Math.floor((center.getComponent(axis) - bounds.min.getComponent(axis)) / span.getComponent(axis) * band), 0, band - 1);
    }).join(':');
    const key = `${part.mesh.material.uuid}:${part.mesh.userData.cadShadowBlockerMask ?? cadEmptyLightMask}:${tile}`;
    const members = byTile.get(key);
    if (members) members.push(part);
    else byTile.set(key, [part]);
  }
  return [...byTile.values()].flatMap(members => {
    if (members.length < 2) return [];
    const faces = mergeGeometries(members.map(({mesh}) => mesh.geometry));
    const lines = mergeGeometries(members.map(({edge}) => edge.geometry));
    if (!faces || !lines) {
      faces?.dispose(); lines?.dispose();
      return [];
    }
    const mesh = new THREE.Mesh(faces, members[0].mesh.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.cadShadowBlockerMask = members[0].mesh.userData.cadShadowBlockerMask ?? cadEmptyLightMask;
    const edge = new THREE.LineSegments(lines, members[0].edge.material);
    return [{mesh, edge, members}];
  });
}
