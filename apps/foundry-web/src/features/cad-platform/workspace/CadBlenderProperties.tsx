import {Button,Icon,type IconName} from '@blueprintjs/core';
import {useId,useState,type ReactNode} from 'react';
import type {CadBlenderCopy} from '../i18n/cadBlenderCopy';
import './CadBlenderWorkbench.css';

export type CadBlenderPropertyTab={id:string;label:string;icon:IconName;content:ReactNode};
export function CadBlenderProperties({tabs,active,onChange,copy}:{tabs:CadBlenderPropertyTab[];active:string;onChange:(id:string)=>void;copy:CadBlenderCopy}){
  const id=useId(),current=tabs.some(tab=>tab.id===active)?active:tabs[0]?.id;
  return <div className="cad-blender-properties-editor"><div className="cad-blender-properties-tabs" role="tablist" aria-label={copy.properties} aria-orientation="vertical">
    {tabs.map((tab,index)=><Button minimal key={tab.id} id={`${id}-tab-${tab.id}`} role="tab" icon={<Icon icon={tab.icon} size={18}/>} aria-label={tab.label} title={tab.label} aria-selected={current===tab.id} aria-controls={`${id}-panel-${tab.id}`} tabIndex={current===tab.id?0:-1} active={current===tab.id} onClick={()=>onChange(tab.id)} onKeyDown={event=>{
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const next=tabs[(index+(event.key==='ArrowDown'?1:-1)+tabs.length)%tabs.length];onChange(next.id);document.getElementById(`${id}-tab-${next.id}`)?.focus();}
    }}/>)}</div><div className="cad-blender-properties-panels">{tabs.map(tab=><section key={tab.id} id={`${id}-panel-${tab.id}`} role="tabpanel" aria-labelledby={`${id}-tab-${tab.id}`} hidden={current!==tab.id}>{tab.content}</section>)}</div></div>;
}
export function CadBlenderPropertyPanel({title,icon,children,summary,defaultOpen=true}:{title:string;icon?:IconName;children:ReactNode;summary?:string|number;defaultOpen?:boolean}){
  const [open,setOpen]=useState(defaultOpen),id=useId();
  return <section className="cad-blender-property-panel"><button type="button" className="cad-blender-property-heading" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}><Icon icon={open?'chevron-down':'chevron-right'} size={11}/>{icon?<Icon icon={icon} size={13}/>:null}<strong>{title}</strong>{summary!==undefined?<span className="cad-blender-property-summary">{summary}</span>:null}</button><div id={id} hidden={!open} className="cad-blender-property-body">{children}</div></section>;
}
