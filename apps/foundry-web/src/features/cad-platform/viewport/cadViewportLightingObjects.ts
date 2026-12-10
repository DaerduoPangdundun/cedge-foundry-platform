import * as THREE from 'three';
import {RectAreaLightUniformsLib} from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {cadAreaLightBeam, cadAreaLightProfile, cadLightCastsShadow, cadLightIes, cadLightRenderIntensity, cadLightSourceSize,type CadLightVector,
  type CadSceneLight, type CadSceneWorld} from '../lighting/cadSceneLighting';
import {cadLightColor} from '../lighting/cadLightColor';
import type {CadEnvironmentPixels} from '../lighting/cadEnvironmentImage';
import {cadEnvironmentView} from '../lighting/cadEnvironmentDecoder';
import {cadGraphWorldDisks,cadWorldSuns,type CadWorldSun} from '../lighting/cadSkyEnvironment';
import {CAD_WORLD_SKY_LIMIT} from '../lighting/cadWorldGraph';
import {cadWorldRayIndex} from '../lighting/cadWorldRays';
import type {CadAreaShadowEmitter} from './cadViewportAreaShadows';
import type {CadIesProfile} from '../lighting/cadIesProfile';
import {createCadViewportIes} from './cadViewportIes';
import {cadEmptyLightMask, cadLightBit, type CadLightMask} from '../lighting/cadLightLinks';

type Light = THREE.PointLight | THREE.DirectionalLight | THREE.SpotLight | THREE.RectAreaLight;
const radians = Math.PI / 180;
const noLights: readonly CadSceneLight[] = Object.freeze([]);
export type CadViewportLightBudget = Readonly<{visible:number; active:number}>;
// Reserve space for the material, camera, world disks and shadow data shared by the viewport shaders.
const sharedFragmentUniforms = 112;
const lightFragmentUniforms = {point:8, spot:11, sun:5, area:7} as const;
let areaUniformsReady = false;
const roundEmitters = new WeakSet<THREE.RectAreaLight>();
const areaBeams = new WeakMap<THREE.RectAreaLight,readonly [number,number]>();
const defaultAreaBeam = cadAreaLightBeam(180);
const sourceSizes = new WeakMap<THREE.Light, number>();
const worldSolarProfiles=new WeakMap<THREE.DirectionalLight,{diffuse:CadLightVector;glossy:CadLightVector;volume:CadLightVector;diffuseTransmission:CadLightVector}>();

export function cadViewportWorldSolarProfile(light:THREE.DirectionalLight) {
  return worldSolarProfiles.get(light);
}

export function cadViewportRoundArea(light: THREE.RectAreaLight) {
  return roundEmitters.has(light);
}

export function cadViewportAreaBeam(light: THREE.RectAreaLight) {
  return areaBeams.get(light) ?? defaultAreaBeam;
}

export function cadViewportSourceSize(light: THREE.Light) {
  return sourceSizes.get(light) ?? 0;
}

export function cadViewportOpticalProfile(light: THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight) {
  const {camera} = light.shadow;
  const size = cadViewportSourceSize(light);
  const scale = light instanceof THREE.DirectionalLight ? 1 / (light.shadow.camera.right - light.shadow.camera.left)
    : light instanceof THREE.SpotLight ? 0.5 / Math.tan(light.angle) : 0;
  return [size, camera.near, camera.far, scale];
}

