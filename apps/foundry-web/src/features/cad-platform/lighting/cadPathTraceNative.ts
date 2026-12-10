import {Color, Euler, Matrix4, Quaternion, Vector3} from 'three';
import {loadStaticBinaryAsset} from '../../../shared/api';
import {cadDefaultMaterialSurface,cadMaterialChannels, type CadMaterialSurface} from '../materials/cadMaterialLibrary';
import {cadMaterialPixelBytes, cadMaterialPixels, type CadMaterialPixels} from '../materials/cadMaterialImages';
import {cadDefaultPrincipledMaterial} from '../materials/cadPrincipledMaterial';
import {CAD_SHADER_CLOSURE_LIMIT,CAD_SHADER_TEXTURE_LIMIT} from '../materials/cadShaderGraph';
import {CAD_SHADER_ABSENT, CAD_SHADER_CLOSURE_STRIDE, CAD_VOLUME_CLOSURE_STRIDE, cadCompileShaderGraph, cadShaderOutputOrder,
  cadWriteShaderClosures, cadWriteShaderInstructions, cadWriteVolumeClosures, type CadShaderProgram} from '../materials/cadShaderProgram';
import {cadMaterialPresets, type CadObjectMaterial} from '../modeling/cadModelMaterials';
import {cadArchitecturalTexturePixels} from '../viewport/cadViewportMaterialTextures';
import type {CadEnvironmentPixels} from './cadEnvironmentDecoder';
import {cadEnvironmentPixels} from './cadEnvironmentImage';
import {cadGraphWorldDisks,cadWorldSuns} from './cadSkyEnvironment';
import {cadBuildWorldPixels} from './cadWorldEnvironment';
import {cadSkyParameters} from './cadSkySettings';
import {CAD_WORLD_SKY_LIMIT} from './cadWorldGraph';
import {cadWorldRays} from './cadWorldRays';
import {cadCompileWorldVolume} from './cadWorldVolume';
import {cadLightColor} from './cadLightColor';
import {cadIndexLightLinks, type CadLightLinkMasks} from './cadLightLinks';
import {CadPathTraceError,cadPathTraceCamera,type CadPathTraceOptions,type CadPathTraceScene} from './cadPathTraceTypes';
import {cadFaceAssignments} from '../modeling/cadModelFaceMaterials';
import {cadFaceAtTriangle} from '#shared/cad-model-preview';
import {cadAreaLightBeam, cadAreaLightProfile, cadLightIes, cadLightRenderIntensity, cadLightSourceSize, type CadLightVector, type CadSceneLight} from './cadSceneLighting';
import {cadSubsurfaceRadius} from '../materials/cadPrincipledMaterial';
import {cadPackIesProfiles,type CadIesProfile} from './cadIesProfile';

const wasmUrl = new URL('./cadPathTracer.wasm', import.meta.url);
const absent = CAD_SHADER_ABSENT;
const radians = Math.PI / 180;
// Section IDs and record strides are the binary interface in cad_path_tracer.h.
const sections = {frame: 0, vertices: 1, faces: 2, materials: 3, lights: 4, textures: 5, pixels: 6, instructions: 7, world: 8, film: 9, links: 10, ies: 11, lightGroups: 12};
const diskWords=4+3*cadWorldRays.length;
const diskStart=24+cadWorldRays.length;
const worldVolumeWord=diskStart+diskWords*CAD_WORLD_SKY_LIMIT;
const frameWords=worldVolumeWord+1;
const materialMaps = 37;
const materialImages = materialMaps + cadMaterialChannels.length;
const materialGraph = materialImages + CAD_SHADER_TEXTURE_LIMIT;
const materialOutputs = materialGraph + 2;
const materialFlags = materialOutputs + cadShaderOutputOrder.length;
const materialClosures = materialFlags + 2;
const materialVolume = materialClosures + CAD_SHADER_CLOSURE_STRIDE * CAD_SHADER_CLOSURE_LIMIT;
const stride = {vertex: 6, face: 7, material: materialVolume + 2 + CAD_VOLUME_CLOSURE_STRIDE * CAD_SHADER_CLOSURE_LIMIT,
  light: 30, texture: 4, instruction: 8};
