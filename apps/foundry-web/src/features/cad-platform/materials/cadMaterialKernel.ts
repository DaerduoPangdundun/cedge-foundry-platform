import wasmUrl from './cadMaterialKernel.wasm?url&no-inline';
import {loadStaticBinaryAsset} from '../../../shared/api';
import {cadMaterialChannels, type CadMaterialChannelsOf, type CadMaterialSurface} from './cadMaterialLibrary';
import {cadSubsurfaceRadius} from './cadPrincipledMaterial';
import {cadMaterialPixelBytes, type CadMaterialPixels} from './cadMaterialImages';
import {CAD_SHADER_ABSENT, CAD_SHADER_CLOSURE_STRIDE, CAD_VOLUME_CLOSURE_STRIDE, cadWriteShaderClosures, cadWriteShaderInstructions,
  cadWriteVolumeClosures, type CadDisplacementProgram, type CadShaderProgram} from './cadShaderProgram';

type CadMaterialExports = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  cad_material_abi(): number;
  cad_material_compile(rgb: number, roughness: number, metallic: number, opacity: number, repeat: number, normal: number, channels: number): number;
  cad_material_compile_layers(emissionRGB: number, emissionStrength: number, transmission: number, ior: number, thickness: number,
    attenuationRGB: number, attenuationDistance: number, coat: number, coatRoughness: number, sheenRGB: number, sheen: number,
    sheenRoughness: number, specularIntensity: number, anisotropy: number, anisotropyRotation: number,filmThickness:number,filmIor:number,
    subsurfaceWeight:number,subsurfaceScale:number,radiusRed:number,radiusGreen:number,radiusBlue:number): number;
  cad_material_texture_buffer(bytes: number): number;
  cad_material_bind(channel: number, width: number, height: number, format: number, offset: number): number;
  cad_material_graph_program(): number;
  cad_material_graph_outputs(): number;
  cad_material_graph_activate(count: number, imageCount: number): number;
  cad_material_graph_closures(): number;
  cad_material_graph_activate_composition(count: number, imageCount: number, closureCount: number): number;
  cad_material_graph_volume(): number;
  cad_material_graph_activate_volume(count:number, imageCount:number, closureCount:number, volumeCount:number, flags:number, composed:number): number;
  cad_material_displacement_prepare(count:number,imageCount:number,offset:number,normal:number,mode:number): number;
  cad_material_displacement_buffer(): number;
  cad_material_displace(count:number,repeatMetres:number): number;
  cad_material_preview(size: number, yawCos: number, yawSin: number, pitchCos: number, pitchSin: number): number;
};
type LinearRGB = readonly [number, number, number];
export type CadCompiledMaterialLayers = Readonly<{
  emissionColor: LinearRGB; emissionStrength: number;
  transmission: number; ior: number; thickness: number;
  attenuationColor: LinearRGB; attenuationDistance: number;
  coat: number; coatRoughness: number;
  sheenColor: LinearRGB; sheen: number; sheenRoughness: number;
  specularIntensity: number;
  anisotropy: number;
  anisotropyRotation: number;
  filmThickness: number;
  filmIor: number;
  subsurfaceWeight?:number;
  subsurfaceScale?:number;
  subsurfaceRadius?:LinearRGB;
}>;
export type CadCompiledMaterialSurface = Readonly<{
  color: LinearRGB;
  roughness: number;
  metallic: number;
  opacity: number;
  repeatMetres: number;
  normalStrength: number;
  channelMask: number;
  principled?: CadCompiledMaterialLayers;
}>;

export class CadMaterialKernel {
  private bound: readonly (CadMaterialPixels | undefined)[] = [];

  constructor(private readonly wasm: CadMaterialExports) {
    if (wasm.cad_material_abi() !== 15) throw Error('Unsupported CAD material kernel ABI.');
  }

