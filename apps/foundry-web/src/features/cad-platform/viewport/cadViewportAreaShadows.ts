import * as THREE from 'three';
import {cadAreaSampleSide, cadAreaShadowSamples, cadRoundAreaShadowSamples, cadBindAreaShadowMaterial,
  createCadAreaShadowUniforms} from './cadViewportAreaShadowShader';
import {cadViewportRoundArea} from './cadViewportLightingObjects';
import {cadEmptyLightMask,cadLightMasksOverlap,type CadLightMask} from '../lighting/cadLightLinks';

export type CadAreaShadowEmitter = Readonly<{light: THREE.RectAreaLight; index: number; bit: CadLightMask}>;
type Receiver = THREE.MeshStandardMaterial | THREE.ShadowMaterial;

function projection(light: THREE.RectAreaLight, bounds: THREE.Box3, span: number) {
  const pose = light.quaternion.clone().invert();
  const corner = new THREE.Vector3();
  let nearEdge = Infinity, farEdge = -Infinity, ratio = 0;
  const epsilon = Math.max(1e-6, span * .0004);
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        corner.set(x, y, z).sub(light.position).applyQuaternion(pose);
        const depth = -corner.z;
        nearEdge = Math.min(nearEdge, depth);
        farEdge = Math.max(farEdge, depth);
        if (depth > epsilon) ratio = Math.max(ratio, (Math.abs(corner.x) + light.width / 2) / depth,
          (Math.abs(corner.y) + light.height / 2) / depth);
      }
    }
  }
  if (farEdge <= epsilon) return;
  // The translated cameras share one projection. Pack the emitter motion in its plane into two scalars.
  const halfTangent = nearEdge <= epsilon ? 30 : THREE.MathUtils.clamp(ratio * 1.08, .12, 30);
  const near = Math.min(farEdge * .25, nearEdge > epsilon ? nearEdge * .6 : epsilon);
  const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(halfTangent)), 1, near, farEdge + span * .18);
  camera.position.copy(light.position);
  camera.quaternion.copy(light.quaternion);
  camera.updateMatrixWorld(true);
  return camera;
}

