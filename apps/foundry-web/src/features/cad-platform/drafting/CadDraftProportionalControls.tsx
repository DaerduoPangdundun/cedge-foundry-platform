import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,Checkbox,InputGroup,Menu,MenuItem,Popover} from '@blueprintjs/core';
import {useEffect,useRef} from 'react';
import {cadDraftProportionalCopy,cadDraftProportionalFalloffs,cadDraftProportionalOptions,type CadDraftProportionalSettings} from './cadDraftProportional';
export function CadDraftProportionalControls({value,locale,disabled,onChange,onFocusCanvas,onConfirm,onCancel,falloffOpen,onFalloffOpen}:{value:CadDraftProportionalSettings;locale:string;disabled:boolean;onChange:(value:CadDraftProportionalSettings)=>void;onFocusCanvas:()=>void;onConfirm?:()=>void;onCancel:()=>void;falloffOpen:boolean;onFalloffOpen:(open:boolean)=>void}){
 const copy=cadDraftProportionalCopy(locale),valid=!!cadDraftProportionalOptions(value);
 const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(disabled)onFalloffOpen(false);},[disabled,onFalloffOpen]);
 return <div className="cad-draft-proportional-controls" data-proportional-enabled={value.enabled} onKeyDown={event=>{if(falloffOpen&&event.key==='Escape'){event.preventDefault();event.stopPropagation();onFalloffOpen(false);onFocusCanvas();}}}>
  <Button small active={value.enabled} aria-pressed={value.enabled} text={copy.title+' (O)'} title={copy.hint} disabled={disabled} onClick={()=>{onChange({...value,enabled:!value.enabled});onFocusCanvas();}}/>
  {value.enabled?<><label>{copy.radius}<InputGroup small aria-label={copy.radius} value={value.value} disabled={disabled} intent={valid?'none':'danger'} title={valid?copy.hint:copy.invalid} onChange={event=>onChange({...value,value:event.currentTarget.value})} onKeyDown={event=>{event.stopPropagation();if(event.key==='Enter'&&valid&&onConfirm){event.preventDefault();onConfirm();onFocusCanvas();}if(event.key==='Escape'){event.preventDefault();onCancel();onFocusCanvas();}}}/></label>
   <Popover isOpen={falloffOpen&&!disabled} onInteraction={onFalloffOpen} placement="bottom-start" shouldReturnFocusOnClose={false} onOpening={()=>menu.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus()} content={<div ref={menu} onKeyDown={event=>{
    event.stopPropagation();const items=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitemradio]')],index=items.indexOf(document.activeElement as HTMLElement);
    if(event.key==='Escape'){event.preventDefault();onFalloffOpen(false);onFocusCanvas();}
    else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();items[event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:(index-1+items.length)%items.length]?.focus();}
    else if(event.key==='Enter'||event.key===' '){event.preventDefault();items[index]?.click();}
   }}><Menu aria-label={copy.falloff}>{cadDraftProportionalFalloffs.map((option,index)=><MenuItem key={option} role="menuitemradio" aria-checked={value.falloff===option} icon={value.falloff===option?'tick':'blank'} text={copy.labels[index]} onClick={()=>{onChange({...value,falloff:option});onFalloffOpen(false);onFocusCanvas();}}/>)}</Menu></div>}><Button small text={copy.labels[cadDraftProportionalFalloffs.indexOf(value.falloff)]} aria-label={copy.falloff} title="Shift O" disabled={disabled}/></Popover>
   <Checkbox inline label={copy.connected} checked={value.connected} disabled={disabled} onChange={event=>onChange({...value,connected:event.currentTarget.checked})}/>
   {!valid?<span role="alert">{copy.invalid}</span>:null}
  </>:null}
 </div>;
}
