import * as THREE from 'three';
import {cadMaterialChannels, type CadMaterialChannelsOf} from '../materials/cadMaterialLibrary';
import type {CadMaterialPixels} from '../materials/cadMaterialImages';
import type {CadCompiledMaterialSurface} from '../materials/cadMaterialKernel';
import {cadDefaultPrincipledMaterial,cadSubsurfaceRadius} from '../materials/cadPrincipledMaterial';
import {cadSubsurfaceSetup,cadViewportSubsurfaceLighting} from './cadViewportSubsurface';
import {cadVolumeFlags,type CadShaderProgram} from '../materials/cadShaderProgram';
import {cadShaderGraphGlsl, type CadShaderGlslValues} from './cadShaderGraphGlsl';
import {cadViewportShaderComposition} from './cadViewportShaderComposition';
import {cadAnisotropicFinish,cadAnisotropicLighting,cadAnisotropyUniforms} from './cadViewportAnisotropy';
import {cadThinFilmLighting,cadThinFilmSetup,cadThinFilmTransmission} from './cadViewportThinFilm';

export type CadViewportVolumeMaterial = {
  program: CadShaderProgram;
  textures: readonly (THREE.Texture | undefined)[];
  repeatMetres: number;
};

const volumeMaterials = new WeakMap<THREE.Material, CadViewportVolumeMaterial>();

export function cadViewportVolumeMaterial(material: THREE.Material): CadViewportVolumeMaterial | undefined {
  return volumeMaterials.get(material);
}