const lightKinds = {point: 0, sun: 1, spot: 2, area: 3};
const lightFlags = {round:1, normalize:2, worldSun:4};

type TracerExports = {
  memory: WebAssembly.Memory;
  cad_trace_abi(): number;
  cad_trace_allocate(vertices: number, faces: number, materials: number, lights: number, textures: number, textureBytes: number,
    operations: number, worldWidth: number, worldHeight: number, width: number, height: number, denoise: number, linkProfiles: number,
    iesWords: number, worldPlanes: number, adaptive: number, lightGroups:number): number;
  cad_trace_buffer(section: number): number;
  cad_trace_build(): number;
  cad_trace_render_rows(sample: number, bounces: number, first: number, count: number): number;
  cad_trace_denoise(): number;
  cad_trace_denoise_group(group:number):number;
  cad_trace_samples_traced(): number;
  cad_trace_active_pixels(): number;
};

type RenderMaterial = {
  surface: CadMaterialSurface;
  maps: readonly number[];
  graph?: CadShaderProgram;
  graphImages?: readonly number[];
  pattern?: boolean;
};

async function loadTracer() {
  try {
    const bytes = await loadStaticBinaryAsset(wasmUrl, 'application/wasm');
    const {instance} = await WebAssembly.instantiate(bytes, {math: {pow: Math.pow, exp: Math.exp, log: Math.log}});
    const functions = instance.exports as unknown as TracerExports;
    if (functions.cad_trace_abi() !== 26) throw new CadPathTraceError('engine');
    return functions;
  } catch { throw new CadPathTraceError('engine'); }
}

function packedLights(scene:CadPathTraceScene, environment?:CadEnvironmentPixels) {
  const origin = new Vector3(...scene.origin);
  const encode = (kind: CadSceneLight['kind'], position: Vector3, direction: Vector3, right: Vector3, up: Vector3, color: Color,
    intensity: number, range: number, outer: number, inner: number, width: number, height: number, shadow: boolean,
    links?: Pick<CadSceneLight,'receivers'|'blockers'>, flags = 0, size = 0, ies?: CadIesProfile, worldDisk = absent,
    beam: readonly [number,number] = [0,1],group?:string) => ({
    values: [...position.toArray(), ...direction.toArray(), ...right.toArray(), ...up.toArray(), ...color.toArray(), intensity, range, outer, inner, width, height],
    kind: lightKinds[kind], shadow, flags, size, ies, worldDisk, beam, group, receivers:links?.receivers, blockers:links?.blockers,
  });
  const studio = (axis: CadLightVector, rgb: number, power: number) => encode('sun', new Vector3(), new Vector3(...axis).normalize(),
    new Vector3(), new Vector3(), new Color(rgb), power, 0, 0, 0, 0, 0, true);
  const output = scene.lighting.lights.flatMap(light => {
    const power = cadLightRenderIntensity(light);
    if (!light.enabled || power <= 0) return [];
    const angles = light.rotation ?? [0, 0, 0];
    const orientation = new Quaternion().setFromEuler(new Euler(angles[0] * radians, angles[1] * radians, angles[2] * radians, 'ZYX'));
    const angle = light.kind === 'spot' ? light.angle * radians / 2 : 0;
    const area = light.kind === 'area' ? cadAreaLightProfile(light) : undefined;
    const flags = (area?.round ? lightFlags.round : 0) | (light.kind === 'area' && light.normalize ? lightFlags.normalize : 0);
    return [encode(light.kind, new Vector3(...light.position).sub(origin), new Vector3(0, 0, -1).applyQuaternion(orientation),
      new Vector3(1, 0, 0).applyQuaternion(orientation), new Vector3(0, 1, 0).applyQuaternion(orientation), cadLightColor(new Color(), light),
      power, 'distance' in light ? light.distance : 0, Math.cos(angle), Math.cos(angle * (light.kind === 'spot' ? 1 - light.blend : 1)),
      area?.width ?? 0, area?.height ?? 0, light.shadow, light, flags, cadLightSourceSize(light),cadLightIes(light),absent,
      area ? cadAreaLightBeam(area.spread) : undefined,light.group)];
  });
  if (scene.lighting.key > 0) output.push(studio([-7, 8, -15], 0xfff7ea, scene.lighting.key));
  if (scene.lighting.fill > 0) output.push(studio([8, -5, -8], 0xe6efff, scene.lighting.fill));
  for(const sun of cadWorldSuns(scene.lighting.world,environment,'sampling'))
    output.push(encode('sun',new Vector3(),new Vector3(...sun.direction).negate(),new Vector3(),new Vector3(),
      new Color(...sun.color),sun.intensity,0,0,0,0,0,true,undefined,lightFlags.worldSun,sun.radius,undefined,sun.disk));
  return output;
}

