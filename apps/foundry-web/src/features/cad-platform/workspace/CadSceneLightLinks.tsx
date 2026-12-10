import {Button, HTMLSelect} from '@blueprintjs/core';
import {useState} from 'react';
import {cadEditLightLink, type CadLightLink, type CadLightLinkField} from '../lighting/cadLightLinks';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';

export function CadSceneLightLinks({field, value, objects, selection, disabled, zh, change}: {
  field: CadLightLinkField;
  value: CadLightLink | undefined;
  objects: ReadonlyMap<string, string>;
  selection: readonly string[];
  disabled: boolean;
  zh: boolean;
  change: (links: CadLightLink | undefined) => void;
}) {
  const [target, setTarget] = useState('');
  const receiver = field === 'receivers';
  const title = receiver ? zh ? '灯光链接' : 'Light linking' : zh ? '阴影链接' : 'Shadow linking';
  const objectLabel = receiver ? zh ? '受光对象' : 'Light receivers' : zh ? '投影对象' : 'Shadow blockers';
  const include = zh ? '包含' : 'Include', exclude = zh ? '排除' : 'Exclude';
  const entries = [...(value?.include ?? []).map(id => ({id, mode:'include'} as const)),
    ...(value?.exclude ?? []).map(id => ({id, mode:'exclude'} as const))];
  const selected = selection.filter(id => objects.has(id));
  const edit = (ids: readonly string[], mode: 'include' | 'exclude' | 'remove') => change(cadEditLightLink(value, ids, mode));

  return <CadBlenderPropertyPanel title={title} icon="link" summary={entries.length || undefined} defaultOpen={false}>
    <div className="cad-scene-section" role="group" aria-label={title}>
      <div className="cad-scene-field">
        <span>{objectLabel}</span>
        <HTMLSelect fill value={objects.has(target) ? target : ''} aria-label={objectLabel}
          disabled={disabled || !objects.size} onChange={event => setTarget(event.currentTarget.value)}
          options={[{value:'', label:zh ? '选择对象' : 'Choose an object'}, ...Array.from(objects, ([id,label]) => ({value:id,label}))]}/>
        <div className="cad-scene-buttons">
          <Button small text={include} disabled={disabled || !objects.has(target)} onClick={() => edit([target], 'include')}/>
          <Button small text={exclude} disabled={disabled || !objects.has(target)} onClick={() => edit([target], 'exclude')}/>
        </div>
      </div>
      {selected.length > 0 && <div className="cad-scene-buttons">
        <Button small minimal text={zh ? '包含所选对象' : 'Include selection'} disabled={disabled} onClick={() => edit(selected, 'include')}/>
        <Button small minimal text={zh ? '排除所选对象' : 'Exclude selection'} disabled={disabled} onClick={() => edit(selected, 'exclude')}/>
      </div>}
      {entries.map(({id, mode}) => {
        const label = objects.get(id) ?? id;
        return <div className="cad-scene-light-link-row" key={id}>
          <span title={label}>{label}</span>
          <HTMLSelect value={mode} aria-label={`${title} · ${label}`} disabled={disabled}
            options={[{value:'include',label:include},{value:'exclude',label:exclude}]}
            onChange={event => edit([id], event.currentTarget.value === 'include' ? 'include' : 'exclude')}/>
          <Button small minimal icon="cross" aria-label={zh ? `移除 ${label}` : `Unlink ${label}`} disabled={disabled}
            onClick={() => edit([id], 'remove')}/>
        </div>;
      })}
    </div>
  </CadBlenderPropertyPanel>;
}