/** Area emitters share one depth atlas and retain it across camera navigation. */
export function createCadViewportAreaShadows(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const uniforms = createCadAreaShadowUniforms();
  const depthScene = new THREE.Scene();
  const depthMaterial = new THREE.MeshDepthMaterial({side: THREE.DoubleSide, colorWrite: false});
  const bindings = new Map<Receiver, () => void>();
  let atlas: THREE.WebGLRenderTarget | undefined;
  let previous: readonly CadAreaShadowEmitter[] | undefined;
  let generation = -1, revision = -1, previousFloorMask = cadEmptyLightMask;

  function clear() {
    for (const unbind of bindings.values()) unbind();
    bindings.clear();
    uniforms.cadAreaShadowCount.value = 0;
    uniforms.cadAreaShadowAtlas.value = null;
    atlas?.dispose();
    atlas = undefined;
  }

  function prepareScene() {
    scene.updateMatrixWorld(true);
    const receivers = new Set<Receiver>();
    scene.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
      if (object.receiveShadow && (object.material instanceof THREE.MeshStandardMaterial || object.material instanceof THREE.ShadowMaterial)) {
        receivers.add(object.material);
        if (!bindings.has(object.material)) bindings.set(object.material, cadBindAreaShadowMaterial(object.material, uniforms));
      }
      if (object.castShadow && object.layers.isEnabled(0)) {
        const proxy = new THREE.Mesh(object.geometry, depthMaterial);
        proxy.matrixAutoUpdate = false;
        proxy.matrix.copy(object.matrixWorld);
        proxy.userData.cadShadowBlockerMask = object.userData.cadShadowBlockerMask ?? cadEmptyLightMask;
        depthScene.add(proxy);
      }
    });
    for (const [material, unbind] of bindings) if (!receivers.has(material)) {
      unbind();
      bindings.delete(material);
    }
  }

  function targetFor(width: number, height: number) {
    if (atlas?.width === width && atlas.height === height) return atlas;
    atlas?.dispose();
    const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
    depthTexture.compareFunction = THREE.LessEqualCompare;
    depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
    depthTexture.name = 'CAD area shadow depth';
    atlas = new THREE.WebGLRenderTarget(width, height, {depthTexture, format: THREE.RedFormat,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false});
    uniforms.cadAreaShadowAtlas.value = depthTexture;
    return atlas;
  }

  return {
    uniforms,
    update(emitters: readonly CadAreaShadowEmitter[], modelGeneration: number, displayRevision: number, readBounds: () => THREE.Box3,
      floorMask:CadLightMask = cadEmptyLightMask) {
      if (!emitters.length) {
        if (atlas) clear();
        previous = undefined;
        return;
      }
      if (previous === emitters && generation === modelGeneration && revision === displayRevision
        && previousFloorMask[0] === floorMask[0] && previousFloorMask[1] === floorMask[1]) return;
      previous = emitters;
      generation = modelGeneration;
      revision = displayRevision;
      previousFloorMask = floorMask;
      const bounds = readBounds();
      const span = Math.max(bounds.getSize(new THREE.Vector3()).length(), .01);
      const lights = emitters.flatMap(emitter => {
        const camera = projection(emitter.light, bounds, span);
        return camera ? [{...emitter, camera}] : [];
      });
      if (!lights.length) {
        clear();
        return;
      }

      const columns = Math.ceil(Math.sqrt(lights.length));
      const rows = Math.ceil(lights.length / columns);
      const tile = Math.min(384, Math.floor(renderer.capabilities.maxTextureSize / (cadAreaSampleSide * Math.max(columns, rows))));
      const width = columns * cadAreaSampleSide * tile, height = rows * cadAreaSampleSide * tile;
      const target = targetFor(width, height);
      uniforms.cadAreaShadowCount.value = lights.length;
      uniforms.cadAreaShadowTexels.value.set(1 / width, 1 / height, tile);
      prepareScene();

      const oldTarget = renderer.getRenderTarget();
      const oldAutoClear = renderer.autoClear;
      renderer.autoClear = false;
      target.scissorTest = true;
      try {
        lights.forEach(({light, index, bit, camera}, slot) => {
          const x = (slot % columns) * cadAreaSampleSide * tile;
          const y = Math.floor(slot / columns) * cadAreaSampleSide * tile;
          const halfWidth = light.width / 2, halfHeight = light.height / 2;
          const round = cadViewportRoundArea(light);
          const [projectionX, , , , , projectionY] = camera.projectionMatrix.elements;
          uniforms.cadAreaShadowIndices.value[slot] = index;
          uniforms.cadAreaShadowFloorEnabled.value[slot] = Number(!cadLightMasksOverlap(floorMask,bit));
          uniforms.cadAreaShadowRound.value[slot] = Number(round);
          for (const proxy of depthScene.children) proxy.visible = !cadLightMasksOverlap(proxy.userData.cadShadowBlockerMask,bit);
          uniforms.cadAreaShadowLayout.value[slot].set(x, y, projectionX * halfWidth, projectionY * halfHeight);
          uniforms.cadAreaShadowProjection.value[slot].multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

          const right = new THREE.Vector3(1, 0, 0).applyQuaternion(light.quaternion);
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(light.quaternion);
          const samples = round ? cadRoundAreaShadowSamples : cadAreaShadowSamples;
          samples.forEach((sample, sampleIndex) => {
            target.viewport.set(x + (sampleIndex % cadAreaSampleSide) * tile,
              y + Math.floor(sampleIndex / cadAreaSampleSide) * tile, tile, tile);
            target.scissor.copy(target.viewport);
            camera.position.copy(light.position).addScaledVector(right, halfWidth * sample.x).addScaledVector(up, halfHeight * sample.y);
            renderer.setRenderTarget(target);
            renderer.clear(false, true, false);
            renderer.render(depthScene, camera);
          });
        });
      } finally {
        renderer.setRenderTarget(oldTarget);
        renderer.autoClear = oldAutoClear;
        depthScene.clear();
      }
    },
    dispose() {
      clear();
      depthMaterial.dispose();
    },
  };
}
