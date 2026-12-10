import * as THREE from 'three';
import {cadCameraClip, type CadViewportCamera} from './cadViewportCamera';
import {cadDefaultSceneSettings, type CadSceneCamera, type CadViewportSceneSettings} from './cadViewportSceneSettings';
import type {CadViewportRenderer} from './cadViewportRenderer';
import {cadBindViewportLightReceivers, type cadCreateViewportLightLinkUniforms} from './cadViewportLightLinkShader';

export function createCadViewportLights(scene: THREE.Scene) {
  const ambient = new THREE.HemisphereLight(0xf4f8ff, 0xb6afa6, cadDefaultSceneSettings.ambient);
  const key = new THREE.DirectionalLight(0xfff7ea, cadDefaultSceneSettings.key);
  const fill = new THREE.DirectionalLight(0xe6efff, cadDefaultSceneSettings.fill);
  ambient.position.set(0, 0, 1);
  key.position.set(7, -8, 15);
  fill.position.set(-8, 5, 8);
  scene.add(ambient, key, fill);
  const point = new THREE.PointLight(0xffffff);
  let current = cadDefaultSceneSettings;

  function update(settings = cadDefaultSceneSettings) {
    if (settings === current) return;
    current = settings;
    ambient.intensity = settings.lighting?.ambient ?? settings.ambient;
    key.intensity = settings.lighting?.key ?? settings.key;
    fill.intensity = settings.lighting?.fill ?? settings.fill;
    if (!settings.lighting && settings.point) {
      point.intensity = settings.point.intensity;
      point.position.fromArray(settings.point.position);
      if (point.parent !== scene) scene.add(point);
    } else {
      point.removeFromParent();
    }
  }
  return {key,update};
}

export function createCadViewportShadows(scene:THREE.Scene, key:THREE.DirectionalLight, map:CadViewportRenderer['shadowMap'],
  links?: {uniforms:ReturnType<typeof cadCreateViewportLightLinkUniforms>; mask:{value:Uint32Array}}) {
  let floor:THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>|undefined;
  let enabled = false, authored = false, priorGeneration = -1, priorRevision = -1;
  const direction = new THREE.Vector3(7, -8, 15).normalize();
  return {
    update(active:boolean, authoredActive:boolean, generation:number, revision:number, readBounds:()=>THREE.Box3) {
      if (!map) return;
      const any=active||authoredActive;
      if (enabled === active && authored === authoredActive && (!any || generation === priorGeneration && revision === priorRevision)) return;
      enabled=active;authored=authoredActive;priorGeneration=generation;priorRevision=revision;
      map.enabled=any;key.castShadow=active;
      if (!active) {
        key.position.set(7,-8,15);key.target.position.set(0,0,0);
      }
      if (!any) {
        if (floor) floor.visible=false;
        return;
      }
      if (!floor) {
        floor=new THREE.Mesh(new THREE.PlaneGeometry(1,1), new THREE.ShadowMaterial({opacity:.32,depthWrite:false}));
        if (links) cadBindViewportLightReceivers(floor.material,links.uniforms,links.mask);
        floor.receiveShadow=true;
        scene.add(floor,key.target);
      }
      const bounds=readBounds(), center=bounds.getCenter(new THREE.Vector3());
      const span=Math.max(bounds.getSize(new THREE.Vector3()).length(),.1);
      if(active){
        key.position.copy(center).addScaledVector(direction,span*1.8);
        key.target.position.copy(center);
        const shadow=key.shadow, camera=shadow.camera, radius=span*.83;
        camera.left=-radius;camera.right=radius;camera.bottom=-radius;camera.top=radius;
        camera.near=span*.1;camera.far=span*3.2;
        camera.updateProjectionMatrix();
        shadow.mapSize.set(2048,2048);
        shadow.bias=-.00015;shadow.normalBias=span*.00022;
        shadow.autoUpdate=false;shadow.needsUpdate=true;
      }
      map.type=THREE.PCFShadowMap;
      floor.position.set(center.x,center.y,bounds.min.z-span*.0001);
      floor.scale.set(span*3,span*3,1);floor.visible=true;
    },
    dispose() {
      if (!floor) return;
      floor.removeFromParent();floor.geometry.dispose();floor.material.dispose();key.shadow.dispose();
    },
  };
}

export function captureCadSceneCamera(camera: CadViewportCamera): CadSceneCamera {
  const position = camera.position.toArray();
  const orientation = camera.quaternion.toArray();
  return camera instanceof THREE.PerspectiveCamera
    ? {position, orientation, projection: 'perspective', fov: camera.getEffectiveFOV()}
    : {position, orientation, projection: 'orthographic', frameHeight: (camera.top - camera.bottom) / camera.zoom};
}

export function createCadSceneCamera(settings: CadSceneCamera, aspect: number, bounds: THREE.Box3): CadViewportCamera {
  const camera = settings.projection === 'perspective' ? new THREE.PerspectiveCamera() : new THREE.OrthographicCamera();
  setCadSceneCameraPose(camera, settings, aspect, bounds);
  return camera;
}

export function setCadSceneCameraPose(camera: CadViewportCamera, settings: CadSceneCamera, aspect: number, bounds: THREE.Box3) {
  if (camera instanceof THREE.PerspectiveCamera && settings.projection === 'perspective') {
    camera.fov = settings.fov;
    camera.aspect = aspect;
  } else if (camera instanceof THREE.OrthographicCamera && settings.projection === 'orthographic') {
    const half = settings.frameHeight / 2;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
  }
  camera.position.fromArray(settings.position);
  camera.quaternion.fromArray(settings.orientation);
  cadCameraClip(camera, bounds.getCenter(new THREE.Vector3()), bounds);
  camera.updateMatrixWorld(true);
}