function createAreaEmitterGuide(scene: THREE.Scene) {
  const outlineGeometry = (coordinates: number[]) => new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
  const rectangle = outlineGeometry([-.5,-.5,0, .5,-.5,0, .5,.5,0, -.5,.5,0]);
  const ellipse = outlineGeometry(Array.from({length:48}, (_, index) => {
    const angle = index * Math.PI / 24;
    return [.5 * Math.cos(angle), .5 * Math.sin(angle), 0];
  }).flat());
  const normal = outlineGeometry([0,0,0, 0,0,-1, -.16,0,-.77, 0,0,-1, .16,0,-.77, 0,0,-1]);
  const material = new THREE.LineBasicMaterial({color:0xd59a36, transparent:true, depthTest:false, depthWrite:false, toneMapped:false});
  const outline = new THREE.LineLoop(rectangle, material);
  const direction = new THREE.LineSegments(normal, material);
  outline.renderOrder = direction.renderOrder = 14;
  const guide = new THREE.Group();
  guide.name = 'CAD area emitter guide';
  guide.add(outline, direction);
  scene.add(guide);
  return {
    show(light: THREE.RectAreaLight) {
      guide.visible = true;
      guide.position.copy(light.position);
      guide.quaternion.copy(light.quaternion);
      material.opacity = light.visible ? .96 : .45;
      outline.geometry = cadViewportRoundArea(light) ? ellipse : rectangle;
      outline.scale.set(light.width, light.height, 1);
      direction.scale.setScalar(Math.max(.1, .28 * Math.max(light.width, light.height)));
    },
    hide() { guide.visible = false; },
    dispose() {
      guide.removeFromParent();
      rectangle.dispose();
      ellipse.dispose();
      normal.dispose();
      material.dispose();
    },
  };
}

function createLight(kind: CadSceneLight['kind']): Light {
  switch (kind) {
    case 'point': return new THREE.PointLight();
    case 'sun': return new THREE.DirectionalLight();
    case 'spot': return new THREE.SpotLight();
    case 'area':
      if (!areaUniformsReady) {
        RectAreaLightUniformsLib.init();
        areaUniformsReady = true;
      }
      return new THREE.RectAreaLight();
  }
}

function fitDirectionalShadow(light:THREE.DirectionalLight,toward:THREE.Vector3,center:THREE.Vector3,span:number) {
  light.position.copy(center).addScaledVector(toward,span*1.8);
  light.target.position.copy(center);
  const camera=light.shadow.camera,radius=span*.75;
  camera.left=camera.bottom=-radius;
  camera.right=camera.top=radius;
  camera.near=span*.1;
  camera.far=span*3.2;
}

function configureShadow(light:THREE.DirectionalLight|THREE.SpotLight|THREE.PointLight,span:number) {
  const {shadow}=light;
  shadow.camera.updateProjectionMatrix();
  shadow.mapSize.setScalar(light instanceof THREE.PointLight?512:1024);
  shadow.bias=-.00015;
  shadow.normalBias=span*.00015;
  shadow.autoUpdate=false;
  shadow.needsUpdate=true;
}

function configureLight(light: Light, settings: CadSceneLight, bounds: THREE.Box3 | undefined, visible: boolean) {
  light.name = settings.name;
  light.intensity = cadLightRenderIntensity(settings);
  light.visible = visible;
  sourceSizes.set(light, cadLightSourceSize(settings));
  cadLightColor(light.color, settings);
  light.position.fromArray(settings.position);
  const casts = Boolean(bounds && light.visible && cadLightCastsShadow(settings));
  light.castShadow = casts && !(light instanceof THREE.RectAreaLight);
  if (light instanceof THREE.PointLight && settings.kind === 'point') light.distance = settings.distance;
  if (settings.kind === 'point') light.rotation.set(0,0,0);
  if (settings.rotation) {
    light.rotation.set(settings.rotation[0] * radians, settings.rotation[1] * radians, settings.rotation[2] * radians, 'ZYX');
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(light.quaternion);
    if (light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight) {
      light.target.position.copy(light.position).add(direction);
      if (light instanceof THREE.SpotLight && settings.kind === 'spot') {
        light.angle = settings.angle * radians / 2;
        light.penumbra = settings.blend;
        light.distance = settings.distance;
      }
    }
    if (light instanceof THREE.RectAreaLight && settings.kind === 'area') {
      const profile = cadAreaLightProfile(settings);
      light.width = profile.width;
      light.height = profile.height;
      light.intensity = profile.radiance;
      areaBeams.set(light,cadAreaLightBeam(profile.spread));
      if (profile.round) roundEmitters.add(light);
      else roundEmitters.delete(light);
    }
  }
  if (light instanceof THREE.RectAreaLight) return;
  if (!casts || !bounds) {
    if (light.shadow.map) {
      light.shadow.dispose();
      light.shadow.map = null;
      light.shadow.mapPass = null;
    }
    return;
  }
  const span = Math.max(bounds.getSize(new THREE.Vector3()).length(), .1);
  const center = bounds.getCenter(new THREE.Vector3());
  if (light instanceof THREE.DirectionalLight) {
    const toward = new THREE.Vector3(0,0,1).applyQuaternion(light.quaternion);
    fitDirectionalShadow(light,toward,center,span);
  } else {
    const reach = light.position.distanceTo(center) + span;
    const far = Math.max(.01, light.distance > 0 ? Math.min(light.distance, reach) : reach);
    const camera = light.shadow.camera;
    camera.near = Math.min(far * .25, Math.max(.002, span * .003));
    camera.far = far;
  }
  configureShadow(light,span);
}

