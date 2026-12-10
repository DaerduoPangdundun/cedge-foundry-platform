import {ShaderChunk} from 'three';
import {cadShaderClosureKinds} from '../materials/cadShaderProgram';
import type {cadShaderGraphGlsl} from './cadShaderGraphGlsl';
import {cadAnisotropicFinish} from './cadViewportAnisotropy';
import {cadThinFilmSetup,cadThinFilmTransmission} from './cadViewportThinFilm';
import {cadSubsurfaceSetup} from './cadViewportSubsurface';

type Graph = ReturnType<typeof cadShaderGraphGlsl>;
type Closure = NonNullable<Graph['closures']>[number];

const scalar = (value: string | undefined, fallback: string, low=0, high=1) =>
  value ? `clamp(${value}.x,${low.toFixed(1)},${high.toFixed(1)})` : fallback;
const rgb = (value: string | undefined, fallback: string, upper=1) => value ? `clamp(${value}.rgb,0.0,${upper.toFixed(1)})` : fallback;

function selectClosure({kind,weight,values}: Closure, index: number) {
  const surface=kind==='principled';
  const emission=kind==='emission'||surface;
  const coatFilm=surface||kind==='glass';
  return `if (cadLayer==${index}) {
    cadKind=${cadShaderClosureKinds[kind]};
    cadWeight=clamp(${weight},0.0,1000000.0);
    diffuseColor.rgb=${rgb(values.baseColor,surface?'cadBaseColor.rgb':'vec3(1.0)')};
    ${surface?`diffuseColor.a=${scalar(values.opacity,'cadBaseColor.a')};
      metalnessFactor=${scalar(values.metallic,'cadBaseMetalness')};`:''}
    ${kind==='glossy'?'metalnessFactor=1.0;':''}
    roughnessFactor=${scalar(values.roughness,surface?'cadBaseRoughness':'0.0')};
    normal=${values.normal?`cadGraphPerturb(nonPerturbedNormal,mat3(viewMatrix)*${values.normal}.xyz)`:surface?'cadBaseNormal':'nonPerturbedNormal'};
    cadIor=${scalar(values.ior,surface?'ior':'1.45',1,4)};
    #ifdef USE_IRIDESCENCE
      cadLayerFilmThickness=${coatFilm?scalar(values.filmThickness,surface?'iridescenceThicknessMaximum':'0.0',0,100000):'0.0'};
      cadLayerFilmIor=${coatFilm?scalar(values.filmIor,surface?'iridescenceIOR':'1.33',1,4):'1.33'};
    #endif
    #ifdef USE_ANISOTROPY
      cadLayerBrushAmount=${surface?(values.anisotropy?`${values.anisotropy}.x`:'cadGraphAnisotropy'):'0.0'};
      cadLayerBrushRotation=${surface&&values.anisotropyRotation?`${values.anisotropyRotation}.x`:'cadGraphAnisotropyRotation'};
      cadLayerBrushTangent=${surface&&values.tangent?`${values.tangent}.xyz`:'vec3(0.0)'};
    #endif
    ${emission?`cadEmitted=${rgb(values.emissionColor,'cadGraphEmissionColor',1e6)}
      *${scalar(values.emissionStrength,'cadGraphEmissionStrength',0,50)};`:''}
    #ifdef USE_TRANSMISSION
      cadTransmission=${kind==='glass'?'1.0':surface?scalar(values.transmission,'cadGraphTransmission'):'0.0'};
      cadThickness=${kind==='glass'?'0.05':surface?scalar(values.thickness,'thickness',0,1000):'0.0'};
    #endif
    #ifdef USE_CLEARCOAT
      cadCoat=${surface?scalar(values.coat,'cadGraphCoat'):'0.0'};
      cadCoatRoughness=${scalar(values.coatRoughness,'clearcoatRoughness')};
    #endif
    #ifdef USE_SHEEN
      cadSheen=${surface?`${rgb(values.sheenColor,'cadGraphSheenColor')}*${scalar(values.sheen,'cadGraphSheen')}`:'vec3(0.0)'};
      cadSheenRoughness=${scalar(values.sheenRoughness,'sheenRoughness')};
    #endif
  }`;
}

