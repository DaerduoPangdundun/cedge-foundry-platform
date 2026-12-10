import {Button,HTMLSelect,InputGroup,Popover} from '@blueprintjs/core';
import {useEffect,useState} from 'react';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftPivotMode} from './cadDraftPivot';
import type {CadDraftStatus,CadDraftSnapAction} from './cadDraftTypes';
export type {CadDraftSnapAction} from './cadDraftTypes';
import {cadDraftPivotCopy} from './cadDraftPivotCopy';

export type CadDraftPivotControlsProps={locale:string;pivotMode:CadDraftPivotMode;cursor:CadSketchPoint;status:CadDraftStatus;busy?:boolean;onPivotModeChange:(mode:CadDraftPivotMode)=>void;onCursorChange:(point:CadSketchPoint)=>void;onSnap:(action:CadDraftSnapAction)=>void};
export function CadDraftPivotControls({locale,pivotMode,cursor,status,busy,onPivotModeChange,onCursorChange,onSnap}:CadDraftPivotControlsProps){
 const copy=cadDraftPivotCopy(locale),[coordinates,setCoordinates]=useState([String(cursor[0]),String(cursor[1])]);
 useEffect(()=>setCoordinates([String(cursor[0]),String(cursor[1])]),[cursor[0],cursor[1]]);
 const locked=Boolean(busy||status.busy||status.pending),canPlace=!locked&&status.canPlaceCursor!==false;
 const values=coordinates.map(value=>value.trim()===''?NaN:Number(value)),valid=values.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000);
 const apply=()=>{if(canPlace&&valid)onCursorChange([values[0]!,values[1]!]);};
 const actions:[CadDraftSnapAction,string,boolean][]=[['cursor-selection',copy.cursorSelection,Boolean(status.canSnapCursorToSelection)],['cursor-active',copy.cursorActive,Boolean(status.canSnapCursorToActive)],['cursor-origin',copy.cursorOrigin,canPlace],['selection-cursor',copy.selectionCursor,Boolean(status.canSnapSelectionToCursor)]];
 return <div className="cad-draft-pivot-controls" onKeyDown={event=>{if(!((event.ctrlKey||event.metaKey)&&event.code==='KeyS'))event.stopPropagation();}}>
  <HTMLSelect aria-label={copy.pivotLabel} title={pivotMode==='geometry'?copy.geometryHint:copy.pivotLabel} value={pivotMode} disabled={locked} onChange={event=>onPivotModeChange(event.currentTarget.value as CadDraftPivotMode)} options={(['geometry','bounds','active','cursor'] as const).map(mode=>({value:mode,label:copy[mode]}))}/>
  <Popover placement="bottom" content={<div className="cad-draft-cursor-popover">
   <strong>{copy.cursorLabel}</strong><p>{copy.hint}</p>
   <form onSubmit={event=>{event.preventDefault();apply();}}>
    {(['X','Y'] as const).map((axis,index)=><label key={axis}>{axis}<InputGroup small aria-label={`${copy.cursorLabel} ${axis}`} value={coordinates[index]} disabled={!canPlace} inputMode="decimal" onChange={event=>{const next=event.currentTarget.value;setCoordinates(previous=>previous.map((value,i)=>i===index?next:value));}}/></label>)}
    <Button small type="submit" text={copy.apply} disabled={!canPlace||!valid}/>
    {!valid?<p role="alert">{copy.invalid}</p>:null}
   </form>
   {actions.map(([action,label,enabled])=><Button key={action} minimal small text={label} disabled={locked||!enabled} onClick={()=>onSnap(action)}/>)}
  </div>}><Button minimal small icon="locate" aria-label={copy.cursorLabel} title={`${copy.cursorLabel} · Shift S`}/></Popover>
 </div>;
}
