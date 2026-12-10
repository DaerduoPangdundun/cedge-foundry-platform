import * as THREE from 'three';
import {cadLightingLimits} from '../lighting/cadSceneLighting';
import {cadAmendDirectLights} from './cadViewportLightLinkShader';

export const cadAreaSampleSide = 3;

// One sample per rectangular stratum, staggered so aligned geometry does not quantize an entire row at once.
export const cadAreaShadowSamples = [
  new THREE.Vector2(-.67, -.89), new THREE.Vector2(.22, -.67), new THREE.Vector2(.89, -.44),
  new THREE.Vector2(-.44, .22), new THREE.Vector2(), new THREE.Vector2(.44, -.22),
  new THREE.Vector2(-.89, .44), new THREE.Vector2(-.22, .67), new THREE.Vector2(.67, .89),
];
const sampleCount = cadAreaShadowSamples.length;

/** A concentric, equal-area remapping preserves the nine strata on round emitters. */
export const cadRoundAreaShadowSamples = cadAreaShadowSamples.map(({x,y}) => {
  if (x === 0 && y === 0) return new THREE.Vector2();
  const horizontal = Math.abs(x) > Math.abs(y);
  const radius = horizontal ? x : y;
  const turn = horizontal ? Math.PI * .25 * y / x : Math.PI * .5 - Math.PI * .25 * x / y;
  return new THREE.Vector2(radius * Math.cos(turn), radius * Math.sin(turn));
});

const glslOffsets = (samples: readonly THREE.Vector2[]) =>
  samples.map(({x,y}) => `vec2(${x.toPrecision(9)}, ${y.toPrecision(9)})`).join(', ');
export const cadAreaSampleGlsl = `
  const vec2 cadRectSamples[${sampleCount}] = vec2[${sampleCount}](${glslOffsets(cadAreaShadowSamples)});
  const vec2 cadRoundSamples[${sampleCount}] = vec2[${sampleCount}](${glslOffsets(cadRoundAreaShadowSamples)});
  vec2 cadAreaSampleOffset(int index, bool ellipse) { return ellipse ? cadRoundSamples[index] : cadRectSamples[index]; }
`;

export function createCadAreaShadowUniforms() {
  return {
    cadAreaShadowAtlas: {value: null as THREE.DepthTexture | null},
    cadAreaShadowCount: {value: 0},
    cadAreaShadowIndices: {value: new Int32Array(cadLightingLimits.shadowCount).fill(-1)},
    cadAreaShadowFloorEnabled: {value: new Int32Array(cadLightingLimits.shadowCount)},
    cadAreaShadowRound: {value: new Int32Array(cadLightingLimits.shadowCount)},
    cadAreaShadowProjection: {value: Array.from({length: cadLightingLimits.shadowCount}, () => new THREE.Matrix4())},
    cadAreaShadowLayout: {value: Array.from({length: cadLightingLimits.shadowCount}, () => new THREE.Vector4())},
    cadAreaShadowTexels: {value: new THREE.Vector3()},
  };
}

const vertexPosition = `
  vec4 cadAreaReceiver = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    cadAreaReceiver = batchingMatrix * cadAreaReceiver;
  #endif
  #ifdef USE_INSTANCING
    cadAreaReceiver = instanceMatrix * cadAreaReceiver;
  #endif
  vCadAreaShadowWorld = (modelMatrix * cadAreaReceiver).xyz;
`;

const fragment = `
  varying vec3 vCadAreaShadowWorld;
  uniform highp sampler2DShadow cadAreaShadowAtlas;
  uniform int cadAreaShadowCount;
  uniform int cadAreaShadowIndices[${cadLightingLimits.shadowCount}];
  uniform int cadAreaShadowFloorEnabled[${cadLightingLimits.shadowCount}];
  uniform int cadAreaShadowRound[${cadLightingLimits.shadowCount}];
  uniform mat4 cadAreaShadowProjection[${cadLightingLimits.shadowCount}];
  uniform vec4 cadAreaShadowLayout[${cadLightingLimits.shadowCount}];
  uniform vec3 cadAreaShadowTexels;
  ${cadAreaSampleGlsl}

  float cadAreaShadowAt(int slot) {
    vec4 projected = cadAreaShadowProjection[slot] * vec4(vCadAreaShadowWorld, 1.0);
    if (projected.w <= 0.0) return 1.0;
    float receiver = 0.5 + 0.5 * projected.z / projected.w;
    if (receiver <= 0.0 || receiver >= 1.0) return 1.0;

    vec4 tileLayout = cadAreaShadowLayout[slot];
    float tileSize = cadAreaShadowTexels.z;
    float visibility = 0.0;
    for (int y = 0; y < ${cadAreaSampleSide}; ++y) {
      for (int x = 0; x < ${cadAreaSampleSide}; ++x) {
        vec2 cell = vec2(x, y);
        vec2 offset = cadAreaSampleOffset(y * ${cadAreaSampleSide} + x, cadAreaShadowRound[slot] != 0);
        vec2 sampleUv = 0.5 + 0.5 * (projected.xy - offset * tileLayout.zw) / projected.w;
        if (any(lessThan(sampleUv, vec2(0.0))) || any(greaterThan(sampleUv, vec2(1.0)))) {
          visibility += 1.0;
        } else {
          vec2 texel = tileLayout.xy + cell * tileSize + clamp(sampleUv * tileSize, vec2(0.5), vec2(tileSize - 0.5));
          visibility += texture(cadAreaShadowAtlas, vec3(texel * cadAreaShadowTexels.xy, receiver - 0.00028));
        }
      }
    }
    return visibility / ${sampleCount.toFixed(1)};
  }

  float cadAreaLightVisibility(int lightIndex) {
    for (int slot = 0; slot < cadAreaShadowCount; ++slot) {
      if (cadAreaShadowIndices[slot] == lightIndex) return cadAreaShadowAt(slot);
    }
    return 1.0;
  }

  float cadAreaFloorVisibility() {
    float visibility = 1.0;
    for (int slot = 0; slot < cadAreaShadowCount; ++slot) {
      if (cadAreaShadowFloorEnabled[slot] != 0) visibility *= cadAreaShadowAt(slot);
    }
    return visibility;
  }
`;

const physicalLights = (chunk:string) => chunk.replace(
  'rectAreaLight = rectAreaLights[ i ];',
  'rectAreaLight = rectAreaLights[ i ];\nrectAreaLight.color *= cadAreaLightVisibility( i );',
);

export function cadBindAreaShadowMaterial(material: THREE.MeshStandardMaterial | THREE.ShadowMaterial,
  uniforms: ReturnType<typeof createCadAreaShadowUniforms>) {
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey;
  const compiledKey = cacheKey.call(material);
  const floor = material instanceof THREE.ShadowMaterial;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCadAreaShadowWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${vertexPosition}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${fragment}`);
    shader.fragmentShader = floor
      ? shader.fragmentShader.replace('( 1.0 - getShadowMask() )', '( 1.0 - getShadowMask() * cadAreaFloorVisibility() )')
      : cadAmendDirectLights(shader.fragmentShader, physicalLights);
  };
  material.customProgramCacheKey = () => `${compiledKey}-cad-area-shadow-v2`;
  material.needsUpdate = true;
  return () => {
    material.onBeforeCompile = compile;
    material.customProgramCacheKey = cacheKey;
    material.needsUpdate = true;
  };
}
