import {ShaderChunk} from 'three';

function subsurfaceLighting(source:string) {
  return source
    .replace('struct PhysicalMaterial {',`uniform float cadSubsurfaceWeight;
      uniform vec3 cadSubsurfaceTint;
      struct PhysicalMaterial { float cadSubsurface;`)
    .replace(/(reflectedLight\.directDiffuse \+= irradiance \* BRDF_Lambert\( material\.diffuseContribution \)[^;]*);/,
      `$1 * (1.0 - 0.25 * material.cadSubsurface);
      float cadBackLight = max(0.0, -dot(geometryNormal, directLight.direction));
      reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(material.diffuseContribution)
        * cadSubsurfaceTint * (0.65 * cadBackLight * material.cadSubsurface);`)
    .replace(/(reflectedLight\.directDiffuse \+= lightColor \* material\.diffuseContribution \* LTC_Evaluate\( normal, viewDir, position, mat3\( 1\.0 \), rectCoords \));/,
      `$1 * (1.0 - 0.25 * material.cadSubsurface);
      reflectedLight.directDiffuse += lightColor * material.diffuseContribution * cadSubsurfaceTint
        * LTC_Evaluate( -normal, viewDir, position, mat3( 1.0 ), rectCoords ) * (0.65 * material.cadSubsurface);`);
}

export function cadViewportSubsurfaceLighting(source:string) {
  const include='#include <lights_physical_pars_fragment>';
  return source.includes(include)
    ? source.replace(include,()=>subsurfaceLighting(ShaderChunk.lights_physical_pars_fragment))
    : subsurfaceLighting(source);
}

export const cadSubsurfaceSetup = (active:string) =>
  `material.cadSubsurface=${active} ? cadSubsurfaceWeight * (1.0 - metalnessFactor) : 0.0;`;
