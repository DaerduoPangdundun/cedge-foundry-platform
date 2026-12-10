import {ShaderChunk} from 'three';

export const cadAnisotropyUniforms=`
  uniform float cadGraphAnisotropy, cadGraphAnisotropyRotation;
  vec3 cadBrushTangent(vec3 normal, vec3 axis) {
    vec3 tangent=axis-normal*dot(normal,axis);
    if(dot(tangent,tangent)<1e-8) {
      vec3 worldNormal=transpose(mat3(viewMatrix))*normal;
      vec3 axisWeights=abs(worldNormal);
      vec3 fallback=axisWeights.x>=max(axisWeights.y,axisWeights.z)?vec3(0,1,0):vec3(1,0,0);
      tangent=mat3(viewMatrix)*fallback;
      tangent-=normal*dot(normal,tangent);
    }
    return normalize(tangent);
  }
`;

export function cadAnisotropicFinish(source:string,amount:string,rotation:string,tangent:string) {
  return source.replace(/#ifdef USE_ANISOTROPY[\s\S]*$/,`
    #ifdef USE_ANISOTROPY
      float cadBrushAmount=clamp(${amount},-1.0,1.0);
      float cadBrushAngle=6.28318530718*(clamp(${rotation},0.0,1.0)+(cadBrushAmount<0.0?0.25:0.0));
      vec3 cadBrushT=cadBrushTangent(normal,${tangent});
      vec3 cadBrushB=cross(normal,cadBrushT);
      material.anisotropy=abs(cadBrushAmount);
      float cadBrushAspect=sqrt(1.0-0.9*material.anisotropy);
      float cadBrushAlpha=max(0.002,pow2(material.roughness));
      material.alphaT=min(1.0,cadBrushAlpha/cadBrushAspect);
      material.cadAlphaB=max(0.002,cadBrushAlpha*cadBrushAspect);
      material.anisotropyT=cadBrushT*cos(cadBrushAngle)+cadBrushB*sin(cadBrushAngle);
      material.anisotropyB=cross(normal,material.anisotropyT);
    #endif`);
}

export function cadAnisotropicLighting(source:string) {
  const include='#include <lights_physical_pars_fragment>';
  return source.replace(include,ShaderChunk.lights_physical_pars_fragment)
    .replace('float alphaT;', 'float alphaT; float cadAlphaB;')
    .replace(/material\.alphaT, alpha,/g,'material.alphaT, material.cadAlphaB,');
}