function packLinkProfiles(scene: CadPathTraceScene, lights: ReturnType<typeof packedLights>) {
  const index = cadIndexLightLinks(lights);
  const profiles: CadLightLinkMasks[] = [];
  const slots = new Map<string, number>();
  const meshProfiles = index ? scene.meshes.map(mesh => {
    const masks = index.masks(mesh.lightObjectId ?? mesh.id);
    const key = `${masks.receivers}:${masks.blockers}`;
    const prior = slots.get(key);
    if (prior !== undefined) return prior;
    const slot = profiles.length;
    profiles.push(masks);
    slots.set(key, slot);
    return slot;
  }) : [];
  return {profiles, meshProfiles};
}

async function prepareMaterials(scene: CadPathTraceScene) {
  const textures: CadMaterialPixels[] = [];
  const textureIds = new Map<string, number>();
  const finishes: RenderMaterial[] = [];
  const finishIds = new Map<string, number>();
  const faceMaterials: {base:number;overrides:Map<number,number>}[] = [];
  const library = scene.library;
  async function texture(id: string | undefined) {
    const item = id ? library?.images[id] : undefined;
    if (!item) return absent;
    const known = textureIds.get(item.id);
    if (known !== undefined) return known;
    let pixels: CadMaterialPixels;
    try { pixels = await cadMaterialPixels(item); } catch { throw new CadPathTraceError('asset'); }
    const index = textures.length;
    textureIds.set(item.id, index);
    textures.push(pixels);
    return index;
  }
  async function finish(assignment: CadObjectMaterial | undefined, opacity: number): Promise<RenderMaterial> {
    if (assignment && 'materialId' in assignment) {
      const named = library?.materials[assignment.materialId];
      if (!named) throw new CadPathTraceError('scene');
      const maps: number[] = [];
      for (const channel of cadMaterialChannels) maps.push(await texture(named.maps[channel]));
      const graph = cadCompileShaderGraph(named.graph);
      const graphImages: number[] = [];
      for (const item of graph?.textures ?? []) graphImages.push(await texture(item.id));
      return {surface: named.surface, maps, graph, graphImages};
    }
    const maps: number[] = cadMaterialChannels.map(() => absent);
    if (assignment) {
      const preset = cadMaterialPresets[assignment.preset];
      const pattern = assignment.preset !== 'glass';
      if (pattern) {
        const key = `pattern-${assignment.preset}`;
        const known = textureIds.get(key);
        if (known === undefined) {
          maps[0] = textures.length;
          textureIds.set(key, maps[0]);
          textures.push(cadArchitecturalTexturePixels(assignment.preset));
        } else maps[0] = known;
      }
      return {maps, pattern, surface: {color: assignment.tint ?? preset.color, opacity: preset.opacity, metallic: preset.metalness,
        roughness: preset.roughness, repeatMetres: preset.repeatMetres * assignment.scale, normalStrength: 1}};
    }
    return {maps, surface: {color: '#e9e5dd', opacity, metallic: 0, roughness: .95, repeatMetres: 1, normalStrength: 1}};
  }
  async function indexFor(assignment:CadObjectMaterial|undefined,opacity:number) {
    const key = assignment ? JSON.stringify(assignment) : String(opacity);
    let index = finishIds.get(key);
    if (index === undefined) {
      index = finishes.length;
      finishes.push(await finish(assignment, opacity));
      finishIds.set(key, index);
    }
    return index;
  }
  for(const mesh of scene.meshes){
    const base=await indexFor(scene.assignments?.[mesh.id],mesh.opacity);
    const overrides=new Map<number,number>();
    const entries=cadFaceAssignments(scene.faceMaterials?.[mesh.id],mesh.faceLayout);
    for(const [face,materialId] of Object.entries(entries??{})){
      overrides.set(Number(face),await indexFor({materialId},mesh.opacity));
    }
    faceMaterials.push({base,overrides});
  }
  return {textures, finishes, faceMaterials};
}

