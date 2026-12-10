import * as THREE from 'three';
import {cadAreaSampleGlsl, cadAreaSampleSide, cadAreaShadowSamples, type createCadAreaShadowUniforms} from './cadViewportAreaShadowShader';
import type {CadEnvironmentPixels} from '../lighting/cadEnvironmentImage';
import {cadEnvironmentView} from '../lighting/cadEnvironmentDecoder';
import {cadViewportAreaBeam,cadViewportOpticalProfile, cadViewportRoundArea,cadViewportWorldSolarProfile} from './cadViewportLightingObjects';
import {cadAreaBeamGlsl,cadAreaBeamSamples} from './cadViewportAreaBeam';
import {cadOpticalPenumbraGlsl, cadOpticalSamplingGlsl} from './cadViewportOpticalLightGlsl';
import {cadIesSamplingGlsl,type CadViewportIes} from './cadViewportIes';
import {cadEmptyLightMask,type CadLightMask} from '../lighting/cadLightLinks';

type AreaUniforms = ReturnType<typeof createCadAreaShadowUniforms>;
type Light = THREE.DirectionalLight | THREE.PointLight | THREE.SpotLight | THREE.RectAreaLight;
const worldProfiles = new WeakMap<CadEnvironmentPixels, readonly THREE.Vector3[]>();

function worldRadiance(pixels: CadEnvironmentPixels) {
  const cached = worldProfiles.get(pixels);
  if (cached) return cached;
  const coefficients = Array.from({length:9}, () => new THREE.Vector3());
  const direction = new THREE.Vector3(), radiance = new THREE.Vector3(), basis = new Array<number>(9);
  let weight = 0;
  const stepX = Math.max(1, Math.floor(pixels.width / 128));
  const stepY = Math.max(1, Math.floor(pixels.height / 64));
  const half = THREE.DataUtils.fromHalfFloat;
  const data=cadEnvironmentView(pixels,'volume');
  for (let y = Math.floor(stepY / 2); y < pixels.height; y += stepY) {
    const latitude = Math.PI * (.5 - (y + .5) / pixels.height);
    const solidAngle = Math.cos(latitude);
    for (let x = Math.floor(stepX / 2); x < pixels.width; x += stepX) {
      const index = (y * pixels.width + x) * 4;
      const longitude = 2 * Math.PI * ((x + .5) / pixels.width - .5);
      direction.set(Math.cos(longitude) * solidAngle, Math.sin(latitude), Math.sin(longitude) * solidAngle);
      radiance.set(half(data[index]), half(data[index + 1]), half(data[index + 2]));
      THREE.SphericalHarmonics3.getBasisAt(direction, basis);
      coefficients.forEach((value, band) => value.addScaledVector(radiance, basis[band] * solidAngle));
      weight += solidAngle;
    }
  }
  coefficients.forEach(value => value.multiplyScalar(4 * Math.PI / (weight || 1)));
  worldProfiles.set(pixels, coefficients);
  return coefficients;
}

