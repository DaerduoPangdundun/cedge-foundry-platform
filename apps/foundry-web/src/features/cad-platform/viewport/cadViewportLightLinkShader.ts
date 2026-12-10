import * as THREE from 'three';
import {cadEmptyLightMask, type CadLightLinkIndex, type CadLightMask} from '../lighting/cadLightLinks';
import {cadViewportAreaBeam,cadViewportOpticalProfile, cadViewportRoundArea,cadViewportWorldSolarProfile} from './cadViewportLightingObjects';
import {cadAreaBeamGlsl,cadAreaBeamSamples} from './cadViewportAreaBeam';
import {CAD_WORLD_SKY_LIMIT} from '../lighting/cadWorldGraph';
import {cadOpticalDirectCalls, cadOpticalMaterialGlsl, cadOpticalShadowCalls} from './cadViewportOpticalLightGlsl';
import type {CadViewportIes} from './cadViewportIes';

const kinds = [
  {name:'Point', count:'NUM_POINT_LIGHTS', local:'pointLight', array:'pointLights'},
  {name:'Spot', count:'NUM_SPOT_LIGHTS', local:'spotLight', array:'spotLights'},
  {name:'Sun', count:'NUM_DIR_LIGHTS', local:'directionalLight', array:'directionalLights'},
  {name:'Area', count:'NUM_RECT_AREA_LIGHTS', local:'rectAreaLight', array:'rectAreaLights'},
] as const;

export function cadCreateViewportLightLinkUniforms() {
  return {cadLinkedPoint:{value:new Uint32Array(0)}, cadLinkedSpot:{value:new Uint32Array(0)},
    cadLinkedSun:{value:new Uint32Array(0)}, cadLinkedArea:{value:new Uint32Array(0)},
    cadRoundAreaLights:{value:new Int32Array(0)}, cadAreaBeams:{value:new Float32Array(0)}, cadOpticalPoint:{value:new Float32Array(0)},
    cadOpticalSpot:{value:new Float32Array(0)}, cadOpticalSun:{value:new Float32Array(0)},
    cadIesTexels:{value:null as THREE.DataTexture|null}, cadIesPoint:{value:new Int32Array(0)}, cadIesSpot:{value:new Int32Array(0)},
    cadIesPointRotation:{value:new Float32Array(0)}, cadIesSpotRotation:{value:new Float32Array(0)},
    cadWorldSunSlot:{value:new Int32Array(0)},cadWorldSunDiffuse:{value:new Float32Array(CAD_WORLD_SKY_LIMIT*3)},
    cadWorldSunGlossy:{value:new Float32Array(CAD_WORLD_SKY_LIMIT*3)},cadGlossyEnvironment:{value:null as THREE.Texture|null},
    cadWorldSunDiffuseTransmission:{value:new Float32Array(CAD_WORLD_SKY_LIMIT*3)},
    cadDiffuseTransmissionEnvironment:{value:null as THREE.Texture|null}};
}
type LinkUniforms = ReturnType<typeof cadCreateViewportLightLinkUniforms>;
export type CadViewportLightUniforms = LinkUniforms;
export type CadViewportLightLinkPresentation = Readonly<{index: CadLightLinkIndex; uniforms: LinkUniforms}>;

type TexturedLight = THREE.Light & {map?: THREE.Texture | null};
const lightRank = (light: TexturedLight) => (light.castShadow ? 2 : 0) + (light.map ? 1 : 0);

