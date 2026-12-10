import {HTMLSelect} from '@blueprintjs/core';
import {useState} from 'react';
import type {CadDrawingBoundaryContour} from './cadDrawingBoundaryTypes';
import {CadDrawingBoundaryPanel} from './CadDrawingBoundaryPanel';
import {CadDrawingNetRegionsPanel,type CadDrawingNetRegionsPanelProps} from './CadDrawingNetRegionsPanel';

type Props=CadDrawingNetRegionsPanelProps&{onBoundaryPreviewChange?:(contours:readonly CadDrawingBoundaryContour[])=>void};
/** Both modes measure current geometry without replacing it or adding history. */
export function CadDrawingRegionMeasurements(props:Props){
 const {document,selectedIds,locale='zh-CN',onPreviewChange,onBoundaryPreviewChange}=props;
 const zh=locale.startsWith('zh');
 const [mode,setMode]=useState<'objects'|'connected'>(()=>{
  const selected=new Set(selectedIds);
  return document.entities.some(e=>selected.has(e.id)&&(e.kind==='line'||e.kind==='arc'||e.kind==='path'||e.kind==='polyline'&&!e.closed))?'connected':'objects';
 });
 return <div>
  <label style={{display:'flex',alignItems:'center',gap:10,padding:'12px 16px 0',color:'#344251'}}>
   <span>{zh?'边界来源':'Boundary source'}</span>
   <HTMLSelect aria-label={zh?'边界来源':'Boundary source'} value={mode} onChange={event=>{onPreviewChange?.([]);onBoundaryPreviewChange?.([]);setMode(event.target.value as 'objects'|'connected');}} options={[
    {value:'objects',label:zh?'闭合图元':'Closed entities'},
    {value:'connected',label:zh?'线弧组合边界':'Connected line and arc boundaries'},
   ]}/>
  </label>
  {mode==='connected'?<CadDrawingBoundaryPanel {...props} onPreviewChange={()=>onPreviewChange?.([])} onBoundaryPreviewChange={onBoundaryPreviewChange}/>:<CadDrawingNetRegionsPanel {...props}/>}
 </div>;
}
