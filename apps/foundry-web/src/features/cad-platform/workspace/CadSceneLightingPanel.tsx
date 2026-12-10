import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button, Callout, Checkbox, HTMLSelect, InputGroup, Spinner} from '@blueprintjs/core';
import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {cadImportEnvironmentImage} from '../lighting/cadEnvironmentImage';
import {cadAreaLightProfile, cadAreaLightShapes, cadDefaultSceneColorManagement, cadLightCastsShadow, cadLightIes, cadLightingLimits, cadLightingName,
  cadLightKinds, cadSceneLightGroups, cadSceneViewTransforms, type CadAreaLightShape, type CadLightKind, type CadSceneLight, type CadSceneLighting,
  type CadSceneViewTransform,type CadSceneWorld} from '../lighting/cadSceneLighting';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';
import {SceneNumber, ScenePosition} from './CadSceneFields';
import {CadSceneLightLinks} from './CadSceneLightLinks';
import {CadLightIesPanel} from './CadLightIesPanel';
import {cadDefaultSky,type CadSkySettings} from '../lighting/cadSkySettings';
import {cadNewWorldGraph,type CadWorldGraph} from '../lighting/cadWorldGraph';
import {CadSkyControls} from './CadSkyControls';

const WorldGraphDialog=lazy(()=>import('./CadWorldGraphDialog').then(module=>({default:module.CadWorldGraphDialog})));

export const cadLightLabels = {
  point: ['点光源', 'Point light'], sun: ['太阳光', 'Sun light'], spot: ['聚光灯', 'Spot light'], area: ['面光源', 'Area light'],
} as const;

export type CadSceneLightingEditor = {
  lighting: CadSceneLighting;
  activeId: string;
  canEdit: boolean;
  objects: ReadonlyMap<string, string>;
  selectedObjects: readonly string[];
  select: (id: string) => void;
  commit: (lighting: CadSceneLighting, label: string) => boolean;
  add: (kind: CadLightKind) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
};

const areaShapeLabels: Record<CadAreaLightShape, readonly [string, string]> = {
  rectangle:['矩形', 'Rectangle'], square:['正方形', 'Square'], disk:['圆盘', 'Disk'], ellipse:['椭圆', 'Ellipse'],
};