const roughDiffuse = `
  float cadRoughDiffuse(vec3 normal, vec3 view, vec3 light, float roughness) {
    float sigma2=pow2(roughness*1.57079632679);
    float nv=saturate(dot(normal,view)), nl=saturate(dot(normal,light));
    float alignment=max(0.0,dot(view,light)-nv*nl);
    float a=1.0-0.5*sigma2/(sigma2+0.33);
    float b=0.45*sigma2/(sigma2+0.09);
    return a+b*alignment/max(1e-5,max(nv,nl));
  }
`;

const directLighting = ShaderChunk.lights_physical_pars_fragment
  .replace('struct PhysicalMaterial {','struct PhysicalMaterial {\nfloat cadDiffuseRoughness;')
  .replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );',
    'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution ) * cadRoughDiffuse( geometryNormal, geometryViewDir, directLight.direction, material.cadDiffuseRoughness );');

const physical = cadAnisotropicFinish(ShaderChunk.lights_physical_fragment,'cadLayerBrushAmount','cadLayerBrushRotation','mat3(viewMatrix)*cadLayerBrushTangent')
  .replace('vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );','vec3 dxy = cadNormalDerivative;')
  .replace('material.ior = ior;','material.ior = cadIor;')
  .replace('material.clearcoat = clearcoat;','material.clearcoat = cadCoat;')
  .replace('material.clearcoatRoughness = clearcoatRoughness;','material.clearcoatRoughness = cadCoatRoughness;')
  .replace('material.sheenColor = sheenColor;','material.sheenColor = cadSheen;')
  .replace('material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );',
    'material.sheenRoughness = clamp( cadSheenRoughness, 0.0001, 1.0 );');

const transmission = cadThinFilmTransmission(ShaderChunk.transmission_fragment)
  .replace('material.transmission = transmission;','material.transmission = cadTransmission;')
  .replace('material.thickness = thickness;','material.thickness = cadThickness;')
  .replace('material.attenuationDistance = attenuationDistance;',
    `material.attenuationDistance = cadKind==${cadShaderClosureKinds.glass}?1.0:attenuationDistance;`)
  .replace('material.attenuationColor = attenuationColor;',
    `material.attenuationColor = cadKind==${cadShaderClosureKinds.glass}?vec3(1.0):attenuationColor;`)
  .replace('vec3 pos = vWorldPosition;','if (cadTransmission > 0.0) {\nvec3 pos = vWorldPosition;')
  .replace('totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );',
    'totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );\n}');