export function cadSyncViewportLightLinkUniforms(uniforms: LinkUniforms, scene: THREE.Scene,
  camera: THREE.Camera, bits: ReadonlyMap<THREE.Light,CadLightMask>, photometry?: CadViewportIes) {
  const lights: THREE.Light[] = [];
  scene.traverseVisible(object => {
    if (object instanceof THREE.Light && object.layers.test(camera.layers)) lights.push(object);
  });
  // Match WebGLLights' stable order before splitting the renderer's light arrays by type.
  lights.sort((a,b) => lightRank(b) - lightRank(a));
  const slots = {Point:[], Spot:[], Sun:[], Area:[]} as Record<typeof kinds[number]['name'], number[]>;
  const round: number[] = [];
  const beams: number[] = [];
  const optical = {Point:[], Spot:[], Sun:[]} as Record<'Point'|'Spot'|'Sun', number[]>;
  const ies = {Point:[], Spot:[]} as Record<'Point'|'Spot', number[]>;
  const rotations = {Point:[], Spot:[]} as Record<'Point'|'Spot', number[]>;
  const worldSunSlots:number[]=[];
  const worldDiffuse=new Float32Array(CAD_WORLD_SKY_LIMIT*3),worldGlossy=new Float32Array(CAD_WORLD_SKY_LIMIT*3);
  const worldTranslucent=new Float32Array(CAD_WORLD_SKY_LIMIT*3);
  let worldSunCount=0;
  const quaternion = new THREE.Quaternion();
  for (const light of lights) {
    const bit = bits.get(light) ?? cadEmptyLightMask;
    if (light instanceof THREE.PointLight) {
      slots.Point.push(...bit);
      optical.Point.push(...cadViewportOpticalProfile(light));
    }
    if (light instanceof THREE.SpotLight) {
      slots.Spot.push(...bit);
      optical.Spot.push(...cadViewportOpticalProfile(light));
    }
    if (light instanceof THREE.PointLight || light instanceof THREE.SpotLight) {
      const kind = light instanceof THREE.PointLight ? 'Point' : 'Spot';
      const offset = photometry?.offset(light) ?? -1;
      ies[kind].push(offset);
      if (offset >= 0) light.getWorldQuaternion(quaternion).conjugate();
      else quaternion.identity();
      rotations[kind].push(quaternion.x,quaternion.y,quaternion.z,quaternion.w);
    }
    if (light instanceof THREE.DirectionalLight) {
      slots.Sun.push(...bit);
      optical.Sun.push(...cadViewportOpticalProfile(light));
      const profile=cadViewportWorldSolarProfile(light);
      if(profile){
        const at=worldSunCount++;
        worldSunSlots.push(at);
        worldDiffuse.set(profile.diffuse,at*3);
        worldGlossy.set(profile.glossy,at*3);
        worldTranslucent.set(profile.diffuseTransmission,at*3);
      }else worldSunSlots.push(-1);
    }
    if (light instanceof THREE.RectAreaLight) {
      slots.Area.push(...bit);
      round.push(Number(cadViewportRoundArea(light)));
      beams.push(...cadViewportAreaBeam(light));
    }
  }
  for (const {name} of kinds) uniforms[`cadLinked${name}`].value = new Uint32Array(slots[name]);
  for (const name of ['Point','Spot','Sun'] as const) uniforms[`cadOptical${name}`].value = Float32Array.from(optical[name]);
  uniforms.cadRoundAreaLights.value = Int32Array.from(round);
  uniforms.cadAreaBeams.value = Float32Array.from(beams);
  uniforms.cadIesTexels.value = photometry?.texture() ?? null;
  uniforms.cadWorldSunSlot.value=Int32Array.from(worldSunSlots);
  uniforms.cadWorldSunDiffuse.value=worldDiffuse;
  uniforms.cadWorldSunGlossy.value=worldGlossy;
  uniforms.cadWorldSunDiffuseTransmission.value=worldTranslucent;
  for (const name of ['Point','Spot'] as const) {
    uniforms[`cadIes${name}`].value = Int32Array.from(ies[name]);
    uniforms[`cadIes${name}Rotation`].value = Float32Array.from(rotations[name]);
  }
}

const declarations = `
  uniform highp uvec2 cadLightReceiverMask;
  bool cadLightReceives(highp uvec2 bit) { return all(equal(cadLightReceiverMask & bit, uvec2(0u))); }
  ${kinds.map(({name,count}) => `#if ${count} > 0\nuniform highp uvec2 cadLinked${name}[${count}];\n#endif`).join('\n')}
`;

const directInclude = '#include <lights_fragment_begin>';
const shadowSlots:Readonly<Record<string,string>> = {
  NUM_POINT_LIGHTS:'NUM_POINT_LIGHT_SHADOWS', NUM_SPOT_LIGHTS:'NUM_SPOT_LIGHT_COORDS', NUM_DIR_LIGHTS:'NUM_DIR_LIGHT_SHADOWS',
};

// WebGL2 can index light data in a loop. Only shadow and projector sampler arrays need constant indices.
const loopLighting = THREE.ShaderChunk.lights_fragment_begin.replace(
  /#pragma unroll_loop_start\s+for \( int i = 0; i < (NUM_POINT_LIGHTS|NUM_SPOT_LIGHTS|NUM_DIR_LIGHTS|NUM_RECT_AREA_LIGHTS); i \+\+ \) \{([\s\S]*?)\n\t\}\s+#pragma unroll_loop_end/g,
  (original,count:string,body:string) => {
    const slots=shadowSlots[count];
    const loop=`for (int i = 0; i < ${count}; ++i) {`;
    if(!slots)return `${loop}${body}\n\t}`;
    const parts=body.match(/^([\s\S]*?get(?:Point|Spot|Directional)LightInfo[^\n]+\n)([\s\S]*?)(\n\t\tRE_Direct\([\s\S]*)$/);
    if(!parts)return original;
    const [,read,sample,shade]=parts;
    return `${loop}${read}
      #pragma unroll_loop_start
      for ( int i = 0; i < ${slots}; i ++ ) {
        if (i == UNROLLED_LOOP_INDEX) {
          ${sample}
        }
      }
      #pragma unroll_loop_end
      ${shade}
    }`;
  });

export function cadAmendDirectLights(fragment: string, amend: (chunk: string) => string) {
  return fragment.includes(directInclude)
    ? fragment.replace(directInclude, () => amend(loopLighting))
    : amend(fragment);
}

const areaBasis = (source:string) => source.replace('T1 = normalize( V - N * dot( V, N ) );', `
  vec3 cadAreaTangent = V - N * dot( V, N );
  vec3 cadAreaAxis = abs(N.z) < 0.99 ? vec3(0.0,0.0,1.0) : vec3(0.0,1.0,0.0);
  T1 = normalize(dot(cadAreaTangent,cadAreaTangent) > 1e-10 ? cadAreaTangent : cross(N,cadAreaAxis));
