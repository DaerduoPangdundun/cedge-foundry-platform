import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,FormGroup,HTMLSelect} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CadModelComponent,CadWall} from '../modeling/cadModelingContracts';
import {cadNumericDisplay} from '../modeling/cadNumericDisplay';
import {cadDisplayObjectName} from '../i18n/cadEditorCopy';
import {cadDraftPath} from './cadDraftGeometry';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import type {CadDraftBoundaryPickerPanel} from './useCadDraftBoundaryPicker';
import {cadDraftWallBoundaryHits,cadDraftWallBoundaryEdit,cadDraftWallBoundaryModeHits,CadDraftWallBoundaryError,type CadDraftWallBoundaryMode,type CadDraftWallBoundaryCommand} from './cadDraftWallBoundary';
export function CadDraftWallBoundaryPanel({wall,boundaries,names,locked,locale,onUpdate,onPreview,command,onCommandConsumed,picker}:{wall:CadWall;boundaries:readonly CadModelComponent[];names:Record<string,string>;locked:boolean;locale:string;onUpdate:(next:CadWall,mode:CadDraftWallBoundaryMode)=>unknown|Promise<unknown>;onPreview?:(next:CadWall|undefined)=>void;command?:CadDraftWallBoundaryCommand;onCommandConsumed?:()=>void;picker?:CadDraftBoundaryPickerPanel}){
 const zh=locale.startsWith('zh'),title=zh?'墙段修剪／延伸':'Trim / extend wall';
 const [expanded,setExpanded]=useState(false),[endpoint,setEndpoint]=useState<'start'|'end'>('end'),[boundaryId,setBoundaryId]=useState(''),[hitKey,setHitKey]=useState(''),[submitting,setSubmitting]=useState(false),[failed,setFailed]=useState(false),flight=useRef(false),alive=useRef(true);
 const signature=JSON.stringify([wall,boundaries]),current=useRef(signature);current.current=signature;
 const [mode,setMode]=useState<CadDraftWallBoundaryMode>('both'),boundaryInput=useRef<HTMLSelectElement>(null),focusRequested=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{setBoundaryId('');setHitKey('');setFailed(false);setExpanded(false);},[JSON.stringify(wall)]);
 useEffect(()=>{if(!command)return;if(!locked){setMode(command.mode);setExpanded(true);setHitKey('');setFailed(false);focusRequested.current=true;}onCommandConsumed?.();},[command?.sequence]);
 useLayoutEffect(()=>{if(expanded&&focusRequested.current&&!locked){boundaryInput.current?.focus();focusRequested.current=false;}});
 const targets=boundaries.filter(item=>item.id!==wall.id&&cadDraftPath(item)),boundary=targets.find(item=>item.id===boundaryId);
 useEffect(()=>{
  const selection=picker?.selection;if(!selection||locked)return;
  if(targets.some(item=>item.id===selection.id)){setBoundaryId(selection.id);setHitKey('');setFailed(false);setExpanded(true);focusRequested.current=true;}
  picker.consume(selection.sequence);
 },[picker?.selection?.sequence,locked]);
 const hits=useMemo(()=>boundary?cadDraftWallBoundaryModeHits(cadDraftWallBoundaryHits(wall,boundary),endpoint,mode).sort((a,b)=>Math.abs(a.t-(endpoint==='end'?1:0))-Math.abs(b.t-(endpoint==='end'?1:0))):[],[wall,boundary,endpoint,mode]),hit=hits.find(item=>item.key===hitKey)??hits[0];
 const result=useMemo(()=>{if(!expanded||!boundary||!hit)return {};try{return {candidate:cadDraftWallBoundaryEdit(wall,boundary,endpoint,hit.key)};}catch(error){return {error:error instanceof CadDraftWallBoundaryError?error.reason:'unsupported'};}},[expanded,wall,boundary,endpoint,hit]);
 const candidate=result.candidate,quantity=candidate?cadDraftQuantities(candidate):undefined;
 useEffect(()=>{onPreview?.(locked?undefined:candidate);return()=>onPreview?.(undefined);},[candidate,locked,onPreview]);
 async function apply(){
  if(locked||flight.current||!candidate||current.current!==signature)return;flight.current=true;setSubmitting(true);setFailed(false);
  try{const accepted=await onUpdate(candidate,mode);if(alive.current&&current.current===signature){if(accepted===false)setFailed(true);else{setBoundaryId('');setHitKey('');}}}catch{if(alive.current&&current.current===signature)setFailed(true);}finally{flight.current=false;if(alive.current)setSubmitting(false);}
 }
 if(!targets.length)return null;
 return <details className="cad-draft-property-section cad-draft-wall-boundary" open={expanded} onToggle={event=>{setExpanded(event.currentTarget.open);if(!event.currentTarget.open&&picker?.active)picker.cancel();}}><summary>{title}</summary><form aria-label={title} onSubmit={event=>{event.preventDefault();void apply();}} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(event.key==='Escape'){event.preventDefault();if(picker?.active)picker.cancel();else{setBoundaryId('');setHitKey('');setFailed(false);}}}}>
  <p className="cad-draft-quantity-note">{zh?'在二维平面沿墙中心线修整到实际边界交点。移动起点时保留门窗原位置；会裁掉门窗的操作不可应用。':'In plan, adjust along the wall centreline to a real boundary intersection. Moving the start preserves opening positions; cuts through openings cannot be applied.'}</p>
  <FormGroup label={zh?'修整方式':'Boundary operation'}><HTMLSelect fill aria-label={zh?'修整方式':'Boundary operation'} value={mode} disabled={locked||submitting} options={[{value:'both',label:zh?'修剪或延伸':'Trim or extend'},{value:'trim',label:zh?'仅修剪（TR）':'Trim only (TR)'},{value:'extend',label:zh?'仅延伸（EX）':'Extend only (EX)'}]} onChange={event=>{setMode(event.currentTarget.value as CadDraftWallBoundaryMode);setHitKey('');setFailed(false);}}/></FormGroup>
  <FormGroup label={zh?'修整端点':'Wall endpoint'}><HTMLSelect fill aria-label={zh?'修整端点':'Wall endpoint'} value={endpoint} disabled={locked||submitting} options={[{value:'start',label:zh?'起点':'Start'},{value:'end',label:zh?'终点':'End'}]} onChange={event=>{setEndpoint(event.currentTarget.value as 'start'|'end');setHitKey('');setFailed(false);}}/></FormGroup>
  <FormGroup label={zh?'修整边界':'Trim boundary'}><HTMLSelect ref={boundaryInput} fill aria-label={zh?'修整边界':'Trim boundary'} value={boundaryId} disabled={locked||submitting} options={[{value:'',label:zh?'请选择边界物体':'Choose boundary object'},...targets.map(item=>({value:item.id,label:`${cadDisplayObjectName(names,item,locale)} · ${item.id}`}))]} onChange={event=>{setBoundaryId(event.currentTarget.value);setHitKey('');setFailed(false);}}/></FormGroup>
  {picker?<Button small type="button" icon="select" active={picker.active} text={picker.active?(zh?'取消边界选择':'Cancel boundary picking'):(zh?'在图中选择边界':'Pick boundary in drawing')} disabled={submitting||locked&&!picker.active} onClick={picker.active?picker.cancel:picker.begin}/>:null}
  {hits.length?<FormGroup label={zh?'目标交点':'Target intersection'}><HTMLSelect fill aria-label={zh?'目标交点':'Target intersection'} value={hit?.key??''} disabled={locked||submitting} options={hits.map(item=>({value:item.key,label:`${item.edgeIndex===undefined?(zh?'圆边界':'Circle'):`${zh?'边':'Edge'} ${item.edgeIndex+1}`} · (${item.point.map(cadNumericDisplay).join(', ')}) m`}))} onChange={event=>{setHitKey(event.currentTarget.value);setFailed(false);}}/></FormGroup>:boundary?<p role="status">{zh?(mode==='trim'?'该边界没有可缩短当前端点的交点。':mode==='extend'?'该边界没有可延长当前端点的交点。':'当前墙轴线与该边界没有唯一的有限边界交点。'):mode==='trim'?'No boundary intersection shortens this wall at the selected endpoint.':mode==='extend'?'No boundary intersection extends this wall at the selected endpoint.':'No unique intersection with a finite boundary exists on this wall axis.'}</p>:null}
  {quantity?.ok?<p role="status">{zh?'修整后中心线长度':'Centreline length after edit'}: {cadNumericDisplay(quantity.centerlineLengthM!)} m</p>:result.error?<p role="alert">{result.error==='wall_openings'?(zh?'修整会裁掉门窗，请选择其他交点。':'This edit would cut through an opening. Choose another intersection.'):(zh?'该交点会使墙段退化、反向或超出支持范围。':'This intersection would collapse, reverse or exceed the supported wall.')}</p>:null}
  <Button small type="submit" text={zh?'应用墙段修整':'Apply wall trim / extension'} disabled={locked||submitting||!candidate}/>
  {failed?<p role="alert">{zh?'原生建模未确认修整，请检查后重试。':'Native modeling did not confirm the edit. Check before retrying.'}</p>:null}
 </form></details>;
}
