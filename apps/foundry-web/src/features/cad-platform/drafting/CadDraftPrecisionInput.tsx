import {cadDraftExpressionCopy} from './cadDraftExpressionCopy';
import {cadDraftComposing} from './cadDraftComposition';
import {CadDraftWallLoopMetricsPopover} from './CadDraftWallLoopMetricsPopover';
import {cadDraftParseModalValue} from './cadDraftModalInput';
import {cadDraftCircleConstruction,cadCirclePointCount,cadCircleConstructionCopy} from './cadDraftCircleConstruction';
import {cadDraftDuplicateCopy} from './cadDraftDuplicateCopy';
import {cadDraftModalInputCopy} from './cadDraftModalCopy';
import {cadDraftSlideCopy} from './cadDraftSlideCopy';
export {cadDraftModalInputCopy} from './cadDraftModalCopy';
import {Button,InputGroup,Popover} from '@blueprintjs/core';
import {useEffect,useImperativeHandle,useLayoutEffect,useMemo,useRef,useState,type Ref} from 'react';
import {cadDraftPointInput} from './cadDraftPointInput';
import {cadDraftError,type CadDraftCopy} from './cadDraftCopy';
import type {CadDraftRequest,CadDraftStatus,CadDraftTool} from './cadDraftTypes';
import type {CadDraftModalDimension} from './cadDraftModalInput';
import {cadDraftWallDefaults} from '../modeling/cadDraftShape';
import {cadWallFootprintArea} from '../modeling/cadWallFootprintArea';

export function cadDraftModalDisplay(text:string,dimension:CadDraftModalDimension){
 if(text.trimStart().startsWith('=')){
  const result=cadDraftParseModalValue(text,dimension,true);
  return result.kind==='valid'?`${text} = ${Number(result.value.toPrecision(8))} ${dimension==='length'?'m':dimension==='angle'?'°':'×'}`:text;
 }
 const suffix=dimension==='length'?/(?:mm|cm|m)\s*$/:dimension==='angle'?/(?:deg|°|rad)\s*$/:null;
 return text+(suffix?.test(text)?'':dimension==='length'?' m':dimension==='angle'?'°':'×');
}
export function cadDraftActiveDimension(status:CadDraftStatus):CadDraftModalDimension|undefined{
 return status.sliding?(status.sliding.even?'length':'scale'):status.transform?(status.transform.mode==='rotate'?'angle':status.transform.mode==='scale'?'scale':'length'):status.insetting||status.extruding||status.beveling?'length':undefined;
}

