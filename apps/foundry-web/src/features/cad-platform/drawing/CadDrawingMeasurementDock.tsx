import {Button, ButtonGroup} from '@blueprintjs/core';
import {useState,type ReactNode} from 'react';

export type CadDrawingMeasurementPane='geometry'|'net-regions';
type Props={
 locale?:string;
 pane:CadDrawingMeasurementPane;
 onPaneChange:(pane:CadDrawingMeasurementPane)=>void;
 onClose:()=>void;
 children:ReactNode;
};

export function CadDrawingMeasurementDock({locale='zh-CN',pane,onPaneChange,onClose,children}:Props){
 const zh=locale.startsWith('zh');
 const [expanded,setExpanded]=useState(false);
 return <section className="cad-drawing-measurement-dock" data-expanded={expanded}
  aria-label={zh?'二维几何量测明细':'2D geometry measurements'}>
  <header className="cad-drawing-measurement-heading">
   <ButtonGroup className="cad-drawing-measurement-modes" aria-label={zh?'量测项目':'Measurement mode'}>
    <Button small minimal icon="calculator" active={pane==='geometry'} aria-pressed={pane==='geometry'}
     text={zh?'几何量测':'Geometry quantities'} onClick={()=>onPaneChange('geometry')}/>
    <Button small minimal icon="polygon-filter" active={pane==='net-regions'} aria-pressed={pane==='net-regions'}
     text={zh?'净区域（含孔洞）':'Net regions (including holes)'} onClick={()=>onPaneChange('net-regions')}/>
   </ButtonGroup>
   <Button small minimal icon={expanded?'chevron-down':'chevron-up'} aria-expanded={expanded}
    aria-label={expanded?(zh?'缩小量测明细':'Shrink measurements'):(zh?'扩大量测明细':'Expand measurements')}
    onClick={()=>setExpanded(value=>!value)}/>
   <Button small minimal icon="cross" aria-label={zh?'关闭量测明细':'Close measurements'} onClick={onClose}/>
  </header>
  {pane==='net-regions'?<div className="cad-drawing-measurement-scroll">{children}</div>:children}
 </section>;
}