`);

// Integrate the ellipse boundary in the same LTC frame used for rectangular BRDFs.
const ellipseLtc = `
  uniform int cadRoundAreaLights[NUM_RECT_AREA_LIGHTS];
  uniform vec2 cadAreaBeams[NUM_RECT_AREA_LIGHTS];
  ${cadAreaBeamGlsl}
  vec3 cadEllipseLtc(vec3 N, vec3 V, vec3 P, mat3 mInv, vec3 center, vec3 halfWidth, vec3 halfHeight) {
    if (dot(cross(halfHeight, halfWidth), P - center) < 0.0) return vec3(0.0);
    vec3 projected = V - N * dot(V, N);
    vec3 axis = abs(N.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec3 tangent = normalize(dot(projected, projected) > 1e-10 ? projected : cross(N, axis));
    mat3 transform = mInv * transpose(mat3(tangent, -cross(N, tangent), N));
    vec3 origin = transform * (center - P);
    vec3 major = transform * halfWidth, minor = transform * halfHeight;
    vec3 first = normalize(origin + major);
    vec3 last = first, form = vec3(0.0);
    const int edges = 48;
    const float turn = -6.28318530718 / float(edges);
    const mat2 increment = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
    vec2 offset = vec2(1.0, 0.0);
    for (int edge = 1; edge <= edges; ++edge) {
      offset = increment * offset;
      vec3 next = edge == edges ? first : normalize(origin + offset.x * major + offset.y * minor);
      form += LTC_EdgeVectorFormFactor(last, next);
      last = next;
    }
    return vec3(LTC_ClippedSphereFormFactor(form));
  }

  vec3 cadBeamLtc(vec3 N, vec3 V, mat3 mInv, CadAreaBeam beam, vec2 profile) {
    vec3 projected = V - N * dot(V, N);
    vec3 axis = abs(N.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec3 tangent = normalize(dot(projected, projected) > 1e-10 ? projected : cross(N, axis));
    mat3 transform = mInv * transpose(mat3(tangent, -cross(N, tangent), N));
    float jacobian = abs(determinant(mInv)) / cadAreaBeamPi;
    float result = 0.0;
    int samples = profile.x < 0.0 ? 1 : ${cadAreaBeamSamples};
    for (int sampleIndex = 0; sampleIndex < samples; ++sampleIndex) {
      vec3 incoming;
      float distance;
      float weight = cadAreaBeamSample(beam, profile, sampleIndex, incoming, distance);
      if (weight <= 0.0) continue;
      vec3 transformed = transform * incoming;
      float lengthSquared = dot(transformed, transformed);
      result += weight * max(transformed.z, 0.0) / max(lengthSquared * lengthSquared, 1e-20);
    }
    return vec3(result * jacobian);
  }
`;

function extendedAreaLighting(source: string) {
  return source.replace('void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight,',
    `${ellipseLtc}\nvoid RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in bool cadEllipse, const in vec2 cadBeamProfile,`)
    .replace('vec3 rectCoords[ 4 ];', `
      CadAreaBeam cadBeam;
      if (cadBeamProfile.x != 0.0) cadBeam = cadAreaBeamRegion(lightPos - position, halfWidth, halfHeight, cadEllipse, cadBeamProfile);
      vec3 rectCoords[ 4 ];`)
    .replace(/LTC_Evaluate\( ([^;]+), rectCoords \)/g, (_call, args: string) =>
      `(cadBeamProfile.x != 0.0 ? cadBeamLtc( ${args.replace('position, ', '')}, cadBeam, cadBeamProfile ) :
        cadEllipse ? cadEllipseLtc( ${args}, lightPos, halfWidth, halfHeight ) : LTC_Evaluate( ${args}, rectCoords ))`);
}

function opticalProgram(fragment: string) {
  return fragment.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${cadOpticalMaterialGlsl}`);
}