function packGeometry(scene: CadPathTraceScene, faceMaterials: readonly {base:number;overrides:ReadonlyMap<number,number>}[],
  meshProfiles: readonly number[], vertices: Float32Array, faces: Uint32Array) {
  let vertex = 0, face = 0;
  const [ox, oy, oz] = scene.origin;
  for (const [meshIndex, mesh] of scene.meshes.entries()) {
    const {positions, normals, indices, world: m, normalMatrix: n, first, count} = mesh;
    const reverse = new Matrix4().fromArray(m).determinant() < 0;
    for (let source = 0, out = vertex * stride.vertex; source < positions.length; source += 3, out += stride.vertex) {
      const x = positions[source], y = positions[source + 1], z = positions[source + 2];
      vertices[out] = m[0] * x + m[4] * y + m[8] * z + m[12] - ox;
      vertices[out + 1] = m[1] * x + m[5] * y + m[9] * z + m[13] - oy;
      vertices[out + 2] = m[2] * x + m[6] * y + m[10] * z + m[14] - oz;
      const nx = normals?.[source] ?? 0, ny = normals?.[source + 1] ?? 0, nz = normals?.[source + 2] ?? 0;
      const tx = n[0] * nx + n[3] * ny + n[6] * nz, ty = n[1] * nx + n[4] * ny + n[7] * nz, tz = n[2] * nx + n[5] * ny + n[8] * nz;
      const length = Math.hypot(tx, ty, tz) || 1;
      vertices[out + 3] = tx / length; vertices[out + 4] = ty / length; vertices[out + 5] = tz / length;
    }
    const {base,overrides}=faceMaterials[meshIndex];
    const layout=overrides.size?mesh.faceLayout:undefined;
    let ordinal=layout?cadFaceAtTriangle(layout,first/3)??0:0;
    let material=overrides.get(ordinal)??base;
    for (let index = first; index < first + count; index += 3) {
      if(layout&&index===layout.ends[ordinal]!*3)material=overrides.get(++ordinal)??base;
      const out = face++ * stride.face;
      const a = indices?.[index] ?? index, b = indices?.[index + 1] ?? index + 1, c = indices?.[index + 2] ?? index + 2;
      faces[out] = vertex + a;
      faces[out + 1] = vertex + (reverse ? c : b);
      faces[out + 2] = vertex + (reverse ? b : c);
      faces[out + 3] = material;
      faces[out + 4] = meshProfiles[meshIndex] ?? 0;
      faces[out + 5] = meshIndex;
      faces[out + 6] = base;
    }
    vertex += positions.length / 3;
  }
}

function packMaterials(finishes: readonly RenderMaterial[], floats: Float32Array, words: Uint32Array, ops: Float32Array, opWords: Uint32Array) {
  let operation = 0;
  finishes.forEach(({surface, maps, graph, graphImages, pattern}, index) => {
    const at = index * stride.material;
    const layers = surface.principled ?? cadDefaultPrincipledMaterial;
    floats.set([...new Color(surface.color).toArray(), surface.roughness, surface.metallic, surface.opacity, surface.repeatMetres, surface.normalStrength], at);
    words[at + 8] = 0;
    floats.set([...new Color(layers.emissionColor).toArray(), layers.emissionStrength, layers.transmission, layers.ior, layers.thickness,
      ...new Color(layers.attenuationColor).toArray(), layers.attenuationDistance, layers.coat, layers.coatRoughness,
      ...new Color(layers.sheenColor).toArray(), layers.sheen, layers.sheenRoughness, layers.specularIntensity,
      layers.anisotropy??0,layers.anisotropyRotation??0,layers.filmThickness??0,layers.filmIor??1.33,
      layers.subsurfaceWeight??0,layers.subsurfaceScale??.01,...(layers.subsurfaceRadius??cadSubsurfaceRadius)], at + 9);
    words.set(maps, at + materialMaps);
    words.fill(absent, at + materialImages, at + materialGraph);
    if (graphImages) words.set(graphImages, at + materialImages);
    words[at + materialGraph] = operation;
    words[at + materialGraph + 1] = graph?.instructions.length ?? 0;
    words.fill(absent, at + materialOutputs, at + materialFlags);
    words[at + materialFlags] = (pattern ? 1 : 0) | (graph?.closures ? 2 : 0) | (graph?.volume ? 4 : 0);
    words[at + materialFlags + 1] = graph?.closures?.length ?? 0;
    words[at + materialVolume] = graph?.volume?.closures.length ?? 0;
    words[at + materialVolume + 1] = graph?.volume?.flags ?? 0;
    if (!graph) return;
    words.set(graph.outputs, at + materialOutputs);
    if (graph.closures) cadWriteShaderClosures(graph.closures, words, at + materialClosures);
    if (graph.volume) cadWriteVolumeClosures(graph.volume.closures, words, at + materialVolume + 2);
    cadWriteShaderInstructions(graph, opWords, ops, operation);
    operation += graph.instructions.length;
  });
}