function previewLights(lights:readonly CadSceneLight[], maxUniforms:number, shadows:boolean, readBounds:()=>THREE.Box3) {
  const candidates=lights.flatMap(light=>{
    const power=cadLightRenderIntensity(light);
    if(!light.enabled||power<=0)return [];
    const shadow=shadows&&light.shadow;
    const cost=lightFragmentUniforms[light.kind]+(shadow?9:0);
    return [{light,power,shadow,cost}];
  });
  const budget=Math.max(0,maxUniforms-sharedFragmentUniforms);
  if(candidates.reduce((used,{cost})=>used+cost,0)<=budget)
    return {ids:new Set(candidates.map(({light})=>light.id)),active:candidates.length};
  const bounds=readBounds(), position=new THREE.Vector3();
  const ranked=candidates.map(candidate=>{
    const {light,power}=candidate;
    const distance=light.kind==='sun'||bounds.isEmpty()?0:bounds.distanceToPoint(position.fromArray(light.position));
    const area=light.kind==='area'&&!light.normalize?cadAreaLightProfile(light).area:1;
    return {...candidate,contribution:power*area/(1+distance*distance)};
  });
  ranked.sort((a,b)=>Number(b.shadow)-Number(a.shadow)||b.contribution-a.contribution);
  const ids=new Set<string>();
  let used=0;
  for(const {light,cost} of ranked){
    if(used+cost>budget)continue;
    ids.add(light.id);
    used+=cost;
  }
  return {ids,active:candidates.length};
}

