import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {useState} from 'react';
import {Button,Checkbox,Popover} from '@blueprintjs/core';
import {cadDraftSnapKinds,cadDraftSnapSettingsCopy,type CadDraftSnapKind} from './cadDraftSnapKinds';

/** View preferences only; changing targets neither commits nor cancels the active drawing. */
export function CadDraftSnapMenu({locale,kinds,onChange,disabled=false}:{locale:string;kinds:readonly CadDraftSnapKind[];onChange:(kinds:readonly CadDraftSnapKind[])=>void;disabled?:boolean}){
 const [open,setOpen]=useState(false),copy=cadDraftSnapSettingsCopy(locale);
 return <Popover placement="bottom-start" inheritDarkTheme={false} isOpen={open&&!disabled} onInteraction={setOpen} content={<div className="cad-draft-snap-menu" role="group" aria-label={copy.title} style={{padding:12,maxWidth:280,color:'#263442',background:'#fff'}} onKeyDown={event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);return;}
  if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;
  event.stopPropagation();
 }}>
  {cadDraftSnapKinds.map(kind=><Checkbox key={kind} label={copy[kind]} checked={kinds.includes(kind)} onChange={event=>onChange(cadDraftSnapKinds.filter(value=>value===kind?event.currentTarget.checked:kinds.includes(value)))}/>)}
  <Button small minimal text={copy.all} onClick={()=>onChange([...cadDraftSnapKinds])}/><Button small minimal text={copy.none} onClick={()=>onChange([])}/>
  <p style={{fontSize:11,marginBottom:0}}>{copy.note}</p>
 </div>}><Button minimal small icon="caret-down" aria-label={copy.title} title={copy.title} disabled={disabled} aria-expanded={open&&!disabled}/></Popover>;
}