  compile(surface: CadMaterialSurface, channels: CadMaterialChannelsOf<unknown>): CadCompiledMaterialSurface {
    const mask = cadMaterialChannels.reduce((bits, channel, index) => channels[channel] ? bits | (1 << index) : bits, 0);
    const pointer = this.wasm.cad_material_compile(Number.parseInt(surface.color.slice(1), 16), surface.roughness,
      surface.metallic, surface.opacity, surface.repeatMetres, surface.normalStrength, mask);
    if (!pointer) throw Error('Invalid CAD material surface.');
    const values = new Float32Array(this.wasm.memory.buffer, pointer, 8);
    const channelMask = new Uint32Array(this.wasm.memory.buffer, pointer + values.byteLength, 1)[0];
    const configuration = surface.principled;
    let principled: CadCompiledMaterialLayers | undefined;
    if (configuration) {
      const rgb = (hex: string) => Number.parseInt(hex.slice(1), 16);
      const offset = this.wasm.cad_material_compile_layers(rgb(configuration.emissionColor),configuration.emissionStrength,
        configuration.transmission,configuration.ior,configuration.thickness,rgb(configuration.attenuationColor),configuration.attenuationDistance,
        configuration.coat,configuration.coatRoughness,rgb(configuration.sheenColor),configuration.sheen,configuration.sheenRoughness,configuration.specularIntensity,
        configuration.anisotropy??0,configuration.anisotropyRotation??0,configuration.filmThickness??0,configuration.filmIor??1.33,
        configuration.subsurfaceWeight??0,configuration.subsurfaceScale??.01,...(configuration.subsurfaceRadius??cadSubsurfaceRadius));
      if (!offset) throw Error('Invalid CAD layered material.');
      const [er,eg,eb,emissionStrength,transmission,ior,thickness,ar,ag,ab,attenuationDistance,coat,coatRoughness,
        sr,sg,sb,sheen,sheenRoughness,specularIntensity,anisotropy,anisotropyRotation,filmThickness,filmIor,subsurfaceWeight,
        subsurfaceScale,radiusRed,radiusGreen,radiusBlue] = new Float32Array(this.wasm.memory.buffer,offset,28);
      principled={emissionColor:[er,eg,eb],emissionStrength,transmission,ior,thickness,attenuationColor:[ar,ag,ab],attenuationDistance,
        coat,coatRoughness,sheenColor:[sr,sg,sb],sheen,sheenRoughness,specularIntensity,anisotropy,anisotropyRotation,filmThickness,filmIor,
        subsurfaceWeight,subsurfaceScale,subsurfaceRadius:[radiusRed,radiusGreen,radiusBlue]};
    }
    return {color: [values[0], values[1], values[2]], roughness: values[3], metallic: values[4],
      opacity: values[5], repeatMetres: values[6], normalStrength: values[7], channelMask, principled};
  }

  private bindTextures(images: readonly (CadMaterialPixels | undefined)[]) {
    if (images.length === this.bound.length && images.every((image, index) => image === this.bound[index])) return;
    const offsets = new Map<CadMaterialPixels, number>();
    let bytes = 0;
    for (const image of images) {
      if (!image || offsets.has(image)) continue;
      offsets.set(image, bytes);
      bytes += image.rgba.byteLength;
    }
    const pointer = this.wasm.cad_material_texture_buffer(bytes);
    if (!pointer) throw Error('CAD material textures exceed the render buffer.');
    this.bound = [];
    const memory = new Uint8Array(this.wasm.memory.buffer, pointer, bytes);
    for (const [image, offset] of offsets) memory.set(cadMaterialPixelBytes(image), offset);
    images.forEach((image, index) => {
      if (image && !this.wasm.cad_material_bind(index, image.width, image.height,
        Number(image.rgba instanceof Float32Array), offsets.get(image)!)) throw Error('Invalid CAD material texture.');
    });
    this.bound = images;
  }

  private bindInstructions(program: Pick<CadShaderProgram,'instructions'>) {
    const dimensions=program.instructions.length*8;
    const offset=this.wasm.cad_material_graph_program(), memory=this.wasm.memory.buffer;
    const integers=new Uint32Array(memory,offset,dimensions), scalars=new Float32Array(memory,offset,dimensions);
    cadWriteShaderInstructions(program,integers,scalars);
  }

