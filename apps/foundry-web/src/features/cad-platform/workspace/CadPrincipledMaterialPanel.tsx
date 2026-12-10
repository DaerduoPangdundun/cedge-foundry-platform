import {InputGroup} from '@blueprintjs/core';
import {cadDefaultPrincipledMaterial,cadPrincipledLimits,cadSubsurfaceRadius,cadSubsurfaceRadiusLimits,type CadPrincipledMaterial} from '../materials/cadPrincipledMaterial';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';
import {SceneNumber} from './CadSceneFields';

type NumericField = keyof typeof cadPrincipledLimits;
type ColorField = 'emissionColor' | 'attenuationColor' | 'sheenColor';
const labels: Record<NumericField | ColorField, readonly [string, string]> = {
  emissionColor:['发光颜色','Emission color'], emissionStrength:['发光强度','Emission strength'],
  transmission:['透射权重','Transmission'], ior:['折射率','Index of refraction'], thickness:['介质厚度 (m)','Volume thickness (m)'],
  attenuationColor:['吸收颜色','Attenuation color'], attenuationDistance:['吸收距离 (m)','Attenuation distance (m)'],
  coat:['清漆权重','Coat'], coatRoughness:['清漆粗糙度','Coat roughness'],
  sheen:['绒面权重','Sheen'], sheenColor:['绒面颜色','Sheen color'], sheenRoughness:['绒面粗糙度','Sheen roughness'],
  specularIntensity:['镜面反射强度','Specular intensity'],
  anisotropy:['各向异性','Anisotropy'], anisotropyRotation:['各向异性旋转（圈）','Anisotropic rotation (turns)'],
  filmThickness:['薄膜厚度（nm）','Thin film thickness (nm)'],filmIor:['薄膜折射率','Thin film IOR'],
  subsurfaceWeight:['次表面散射权重','Subsurface weight'],subsurfaceScale:['散射尺度（m）','Subsurface scale (m)'],
};

export function CadPrincipledMaterialPanel({zh, value = cadDefaultPrincipledMaterial, disabled, onChange}: {
  zh: boolean; value?: CadPrincipledMaterial; disabled: boolean; onChange: (value: CadPrincipledMaterial) => void;
}) {
  const language=zh?0:1;
  const numeric=(field:NumericField)=><SceneNumber key={field} label={labels[field][language]}
    value={value[field]??(field==='filmIor'?1.33:field==='subsurfaceScale'?.01:0)}
    limits={cadPrincipledLimits[field]} disabled={disabled} onChange={next=>onChange({...value,[field]:next})}/>;
  const color=(field:ColorField)=><label className="cad-scene-field"><span>{labels[field][language]}</span>
    <InputGroup small type="color" value={value[field]} disabled={disabled} onChange={event=>onChange({...value,[field]:event.currentTarget.value})}/>
  </label>;
  return <CadBlenderPropertyPanel title={zh?'物理材质层':'Principled layers'} icon="layers" defaultOpen={false}>
    <div className="cad-scene-section">
      {numeric('specularIntensity')}
      <div className="cad-material-layer-fields">{numeric('anisotropy')}{numeric('anisotropyRotation')}</div>
      <div className="cad-material-layer-fields">{numeric('filmThickness')}{numeric('filmIor')}</div>
      {numeric('subsurfaceWeight')}
      {Boolean(value.subsurfaceWeight)&&<>
        {numeric('subsurfaceScale')}
        <div className="cad-material-layer-fields">{['R','G','B'].map((channel,index)=>
          <SceneNumber key={channel} label={zh?`散射半径 ${channel}`:`Subsurface radius ${channel}`} disabled={disabled}
            value={(value.subsurfaceRadius??cadSubsurfaceRadius)[index]} limits={cadSubsurfaceRadiusLimits}
            onChange={radius=>{
              const next:[number,number,number]=[...(value.subsurfaceRadius??cadSubsurfaceRadius)];
              next[index]=radius;
              onChange({...value,subsurfaceRadius:next});
            }}/>)}</div>
      </>}
      <div className="cad-material-layer-fields">{color('emissionColor')}{numeric('emissionStrength')}</div>
      {numeric('transmission')}
      {value.transmission>0?<>
        <div className="cad-material-layer-fields">{numeric('ior')}{numeric('thickness')}</div>
        <div className="cad-material-layer-fields">{color('attenuationColor')}{numeric('attenuationDistance')}</div>
      </>:null}
      <div className="cad-material-layer-fields">{numeric('coat')}{numeric('coatRoughness')}</div>
      <div className="cad-material-layer-fields">{numeric('sheen')}{numeric('sheenRoughness')}</div>
      {value.sheen>0?color('sheenColor'):null}
    </div>
  </CadBlenderPropertyPanel>;
}
