import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button, Checkbox, HTMLSelect, Popover} from '@blueprintjs/core';
import {CadDrawingLengthField} from './CadDrawingProperties';
import type {CadDrawingDocument} from './cadDrawingDocument';
import type {CadDrawingProportionalSettings} from './cadDrawingControlTransform';

type Props = {
 document:CadDrawingDocument;
 enabled:boolean;
 settings:CadDrawingProportionalSettings;
 disabled:boolean;
 locale?:string;
 onChange:(enabled:boolean,settings:CadDrawingProportionalSettings)=>boolean;
 onToggleFocus:()=>void;
};

export function CadDrawingProportionalControls(props:Props){
 const {document,enabled,settings,disabled,onChange}=props;
 const zh=props.locale?.startsWith('zh')??false;
 const label=zh?'比例编辑':'Proportional editing';
 const content=<div style={{padding:12,width:250}}>
  <Checkbox checked={settings.connectedOnly} disabled={disabled} label={zh?'仅影响连通顶点':'Connected only'} aria-label={zh?'仅影响连通顶点':'Connected only'}
   onChange={event=>onChange(enabled,{...settings,connectedOnly:event.currentTarget.checked})}/>
  <label className="cad-drawing-field">
   <span>{zh?'衰减':'Falloff'}</span>
   <HTMLSelect fill aria-label={zh?'比例衰减':'Proportional falloff'} value={settings.falloff} disabled={disabled}
    options={[{value:'smooth',label:zh?'平滑':'Smooth'},{value:'linear',label:zh?'线性':'Linear'}]}
    onChange={event=>onChange(enabled,{...settings,falloff:event.target.value as CadDrawingProportionalSettings['falloff']})}/>
  </label>
  <CadDrawingLengthField owner={document} label={zh?'影响半径':'Influence radius'} value={settings.radius}
   unit={document.displayUnit??'m'} disabled={disabled}
   onCommit={radius=>onChange(enabled,{...settings,radius})}/>
 </div>;
 return <div role="group" aria-label={label} style={{display:'flex',flexShrink:0}}>
  <Button small minimal active={enabled} aria-pressed={enabled} aria-label={label}
   title={zh?'比例编辑 · O':'Proportional editing · O'} text={label} disabled={disabled}
   onClick={()=>{if(onChange(!enabled,settings))props.onToggleFocus();}}/>
  <Popover content={content} placement="top-end" usePortal={false} disabled={disabled}>
   <Button small minimal icon="caret-down" aria-label={zh?'比例编辑设置':'Proportional editing settings'} disabled={disabled}/>
  </Popover>
 </div>;
}
