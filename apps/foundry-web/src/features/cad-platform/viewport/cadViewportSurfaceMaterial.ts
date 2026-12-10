import * as THREE from 'three';
import {cadIsViewportSurfaceOpacity} from './cadViewportSurfaceOpacity';
import {cadMaterialPresets,type CadPresetMaterial,type CadSurfaceStyle} from '../modeling/cadModelMaterials';
/** Base surfaces only; selection/highlight/edge appearance is independently owned. */
export function cadCreateViewportSurfaceMaterial(surfaceOpacity?:number):THREE.MeshStandardMaterial{
 if(!cadIsViewportSurfaceOpacity(surfaceOpacity))throw Error('Invalid CAD surface opacity.');const opacity=surfaceOpacity??1;
 return new THREE.MeshStandardMaterial({color:0xe8e6e0,roughness:1,metalness:0,side:THREE.DoubleSide,opacity,transparent:opacity<1,depthWrite:opacity===1});
}

export function cadCreateArchitecturalMaterial(style: CadSurfaceStyle, finish?: CadPresetMaterial, texture?: THREE.Texture) {
  const preset = finish && style !== 'monochrome' ? cadMaterialPresets[finish.preset] : undefined;
  const opacity = preset?.opacity ?? 1;
  const material = new THREE.MeshStandardMaterial({
    color: preset ? finish?.tint ?? preset.color : 0xe9e5dd,
    roughness: preset?.roughness ?? .95, metalness: preset?.metalness ?? 0,
    side: THREE.DoubleSide, opacity, transparent: opacity < 1, depthWrite: opacity === 1, forceSinglePass: true,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  if (style === 'textured' && texture && preset && finish) {
    const period = preset.repeatMetres * finish.scale;
    material.onBeforeCompile = shader => {
      shader.uniforms.cadTile = {value: texture};
      shader.uniforms.cadTileMetres = {value: period};
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCadWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vCadWorld;
        uniform sampler2D cadTile;
        uniform float cadTileMetres;`)
        .replace('#include <map_fragment>', `
        vec3 projectionNormal = abs(normalize(cross(dFdx(vCadWorld), dFdy(vCadWorld))));
        vec3 weights = pow(projectionNormal, vec3(8.0));
        weights /= max(dot(weights, vec3(1.0)), 0.00001);
        vec3 p = vCadWorld / cadTileMetres;
        float detail = dot(weights, vec3(texture2D(cadTile, p.yz).r, texture2D(cadTile, p.xz).r, texture2D(cadTile, p.xy).r));
        diffuseColor.rgb *= mix(0.68, 1.18, detail);`);
    };
    material.customProgramCacheKey = () => 'cad-metric-surface-texture';
  }
  return material;
}