export function cadViewportVolumeLights(scene: THREE.Scene, camera: THREE.Camera, bits: ReadonlyMap<THREE.Light,CadLightMask>,
  area: AreaUniforms, pixels?: CadEnvironmentPixels, photometry?: CadViewportIes) {
  const environment = new THREE.Vector3();
  const world = pixels && scene.environment && scene.environmentIntensity > 0 ? worldRadiance(pixels) : undefined;
  const lamps: Light[] = [];
  const areaIndices = new Map<Light, number>();
  let areaIndex = 0;
  for (const item of scene.children) {
    if (!item.visible || !item.layers.test(camera.layers)) continue;
    if (item instanceof THREE.HemisphereLight) {
      const {color, groundColor, intensity} = item;
      const scale = intensity / (8 * Math.PI);
      environment.x += (color.r + groundColor.r) * scale;
      environment.y += (color.g + groundColor.g) * scale;
      environment.z += (color.b + groundColor.b) * scale;
    }
    if (item instanceof THREE.RectAreaLight) areaIndices.set(item, areaIndex++);
    if (item instanceof THREE.DirectionalLight || item instanceof THREE.PointLight
      || item instanceof THREE.SpotLight || item instanceof THREE.RectAreaLight) lamps.push(item);
  }

  const count = Math.max(1, lamps.length);
  const position = Array.from({length:count}, () => new THREE.Vector4());
  const direction = Array.from({length:count}, () => new THREE.Vector4());
  const irradiance = Array.from({length:count}, () => new THREE.Vector4());
  const right = Array.from({length:count}, () => new THREE.Vector4());
  const up = Array.from({length:count}, () => new THREE.Vector4());
  const mask = new Uint32Array(2*count);
  const areaSlots = new Int32Array(count).fill(-1);
  const optical = new Float32Array(count * 4);
  const ies = new Int32Array(count).fill(-1);
  const iesRotation = new Float32Array(count * 4);
  const uniforms: Record<string, THREE.IUniform> = {
    cadLampCount:{value:lamps.length}, cadLampPosition:{value:position}, cadLampDirection:{value:direction},
    cadLampEnergy:{value:irradiance}, cadLampRight:{value:right}, cadLampUp:{value:up}, cadLampBits:{value:mask},
    cadVolumeOptical:{value:optical}, cadVolumeAmbient:{value:environment},
  };
  const shadowTypes: string[] = [], shadowBranches: string[] = [];
  const p = new THREE.Vector3(), aim = new THREE.Vector3(), scale = new THREE.Vector3(), rotation = new THREE.Quaternion();
  for (const [index, light] of lamps.entries()) {
    const sun = light instanceof THREE.DirectionalLight, spot = light instanceof THREE.SpotLight;
    const rectangle = light instanceof THREE.RectAreaLight;
    light.matrixWorld.decompose(p, rotation, scale);
    const offset = photometry?.offset(light) ?? -1;
    if (offset >= 0) {
      ies[index] = offset;
      iesRotation.set([-rotation.x,-rotation.y,-rotation.z,rotation.w],4 * index);
    }
    if (sun || spot) aim.setFromMatrixPosition(light.target.matrixWorld).sub(p).normalize();
    else aim.set(0, 0, -1).applyQuaternion(rotation);
    position[index].set(p.x, p.y, p.z, sun ? 0 : rectangle ? 3 : spot ? 2 : 1);
    direction[index].set(aim.x, aim.y, aim.z, spot ? Math.cos(light.angle) : 0);
    const reach = light instanceof THREE.PointLight || spot ? light.distance : 0;
    const solar=sun?cadViewportWorldSolarProfile(light):undefined;
    const [r,g,b]=solar?.volume??[light.color.r*light.intensity,light.color.g*light.intensity,light.color.b*light.intensity];
    irradiance[index].set(r,g,b,reach);
    mask.set(bits.get(light)??cadEmptyLightMask,2*index);
    if (rectangle) {
      const round = cadViewportRoundArea(light);
      aim.set(light.width * .5, 0, 0).applyQuaternion(rotation);
      right[index].set(aim.x, aim.y, aim.z, light.width * light.height * (round ? Math.PI / 4 : 1));
      aim.set(0, light.height * .5, 0).applyQuaternion(rotation);
      up[index].set(aim.x, aim.y, aim.z, Number(round));
      optical.set(cadViewportAreaBeam(light),4*index);
      areaSlots[index] = area.cadAreaShadowIndices.value.subarray(0, area.cadAreaShadowCount.value).indexOf(areaIndices.get(light)!);
      continue;
    }
    if (spot) right[index].w = Math.cos(light.angle * (1 - light.penumbra));
    optical.set(cadViewportOpticalProfile(light),4*index);
    const shadow = light.castShadow ? light.shadow : undefined;
    const depth = shadow?.map?.depthTexture;
    if (!shadow || !depth?.compareFunction) continue;
    const sampler = `cadLampShadow_${index}`;
    uniforms[sampler] = {value:depth};
    const params = `cadLampShadowParams_${index}`;
    uniforms[params] = {value:new THREE.Vector4(shadow.camera.near, shadow.camera.far, shadow.bias, shadow.intensity)};
    if (light instanceof THREE.PointLight) {
      shadowTypes.push(`uniform highp samplerCubeShadow ${sampler}; uniform vec4 ${params};`);
      shadowBranches.push(`
        if (lamp == ${index}) {
          vec3 delta = point - cadLampPosition[${index}].xyz;
          vec4 profile = cadVolumeOptical[${index}];
          if (profile.x > 0.000001) return cadPointPenumbra(${sampler}, float(textureSize(${sampler},0).x), ${params}.w, ${params}.z, delta, profile, vec3(0.0));
          vec3 spans = abs(delta);
          float z = max(spans.x, max(spans.y, spans.z));
          vec4 bounds = ${params};
          if (z <= bounds.x || z >= bounds.y) return 1.0;
          float depth = bounds.y * (z - bounds.x) / (z * (bounds.y - bounds.x));
          return mix(1.0, texture(${sampler}, vec4(normalize(delta), depth + bounds.z)), bounds.w);
        }`);
    } else {
      const transform = `cadLampShadowMatrix_${index}`;
      uniforms[transform] = {value:shadow.matrix};
      shadowTypes.push(`uniform highp sampler2DShadow ${sampler}; uniform mat4 ${transform}; uniform vec4 ${params};`);
      shadowBranches.push(`
        if (lamp == ${index}) {
          vec4 clip = ${transform} * vec4(point, 1.0);
          vec4 profile = cadVolumeOptical[${index}];
          if (profile.x > 0.000001) return cadPlanarPenumbra(${sampler}, vec2(textureSize(${sampler},0)), ${params}.w, ${params}.z, clip, profile, ${sun}, vec3(0.0));
          vec3 shadowUv = clip.xyz / clip.w;
          if (clip.w <= 0.0 || any(lessThan(shadowUv, vec3(0.0))) || any(greaterThan(shadowUv, vec3(1.0)))) return 1.0;
          shadowUv.z += ${params}.z;
          return mix(1.0, texture(${sampler}, shadowUv), ${params}.w);
        }`);
    }
  }

  const useAreaShadows = areaSlots.some(slot => slot >= 0);
  if (useAreaShadows) Object.assign(uniforms, {cadVolumeAreaSlots:{value:areaSlots},
    cadAreaShadowAtlas:area.cadAreaShadowAtlas, cadAreaShadowProjection:area.cadAreaShadowProjection,
    cadAreaShadowLayout:area.cadAreaShadowLayout, cadAreaShadowTexels:area.cadAreaShadowTexels});
  if (world) {
    const angle = scene.environmentRotation.z;
    uniforms.cadWorldRadiance = {value:world};
    uniforms.cadWorldRotation = {value:new THREE.Vector3(Math.cos(angle), Math.sin(angle), scene.environmentIntensity)};
  }
  const iesTexture = photometry?.texture();
  const useIes = Boolean(iesTexture && ies.some(offset => offset >= 0));
  if (useIes) Object.assign(uniforms, {cadIesTexels:{value:iesTexture},cadVolumeIes:{value:ies},cadVolumeIesRotation:{value:iesRotation}});
  const samplers = shadowTypes.length + Number(useAreaShadows) + Number(useIes);
  const key = JSON.stringify([count, shadowTypes, useAreaShadows, Boolean(world),useIes]);
  const steps = cadAreaShadowSamples.length;
  const source = `
    const float cadPi = 3.14159265359;
    uniform int cadLampCount;
    uniform vec3 cadVolumeAmbient;
    uniform vec4 cadLampPosition[${count}], cadLampDirection[${count}], cadLampEnergy[${count}], cadLampRight[${count}], cadLampUp[${count}],
      cadVolumeOptical[${count}];
    uniform highp uvec2 cadLampBits[${count}];
    ${useIes ? `uniform int cadVolumeIes[${count}]; uniform vec4 cadVolumeIesRotation[${count}]; ${cadIesSamplingGlsl}` : ''}
    ${cadAreaSampleGlsl}
    ${cadAreaBeamGlsl}
    ${cadOpticalSamplingGlsl}
    ${shadowTypes.length ? cadOpticalPenumbraGlsl(4, 6, 5) : ''}
    ${shadowTypes.join('\n')}
    ${world ? `
      uniform vec3 cadWorldRadiance[9], cadWorldRotation;
      vec3 cadVolumeEnvironment(vec3 direction, float g) {
        float x = cadWorldRotation.x * direction.x + cadWorldRotation.y * direction.y;
        float y = cadWorldRotation.x * direction.y - cadWorldRotation.y * direction.x;
        float z = direction.z;
        // The first three spherical harmonic bands of the HG phase function scale by 1, g and g².
        vec3 band0 = 0.282095 * cadWorldRadiance[0];
        vec3 band1 = 0.488603 * (y * cadWorldRadiance[1] + z * cadWorldRadiance[2] + x * cadWorldRadiance[3]);
        vec3 band2 = 1.092548 * (x*y * cadWorldRadiance[4] + y*z * cadWorldRadiance[5] + x*z * cadWorldRadiance[7])
          + 0.315392 * (3.0*z*z - 1.0) * cadWorldRadiance[6] + 0.546274 * (x*x - y*y) * cadWorldRadiance[8];
        return max(vec3(0.0), band0 + g * band1 + g*g * band2) * cadWorldRotation.z;
      }` : ''}
    ${useAreaShadows ? `
      uniform int cadVolumeAreaSlots[${count}];
      uniform highp sampler2DShadow cadAreaShadowAtlas;
      uniform mat4 cadAreaShadowProjection[${area.cadAreaShadowProjection.value.length}];
      uniform vec4 cadAreaShadowLayout[${area.cadAreaShadowLayout.value.length}];
      uniform vec3 cadAreaShadowTexels;
      float cadVolumeAreaVisibility(int lamp, int sampleIndex, vec3 point) {
        int slot = cadVolumeAreaSlots[lamp];
        if (slot < 0) return 1.0;
        vec4 clip = cadAreaShadowProjection[slot] * vec4(point, 1.0);
        if (clip.w <= 0.0) return 1.0;
        vec4 layoutData = cadAreaShadowLayout[slot];
        vec3 projected = clip.xyz;
        projected.xy -= cadAreaSampleOffset(sampleIndex, cadLampUp[lamp].w != 0.0) * layoutData.zw;
        vec3 uv = vec3(0.5) + 0.5 * projected / clip.w;
        if (any(lessThan(uv, vec3(0.0))) || any(greaterThan(uv, vec3(1.0)))) return 1.0;
        float tile = cadAreaShadowTexels.z;
        ivec2 cell = ivec2(sampleIndex % ${cadAreaSampleSide}, sampleIndex / ${cadAreaSampleSide});
        vec2 texel = layoutData.xy + vec2(cell) * tile + clamp(uv.xy * tile, vec2(0.5), vec2(tile - 0.5));
        return texture(cadAreaShadowAtlas, vec3(texel * cadAreaShadowTexels.xy, uv.z - 0.00028));
      }` : 'float cadVolumeAreaVisibility(int lamp, int sampleIndex, vec3 point) { return 1.0; }'}

    float cadVolumeShadow(int lamp, vec3 point) {
      ${shadowBranches.join('\n')}
      return 1.0;
    }
    float cadVolumePhase(float cosineAngle, float g) {
      float denom = 1.0 + g*g - 2.0*g*clamp(cosineAngle, -1.0, 1.0);
      return (1.0-g*g) / (4.0*cadPi*denom*sqrt(denom));
    }
    float cadVolumeLampPhase(int lamp, vec3 axis, vec3 forward, float extent, float g) {
      vec4 orientation = cadLampDirection[lamp];
      bool spot = cadLampPosition[lamp].w == 2.0;
      int samples = extent > 0.00000001 ? 9 : 1;
      float phase = 0.0;
      for (int i = 0; i < samples; ++i) {
        vec3 incoming = samples > 1 ? cadSourceDirection(axis, extent, i, samples) : axis;
        float cone = 1.0;
        if (spot) {
          float angle = dot(-incoming, orientation.xyz);
          float inner = cadLampRight[lamp].w;
          cone = inner > orientation.w ? smoothstep(orientation.w, inner, angle) : step(orientation.w, angle);
        }
        ${useIes ? 'if (cone > 0.0) cone *= cadIesGain(cadVolumeIes[lamp],cadVolumeIesRotation[lamp],-incoming);' : ''}
        phase += cone * cadVolumePhase(dot(forward, incoming), g);
      }
      return phase / float(samples);
    }
    vec3 cadVolumeLighting(vec3 point, vec3 forward, float g, highp uvec2 excluded) {
      vec3 result = cadWorldDistantTransmission * (cadVolumeAmbient${world ? ' + cadVolumeEnvironment(forward, g)' : ''});
      for (int lamp = 0; lamp < cadLampCount; ++lamp) {
        vec4 power = cadLampEnergy[lamp];
        if (any(notEqual(excluded & cadLampBits[lamp],uvec2(0u))) || dot(power.rgb, power.rgb) <= 0.0) continue;
        vec4 lampPosition = cadLampPosition[lamp];
        vec4 orientation = cadLampDirection[lamp];
        float sourceSize = cadVolumeOptical[lamp].x;
        if (lampPosition.w == 0.0) {
          float extent = cadSourceCap(sourceSize);
          float phase = cadVolumeLampPhase(lamp, -orientation.xyz, forward, extent, g);
          result += cadWorldDistantTransmission * power.rgb * phase * cadVolumeShadow(lamp, point) / (1.0 - 0.5 * extent);
        } else if (lampPosition.w == 3.0) {
          if (sourceSize != 0.0) {
            vec2 profile = cadVolumeOptical[lamp].xy;
            CadAreaBeam beam = cadAreaBeamRegion(lampPosition.xyz - point, cadLampRight[lamp].xyz, cadLampUp[lamp].xyz,
              cadLampUp[lamp].w != 0.0, profile);
            if (beam.depth <= 1e-6) continue;
            float visibility = 1.0;
            ${useAreaShadows ? `
            if (cadVolumeAreaSlots[lamp] >= 0) {
              visibility = 0.0;
              for (int i = 0; i < ${steps}; ++i) visibility += cadVolumeAreaVisibility(lamp, i, point);
              visibility /= ${steps.toFixed(1)};
            }` : ''}
            int samples = profile.x < 0.0 ? 1 : ${cadAreaBeamSamples};
            for (int i = 0; i < samples; ++i) {
              vec3 incoming;
              float distance;
              float weight = cadAreaBeamSample(beam, profile, i, incoming, distance);
              if (weight <= 0.0) continue;
              result += cadWorldLampTransmission(distance) * power.rgb * (weight * visibility)
                * cadVolumePhase(dot(forward, incoming), g);
            }
            continue;
          }
          for (int sampleIndex = 0; sampleIndex < ${steps}; ++sampleIndex) {
            vec2 offset = cadAreaSampleOffset(sampleIndex, cadLampUp[lamp].w != 0.0);
            vec3 delta = lampPosition.xyz + offset.x * cadLampRight[lamp].xyz + offset.y * cadLampUp[lamp].xyz - point;
            float distanceSquared = max(dot(delta, delta), 0.0001);
            vec3 incoming = delta * inversesqrt(distanceSquared);
            float facing = max(dot(-incoming, orientation.xyz), 0.0);
            if (facing > 0.0) {
              float visibility = cadVolumeAreaVisibility(lamp, sampleIndex, point);
              result += cadWorldLampTransmission(sqrt(distanceSquared)) * power.rgb * (facing * cadLampRight[lamp].w * visibility / (${steps.toFixed(1)} * distanceSquared))
                * cadVolumePhase(dot(forward, incoming), g);
            }
          }
        } else {
          vec3 delta = lampPosition.xyz - point;
          float actualDistanceSquared = dot(delta, delta);
          float distanceSquared = max(actualDistanceSquared, 0.0001);
          vec3 incoming = actualDistanceSquared > 1e-20 ? normalize(delta) : vec3(0.0, 0.0, 1.0);
          float attenuation = 1.0 / distanceSquared;
          if (power.w > 0.0) {
            float ratio = distanceSquared / (power.w * power.w);
            float cutoff = max(0.0, 1.0 - ratio * ratio);
            attenuation *= cutoff * cutoff;
          }
          float extent = 0.0;
          if (sourceSize > 0.000001) {
            bool inside = actualDistanceSquared < sourceSize * sourceSize;
            extent = inside ? 2.0 : cadSourceCap(sourceSize / sqrt(max(actualDistanceSquared, 1e-20)));
            attenuation *= inside ? 4.0 * distanceSquared / (sourceSize * sourceSize) : 1.0 / (1.0 - 0.5 * extent);
          }
          float phase = cadVolumeLampPhase(lamp, incoming, forward, extent, g);
          if (attenuation > 0.0 && phase > 0.0)
            result += cadWorldLampTransmission(sqrt(actualDistanceSquared)) * power.rgb * (attenuation * cadVolumeShadow(lamp, point)) * phase;
        }
      }
      return result;
    }`;
  return {key, source, uniforms, samplers};
}
