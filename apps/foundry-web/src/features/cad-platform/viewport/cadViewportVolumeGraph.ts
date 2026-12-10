import type * as THREE from 'three';
import type {CadShaderVolumeSocket} from '../materials/cadShaderGraph';
import {CAD_SHADER_ABSENT, CadShaderOp, cadShaderOperandRegisters, cadVolumeOutputOrder, type CadShaderProgram} from '../materials/cadShaderProgram';
import {cadShaderGraphGlsl} from './cadShaderGraphGlsl';
import type {CadViewportVolumeMaterial} from './cadViewportNamedMaterial';

function volumeRegisters(program: CadShaderProgram) {
  const used = new Set<number>();
  function requireRegister(index: number) {
    if (index === CAD_SHADER_ABSENT || used.has(index)) return;
    used.add(index);
    for (const operand of cadShaderOperandRegisters(program.instructions[index])) requireRegister(operand);
  }
  for (const closure of program.volume!.closures) {
    requireRegister(closure.weight);
    for (const index of closure.outputs) requireRegister(index);
  }
  return used;
}

export function cadViewportVolumeGraph(materials: readonly CadViewportVolumeMaterial[]) {
  const textures = new Map<THREE.Texture, string>();
  const needsVoronoi = materials.some(({program}) => program.instructions.some(([op])=>op===CadShaderOp.voronoi));
  let common = '';
  const functions = materials.map(({program, textures: images, repeatMetres}, material) => {
    const registers = volumeRegisters(program);
    const samplers: (string | undefined)[] = [];
    for (const register of registers) {
      const [op, , index] = program.instructions[register];
      if (op !== CadShaderOp.image) continue;
      const image = images[index];
      if (!image) continue;
      let sampler = textures.get(image);
      if (!sampler) {
        sampler = `cadVolumeTexture_${textures.size}`;
        textures.set(image, sampler);
      }
      samplers[index] = sampler;
    }
    const graph = cadShaderGraphGlsl(program, samplers.map(Boolean), {registers, samplers, needsVoronoi});
    common = graph.common;
    const lobes = program.volume!.closures.map(({kind, outputs, weight}) => {
      const output = (socket: CadShaderVolumeSocket, fallback: string, type: 'rgb' | 'x') => {
        const index = outputs[cadVolumeOutputOrder.indexOf(socket)];
        return index === CAD_SHADER_ABSENT ? fallback : `cadGraph_${index}.${type}`;
      };
      const rgb = (socket: CadShaderVolumeSocket) => `clamp(${output(socket, 'vec3(1.0)', 'rgb')}, 0.0, 1.0)`;
      const number = (socket: CadShaderVolumeSocket, low: string, high: string) => `clamp(${output(socket,'0.0','x')}, ${low}, ${high})`;
      const scatters = kind === 'volumeScatter' || kind === 'principledVolume';
      const absorbs = kind === 'volumeAbsorption' || kind === 'principledVolume';
      const emits = kind === 'emission' || kind === 'principledVolume';
      return `{
        float weight = max(0.0, cadGraph_${weight}.x);
        ${scatters || absorbs ? `float density = weight * ${number('density','0.0','1000.0')};` : ''}
        ${absorbs ? `extinction += (1.0 - ${rgb(kind === 'volumeAbsorption' ? 'color' : 'absorptionColor')}) * density;` : ''}
        ${emits ? `radiance += ${rgb('emissionColor')} * (weight * ${number('emissionStrength','0.0','50.0')});` : ''}
        ${scatters ? `
          vec3 scattering = ${rgb('color')} * density;
          extinction += scattering;
          if (cadSampleLights && dot(scattering, scattering) > 0.0) {
            radiance += scattering * cadVolumeLighting(point, forward, ${number('anisotropy','-0.99','0.99')}, excluded);
          }` : ''}
      }`;
    });
    return `
      void cadVolumeMaterial_${material}(vec3 point, vec3 forward, highp uvec2 excluded, bool cadCameraPath, bool cadSampleLights,
        inout vec3 extinction, inout vec3 radiance) {
        float cadRepeat = ${Math.fround(repeatMetres).toPrecision(9)};
        vec3 cadPosition = point / cadRepeat;
        vec3 cadWeights = vec3(1.0 / 3.0), cadGraphGeomNormal = vec3(0.0, 0.0, 1.0), cadGraphView = -forward;
        ${graph.declarations}
        ${lobes.join('\n')}
      }`;
  });
  const uniforms = Object.fromEntries([...textures].map(([texture, name]) => [name, {value:texture}]));
  const source = `
    ${[...textures.values()].map(name => `uniform sampler2D ${name};`).join('\n')}
    ${common}
    ${functions.join('\n')}
    void cadOpticalProperties(int material, vec3 point, vec3 forward, highp uvec2 excluded,
      inout vec3 extinction, inout vec3 radiance) {
      ${materials.map((_, index) => `if (material == ${index}) cadVolumeMaterial_${index}(point, forward, excluded, true, true, extinction, radiance);`).join('\n')}
    }`;
  return {source, uniforms, samplers:textures.size};
}
