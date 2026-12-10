import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button, Checkbox, FormGroup, HTMLSelect, InputGroup} from '@blueprintjs/core';
import {useId, useState} from 'react';
import {cadMaterialPresets, cadReadObjectMaterial, type CadMaterialPreset, type CadObjectMaterial, type CadModelMaterials, type CadSurfaceStyle} from '../modeling/cadModelMaterials';
import {cadDefaultMaterialSurface, type CadMaterialLibrary, type CadNamedMaterial, type CadMaterialImage} from '../materials/cadMaterialLibrary';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';
import {CadNamedMaterialEditor} from './CadNamedMaterialEditor';
import {CadFaceMaterialSlotsPanel,type CadFaceMaterialPanel} from './CadFaceMaterialSlots';
import type {CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';

const labels: Record<CadMaterialPreset, readonly [string, string]> = {
  plaster: ['灰泥', 'Plaster'], concrete: ['混凝土', 'Concrete'], brick: ['砖', 'Brick'], wood: ['木材', 'Wood'],
  stone: ['石材', 'Stone'], grass: ['草地', 'Grass'], metal: ['金属', 'Metal'], glass: ['玻璃', 'Glass'],
};

export function CadMaterialProperties({locale, selected, activeMaterial, canApply, style, shadows, onStyle, onShadows, onApply,
  visible, library, assignments,faceAssignments,facePanel,canApplyNamed, canEditLibrary, onSaveMaterial, onDeleteMaterial}: {
  locale: string; selected: number; activeMaterial?: CadObjectMaterial; canApply: boolean; style: CadSurfaceStyle; shadows: boolean;
  onStyle: (style: CadSurfaceStyle) => void; onShadows: (shadows: boolean) => void; onApply: (material: CadObjectMaterial | null) => void;
  visible: boolean; library?: CadMaterialLibrary; assignments?: CadModelMaterials; canEditLibrary: boolean;
  faceAssignments?:CadModelFaceMaterials;facePanel?:CadFaceMaterialPanel;canApplyNamed?:boolean;
  onSaveMaterial: (material: CadNamedMaterial, images: Readonly<Record<string, CadMaterialImage>>, apply: boolean) => boolean;
  onDeleteMaterial: (id: string) => boolean;
}) {
  const zh = locale.startsWith('zh');
  const id = useId();
  const activePreset = activeMaterial && 'preset' in activeMaterial ? activeMaterial : undefined;
  const [preset, setPreset] = useState<CadMaterialPreset>(activePreset?.preset ?? 'concrete');
  const [color, setColor] = useState(activePreset?.tint ?? cadMaterialPresets[preset].color);
  const [scale, setScale] = useState(String(activePreset?.scale ?? 1));
  const material = cadReadObjectMaterial({preset, tint: color === cadMaterialPresets[preset].color ? undefined : color, scale: Number(scale)});
  const styles: {value: CadSurfaceStyle; label: string}[] = [
    {value: 'textured', label: zh ? '材质贴图' : 'Textured'}, {value: 'shaded', label: zh ? '实体着色' : 'Shaded'}, {value: 'monochrome', label: zh ? '白模' : 'Monochrome'},
  ];
  return <div className="cad-material-properties">
    <CadBlenderPropertyPanel title={zh ? '视口样式' : 'Viewport style'} icon="eye-open">
      <FormGroup label={zh ? '表面显示' : 'Surface display'} labelFor={`${id}-style`}>
        <HTMLSelect id={`${id}-style`} fill value={style} options={styles} onChange={event => onStyle(event.currentTarget.value as CadSurfaceStyle)} />
      </FormGroup>
      <Checkbox checked={shadows} label={zh ? '实时日照阴影' : 'Sun shadows'} onChange={event => onShadows(event.currentTarget.checked)} />
    </CadBlenderPropertyPanel>
    {facePanel&&<CadFaceMaterialSlotsPanel zh={zh} library={library} panel={facePanel}/>}
    <CadNamedMaterialEditor zh={zh} visible={visible} library={library} assignments={assignments} faceAssignments={faceAssignments} activeId={activeMaterial && 'materialId' in activeMaterial ? activeMaterial.materialId : undefined}
      seed={activePreset ? {...cadDefaultMaterialSurface, color, roughness: cadMaterialPresets[preset].roughness,
        metallic: cadMaterialPresets[preset].metalness, opacity: cadMaterialPresets[preset].opacity,
        repeatMetres: Math.min(100, Math.max(.01, cadMaterialPresets[preset].repeatMetres * (Number(scale) || 1)))} : cadDefaultMaterialSurface}
      canApply={canApplyNamed??canApply} canEdit={canEditLibrary} onSave={onSaveMaterial} onDelete={onDeleteMaterial} />
    <CadBlenderPropertyPanel title={zh ? '对象材质' : 'Object material'} icon="tint">
      <p className="cad-material-selection">{selected ? zh ? `已选 ${selected} 个构件` : `${selected} selected` : zh ? '选择要应用材质的构件。' : 'Select objects to apply a material.'}</p>
      <div className="cad-material-presets" role="group" aria-label={zh ? '材质库' : 'Material library'}>
        {(Object.keys(labels) as CadMaterialPreset[]).map(key => <Button key={key} small active={preset === key}
          aria-pressed={preset === key} icon={<span className="cad-material-swatch" style={{backgroundColor: cadMaterialPresets[key].color}} />}
          text={labels[key][zh ? 0 : 1]} onClick={() => {setPreset(key);setColor(cadMaterialPresets[key].color);setScale('1');}} />)}
      </div>
      <FormGroup label={zh ? '颜色' : 'Tint'} labelFor={`${id}-tint`}>
        <InputGroup id={`${id}-tint`} type="color" value={color} onChange={event => setColor(event.currentTarget.value)} />
      </FormGroup>
      {preset !== 'glass' ? <FormGroup label={zh ? '贴图比例' : 'Texture scale'} labelFor={`${id}-scale`}>
        <InputGroup id={`${id}-scale`} type="number" min={.05} max={100} step="any" value={scale} onChange={event => setScale(event.currentTarget.value)} />
      </FormGroup> : null}
      <div className="cad-material-actions"><Button small intent="primary" text={zh ? '应用材质' : 'Apply material'} disabled={!material || !canApply}
        onClick={() => {if(material) onApply(material);}} />
        <Button small minimal text={zh ? '清除' : 'Clear'} disabled={!canApply} onClick={() => onApply(null)} /></div>
    </CadBlenderPropertyPanel>
  </div>;
}