const glossyDefine='CAD_GLOSSY_WORLD';
const diffuseTransmissionDefine='CAD_DIFFUSE_TRANSMISSION_WORLD';
function setWorldDefine(material:THREE.MeshStandardMaterial,define:string,enabled:boolean) {
  if(Boolean(material.defines?.[define])===enabled)return;
  if(enabled)(material.defines??={})[define]=1;
  else if(material.defines)delete material.defines[define];
  material.needsUpdate=true;
}

const physicalWorldBranches = (source:string) => `
  vec3 cadWorldDiffuseTint=vec3(1.0);
  vec3 cadWorldGlossyTint=vec3(1.0);
  #if NUM_DIR_LIGHTS > 0
    uniform int cadWorldSunSlot[NUM_DIR_LIGHTS];
    uniform vec3 cadWorldSunDiffuse[${CAD_WORLD_SKY_LIMIT}], cadWorldSunGlossy[${CAD_WORLD_SKY_LIMIT}];
    uniform vec3 cadWorldSunDiffuseTransmission[${CAD_WORLD_SKY_LIMIT}];
  #endif
  ${source.replace('clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat','clearcoatSpecularDirect += ccIrradiance * cadWorldGlossyTint * BRDF_GGX_Clearcoat')
    .replace('sheenSpecularDirect += irradiance * BRDF_Sheen','sheenSpecularDirect += irradiance * cadWorldDiffuseTint * BRDF_Sheen')
    .replace('reflectedLight.directSpecular += irradiance * BRDF_GGX_Multiscatter','reflectedLight.directSpecular += irradiance * cadWorldGlossyTint * BRDF_GGX_Multiscatter')
    .replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert','reflectedLight.directDiffuse += irradiance * cadWorldDiffuseTint * BRDF_Lambert')
    .replace('indirectSpecular += multiScattering * cosineWeightedIrradiance;',`
      #if defined( CAD_GLOSSY_WORLD ) && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
        indirectSpecular += multiScattering * cadGlossyWorldIrradiance( geometryNormal );
      #else
        indirectSpecular += multiScattering * cosineWeightedIrradiance;
      #endif`)}
`;

function routeWorldSun(source:string) {
  const start=source.indexOf('DirectionalLight directionalLight;');
  if(start<0)return source;
  return source.slice(0,start)+source.slice(start)
    .replace('DirectionalLight directionalLight;','DirectionalLight directionalLight; int cadSolarSlot;')
    .replace(/RE_Direct\([^;]+;/,call=>`
      cadSolarSlot=cadWorldSunSlot[i];
      if(cadSolarSlot>=0) {
        cadWorldDiffuseTint=cadWorldSunDiffuse[cadSolarSlot];
        cadWorldGlossyTint=cadWorldSunGlossy[cadSolarSlot];
        #ifdef CAD_TRANSLUCENT_BRANCH
          if(cadDiffuseTransmission)cadWorldDiffuseTint=cadWorldSunDiffuseTransmission[cadSolarSlot];
        #endif
      }
      ${call}
      cadWorldDiffuseTint=vec3(1.0);
      cadWorldGlossyTint=vec3(1.0);
    `);
}

const glossyEnvironmentShader=`
  #ifdef CAD_GLOSSY_WORLD
    uniform sampler2D cadGlossyEnvironment;
  #endif
  #ifdef CAD_DIFFUSE_TRANSMISSION_WORLD
    uniform sampler2D cadDiffuseTransmissionEnvironment;
  #endif
  ${THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
    'return PI * envMapColor.rgb * envMapIntensity;',`
      #ifdef CAD_DIFFUSE_TRANSMISSION_WORLD
        if(cadDiffuseTransmission)envMapColor=textureCubeUV(cadDiffuseTransmissionEnvironment,envMapRotation*worldNormal,1.0);
      #endif
      return PI * envMapColor.rgb * envMapIntensity;`).replace(
    'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );',`
      #ifdef CAD_GLOSSY_WORLD
        vec4 envMapColor = textureCubeUV( cadGlossyEnvironment, envMapRotation * reflectVec, roughness );
      #else
        vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
      #endif`)}
  #if defined( CAD_GLOSSY_WORLD ) && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
    vec3 cadGlossyWorldIrradiance(vec3 normal) {
      vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
      return textureCubeUV(cadGlossyEnvironment,envMapRotation*worldNormal,1.0).rgb*envMapIntensity;
    }
  #endif
