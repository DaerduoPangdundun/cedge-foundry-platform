import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {useEffect,useMemo,useRef,useState} from 'react';
import {Button,FormGroup,HTMLSelect,InputGroup} from '@blueprintjs/core';
import type {CadSourceLine} from './cadModelingContracts';
import {cadSourceCalibrateScale,cadSourceReferenceMeasures,type CadSourceScaleCalibration,type CadSourceCalibrationReference} from './cadSourceScaleCalibration';

export function CadSourceScaleCalibrationPanel({lines,selected,disabled,locale,onApply,onDraftChange,onReferenceChange}:{lines:readonly CadSourceLine[];selected:readonly string[];disabled:boolean;locale:string;onApply:(value:CadSourceScaleCalibration)=>void;onDraftChange:()=>void;onReferenceChange?:(value:CadSourceCalibrationReference|undefined)=>void}){
 const zh=locale.startsWith('zh'),title=zh?'按已知尺寸校准单位':'Calibrate units from a known dimension';
 const references=useMemo(()=>lines.filter(line=>selected.includes(line.entityId)&&cadSourceReferenceMeasures(line).length>0),[lines,selected]);
 const [entityId,setEntityId]=useState(''),[measureKey,setMeasureKey]=useState(''),[reference,setReference]=useState('');
 const entity=references.find(line=>line.entityId===entityId)??references[0],measures=entity?cadSourceReferenceMeasures(entity):[],measure=measures.find(item=>item.key===measureKey)??measures[0],calibration=entity&&measure?cadSourceCalibrateScale(entity,measure.key,reference):null;
 const [expanded,setExpanded]=useState(false),referenceCallback=useRef(onReferenceChange);referenceCallback.current=onReferenceChange;
 useEffect(()=>{referenceCallback.current?.(expanded&&entity&&measure?{entityId:entity.entityId,fingerprint:entity.fingerprint,measureKey:measure.key}:undefined);},[expanded,entity?.entityId,entity?.fingerprint,measure?.key]);
 const label=(kind:'line'|'edge'|'diameter',edgeIndex?:number)=>kind==='diameter'?(zh?'圆直径':'Circle diameter'):kind==='line'?(zh?'线段长度':'Line length'):`${zh?'轮廓边':'Outline edge'} ${(edgeIndex??0)+1}`;
 return <details className="cad-source-scale-calibration" onToggle={event=>setExpanded(event.currentTarget.open)}><summary>{title}</summary>
  <p>{zh?'以已知实际尺寸校准选中原图对象的单位。此操作不修改原图；应用后仍需确认比例。':'Use a known physical dimension to calibrate selected source geometry. The original drawing stays unchanged; confirm the scale after applying.'}</p>
  {!entity?<p>{zh?'请先选择具有精确几何的直线、闭合轮廓或水平圆形。':'First select a line, closed outline or horizontal circle with exact source geometry.'}</p>:<>
   <FormGroup label={zh?'校准参照对象':'Calibration reference'}><HTMLSelect fill aria-label={zh?'校准参照对象':'Calibration reference'} value={entity.entityId} disabled={disabled} options={references.map(line=>({value:line.entityId,label:`${line.handle} / ${line.layer||'0'}`}))} onChange={event=>{setEntityId(event.currentTarget.value);setMeasureKey('');onDraftChange();}}/></FormGroup>
   <FormGroup label={zh?'参照几何长度':'Reference measure'}><HTMLSelect fill aria-label={zh?'参照几何长度':'Reference measure'} value={measure?.key??''} disabled={disabled} options={measures.map(item=>({value:item.key,label:`${label(item.kind,item.edgeIndex)} · ${Number(item.rawLength.toPrecision(10))} ${zh?'原图单位':'source units'}`}))} onChange={event=>{setMeasureKey(event.currentTarget.value);onDraftChange();}}/></FormGroup>
   <FormGroup label={zh?'已知实际长度':'Known physical length'} helperText="m / cm / mm"><InputGroup aria-label={zh?'已知实际长度':'Known physical length'} value={reference} disabled={disabled} placeholder="4000 mm" onChange={event=>{setReference(event.currentTarget.value);onDraftChange();}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();if(!disabled&&calibration)onApply(calibration);}}}/></FormGroup>
   {calibration?<p role="status">1 {zh?'原图单位':'source unit'} = {calibration.scale.toPrecision(10)} m</p>:reference.trim()?<p role="alert">{zh?'请输入有效的正长度；比例须在 1e-9 至 1000 米/原图单位之间。':'Enter a valid positive length; scale must be between 1e-9 and 1000 metres per source unit.'}</p>:null}
   <Button small text={zh?'应用校准比例':'Apply calibrated scale'} disabled={disabled||!calibration} onClick={()=>{if(!disabled&&calibration)onApply(calibration);}}/>
  </>}
 </details>;
}