export function createCadViewportLightingObjects(scene: THREE.Scene, maxUniforms = Infinity) {
  const objects = new Map<string, {kind: CadSceneLight['kind']; light: Light}>();
  const photometry = createCadViewportIes();
  let previous = noLights, shadowActive = false, generation = -1, revision = -1;
  let areaCasters: readonly CadAreaShadowEmitter[] = [];
  let lightBits: ReadonlyMap<THREE.Light,CadLightMask> = new Map();
  let budget:CadViewportLightBudget = {visible:0,active:0};
  let areaGuide: ReturnType<typeof createAreaEmitterGuide> | undefined;
  function dispose(light: Light) {
    light.removeFromParent();
    if (light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight) light.target.removeFromParent();
    light.dispose();
  }

  return {
    update(lights = noLights, shadows = false, modelGeneration: number, displayRevision: number, readBounds: () => THREE.Box3) {
      if (previous === lights && shadowActive === shadows
        && (!(shadows||budget.visible<budget.active)||generation===modelGeneration&&revision===displayRevision)) return;
      previous = lights;
      shadowActive = shadows;
      generation = modelGeneration;
      revision = displayRevision;
      const byId = new Map(lights.map(light => [light.id, light]));
      for (const [id, entry] of objects) {
        if (byId.get(id)?.kind === entry.kind) continue;
        dispose(entry.light);
        objects.delete(id);
      }
      const bounds = shadows ? readBounds() : undefined;
      const selected = previewLights(lights,maxUniforms,shadows,()=>bounds??readBounds());
      budget={visible:selected.ids.size,active:selected.active};
      const casting = new Set<THREE.RectAreaLight>();
      const bits = new Map<THREE.Light,CadLightMask>();
      const profiles = new Map<THREE.Light,CadIesProfile>();
      for (const [index, settings] of lights.entries()) {
        let entry = objects.get(settings.id);
        if (!entry) {
          const light = createLight(settings.kind);
          entry = {kind: settings.kind, light};
          scene.add(light);
          if (light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight) scene.add(light.target);
          objects.set(settings.id, entry);
        }
        configureLight(entry.light,settings,bounds,selected.ids.has(settings.id));
        bits.set(entry.light, cadLightBit(index));
        const profile = cadLightIes(settings);
        if (profile&&entry.light.visible) profiles.set(entry.light,profile);
        if (shadows && entry.light instanceof THREE.RectAreaLight && entry.light.visible && cadLightCastsShadow(settings)) casting.add(entry.light);
      }
      const visible = casting.size ? scene.children.filter(object => object.visible && object instanceof THREE.RectAreaLight) : [];
      areaCasters = visible.flatMap((light, index) => light instanceof THREE.RectAreaLight && casting.has(light)
        ? [{light,index,bit:bits.get(light)??cadEmptyLightMask}] : []);
      lightBits = bits;
      photometry.update(profiles);
    },
    areaCasters: () => areaCasters,
    lightBits: () => lightBits,
    lightBudget: () => budget,
    photometry,
    showGuide(activeId?: string) {
      const light = activeId ? objects.get(activeId)?.light : undefined;
      if (light instanceof THREE.RectAreaLight) (areaGuide ??= createAreaEmitterGuide(scene)).show(light);
      else areaGuide?.hide();
    },
    dispose() {
      areaGuide?.dispose();
      photometry.dispose();
      for (const {light} of objects.values()) dispose(light);
      objects.clear();
    },
  };
}