`;

export function cadBindViewportLightShapes(material: THREE.MeshStandardMaterial, uniforms?: LinkUniforms) {
  if(uniforms){
    const beforeRender=material.onBeforeRender;
    material.onBeforeRender=(...args)=>{
      setWorldDefine(material,glossyDefine,Boolean(uniforms.cadGlossyEnvironment.value));
      if(material.userData.cadTranslucent)setWorldDefine(material,diffuseTransmissionDefine,Boolean(uniforms.cadDiffuseTransmissionEnvironment.value));
      beforeRender.call(material,...args);
    };
  }
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey.call(material);
  material.customProgramCacheKey = () => `${key}-cad-area-light-basis${uniforms ? '-physical-sizes' : ''}`;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    const include = '#include <lights_physical_pars_fragment>';
    const amend = (source: string) => uniforms ? physicalWorldBranches(extendedAreaLighting(areaBasis(source))) : areaBasis(source);
    // Frontal orthographic views have no projected view tangent.
    shader.fragmentShader = shader.fragmentShader.includes(include)
      ? shader.fragmentShader.replace(include, () => amend(THREE.ShaderChunk.lights_physical_pars_fragment))
      : amend(shader.fragmentShader);
    if (uniforms) {
      const {cadOpticalPoint, cadOpticalSpot, cadOpticalSun, cadRoundAreaLights, cadAreaBeams, cadIesTexels, cadIesPoint, cadIesSpot,
        cadIesPointRotation,cadIesSpotRotation,cadWorldSunSlot,cadWorldSunDiffuse,cadWorldSunGlossy,cadGlossyEnvironment,
        cadWorldSunDiffuseTransmission,cadDiffuseTransmissionEnvironment} = uniforms;
      Object.assign(shader.uniforms, {cadOpticalPoint, cadOpticalSpot, cadOpticalSun, cadRoundAreaLights, cadAreaBeams, cadIesTexels, cadIesPoint, cadIesSpot,
        cadIesPointRotation,cadIesSpotRotation,cadWorldSunSlot,cadWorldSunDiffuse,cadWorldSunGlossy,cadGlossyEnvironment,
        cadWorldSunDiffuseTransmission,cadDiffuseTransmissionEnvironment});
      shader.fragmentShader = opticalProgram(shader.fragmentShader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',()=>glossyEnvironmentShader);
      shader.fragmentShader = cadAmendDirectLights(shader.fragmentShader, source => source.replace(
        'RE_Direct_RectArea( rectAreaLight,',
        'RE_Direct_RectArea( rectAreaLight, cadRoundAreaLights[ i ] != 0, cadAreaBeams[ i ],'));
      shader.fragmentShader = cadAmendDirectLights(shader.fragmentShader, cadOpticalDirectCalls);
      shader.fragmentShader = cadAmendDirectLights(shader.fragmentShader, routeWorldSun);
    }
  };
}

const receive = (name: typeof kinds[number]['name']) => `cadLightReceives(cadLinked${name}[ i ])`;

function directLighting(source: string) {
  for (const {name,local,array} of kinds) {
    const readLight = `${local} = ${array}[ i ];`;
    source = source.replace(readLight, `${readLight}\n${local}.color *= ${receive(name)} ? 1.0 : 0.0;`);
  }
  return source;
}

const floorShadows = kinds.filter(({name}) => name !== 'Area').reduce((source, {name,local}) =>
  source.replace(`\t\t${local} = ${local}Shadows[ i ];\n\t\tshadow *= receiveShadow ?`,
    `\t\t${local} = ${local}Shadows[ i ];\n\t\tshadow *= receiveShadow && ${receive(name)} ?`),
THREE.ShaderChunk.shadowmask_pars_fragment);

export function cadBindViewportLightReceivers(material: THREE.MeshStandardMaterial | THREE.ShadowMaterial,
  uniforms: LinkUniforms, mask: {value:Uint32Array}) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey.call(material);
  const floor = material instanceof THREE.ShadowMaterial;
  material.customProgramCacheKey = () => `${key}-cad-light-receivers${floor ? '-physical-sizes' : ''}`;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms, {cadLightReceiverMask: mask});
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${declarations}`);
    shader.fragmentShader = floor ? opticalProgram(shader.fragmentShader).replace('#include <shadowmask_pars_fragment>', cadOpticalShadowCalls(floorShadows))
      : cadAmendDirectLights(shader.fragmentShader, directLighting);
  };
}