  prepareDisplacement(program:CadDisplacementProgram,images:readonly CadMaterialPixels[]) {
    this.bindTextures([...cadMaterialChannels.map(() => undefined), ...images]);
    this.bindInstructions(program);
    // CadMaterialDisplacementMode in cad_material_kernel.h.
    const mode=program.kind==='height'?0:program.space==='tangent'?2:1;
    const normal=program.kind==='height'?program.normal:CAD_SHADER_ABSENT;
    if (!this.wasm.cad_material_displacement_prepare(program.instructions.length,images.length,program.offset,normal,mode))
      throw Error('Invalid CAD displacement program.');
  }

  displace(positions:Float32Array,normals:Float32Array,offsets:Float32Array,first:number,end:number,repeatMetres:number) {
    const batch = 2048;
    const samples = new Float32Array(this.wasm.memory.buffer,this.wasm.cad_material_displacement_buffer(),batch*6);
    for (let start=first;start<end;start+=batch) {
      const count=Math.min(batch,end-start);
      for(let i=0;i<count;i++) {
        const source=(start+i)*3, sample=i*6;
        samples[sample]=positions[source]!; samples[sample+1]=positions[source+1]!; samples[sample+2]=positions[source+2]!;
        samples[sample+3]=normals[source]!; samples[sample+4]=normals[source+1]!; samples[sample+5]=normals[source+2]!;
      }
      if (!this.wasm.cad_material_displace(count,repeatMetres)) throw Error('CAD displacement exceeds the render mesh range.');
      for(let i=0;i<count;i++) {
        const target=(start+i)*4, sample=i*6;
        offsets[target]=samples[sample]!; offsets[target+1]=samples[sample+1]!;
        offsets[target+2]=samples[sample+2]!; offsets[target+3]=samples[sample+3]!;
      }
    }
  }

  private bindGraph(program: CadShaderProgram) {
    this.bindInstructions(program);
    const {closures, instructions, outputs, textures, volume}=program;
    let active: number;
    if (closures) {
      const table=new Uint32Array(this.wasm.memory.buffer,this.wasm.cad_material_graph_closures(),closures.length*CAD_SHADER_CLOSURE_STRIDE);
      cadWriteShaderClosures(closures,table);
    } else {
      new Uint32Array(this.wasm.memory.buffer,this.wasm.cad_material_graph_outputs(),outputs.length).set(outputs);
    }
    if (volume) {
      const table=new Uint32Array(this.wasm.memory.buffer,this.wasm.cad_material_graph_volume(),volume.closures.length*CAD_VOLUME_CLOSURE_STRIDE);
      cadWriteVolumeClosures(volume.closures,table);
      active=this.wasm.cad_material_graph_activate_volume(instructions.length,textures.length,closures?.length??0,
        volume.closures.length,volume.flags,Number(Boolean(closures)));
    } else if (closures) {
      active=this.wasm.cad_material_graph_activate_composition(instructions.length,textures.length,closures.length);
    } else {
      active=this.wasm.cad_material_graph_activate(instructions.length,textures.length);
    }
    if (!active) throw Error('Invalid CAD shader program.');
  }

  preview(surface: CadMaterialSurface, images: CadMaterialChannelsOf<CadMaterialPixels>, size: number, yaw: number, pitch: number,
    program?:CadShaderProgram, graphImages:readonly (CadMaterialPixels | undefined)[] = []) {
    this.compile(surface, images);
    this.bindTextures([...cadMaterialChannels.map(channel => images[channel]), ...graphImages]);
    if(program)this.bindGraph(program);
    const pointer = this.wasm.cad_material_preview(size, Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch));
    if (!pointer) throw Error('Invalid CAD material preview.');
    return new Uint8ClampedArray(new Uint8Array(this.wasm.memory.buffer, pointer, size * size * 4));
  }
}

let kernel: Promise<CadMaterialKernel> | undefined;

export function cadLoadMaterialKernel() {
  kernel ??= (async () => {
    const bytes = await loadStaticBinaryAsset(wasmUrl, 'application/wasm');
    const {instance} = await WebAssembly.instantiate(bytes,{math:{exp:Math.exp,pow:Math.pow}});
    return new CadMaterialKernel(instance.exports as CadMaterialExports);
  })().catch(cause => {kernel = undefined; throw cause;});
  return kernel;
}