// Keep the light chunks in a shared loop so all branches use the viewport's shadow and IBL settings.
export function cadViewportShaderComposition(source: string, closures: readonly Closure[],subsurface=false) {
  const hasTranslucent=closures.some(({kind})=>kind==='translucent');
  return source.replace('#include <common>',hasTranslucent
    ? '#include <common>\n#define CAD_TRANSLUCENT_BRANCH\nbool cadDiffuseTransmission=false;'
    : '#include <common>')
    .replace('#include <lights_physical_pars_fragment>',`${roughDiffuse}\n${directLighting}`)
    .replace(/#include <lights_physical_fragment>[\s\S]*?#include <opaque_fragment>/,`
      vec4 cadBaseColor=diffuseColor;
      vec3 cadBaseNormal=normal;
      float cadBaseRoughness=roughnessFactor, cadBaseMetalness=metalnessFactor;
      vec3 cadNormalDerivative=max(abs(dFdx(nonPerturbedNormal)),abs(dFdy(nonPerturbedNormal)));
      vec3 cadComposite=vec3(0.0);
      float cadUncovered=0.0;
      for (int cadLayer=0;cadLayer<${closures.length};++cadLayer) {
        vec4 diffuseColor=vec4(1.0);
        vec3 normal=nonPerturbedNormal;
        float roughnessFactor=0.0, metalnessFactor=0.0;
        float cadWeight=0.0, cadIor=1.5;
        vec3 cadEmitted=vec3(0.0);
        int cadKind=-1;
        #ifdef USE_IRIDESCENCE
          float cadLayerFilmThickness=0.0, cadLayerFilmIor=1.33;
        #endif
        #ifdef USE_ANISOTROPY
          float cadLayerBrushAmount=0.0, cadLayerBrushRotation=0.0;
          vec3 cadLayerBrushTangent=vec3(0.0);
        #endif
        #ifdef USE_TRANSMISSION
          float cadTransmission=0.0, cadThickness=0.0;
        #endif
        #ifdef USE_CLEARCOAT
          float cadCoat=0.0, cadCoatRoughness=0.0;
        #endif
        #ifdef USE_SHEEN
          vec3 cadSheen=vec3(0.0);
          float cadSheenRoughness=0.0;
        #endif
        ${closures.map(selectClosure).join('\n')}
        if (cadWeight<=0.0) continue;
        bool cadTranslucent=cadKind==${cadShaderClosureKinds.translucent};
        if (cadTranslucent) normal=-normal;
        #ifdef CAD_TRANSLUCENT_BRANCH
          cadDiffuseTransmission=cadTranslucent;
        #endif
        if (cadKind==${cadShaderClosureKinds.emission}) {
          cadComposite+=cadWeight*cadEmitted;
          continue;
        }
        #ifdef USE_TRANSMISSION
          if (cadKind==${cadShaderClosureKinds.transparent}) {
            vec4 projected=projectionMatrix*viewMatrix*vec4(vWorldPosition,1.0);
            vec2 uv=0.5+0.5*projected.xy/projected.w;
            vec4 behind=textureLod(transmissionSamplerMap,uv,0.0);
            cadComposite+=cadWeight*diffuseColor.rgb*behind.rgb*behind.a;
            cadUncovered+=cadWeight*(1.0-behind.a)*max3(diffuseColor.rgb);
            continue;
          }
        #endif
        ReflectedLight reflectedLight=ReflectedLight(vec3(0.0),vec3(0.0),vec3(0.0),vec3(0.0));
        clearcoatSpecularDirect=vec3(0.0);
        clearcoatSpecularIndirect=vec3(0.0);
        sheenSpecularDirect=vec3(0.0);
        sheenSpecularIndirect=vec3(0.0);
        ${physical}
        ${subsurface?cadSubsurfaceSetup(`cadKind==${cadShaderClosureKinds.principled}`):''}
        ${cadThinFilmSetup('cadLayerFilmThickness','cadLayerFilmIor')}
        material.dispersion=0.0;
        material.cadDiffuseRoughness=0.0;
        if (cadKind==${cadShaderClosureKinds.diffuse}||cadTranslucent) {
          material.specularColor=vec3(0.0);
          material.specularColorBlended=vec3(0.0);
          material.specularF90=0.0;
          material.cadDiffuseRoughness=roughnessFactor;
        }
        #include <lights_fragment_begin>
        #include <lights_fragment_maps>
        #include <lights_fragment_end>
        #include <aomap_fragment>
        vec3 totalDiffuse=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse;
        vec3 totalSpecular=reflectedLight.directSpecular+reflectedLight.indirectSpecular;
        ${transmission}
        vec3 cadRadiance=totalDiffuse+totalSpecular+cadEmitted;
        #ifdef USE_SHEEN
          cadRadiance+=sheenSpecularDirect+sheenSpecularIndirect;
        #endif
        #ifdef USE_CLEARCOAT
          float coatCosine=saturate(dot(geometryClearcoatNormal,geometryViewDir));
          vec3 coatFresnel=F_Schlick(material.clearcoatF0,material.clearcoatF90,coatCosine);
          cadRadiance=cadRadiance*(1.0-material.clearcoat*coatFresnel)+
            (clearcoatSpecularDirect+clearcoatSpecularIndirect)*material.clearcoat;
        #endif
        #ifdef USE_TRANSMISSION
          diffuseColor.a*=material.transmissionAlpha;
        #endif
        cadComposite+=cadWeight*cadRadiance*diffuseColor.a;
        cadUncovered+=cadWeight*(1.0-diffuseColor.a);
      }
      float cadOpacity=clamp(1.0-cadUncovered,0.0,1.0);
      gl_FragColor=vec4(cadComposite/max(cadOpacity,1e-6),cadOpacity);
    `);
}