export function CadSceneLightingPanel({locale, editor}: {locale: string; editor: CadSceneLightingEditor}) {
  const zh = locale.startsWith('zh'), lang = zh ? 0 : 1;
  const {lighting, activeId, canEdit} = editor;
  const light = lighting.lights.find(item => item.id === activeId);
  const area = light?.kind === 'area' ? cadAreaLightProfile(light) : undefined;
  const ies = cadLightIes(light);
  const [kind, setKind] = useState<CadLightKind>('point');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [worldDraft,setWorldDraft]=useState<{world:CadSceneWorld|null;graph:CadWorldGraph}>();
  const fileInput = useRef<HTMLInputElement>(null);
  const owner = useRef(0);
  useEffect(() => () => {owner.current++;}, []);
  const levelLabels = {ambient: zh ? '环境光' : 'Ambient light', key: zh ? '主光' : 'Key light', fill: zh ? '补光' : 'Fill light'};
  const disabled = !canEdit;
  const full = lighting.lights.length >= cadLightingLimits.count;
  const shadowLimit = lighting.lights.filter(cadLightCastsShadow).length >= cadLightingLimits.shadowCount;

  function commit(next: CadSceneLighting, label = zh ? '编辑灯光' : 'Edit lighting') {
    try { return editor.commit(next, label); }
    catch { setError(zh ? '灯光设置超出支持范围。' : 'The lighting settings exceed the supported range.'); return false; }
  }
  function updateLight(next: CadSceneLight, label?: string) {
    setError('');
    return commit({...lighting, lights:lighting.lights.map(item => item.id === next.id ? next : item)}, label);
  }
  async function loadImage(file: File) {
    const version = ++owner.current;
    setUploading(true);
    setError('');
    try {
      const image = await cadImportEnvironmentImage(file);
      if (version !== owner.current) return;
      if (!commit({...lighting, world:{image, intensity:lighting.world?.intensity ?? 1, rotation:lighting.world?.rotation ?? 0,
        background:lighting.world?.background ?? false}}, zh ? '导入环境光' : 'Import environment')) {
        setError(zh ? '场景已变化，请重新导入环境贴图。' : 'The scene changed. Import the environment again.');
      }
    } catch {
      if (version === owner.current) setError(zh ? '请选择不超过 6 MB、4096 × 2048 的 Radiance HDR 文件。'
        : 'Choose a Radiance HDR file up to 6 MB and 4096 × 2048.');
    } finally {
      if (version === owner.current) setUploading(false);
    }
  }

  const world = lighting.world;
  const sky = world?.sky;
  const updateSky=(value:CadSkySettings)=>{if(world?.sky)commit({...lighting,world:{...world,sky:value}});};
  function openWorldNodes() {
    setError('');
    setWorldDraft({world,graph:world?.graph??cadNewWorldGraph(world)});
  }
  function useWorldNodes(graph:CadWorldGraph) {
    if(disabled||worldDraft?.world!==world)return false;
    if(!commit({...lighting,world:{graph,intensity:world?.intensity??1,rotation:world?.rotation??0,
      background:world?.background??true}},zh?'编辑世界节点':'Edit world nodes'))return false;
    setWorldDraft(undefined);
    return true;
  }
  const display = lighting.colorManagement ?? cadDefaultSceneColorManagement;
  const transformLabels = {standard: zh ? '标准' : 'Standard', agx: 'AgX', pbrNeutral: 'Khronos PBR Neutral'};
  const displayLabel = zh ? '显示变换' : 'View transform';
  const colorLabel = zh ? '编辑色彩管理' : 'Edit color management';
  return <>
    <CadBlenderPropertyPanel title={zh ? '灯光' : 'Lighting'} icon="lightbulb" summary={lighting.lights.length || undefined}>
      <div className="cad-scene-section">
        <div className="cad-scene-light-levels">
          {(['ambient', 'key', 'fill'] as const).map(field => <SceneNumber key={field} label={levelLabels[field]} value={lighting[field]}
            limits={cadLightingLimits[field]} disabled={disabled} onChange={value => commit({...lighting, [field]:value})}/>)}
        </div>
        <div className="cad-scene-light-row">
          <HTMLSelect fill value={kind} aria-label={zh ? '灯光类型' : 'Light type'} disabled={disabled || full}
            options={cadLightKinds.map(value => ({value, label:cadLightLabels[value][lang]}))}
            onChange={event => setKind(event.currentTarget.value as CadLightKind)}/>
          <Button small icon="add" text={zh ? '添加灯光' : 'Add light'} disabled={disabled || full} onClick={() => editor.add(kind)}/>
        </div>
        {lighting.lights.length > 0 && <div className="cad-scene-light-row">
          <HTMLSelect fill value={light?.id ?? ''} aria-label={zh ? '活动灯光' : 'Active light'}
            options={[{value:'', label:zh ? '选择灯光' : 'Select light'}, ...lighting.lights.map(item => ({value:item.id, label:item.name}))]}
            onChange={event => editor.select(event.currentTarget.value)}/>
          {light && <>
            <Button small minimal icon="duplicate" aria-label={zh ? '复制灯光' : 'Duplicate light'} disabled={disabled || full} onClick={() => editor.duplicate(light.id)}/>
            <Button small minimal icon="trash" aria-label={zh ? '删除灯光' : 'Delete light'} disabled={disabled} onClick={() => editor.remove(light.id)}/>
          </>}
        </div>}
        {light && <div key={light.id} className="cad-scene-section">
          <label className="cad-scene-field"><span>{zh ? '灯光名称' : 'Light name'}</span>
            <InputGroup key={light.name} small defaultValue={light.name} maxLength={96} disabled={disabled}
              onKeyDown={event => {if(event.key==='Escape')event.currentTarget.value=light.name;if(event.key==='Enter'||event.key==='Escape'){event.stopPropagation();event.currentTarget.blur();}}}
              onBlur={event => {
                if(disabled)return;
                const name = cadLightingName(event.currentTarget.value);
                event.currentTarget.value = name || light.name;
                if (name && name !== light.name) updateLight({...light, name});
              }}/>
          </label>
          <label className="cad-scene-field"><span>{zh ? '灯光组' : 'Light group'}</span>
            <InputGroup key={`${light.id}:group:${light.group??''}`} small defaultValue={light.group??''} maxLength={96} disabled={disabled}
              aria-label={zh ? '灯光组' : 'Light group'} placeholder={zh ? '未分组' : 'Ungrouped'}
              onKeyDown={event => {
                if(event.key==='Escape')event.currentTarget.value=light.group??'';
                if(event.key==='Enter'||event.key==='Escape'){event.stopPropagation();event.currentTarget.blur();}
              }}
              onBlur={event => {
                if(disabled)return;
                const group=cadLightingName(event.currentTarget.value)||undefined;
                if(group===light.group)return;
                const lamps=lighting.lights.map(item=>item.id===light.id?{...item,group}:item);
                if(cadSceneLightGroups(lamps).length>cadLightingLimits.groups){
                  event.currentTarget.value=light.group??'';
                  setError(zh ? '最多可使用 8 个灯光组' : 'Use up to 8 light groups');
                }else{
                  setError('');
                  updateLight({...light,group});
                }
              }}/>
          </label>
          <div className="cad-scene-buttons">
            <Checkbox checked={light.enabled} disabled={disabled || (!light.enabled && light.shadow && shadowLimit)}
              label={zh ? '启用' : 'Enabled'} onChange={event => updateLight({...light, enabled:event.currentTarget.checked})}/>
            <Checkbox checked={light.shadow} disabled={disabled || (!light.shadow && light.enabled && shadowLimit)}
              label={zh ? '投射阴影' : 'Cast shadows'} onChange={event => updateLight({...light, shadow:event.currentTarget.checked})}/>
          </div>
          <div className="cad-scene-light-row">
            <label className="cad-scene-field"><span>{zh ? '灯光颜色' : 'Light color'}</span>
              <InputGroup small type="color" value={light.color} disabled={disabled || light.temperature !== null}
                onChange={event => updateLight({...light, color:event.currentTarget.value})}/>
            </label>
            <Checkbox checked={light.temperature !== null} disabled={disabled} label={zh ? '色温' : 'Temperature'}
              onChange={event => updateLight({...light, temperature:event.currentTarget.checked ? 6500 : null})}/>
          </div>
          {light.temperature !== null && <SceneNumber label={zh ? '色温 (K)' : 'Color temperature (K)'} value={light.temperature}
            limits={cadLightingLimits.temperature} disabled={disabled} onChange={temperature => updateLight({...light, temperature})}/>}
          {ies?.mode !== 'candela' && <SceneNumber label={light.kind === 'area' && light.normalize ? (zh ? '光功率 (W)' : 'Light power (W)')
            : (zh ? '灯光强度' : 'Light intensity')} value={light.intensity} limits={cadLightingLimits.intensity}
            disabled={disabled} onChange={intensity => updateLight({...light, intensity})}/>}
          <ScenePosition label={zh ? '灯光位置' : 'Light position'} position={light.position} disabled={disabled} onChange={position => updateLight({...light, position})}/>
          {(light.rotation || ies) && <ScenePosition label={zh ? '灯光旋转' : 'Light rotation'} position={light.rotation ?? [0,0,0]} unit="°"
            limits={cadLightingLimits.rotation} disabled={disabled} onChange={rotation => updateLight({...light, rotation})}/>}
          {'distance' in light && <SceneNumber label={zh ? '照射距离 (m，0 为无限)' : 'Range (m, 0 for unlimited)'} value={light.distance}
            limits={cadLightingLimits.distance} disabled={disabled} onChange={distance => updateLight({...light, distance})}/>}
          {(light.kind === 'point' || light.kind === 'spot') && <SceneNumber label={zh ? '发光半径 (m)' : 'Source radius (m)'}
            value={light.radius ?? 0} limits={cadLightingLimits.radius} disabled={disabled} onChange={radius => updateLight({...light, radius})}/>}
          {light.kind === 'sun' && <SceneNumber label={zh ? '太阳角直径 (°)' : 'Sun angular diameter (°)'}
            value={light.angularDiameter ?? 0} limits={cadLightingLimits.angularDiameter} disabled={disabled}
            onChange={angularDiameter => updateLight({...light, angularDiameter})}/>}
          {light.kind === 'spot' && <>
            <SceneNumber label={zh ? '光束角 (°)' : 'Beam angle (°)'} value={light.angle} limits={cadLightingLimits.angle} disabled={disabled} onChange={angle => updateLight({...light, angle})}/>
            <SceneNumber label={zh ? '光束边缘过渡' : 'Beam blend'} value={light.blend} limits={cadLightingLimits.blend} disabled={disabled} onChange={blend => updateLight({...light, blend})}/>
          </>}
          {(light.kind === 'point' || light.kind === 'spot') && <CadLightIesPanel zh={zh} profile={ies} disabled={disabled}
            onChange={(profile,label) => updateLight({...light,ies:profile},label)}/>}
          {light.kind === 'area' && area && <>
            <label className="cad-scene-field">
              <span>{zh ? '发光面形状' : 'Emitter shape'}</span>
              <HTMLSelect aria-label={zh ? '发光面形状' : 'Emitter shape'} value={area.shape} disabled={disabled}
                options={cadAreaLightShapes.map(value => ({value, label:areaShapeLabels[value][lang]}))}
                onChange={event => updateLight({...light, shape:event.currentTarget.value as CadAreaLightShape})}/>
            </label>
            <SceneNumber label={area.equalSides ? (area.round ? (zh ? '直径 (m)' : 'Emitter diameter (m)') : (zh ? '边长 (m)' : 'Emitter size (m)'))
              : (zh ? '发光面宽度 (m)' : 'Emitter width (m)')} value={light.width} limits={cadLightingLimits.dimensions}
              disabled={disabled} onChange={width => updateLight({...light, width})}/>
            {!area.equalSides && <SceneNumber label={zh ? '发光面高度 (m)' : 'Emitter height (m)'} value={light.height}
              limits={cadLightingLimits.dimensions} disabled={disabled} onChange={height => updateLight({...light, height})}/>}
            <SceneNumber label={zh ? '扩散角 (°)' : 'Spread (°)'} value={area.spread}
              limits={cadLightingLimits.spread} disabled={disabled} onChange={spread => updateLight({...light, spread})}/>
            <Checkbox checked={light.normalize ?? false} disabled={disabled} label={zh ? '归一化功率' : 'Normalize power'}
              onChange={event => updateLight({...light, normalize:event.currentTarget.checked})}/>
          </>}
          {(['receivers','blockers'] as const).map(field => <CadSceneLightLinks key={field} field={field} value={light[field]}
            objects={editor.objects} selection={editor.selectedObjects} disabled={disabled} zh={zh}
            change={links => updateLight({...light, [field]:links}, field==='receivers'
              ? zh ? '编辑灯光链接' : 'Edit light linking'
              : zh ? '编辑阴影链接' : 'Edit shadow linking')}/>)}
        </div>}
      </div>
    </CadBlenderPropertyPanel>
    <CadBlenderPropertyPanel title={zh ? '世界环境' : 'World environment'} icon="globe"
      summary={world?.graph?(zh?'世界节点':'World nodes'):sky?(zh?'程序化天空':'Physical sky'):world?.image?.name}>
      <div className="cad-scene-section">
        <div className="cad-scene-buttons">
          {!world?.graph&&<>
            <Button small icon="folder-open" text={zh ? '导入 HDR' : 'Import HDR'} disabled={disabled || uploading} loading={uploading} onClick={() => fileInput.current?.click()}/>
            <Button small icon="flash" text={zh?'使用程序化天空':'Use physical sky'} disabled={disabled||uploading||Boolean(sky)}
              onClick={()=>commit({...lighting,world:{sky:cadDefaultSky,intensity:world?.intensity??1,rotation:world?.rotation??0,
                background:world?.background??true}},zh?'启用程序化天空':'Use physical sky')}/>
          </>}
          <Button small icon="diagram-tree" text={zh?'编辑世界节点':'Edit world nodes'} disabled={disabled||uploading} onClick={openWorldNodes}/>
          {world && <Button small minimal icon="cross" aria-label={zh ? '移除世界环境' : 'Remove environment'} disabled={disabled || uploading}
            onClick={() => commit({...lighting, world:null},zh ? '移除环境光' : 'Remove environment')}/>}
        </div>
        <input type="file" accept=".hdr" hidden ref={fileInput} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file && !disabled && !uploading) void loadImage(file);
        }}/>
        {world && <>
          <SceneNumber label={zh ? '环境光强度' : 'Environment intensity'} value={world.intensity} limits={cadLightingLimits.environmentIntensity}
            disabled={disabled || uploading} onChange={intensity => commit({...lighting, world:{...world, intensity}})}/>
          <SceneNumber label={sky?(zh?'太阳方位角 (°)':'Sun rotation (°)'):(zh?'环境旋转 (°)':'Environment rotation (°)')}
            value={world.rotation} limits={cadLightingLimits.rotation}
            disabled={disabled || uploading} onChange={rotation => commit({...lighting, world:{...world, rotation}})}/>
          <Checkbox label={zh ? '显示环境背景' : 'Show environment background'} checked={world.background} disabled={disabled || uploading}
            onChange={event => commit({...lighting, world:{...world, background:event.currentTarget.checked}})}/>
        </>}
        {sky&&<CadSkyControls sky={sky} zh={zh} disabled={disabled||uploading} update={updateSky}/>}
        {error && <Callout role="alert" intent="danger" className="cad-model-error">{error}</Callout>}
      </div>
    </CadBlenderPropertyPanel>
    <CadBlenderPropertyPanel title={zh ? '色彩管理' : 'Color management'} icon="contrast" defaultOpen={false}
      summary={lighting.colorManagement ? transformLabels[display.viewTransform] : undefined}>
      <div className="cad-scene-section">
        <label className="cad-scene-field">
          <span>{displayLabel}</span>
          <HTMLSelect fill aria-label={displayLabel} value={display.viewTransform} disabled={disabled}
            options={cadSceneViewTransforms.map(value => ({value, label: transformLabels[value]}))}
            onChange={event => commit({...lighting, colorManagement: {...display, viewTransform: event.currentTarget.value as CadSceneViewTransform}}, colorLabel)}/>
        </label>
        <SceneNumber label={zh ? '曝光 (EV)' : 'Exposure (EV)'} value={display.exposure} limits={cadLightingLimits.exposure}
          disabled={disabled} onChange={exposure => commit({...lighting, colorManagement: {...display, exposure}}, colorLabel)}/>
      </div>
    </CadBlenderPropertyPanel>
    {worldDraft&&<Suspense fallback={<Spinner size={16}/>}>
      <WorldGraphDialog initial={worldDraft.graph} zh={zh} onUse={useWorldNodes} onClose={()=>setWorldDraft(undefined)}/>
    </Suspense>}
  </>;
}