export function cadViewportImageTexture(pixels: CadMaterialPixels, color: boolean, floatTextureLinear: boolean) {
  const floating = pixels.rgba instanceof Float32Array;
  const texture = new THREE.DataTexture(pixels.rgba, pixels.width, pixels.height, THREE.RGBAFormat,
    floating ? THREE.FloatType : THREE.UnsignedByteType);
  texture.colorSpace = color && !floating ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = !floating;
  texture.minFilter = !floating ? THREE.LinearMipmapLinearFilter : floatTextureLinear ? THREE.LinearFilter : THREE.NearestFilter;
  texture.magFilter = !floating || floatTextureLinear ? THREE.LinearFilter : THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A small neutral studio environment for reflections on authored CAD surfaces. */
export function cadViewportMaterialStudio() {
  const width = 128, height = 64;
  const values = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; ++row) {
    const latitude = (row / height - .5) * Math.PI;
    for (let column = 0; column < width; ++column) {
      const longitude = (column / width - .5) * Math.PI * 2;
      const z = Math.cos(latitude) * Math.sin(longitude);
      const sky = Math.max(z, 0);
      const window = Math.max(0, 1 - 2.8 * Math.abs(latitude - .26)) * Math.max(0, 1 - 1.5 * Math.abs(longitude - 1.1));
      const light = .22 + .20 * sky + .53 * window;
      values.set([light * 255, light * 248, light * 241, 255], (row * width + column) * 4);
    }
  }
  const texture = new THREE.DataTexture(values, width, height);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function cadCreateViewportNamedMaterial(surface: CadCompiledMaterialSurface, maps: CadMaterialChannelsOf<THREE.Texture>, studio: THREE.Texture | null,
  graph?:{program:CadShaderProgram;textures:readonly (THREE.Texture|undefined)[]}) {
  const volume = graph?.program.volume && {...graph, repeatMetres:surface.repeatMetres};
  if(volume&&(volume.program.volume!.flags&cadVolumeFlags.only)){
    const boundary = new THREE.MeshStandardMaterial({
      color:new THREE.Color(...surface.color),roughness:1,side:THREE.FrontSide,transparent:true,opacity:.12,depthWrite:false,
    });
    volumeMaterials.set(boundary,volume);
    return boundary;
  }
  const present=graph?.textures.map(Boolean);
  const shaderGraph=graph&&present?cadShaderGraphGlsl(graph.program,present):undefined;
  const graphOutput=shaderGraph?.values, closures=shaderGraph?.closures;
  const hasPrincipled=!closures||closures.some(({kind})=>kind==='principled');
  const hasOutput=(socket:keyof CadShaderGlslValues)=>Boolean(graphOutput?.[socket]||closures?.some(({values})=>values[socket]));
  const hasTransparentShader=Boolean(closures?.some(({kind})=>kind==='transparent'));
  const needsTransmission=hasTransparentShader||hasOutput('transmission')||closures?.some(({kind})=>kind==='glass');
  const transparent=hasTransparentShader||(hasPrincipled&&(surface.opacity<1||Boolean(maps.opacity)||hasOutput('opacity')));
  const common: THREE.MeshStandardMaterialParameters = {
    color: new THREE.Color(...surface.color), roughness: surface.roughness, metalness: surface.metallic,
    opacity: surface.opacity, side: THREE.DoubleSide, transparent, depthWrite: !transparent, forceSinglePass: true,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, envMap: studio, envMapIntensity: studio ? .72 : 1,
  };
  const layers=surface.principled, defaults=cadDefaultPrincipledMaterial;
  const subsurface=hasPrincipled ? layers?.subsurfaceWeight??0 : 0;
  const anisotropic=hasOutput('anisotropy')||(hasPrincipled&&Boolean(layers?.anisotropy));
  const iridescent=hasOutput('filmThickness')||(hasPrincipled&&Boolean(layers?.filmThickness));
  const rgb=(value?:readonly [number,number,number])=>value?new THREE.Color(...value):new THREE.Color(1,1,1);
  const material=layers||graphOutput?new THREE.MeshPhysicalMaterial({...common,
    emissive:rgb(layers?.emissionColor), emissiveIntensity:layers?.emissionStrength??defaults.emissionStrength,
    transmission:needsTransmission?1:hasPrincipled?(layers?.transmission??defaults.transmission):0,
    ior:layers?.ior??defaults.ior, thickness:layers?.thickness??defaults.thickness,
    attenuationColor:rgb(layers?.attenuationColor), attenuationDistance:layers?.attenuationDistance??defaults.attenuationDistance,
    clearcoat:hasOutput('coat')?1:hasPrincipled?(layers?.coat??defaults.coat):0,
    clearcoatRoughness:layers?.coatRoughness??defaults.coatRoughness,
    sheen:hasOutput('sheen')?1:hasPrincipled?(layers?.sheen??defaults.sheen):0,
    sheenColor:rgb(layers?.sheenColor), sheenRoughness:layers?.sheenRoughness??defaults.sheenRoughness,
    specularIntensity:layers?.specularIntensity??defaults.specularIntensity,
    anisotropy:Number(anisotropic),
    iridescence:Number(iridescent),iridescenceIOR:layers?.filmIor??1.33,
    iridescenceThicknessRange:[0,layers?.filmThickness??0],
  }):new THREE.MeshStandardMaterial(common);
  if (closures?.some(({kind})=>kind==='translucent')) material.userData.cadTranslucent=true;
  if (volume) volumeMaterials.set(material,volume);
  const channels = cadMaterialChannels.filter(channel => maps[channel]);
  if (!channels.length&&!shaderGraph&&!anisotropic&&!iridescent&&!subsurface) return material;
  const programKey=JSON.stringify([channels,graph?.program.instructions,graph?.program.outputs,graph?.program.closures,present,Boolean(subsurface)]);
  material.customProgramCacheKey = () => `cad-triplanar-pbr-${programKey}`;
  material.onBeforeCompile = shader => {
    if(subsurface){
      const thickness=Math.max(.0001,(layers?.thickness??.05)*.35);
      const radius=(layers?.subsurfaceRadius??cadSubsurfaceRadius).map(channel=>channel*(layers?.subsurfaceScale??.01));
      shader.uniforms.cadSubsurfaceWeight={value:subsurface};
      shader.uniforms.cadSubsurfaceTint={value:new THREE.Vector3().fromArray(radius.map(distance=>distance/(thickness+distance)))};
    }
    shader.uniforms.cadRepeat = {value: surface.repeatMetres};
    shader.uniforms.cadNormalStrength = {value: surface.normalStrength};
    for (const channel of channels) shader.uniforms[`cad_${channel}`] = {value: maps[channel]};
    graph?.textures.forEach((texture,index)=>{if(texture)shader.uniforms[`cadGraphImage_${index}`]={value:texture};});
    shader.uniforms.cadGraphEmissionColor={value:rgb(layers?.emissionColor)};
    shader.uniforms.cadGraphEmissionStrength={value:layers?.emissionStrength??defaults.emissionStrength};
    shader.uniforms.cadGraphSheenColor={value:rgb(layers?.sheenColor)};
    shader.uniforms.cadGraphSheen={value:layers?.sheen??defaults.sheen};
    shader.uniforms.cadGraphCoat={value:layers?.coat??defaults.coat};
    shader.uniforms.cadGraphTransmission={value:layers?.transmission??defaults.transmission};
    if(anisotropic){
      shader.uniforms.cadGraphAnisotropy={value:layers?.anisotropy??0};
      shader.uniforms.cadGraphAnisotropyRotation={value:layers?.anisotropyRotation??0};
    }

    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCadMaterialWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCadMaterialWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vCadMaterialWorld;
      uniform float cadRepeat;
      uniform float cadNormalStrength;
      ${anisotropic?cadAnisotropyUniforms:''}
      ${channels.map(channel => `uniform sampler2D cad_${channel};`).join('\n')}
      ${shaderGraph?`${shaderGraph.common}
      uniform vec3 cadGraphEmissionColor;
      uniform float cadGraphEmissionStrength;
      uniform vec3 cadGraphSheenColor;
      uniform float cadGraphSheen;
      uniform float cadGraphCoat;
      uniform float cadGraphTransmission;`:''}
      vec3 cadTileSample(sampler2D image, vec3 p, vec3 weight) {
        return texture2D(image, p.yz).rgb * weight.x
             + texture2D(image, p.xz).rgb * weight.y
             + texture2D(image, p.xy).rgb * weight.z;
      }
      vec2 cadNormalSlope(sampler2D image, vec2 p) {
        vec3 n = texture2D(image, p).rgb * 2.0 - 1.0;
        return n.xy / max(n.z, 0.2);
      }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 cadPosition = vCadMaterialWorld / cadRepeat;
        vec3 cadAxis = normalize(cross(dFdx(vCadMaterialWorld), dFdy(vCadMaterialWorld)));
        vec3 cadWeights = pow(abs(cadAxis), vec3(8.0));
        cadWeights /= max(dot(cadWeights, vec3(1.0)), 0.00001);
        ${shaderGraph?.declarations??''}
        ${graphOutput?.baseColor?`diffuseColor.rgb=clamp(${graphOutput.baseColor}.rgb,0.0,1.0);`:maps.baseColor?'diffuseColor.rgb *= clamp(cadTileSample(cad_baseColor, cadPosition, cadWeights),0.0,1.0);':''}`);
    if (graphOutput?.roughness) shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      `float roughnessFactor=clamp(${graphOutput.roughness}.x,0.0,1.0);`);
    else if (maps.roughness) shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      'float roughnessFactor = clamp(cadTileSample(cad_roughness, cadPosition, cadWeights).r,0.0,1.0);');
    if (graphOutput?.metallic) shader.fragmentShader=shader.fragmentShader.replace('#include <metalnessmap_fragment>',
      `float metalnessFactor=clamp(${graphOutput.metallic}.x,0.0,1.0);`);
    else if (maps.metallic) shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>',
      'float metalnessFactor = clamp(cadTileSample(cad_metallic, cadPosition, cadWeights).r,0.0,1.0);');
    if (graphOutput?.opacity) shader.fragmentShader=shader.fragmentShader.replace('#include <alphamap_fragment>',
      `diffuseColor.a=clamp(${graphOutput.opacity}.x,0.0,1.0);`);
    else if (maps.opacity) shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>',
      'diffuseColor.a *= clamp(cadTileSample(cad_opacity, cadPosition, cadWeights).r,0.0,1.0);');
    if (graphOutput?.normal) shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec3 cadGraphViewSlope=mat3(viewMatrix)*${graphOutput.normal}.xyz;
      normal=normalize(normal+cadGraphViewSlope-normal*dot(normal,cadGraphViewSlope));`);
    else if (maps.normal) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 cadSlope = vec3(0.0, cadNormalSlope(cad_normal, cadPosition.yz)) * cadWeights.x;
      vec2 cadY = cadNormalSlope(cad_normal, cadPosition.xz);
      cadSlope += vec3(cadY.x, 0.0, cadY.y) * cadWeights.y;
      cadSlope += vec3(cadNormalSlope(cad_normal, cadPosition.xy), 0.0) * cadWeights.z;
      vec3 cadViewSlope = mat3(viewMatrix) * cadSlope;
      normal = normalize(normal + (cadViewSlope - normal * dot(normal, cadViewSlope)) * cadNormalStrength);`);
    if(closures) {
      shader.fragmentShader=cadViewportShaderComposition(shader.fragmentShader,closures,Boolean(subsurface));
      if(anisotropic)shader.fragmentShader=cadAnisotropicLighting(shader.fragmentShader);
      if(iridescent)shader.fragmentShader=cadThinFilmLighting(shader.fragmentShader);
      if(subsurface)shader.fragmentShader=cadViewportSubsurfaceLighting(shader.fragmentShader);
      return;
    }
    if(!graphOutput&&!anisotropic&&!iridescent&&!subsurface)return;
    const scalar=(value:string|undefined,max:number,fallback:string)=>value?`clamp(${value}.x,0.0,${max.toFixed(1)})`:fallback;
    const vector=(value:string|undefined,fallback:string,upper=1)=>value?`clamp(${value}.rgb,0.0,${upper.toFixed(1)})`:fallback;
    if(graphOutput?.emissionColor||graphOutput?.emissionStrength)shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `totalEmissiveRadiance=${vector(graphOutput.emissionColor,'cadGraphEmissionColor',1e6)}*${scalar(graphOutput.emissionStrength,50,'cadGraphEmissionStrength')};`);
    let physical=THREE.ShaderChunk.lights_physical_fragment;
    if(graphOutput?.ior)physical=physical.replace('material.ior = ior;',`material.ior=clamp(${graphOutput.ior}.x,1.0,4.0);`);
    if(graphOutput?.coat)physical=physical.replace('material.clearcoat = clearcoat;',`material.clearcoat=${scalar(graphOutput.coat,1,'clearcoat')};`);
    if(graphOutput?.coatRoughness)physical=physical.replace('material.clearcoatRoughness = clearcoatRoughness;',`material.clearcoatRoughness=${scalar(graphOutput.coatRoughness,1,'clearcoatRoughness')};`);
    if(graphOutput?.sheen||graphOutput?.sheenColor)physical=physical.replace('material.sheenColor = sheenColor;',
      `material.sheenColor=${vector(graphOutput.sheenColor,'cadGraphSheenColor')}*${scalar(graphOutput.sheen,1,'cadGraphSheen')};`);
    if(graphOutput?.sheenRoughness)physical=physical.replace('material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );',
      `material.sheenRoughness=max(0.0001,${scalar(graphOutput.sheenRoughness,1,'sheenRoughness')});`);
    if(anisotropic){
      physical=cadAnisotropicFinish(physical,graphOutput?.anisotropy?`${graphOutput.anisotropy}.x`:'cadGraphAnisotropy',
        graphOutput?.anisotropyRotation?`${graphOutput.anisotropyRotation}.x`:'cadGraphAnisotropyRotation',
        graphOutput?.tangent?`mat3(viewMatrix)*${graphOutput.tangent}.xyz`:'vec3(0.0)');
      shader.fragmentShader=cadAnisotropicLighting(shader.fragmentShader);
    }
    if(iridescent){
      physical+=cadThinFilmSetup(graphOutput?.filmThickness?`${graphOutput.filmThickness}.x`:'iridescenceThicknessMaximum',
        graphOutput?.filmIor?`${graphOutput.filmIor}.x`:'iridescenceIOR');
      shader.fragmentShader=cadThinFilmLighting(shader.fragmentShader);
    }
    if(subsurface){
      physical+=cadSubsurfaceSetup('true');
      shader.fragmentShader=cadViewportSubsurfaceLighting(shader.fragmentShader);
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',physical);
    let transmission=iridescent?cadThinFilmTransmission(THREE.ShaderChunk.transmission_fragment):THREE.ShaderChunk.transmission_fragment;
    if(graphOutput?.transmission)transmission=transmission.replace('material.transmission = transmission;',`material.transmission=${scalar(graphOutput.transmission,1,'transmission')};`);
    if(graphOutput?.thickness)transmission=transmission.replace('material.thickness = thickness;',`material.thickness=${scalar(graphOutput.thickness,1000,'thickness')};`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <transmission_fragment>',transmission);
  };
  return material;
}
