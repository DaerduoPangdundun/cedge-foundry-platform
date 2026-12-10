import {DirectionalLight, PointLight, SpotLight, type Light, type Scene, type WebGLRenderer} from 'three';
import {cadEmptyLightMask,cadLightMaskHasBits,cadLightMasksOverlap,type CadLightMask} from '../lighting/cadLightLinks';

/** Three builds one shadow map per light. Restrict casters only during that map's draw. */
export function cadCreateViewportShadowLinks(scene: Scene, map: WebGLRenderer['shadowMap']) {
  const original = map.render;
  let bits: ReadonlyMap<Light,CadLightMask> | undefined;
  let blocked = cadEmptyLightMask;
  map.render = function(lights, world, camera) {
    if (world !== scene || !cadLightMaskHasBits(blocked) || !map.enabled || !map.autoUpdate && !map.needsUpdate) {
      return original.call(this, lights, world, camera);
    }
    const ordinary: Light[] = [];
    const linked = new Map<Light,CadLightMask>();
    for (const light of lights) {
      const bit = bits?.get(light) ?? cadEmptyLightMask;
      if (cadLightMasksOverlap(blocked,bit)) linked.set(light,bit);
      else ordinary.push(light);
    }
    if (!linked.size) return original.call(this, lights, world, camera);

    const needsUpdate = map.needsUpdate;
    original.call(this, ordinary, world, camera);
    for (const [light,bit] of linked) {
      if (!(light instanceof DirectionalLight || light instanceof PointLight || light instanceof SpotLight)) continue;
      if (!light.shadow.autoUpdate && !light.shadow.needsUpdate) continue;
      const bypassed: typeof scene.children = [];
      world.traverseVisible(object => {
        if (object.castShadow && cadLightMasksOverlap(object.userData.cadShadowBlockerMask??cadEmptyLightMask,bit)) {
          bypassed.push(object);
          object.castShadow = false;
        }
      });
      try {
        map.needsUpdate = needsUpdate;
        original.call(this, [light], world, camera);
      } finally {
        for (const object of bypassed) object.castShadow = true;
      }
    }
  };
  return {
    update(next: ReadonlyMap<Light,CadLightMask>, blockerBits: CadLightMask) {
      bits = next;
      blocked = blockerBits;
    },
    dispose() { map.render = original; },
  };
}
