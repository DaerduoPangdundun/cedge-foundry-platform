import * as THREE from 'three';
import {CadPathTraceError, cadPathTraceLimits, type CadPathTraceMesh, type CadPathTraceScene} from '../lighting/cadPathTraceTypes';
import type {CadModelViewportProps} from './cadViewportContracts';
import {cadDefaultSceneSettings, cadLegacySceneLighting, type CadSceneCamera} from './cadViewportSceneSettings';

export function cadCapturePathTraceScene(props: CadModelViewportProps, targets: readonly THREE.Mesh[],
  viewportCamera: CadSceneCamera, origin: THREE.Vector3, aspect: number): CadPathTraceScene | undefined {
  const displacement=props.displacement;
  const source=props.adaptiveDisplacement;
  if(!source&&displacement?.state==='preparing')throw new CadPathTraceError('displacementPreparing');
  if(!source&&displacement?.state==='failed')throw new CadPathTraceError('displacementFailed');
  const visible=source&&new Set(targets.map(target=>target.userData.cadNativeMeshId));
  const jobs=source?.jobs.filter(job=>visible?.has(job.mesh.id))??[];
  const planned=jobs.length?new Set(jobs.map(job=>job.mesh.id)):undefined;
  let remainingFaces:number=cadPathTraceLimits.faces, remainingVertices:number=cadPathTraceLimits.vertices;
  const meshes: CadPathTraceMesh[] = [];
  let vertices = 0, faces = 0;
  for (const target of targets) {
    const geometry = target.geometry;
    const nativeMeshId=target.userData.cadNativeMeshId as string|undefined;
    const queued=nativeMeshId!==undefined&&planned?.has(nativeMeshId);
    const shaped=!queued&&nativeMeshId&&displacement?.state==='ready'?displacement.meshes.get(nativeMeshId):undefined;
    const positionAttribute=geometry.getAttribute('position');
    const positions=shaped?.positions??positionAttribute?.array;
    const vertexCount=shaped?shaped.positions.length/3:positionAttribute?.count??0;
    const normals = shaped?.normals??geometry.getAttribute('normal')?.array;
    const indices = shaped?.indices??geometry.getIndex()?.array;
    const capacity = indices?.length ?? vertexCount;
    const first = shaped?0:geometry.drawRange.start;
    const count = shaped?capacity:Math.min(capacity - first, geometry.drawRange.count);
    if (count <= 0) continue;
    if (!(positions instanceof Float32Array) || (!shaped&&positionAttribute?.itemSize!==3) || positions.length !== 3 * vertexCount
      || (normals && (!(normals instanceof Float32Array) || normals.length !== positions.length))
      || (indices && !(indices instanceof Uint8Array || indices instanceof Uint16Array || indices instanceof Uint32Array))
      || !Number.isInteger(first) || first < 0 || !Number.isInteger(count) || count % 3) throw new CadPathTraceError('scene');
    vertices += vertexCount;
    faces += count / 3;
    if(!queued){remainingFaces-=count/3;remainingVertices-=vertexCount;}
    if (faces > cadPathTraceLimits.faces || vertices > cadPathTraceLimits.vertices) throw new CadPathTraceError('limit');
    target.updateWorldMatrix(true, false);
    const material = Array.isArray(target.material) ? target.material[0] : target.material;
    meshes.push({id: String(target.userData.componentId), nativeMeshId, lightObjectId: target.userData.cadLightObjectId, positions, normals, indices, first, count,
      world: target.matrixWorld.toArray(), normalMatrix: new THREE.Matrix3().getNormalMatrix(target.matrixWorld).toArray(),
      opacity: material?.opacity ?? 1,faceLayout:shaped?.faceLayout??target.userData.cadFaceLayout});
  }
  if (!faces) return;
  const settings = props.sceneSettings ?? cadDefaultSceneSettings;
  return {meshes, vertices, faces, origin: origin.toArray(), viewportCamera, sceneCamera: settings.camera ?? undefined, aspect,
    lighting: settings.lighting ?? cadLegacySceneLighting(settings, 'Point light'), assignments: props.materials,
    faceMaterials:props.faceMaterials, library: props.materialLibrary,
    adaptiveDisplacement:source&&planned?{...source,jobs,budget:{faces:remainingFaces,vertices:remainingVertices}}:undefined};
}