export async function prepareCadPathTracer(scene: CadPathTraceScene, options: CadPathTraceOptions) {
  const world = scene.lighting.world;
  let sky: CadEnvironmentPixels | undefined;
  try {
    if(world?.graph)sky=await cadBuildWorldPixels({graph:world.graph});
    else if(world?.sky)sky=await cadBuildWorldPixels({sky:cadSkyParameters(world.sky)});
    else if(world?.image)sky=await cadEnvironmentPixels(world.image);
  } catch {throw new CadPathTraceError('asset');}
  const [functions, {textures, finishes, faceMaterials}] = await Promise.all([loadTracer(), prepareMaterials(scene)]);
  const worldVolume=cadCompileWorldVolume(world?.graph);
  const worldVolumeSlot=worldVolume?finishes.push({surface:cadDefaultMaterialSurface,maps:cadMaterialChannels.map(()=>absent),
    graph:worldVolume,graphImages:[]}):0;
  const lights = packedLights(scene,sky);
  const lightGroups = options.lightGroupPasses ? [...new Set(lights.flatMap(light=>light.group?[light.group]:[]))] : [];
  const groupIndex=new Map(lightGroups.map((group,index)=>[group,index+1]));
  const photometry = cadPackIesProfiles(lights.flatMap(light => light.ies ? [light.ies] : []));
  const {profiles,meshProfiles} = packLinkProfiles(scene,lights);
  const textureBytes = textures.reduce((size, texture) => size + texture.rgba.byteLength, 0);
  const operations = finishes.reduce((count, finish) => count + (finish.graph?.instructions.length ?? 0), 0);
  const planes=sky?.views?.planes??(sky?[sky.data]:[]);
  if (!functions.cad_trace_allocate(scene.vertices, scene.faces, finishes.length, lights.length, textures.length, textureBytes, operations,
    sky?.width ?? 0, sky?.height ?? 0, options.width, options.height, Number(options.denoise), profiles.length,photometry.words.length,
    planes.length||1,Number(Boolean(options.adaptive)),lightGroups.length)) throw new CadPathTraceError('limit');
  const memory = functions.memory.buffer;
  const f32 = (section: number, length: number) => new Float32Array(memory, functions.cad_trace_buffer(section), length);
  const u32 = (section: number, length: number) => new Uint32Array(memory, functions.cad_trace_buffer(section), length);
  packGeometry(scene, faceMaterials, meshProfiles, f32(sections.vertices, scene.vertices * stride.vertex), u32(sections.faces, scene.faces * stride.face));
  if (profiles.length) {
    const words = u32(sections.links, 4 * profiles.length);
    profiles.forEach(({receivers,blockers},index) => words.set([...receivers,...blockers],4 * index));
  }
  packMaterials(finishes, f32(sections.materials, finishes.length * stride.material), u32(sections.materials, finishes.length * stride.material),
    f32(sections.instructions, operations * stride.instruction), u32(sections.instructions, operations * stride.instruction));

  const lightFloats = f32(sections.lights, lights.length * stride.light), lightWords = u32(sections.lights, lightFloats.length);
  lights.forEach((light, index) => {
    const offset = index * stride.light;
    lightFloats.set(light.values, offset);
    lightWords[offset + 21] = light.kind;
    lightWords[offset + 22] = Number(light.shadow);
    lightWords[offset + 23] = light.flags;
    lightFloats[offset + 24] = light.size;
    lightWords[offset + 25] = light.ies ? photometry.offsets.get(light.ies.source)! : absent;
    lightWords[offset + 26] = light.worldDisk;
    lightFloats.set(light.beam, offset + 27);
    lightWords[offset + 29] = light.group ? groupIndex.get(light.group)??0 : 0;
  });
  if (photometry.words.length) f32(sections.ies,photometry.words.length).set(photometry.words);
  const pixels = new Uint8Array(memory, functions.cad_trace_buffer(sections.pixels), textureBytes);
  const textureWords = u32(sections.textures, textures.length * stride.texture);
  let offset = 0;
  textures.forEach((texture, index) => {
    textureWords.set([offset, texture.width, texture.height, Number(texture.rgba instanceof Float32Array)], index * stride.texture);
    pixels.set(cadMaterialPixelBytes(texture), offset);
    offset += texture.rgba.byteLength;
  });
  if (sky) {
    const worldPixels=new Uint16Array(memory,functions.cad_trace_buffer(sections.world),sky.data.length*planes.length);
    planes.forEach((plane,index)=>worldPixels.set(plane,index*sky.data.length));
  }

  const camera = cadPathTraceCamera(scene,options);
  const orientation = new Quaternion(...camera.orientation);
  const orthographic = camera.projection === 'orthographic';
  const rotation = (world?.rotation ?? 0) * radians;
  const frame=f32(sections.frame,frameWords);
  frame.set([...new Vector3(...camera.position).sub(new Vector3(...scene.origin)).toArray(),
    ...new Vector3(0, 0, -1).applyQuaternion(orientation).toArray(), ...new Vector3(1, 0, 0).applyQuaternion(orientation).toArray(),
    ...new Vector3(0, 1, 0).applyQuaternion(orientation).toArray(), ...scene.origin,
    orthographic ? camera.frameHeight / 2 : Math.tan(camera.fov * radians / 2), scene.lighting.ambient, world?.intensity ?? 0,
    Math.cos(rotation), Math.sin(rotation)]);
  const disks=world?.graph?cadGraphWorldDisks(world,sky):[];
  u32(sections.frame,frameWords).set([Number(orthographic),Number(world?.background??false),Number(Boolean(world?.graph)),
    disks.length,...cadWorldRays.map(ray=>sky?.views?.byRay[ray]??0)],20);
  disks.forEach(({direction,irradiance,radius},index)=>
    frame.set([...direction,radius,...irradiance.flat()],diskStart+index*diskWords));
  u32(sections.frame,frameWords)[worldVolumeWord]=worldVolumeSlot;
  if (!functions.cad_trace_build()) throw new CadPathTraceError('scene');

  const channels=options.width*options.height*3;
  const film=f32(sections.film,channels);
  return {
    film,
    averageSamples:()=>functions.cad_trace_samples_traced()/(options.width*options.height),
    activePixels:()=>functions.cad_trace_active_pixels(),
    lightGroups(scale:number,beauty:Float32Array) {
      if(!lightGroups.length)return;
      const passData=f32(sections.lightGroups,channels*lightGroups.length);
      const ungrouped=beauty.slice();
      const groups=lightGroups.map((name,index)=>{
        let pass:Float32Array<ArrayBuffer>;
        if(options.denoise){
          const address=functions.cad_trace_denoise_group(index);
          if(!address)throw new CadPathTraceError('engine');
          pass=new Float32Array(memory,address,channels).slice();
        }else pass=passData.slice(index*channels,(index+1)*channels);
        for(let at=0;at<channels;++at)ungrouped[at]-=pass[at];
        return {name,film:pass};
      });
      return {ungrouped,groups,scale};
    },
    render(sample: number, first: number, count: number) {
      if (!functions.cad_trace_render_rows(sample, options.bounces, first, count)) throw new CadPathTraceError('engine');
    },
    denoise() {
      const address = functions.cad_trace_denoise();
      if (!address) throw new CadPathTraceError('engine');
      return new Float32Array(memory, address, options.width * options.height * 3);
    },
  };
}