function createSkyBackground(scene:THREE.Scene) {
  const uniforms={
    skyPanorama:{value:null as THREE.DataTexture|null},skyStrength:{value:1},skyRotation:{value:new THREE.Vector2(1,0)},
    skySunCount:{value:0},skySun:{value:Array.from({length:CAD_WORLD_SKY_LIMIT},()=>new THREE.Vector3(0,0,1))},
    skySunRadius:{value:new Float32Array(CAD_WORLD_SKY_LIMIT)},
    skySunRadiance:{value:Array.from({length:CAD_WORLD_SKY_LIMIT},()=>new THREE.Color(0,0,0))},
    skyInverseProjection:{value:new THREE.Matrix4()},skyCamera:{value:new THREE.Matrix4()},skyOrthographic:{value:false},
  };
  const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const material=new THREE.ShaderMaterial({
    uniforms,depthWrite:false,fog:false,
    vertexShader:`
      varying vec2 skyNdc;
      void main() { skyNdc=position.xy; gl_Position=vec4(position.xy,1.0,1.0); }
    `,
    fragmentShader:`
      #include <common>
      uniform sampler2D skyPanorama;
      uniform float skyStrength;
      uniform vec2 skyRotation;
      uniform int skySunCount;
      uniform vec3 skySun[${CAD_WORLD_SKY_LIMIT}];
      uniform float skySunRadius[${CAD_WORLD_SKY_LIMIT}];
      uniform vec3 skySunRadiance[${CAD_WORLD_SKY_LIMIT}];
      uniform mat4 skyInverseProjection;
      uniform mat4 skyCamera;
      uniform bool skyOrthographic;
      varying vec2 skyNdc;
      void main() {
        vec3 ray=skyOrthographic?vec3(0.0,0.0,-1.0):(skyInverseProjection*vec4(skyNdc,0.0,1.0)).xyz;
        vec3 direction=normalize(mat3(skyCamera)*ray);
        vec3 unrotated=vec3(dot(direction.xy,skyRotation),dot(direction.xy,vec2(-skyRotation.y,skyRotation.x)),direction.z);
        vec2 uv=vec2(0.5+atan(unrotated.z,unrotated.x)/(2.0*PI),0.5+asin(clamp(unrotated.y,-1.0,1.0))/PI);
        vec3 light=texture2D(skyPanorama,uv).rgb*skyStrength;
        for(int disk=0;disk<${CAD_WORLD_SKY_LIMIT};++disk) {
          if(disk>=skySunCount)break;
          vec3 axis=skySun[disk];
          float radius=skySunRadius[disk],offset=length(cross(direction,axis));
          float aa=min(0.5*radius,max(1e-6,0.5*fwidth(offset)));
          if(dot(direction,axis)>0.0)light+=skySunRadiance[disk]*(1.0-smoothstep(radius-aa,radius+aa,offset));
        }
        gl_FragColor=vec4(light,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='CAD physical sky background';
  mesh.frustumCulled=false;
  mesh.renderOrder=-1e6;
  mesh.onBeforeRender=(_renderer,_scene,camera)=>{
    uniforms.skyInverseProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.skyCamera.value.copy(camera.matrixWorld);
    uniforms.skyOrthographic.value=camera instanceof THREE.OrthographicCamera;
  };
  scene.add(mesh);
  return {
    show(texture:THREE.DataTexture,intensity:number,rotation:number,suns:readonly CadWorldSun[]) {
      mesh.visible=true;
      uniforms.skyPanorama.value=texture;
      uniforms.skyRotation.value.set(Math.cos(rotation),Math.sin(rotation));
      uniforms.skyStrength.value=intensity;
      uniforms.skySunCount.value=suns.length;
      suns.forEach((sun,index)=>{
        uniforms.skySunRadius.value[index]=sun.radius;
        uniforms.skySun.value[index].fromArray(sun.direction);
        uniforms.skySunRadiance.value[index].setRGB(...sun.color).multiplyScalar(sun.intensity/(Math.PI*sun.radius*sun.radius));
      });
    },
    hide(){mesh.visible=false;uniforms.skyPanorama.value=null;},
    dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();},
  };
}

export function createCadViewportWorld(scene: THREE.Scene,renderer?:THREE.WebGLRenderer) {
  let source: CadEnvironmentPixels | undefined;
  let texture: THREE.DataTexture | null = null, cameraTexture:THREE.DataTexture|null=null;
  let previous: CadSceneWorld | null | undefined;
  let glossyTarget:THREE.WebGLRenderTarget|null=null, transmissionTarget:THREE.WebGLRenderTarget|null=null;
  let generator:THREE.PMREMGenerator|undefined;
  const suns:THREE.DirectionalLight[]=[];
  let skyBackground:ReturnType<typeof createSkyBackground>|undefined;
  let shadowOn=false, priorGeneration=-1, priorGeometry=-1;
  const toward=new THREE.Vector3(), center=new THREE.Vector3(), size=new THREE.Vector3();

  function removeSuns(retain:number) {
    while(suns.length>retain) {
      const sun=suns.pop()!;
      worldSolarProfiles.delete(sun);sun.removeFromParent();sun.target.removeFromParent();sun.dispose();
    }
  }
  function worldTexture(pixels:CadEnvironmentPixels,data:CadEnvironmentPixels['data']) {
    const result=new THREE.DataTexture(data,pixels.width,pixels.height,THREE.RGBAFormat,THREE.HalfFloatType);
    result.mapping=THREE.EquirectangularReflectionMapping;
    result.colorSpace=THREE.LinearSRGBColorSpace;
    result.minFilter=result.magFilter=THREE.LinearFilter;
    if(pixels.sunIrradiance||pixels.disks)result.wrapS=THREE.RepeatWrapping;
    result.flipY=true;
    result.needsUpdate=true;
    return result;
  }
  function filteredWorld(pixels:CadEnvironmentPixels,data:CadEnvironmentPixels['data']) {
    if (!renderer || data===pixels.data) return null;
    const panorama=worldTexture(pixels,data);
    try { return (generator??=new THREE.PMREMGenerator(renderer)).fromEquirectangular(panorama); }
    finally { panorama.dispose(); }
  }
  function disposeTargets() {
    if(transmissionTarget!==glossyTarget)transmissionTarget?.dispose();
    glossyTarget?.dispose();
    glossyTarget=transmissionTarget=null;
  }
  return {
    update(world:CadSceneWorld|null|undefined,pixels:CadEnvironmentPixels|undefined,shadows:boolean,
      generation:number,revision:number,readBounds:()=>THREE.Box3) {
      if(previous===world&&source===pixels&&shadowOn===shadows&&(!suns.length||!shadowOn||generation===priorGeneration&&revision===priorGeometry))return false;
      previous = world;
      shadowOn=shadows;priorGeneration=generation;priorGeometry=revision;
      if (source !== pixels) {
        source = pixels;
        texture?.dispose();
        cameraTexture?.dispose();
        disposeTargets();
        texture=pixels?worldTexture(pixels,pixels.data):null;
        cameraTexture=null;
        if(pixels){
          const camera=cadEnvironmentView(pixels,'camera'),glossy=cadEnvironmentView(pixels,'glossy');
          if(camera!==pixels.data)cameraTexture=worldTexture(pixels,camera);
          const transmission=cadEnvironmentView(pixels,'diffuseTransmission');
          glossyTarget=filteredWorld(pixels,glossy);
          transmissionTarget=transmission===glossy?glossyTarget:filteredWorld(pixels,transmission);
        }
      }
      const solar=cadWorldSuns(world,pixels,'preview');
      const disks=world?.graph?cadGraphWorldDisks(world,pixels):[];
      const rotation=(world?.rotation??0)*radians;
      scene.environment = texture;
      scene.background = world?.background&&world.image ? texture : null;
      scene.environmentIntensity = scene.backgroundIntensity = world?.intensity ?? 1;
      scene.environmentRotation.set(0, 0, rotation);
      scene.backgroundRotation.copy(scene.environmentRotation);
      if(world?.background&&(world.sky||world.graph)&&texture)
        (skyBackground??=createSkyBackground(scene)).show(cameraTexture??texture,world.intensity,rotation,
          world.graph?cadWorldSuns(world,pixels,'camera'):solar);
      else skyBackground?.hide();
      removeSuns(solar.length);
      solar.forEach((disk,index)=>{
        let sun=suns[index];
        if(!sun){sun=new THREE.DirectionalLight();sun.name='CAD sky sun';suns.push(sun);scene.add(sun,sun.target);}
        toward.fromArray(disk.direction);
        sourceSizes.set(sun,disk.radius);
        sun.color.setRGB(...disk.color);
        sun.intensity=disk.intensity;
        if(disk.disk!==undefined){
          const energy=disks[disk.disk].irradiance;
          const [r,g,b]=disk.color.map(channel=>channel*disk.intensity);
          const tint=([red,green,blue]:CadLightVector):CadLightVector=>[r?red/r:1,g?green/g:1,b?blue/b:1];
          const {diffuse,glossy,volume,diffuseTransmission}=cadWorldRayIndex;
          worldSolarProfiles.set(sun,{diffuse:tint(energy[diffuse]),glossy:tint(energy[glossy]),volume:energy[volume],
            diffuseTransmission:tint(energy[diffuseTransmission])});
        }else worldSolarProfiles.delete(sun);
        sun.castShadow=shadows;
        if(shadows) {
          const bounds=readBounds(),span=Math.max(bounds.getSize(size).length(),.1);
          fitDirectionalShadow(sun,toward,bounds.getCenter(center),span);
          configureShadow(sun,span);
        } else {
          sun.position.copy(toward);
          sun.target.position.set(0,0,0);
          if(sun.shadow.map){sun.shadow.dispose();sun.shadow.map=null;sun.shadow.mapPass=null;}
        }
      });
      return true;
    },
    castsShadow:()=>shadowOn&&suns.length>0,
    glossyEnvironment:()=>glossyTarget?.texture??null,
    diffuseTransmissionEnvironment:()=>transmissionTarget?.texture??null,
    dispose() {
      scene.environment = scene.background = null;
      removeSuns(0);
      skyBackground?.dispose();
      texture?.dispose();
      cameraTexture?.dispose();
      disposeTargets();
      generator?.dispose();
    },
  };
}
