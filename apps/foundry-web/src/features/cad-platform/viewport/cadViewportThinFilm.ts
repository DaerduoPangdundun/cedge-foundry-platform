import {ShaderChunk} from 'three';

export function cadThinFilmSetup(thickness:string,ior:string) {
  return `
    #ifdef USE_IRIDESCENCE
      material.iridescenceThickness=clamp(${thickness},0.0,100000.0);
      material.iridescenceIOR=clamp(${ior},1.0,4.0);
      bool hasFilm=material.iridescenceIOR>1.00001 &&
        (material.metalness>0.0||abs(material.iridescenceIOR-material.ior)>0.00001);
      material.iridescence=hasFilm?smoothstep(0.0,0.03,material.iridescenceThickness):0.0;
      material.iridescenceFresnelDielectric=material.specularColor;
      material.iridescenceFresnelMetallic=material.diffuseColor;
      material.iridescenceFresnel=material.specularColorBlended;
      material.iridescenceF0=material.specularColorBlended;
    #endif
  `;
}

export function cadThinFilmLighting(source:string) {
  return source.replace('#include <lights_physical_pars_fragment>',ShaderChunk.lights_physical_pars_fragment)
    .replace('F = mix( F, material.iridescenceFresnel, material.iridescence );',`
      if(material.iridescence>0.0) {
        vec3 dielectric=abs(material.iridescenceIOR-material.ior)<0.00001 ? F_Schlick(material.specularColor,f90,dotVH)
          : saturate(evalIridescence(1.0,material.iridescenceIOR,dotVH,material.iridescenceThickness,material.specularColor));
        vec3 metallic=saturate(evalIridescence(1.0,material.iridescenceIOR,dotVH,material.iridescenceThickness,material.diffuseColor));
        F=mix(F,mix(dielectric,metallic,material.metalness),material.iridescence);
      }`)
    .replace('vec3 fresnel = ( material.specularColorBlended * t2.x + ( material.specularF90 - material.specularColorBlended ) * t2.y );',`
      vec3 cadAreaF0=material.specularColorBlended;
      #ifdef USE_IRIDESCENCE
        cadAreaF0=mix(cadAreaF0,saturate(material.iridescenceF0),material.iridescence);
      #endif
      vec3 fresnel=cadAreaF0*t2.x+(material.specularF90-cadAreaF0)*t2.y;`);
}

export function cadThinFilmTransmission(source:string) {
  return source.replace('vec4 transmitted = getIBLVolumeRefraction(',`
    vec3 cadTransmissionF0=material.specularColorBlended;
    #ifdef USE_IRIDESCENCE
      cadTransmissionF0=mix(cadTransmissionF0,saturate(material.iridescenceF0),material.iridescence);
    #endif
    vec4 transmitted = getIBLVolumeRefraction(`)
    .replace('material.diffuseContribution, material.specularColorBlended,','material.diffuseContribution, cadTransmissionF0,');
}
