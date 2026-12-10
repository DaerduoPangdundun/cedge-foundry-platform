import {Checkbox,HTMLSelect} from '@blueprintjs/core';
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {cadSkyLimits,cadSkyScatteringModels,type CadSkyScattering,type CadSkySettings} from '../lighting/cadSkySettings';
import {SceneNumber} from './CadSceneFields';

const fields=[
  ['elevation','太阳高度角 (°)','Sun elevation (°)'],['altitude','海拔 (m)','Altitude (m)'],
  ['air','空气密度','Air density'],['aerosols','气溶胶密度','Aerosol density'],
  ['ozone','臭氧密度','Ozone density'],['groundAlbedo','地面反照率','Ground albedo'],
] as const;
const labels:Record<CadSkyScattering,readonly[string,string]>={
  multiple:['多次散射','Multiple scattering'],single:['单次散射','Single scattering'],
};

export function CadSkyControls({sky,zh,disabled,update}:{
  sky:CadSkySettings;zh:boolean;disabled?:boolean;update:(next:CadSkySettings)=>void;
}) {
  const scattering=zh?'天空散射':'Sky scattering';
  return <>
    <label className="cad-scene-field">
      <span>{scattering}</span>
      <HTMLSelect fill aria-label={scattering} value={sky.scattering} disabled={disabled}
        options={cadSkyScatteringModels.map(value=>({value,label:labels[value][zh?0:1]}))}
        onChange={event=>update({...sky,scattering:event.currentTarget.value as CadSkyScattering})}/>
    </label>
    {fields.map(([key,cn,en])=><SceneNumber key={key} label={zh?cn:en} value={sky[key]} limits={cadSkyLimits[key]}
      disabled={disabled} onChange={value=>update({...sky,[key]:value})}/>)}
    <Checkbox label={zh?'太阳圆盘与直射光':'Sun disc and direct light'} checked={sky.sunDisk} disabled={disabled}
      onChange={event=>update({...sky,sunDisk:event.currentTarget.checked})}/>
    {sky.sunDisk&&<>
      <SceneNumber label={zh?'太阳角直径 (°)':'Sun diameter (°)'} value={sky.sunDiameter} limits={cadSkyLimits.sunDiameter}
        disabled={disabled} onChange={sunDiameter=>update({...sky,sunDiameter})}/>
      <SceneNumber label={zh?'太阳强度':'Sun intensity'} value={sky.sunIntensity} limits={cadSkyLimits.sunIntensity}
        disabled={disabled} onChange={sunIntensity=>update({...sky,sunIntensity})}/>
    </>}
  </>;
}
