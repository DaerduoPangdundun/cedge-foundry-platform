import {Button,Callout,Checkbox} from '@blueprintjs/core';
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {useLayoutEffect,useRef,useState} from 'react';
import {cadIesGainLimit,cadIesGrid,cadImportIesProfile,type CadIesProfile} from '../lighting/cadIesProfile';
import {SceneNumber} from './CadSceneFields';

export function CadLightIesPanel({zh,profile,disabled,onChange}: {
  zh: boolean;
  profile?: CadIesProfile;
  disabled: boolean;
  onChange: (profile: CadIesProfile | undefined, label: string) => boolean;
}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const owner = useRef({disabled,profile,onChange});
  useLayoutEffect(() => {owner.current = {disabled,profile,onChange};});
  useLayoutEffect(() => () => {request.current++;},[]);
  const local = (cn:string,en:string) => zh ? cn : en;
  const peak = profile ? cadIesGrid(profile).peak : 0;

  function commit(value: CadIesProfile | undefined, label: string) {
    if (owner.current.disabled || !owner.current.onChange(value,label)) {
      setError(local('场景已变化，请重新操作。','The scene changed. Try the light edit again.'));
      return;
    }
    setError('');
  }

  async function importFile(file: File) {
    const ticket = ++request.current;
    const previous = owner.current.profile;
    setBusy(true);
    setError('');
    try {
      const next = await cadImportIesProfile(file);
      if (ticket === request.current && previous === owner.current.profile) commit(next,local('导入 IES 配光','Import IES profile'));
    } catch {
      if (ticket === request.current) setError(local('无法读取此 IES 文件。请选择包含完整角度和光强数据的 IES 文件。',
        'Unable to read this IES file. Choose an IES file with complete angle and intensity data.'));
    } finally {
      if (ticket === request.current) setBusy(false);
    }
  }

  return <div className="cad-scene-section" role="group" aria-label={local('IES 配光','IES photometry')}>
    <div className="cad-scene-buttons">
      <Button small icon="folder-open" text={local('导入 IES','Import IES')} loading={busy} disabled={disabled || busy} onClick={() => input.current?.click()} />
      {profile && <Button small minimal icon="cross" aria-label={local('移除 IES','Remove IES')} disabled={disabled || busy}
        onClick={() => commit(undefined,local('移除 IES 配光','Remove IES profile'))} />}
    </div>
    <input type="file" accept=".ies" hidden ref={input} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file && !disabled && !busy) void importFile(file);
    }} />
    {profile && <>
      <span className="cad-material-members" title={profile.name}>{profile.name} · {local('峰值','Peak')} {Number(peak.toPrecision(5)).toLocaleString()} cd</span>
      <Checkbox label={local('使用文件光强','Use measured candela')} checked={profile.mode === 'candela'} disabled={disabled || busy}
        onChange={event => commit({...profile,mode:event.currentTarget.checked ? 'candela' : 'relative'},local('更改 IES 光强模式','Change IES intensity mode'))}/>
      {profile.mode === 'candela' && <SceneNumber label={local('IES 光强倍率','IES intensity multiplier')} value={profile.gain}
        limits={[0,cadIesGainLimit(peak)]} disabled={disabled || busy}
        onChange={gain => commit({...profile,gain},local('编辑 IES 光强倍率','Edit IES intensity multiplier'))}/>}
    </>}
    {error && <Callout role="alert" intent="danger" className="cad-model-error">{error}</Callout>}
  </div>;
}