/** Reuse the existing command-row field for coordinates and active modal values. */
export type CadDraftCoordinateEntry={start:(initial:string)=>boolean};
export function CadDraftPrecisionInput({tool,status,locked,onCommand,copy,wallThickness=cadDraftWallDefaults.thickness,coordinateEntryRef,onDirectEntryEnd}:{tool:CadDraftTool;status:CadDraftStatus;locked:boolean;onCommand:(kind:CadDraftRequest['kind'],value?:string)=>void;copy:CadDraftCopy;wallThickness?:number;coordinateEntryRef?:Ref<CadDraftCoordinateEntry>;onDirectEntryEnd?:()=>void}){
 const [coordinate,setCoordinate]=useState('');
 const coordinateInput=useRef<HTMLInputElement>(null);
 const composing=useRef(false);
 const directEntry=useRef(false),directCaret=useRef(false);
 useLayoutEffect(()=>{setCoordinate('');},[tool,status.circleMode]);
 // A preceding point can publish after the user starts typing the next one.
 // Enter clears its own submitted text; mouse consumption moves focus to canvas.
 useEffect(()=>{if(document.activeElement!==coordinateInput.current)setCoordinate('');},[JSON.stringify(status.draftPoints)]);
 const dimension=cadDraftActiveDimension(status);
 const numeric=status.transform?.value??status.extruding?.value??status.beveling?.value??status.insetting?.value??'',creation=['line','polyline','rectangle','circle'].includes(tool),labels=cadDraftModalInputCopy(copy.locale,Boolean(status.vertexEditing));
 const disabled=locked||!!status.mirroring||!dimension&&!creation&&!status.pending;
 const pointLimitReached=creation&&tool!=='polyline'&&status.draftPoints.length>=(tool==='circle'?cadCirclePointCount(status.circleMode??'radius'):2);
 const inputDisabled=disabled||!dimension&&pointLimitReached;
 useImperativeHandle(coordinateEntryRef,()=>({start(initial){
  if(inputDisabled||dimension||!creation||composing.current||!coordinateInput.current)return false;
  directEntry.current=true;directCaret.current=true;coordinateInput.current.focus();setCoordinate(initial);onCommand('point-preview',initial);return true;
 }}),[inputDisabled,dimension,creation,onCommand]);
 useLayoutEffect(()=>{if(directCaret.current){directCaret.current=false;const input=coordinateInput.current;if(input&&document.activeElement===input)input.setSelectionRange(input.value.length,input.value.length);}});
 const circleCopy=cadCircleConstructionCopy(copy.locale);
 const hint=status.sliding?cadDraftSlideCopy(copy.locale,status.sliding.edgeMode).hint:dimension?labels[dimension]:tool==='circle'&&status.circleMode==='three-point'?circleCopy.hint:tool==='circle'&&status.circleMode==='diameter'?circleCopy.diameterHint:copy.pointHelpPolar,helpTitle=dimension?labels.help:copy.pointHelpTitle;
 const fixedShape=tool==='rectangle'||tool==='circle'&&status.circleMode!=='three-point';
 const lastPoint=status.draftPoints.at(-1);
 const typed=pointLimitReached?'':coordinate.trim();
 const anchor=(fixedShape&&!typed||pointLimitReached)?status.draftPoints[0]:lastPoint;
 const target=!disabled&&!dimension&&creation&&anchor
  ? typed?cadDraftPointInput(typed,tool,lastPoint,status.pointer,status.drawingAxis):pointLimitReached?status.draftPoints[1]:status.pointer
  : null;
 const number=(value:number)=>String(Number(value.toPrecision(6)));
 const polylineTotals=useMemo(()=>{
  const points=status.draftPoints;
  if(tool!=='polyline'||points.length<2)return;
  let length=0;
  for(let i=1;i<points.length;i++)length+=Math.hypot(points[i]![0]-points[i-1]![0],points[i]![1]-points[i-1]![1]);
  const grossArea=length*wallThickness;
  const footprint=points.length>=3?cadWallFootprintArea(points,wallThickness):undefined;
  return {length,grossArea,footprint};
 },[tool,status.draftPoints,wallThickness]);
 const zh=copy.locale.startsWith('zh');
 const closure=status.draftClosure;
 const totalText=polylineTotals!==undefined&&[
  `${zh?'已画长度':'Drawn length'} ${number(polylineTotals.length)} m`,
  `${zh?'墙段占地毛面积':'Gross wall footprint'} ${number(polylineTotals.grossArea)} m²`,
  polylineTotals.footprint!==undefined&&polylineTotals.grossArea-polylineTotals.footprint>1e-9
   ?`${zh?'占地去重':'Wall footprint without overlap'} ${number(polylineTotals.footprint)} m²`:null,
  closure?.error?cadDraftError(copy,closure.error):closure?.areaM2!=null?`${zh?'闭合面积':'Area if closed'} ${number(closure.areaM2)} m²`:null
 ].filter(Boolean).join(' · ');
 let measurement:string|undefined;
 if(anchor&&target){
  const dx=target[0]-anchor[0],dy=target[1]-anchor[1];
  const distance=Math.hypot(dx,dy);
  if(tool==='rectangle'){
   if(dx!==0&&dy!==0)measurement=`${number(Math.abs(dx))} × ${number(Math.abs(dy))} m · ${number(Math.abs(dx*dy))} m²`;
  }else if(distance>0){
   if(tool!=='circle')measurement=`${number(distance)} m · ${number(Math.atan2(dy,dx)*180/Math.PI)}°`;
  }
 }
 if(tool==='circle'&&target){const circle=cadDraftCircleConstruction(status.circleMode??'radius',pointLimitReached?status.draftPoints:[...status.draftPoints,target]);if(circle)measurement=`R ${number(circle.radius)} m · ${number(Math.PI*circle.radius**2)} m²`;}
 function submit(){
  if(inputDisabled||composing.current)return;
  if(dimension){if(status.canFinish)onCommand('finish');return;}
  if(!typed)return;
  const valid=cadDraftPointInput(typed,tool,lastPoint,status.pointer,status.drawingAxis);onCommand('point',typed);if(valid){setCoordinate('');if(directEntry.current){directEntry.current=false;onDirectEntryEnd?.();}}
 }
 return <><InputGroup inputRef={coordinateInput} small aria-label={dimension?labels.label:copy.point} placeholder={status.sliding&&!status.sliding.even?'0.5':dimension==='length'?'100mm':dimension==='angle'?'90deg':dimension==='scale'?'1.5':copy.pointHint} title={hint} value={dimension?numeric:pointLimitReached?'':coordinate} disabled={inputDisabled} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={()=>{composing.current=false;directEntry.current=false;directCaret.current=false;}}
  onChange={event=>{if(dimension)onCommand('modal-value',event.currentTarget.value);else {setCoordinate(event.currentTarget.value);onCommand('point-preview',event.currentTarget.value);}}}
  onKeyDown={event=>{
   if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;
   event.stopPropagation();
   if(cadDraftComposing(event.nativeEvent,composing.current))return;
   if(!dimension&&tool==='polyline'&&!coordinate&&(event.ctrlKey||event.metaKey)&&event.code==='KeyZ'&&(status.draftPoints.length||status.canRedoPoint)){
    event.preventDefault();onCommand(event.shiftKey?'redo-point':'undo-point');return;
   }
   if(event.key==='Enter'){event.preventDefault();submit();}
   else if(event.key==='Escape'){event.preventDefault();if(!dimension)setCoordinate('');onCommand('cancel');if(directEntry.current){directEntry.current=false;onDirectEntryEnd?.();}}
  }}
  rightElement={<><Popover placement="top-start" content={<div data-testid="cad-draft-coordinate-help" style={{padding:12,maxWidth:340,lineHeight:1.6,fontSize:12,color:'#263442',background:'#fff'}} onKeyDown={event=>{if(!((event.ctrlKey||event.metaKey)&&event.code==='KeyS'))event.stopPropagation();}}>
   <strong>{helpTitle}</strong>{dimension?<><p>{hint}</p><p>{cadDraftExpressionCopy(copy.locale)}</p><p>{status.duplicating?cadDraftDuplicateCopy(copy.locale).hint:labels.confirm}</p></>:<><p>{copy.pointHelpStart}</p><p>{copy.pointHelpCoordinates}</p><p>{copy.pointHelpPolar}</p><p>{copy.pointHelpDistance}</p>{tool==='line'||tool==='polyline'?<p>{copy.pointHelpAxis}</p>:null}</>}
   <code style={{whiteSpace:'normal',overflowWrap:'anywhere'}}>{dimension==='length'?'100mm = 0.1m':dimension==='angle'?'1.5707963267948966rad = 90deg':dimension==='scale'?'1.5':"0,0 \u2192 @3m<30deg"}</code>
  </div>}><Button minimal small icon="help" aria-label={helpTitle} title={helpTitle}/></Popover><Button minimal small icon="arrow-right" aria-label={dimension?labels.apply:copy.addPoint} disabled={inputDisabled||(dimension?!status.canFinish:!typed)} onClick={submit}/></>}/>
  <span className="cad-draft-precision-measurement" title={measurement} aria-live={typed?"polite":"off"} hidden={!measurement}>{measurement}</span>
  {totalText?<span className="cad-draft-polyline-totals" title={`${totalText} · ${zh?'各墙段面积相加，转角重叠未扣减。':'Wall segment areas are added before deducting overlap at corners.'}`}>{totalText}</span>:null}
  {tool==='polyline'&&status.draftPoints.length>=3?<CadDraftWallLoopMetricsPopover points={status.draftPoints} thickness={wallThickness} locale={copy.locale} coordinatePending={status.coordinatePending}/>:null}</>;
}
