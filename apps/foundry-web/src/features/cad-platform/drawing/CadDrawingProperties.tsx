import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {CadDrawingSplineProperties,CadDrawingSplineMeasurements} from './CadDrawingSplineProperties';
import {cadDrawingEllipseCenter,cadDrawingEllipseClosed,cadDrawingEllipseWorldLength,cadDrawingEllipseWorldArea} from './cadDrawingEllipse';
import {cadDrawingArcLengthDimensionGeometry} from './cadDrawingArcLengthDimension';
import {CadDrawingRegionProperties} from './CadDrawingRegionProperties';
import {cadDrawingTextWorldHeight,cadDrawingTextLocalHeight} from './cadDrawingText';
import type {Ref} from 'react';
import {cadDrawingRadialDimensionLayout} from './cadDrawingRadialDimensionLayout';
import {cadDrawingSupportsTolerance,cadDrawingToleranceSuffix} from './cadDrawingDimensionTolerance';
import {Button, HTMLSelect, InputGroup,TextArea} from '@blueprintjs/core';
import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import {cadValidateDrawingDocument,type CadDrawingDocument, type CadDrawingEntity, type CadDrawingPoint, type CadDrawingDimension} from './cadDrawingDocument';
import {cadDrawingDefaultDimensionOffset} from './cadDrawingDefaultDimensionOffset';
import {cadDrawingArcSweepDimensionGeometry,cadDrawingArcSweepDimensionText} from './cadDrawingArcSweepDimension';
import {cadDrawingAngularDimensionGeometry} from './cadDrawingAngularDimension';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingResolveSelectedEdge} from './cadDrawingEdgeSelection';
import {cadDrawingQuantity,cadDrawingDimensionGeometry} from './cadDrawingGeometry';
import {cadDrawingSetEdgeLength,cadDrawingSetLineAngle,cadDrawingSetLineLength,cadDrawingSetPathEdgeRadius} from './cadDrawingDimensionEdit';


const isEditablePath=(entity:CadDrawingEntity|undefined):entity is Extract<CadDrawingEntity,{kind:'polyline'|'path'}>=>entity?.kind==='polyline'||entity?.kind==='path';
function lengthFieldText(value:number,unit:'m'|'cm'|'mm'){
 const scaled=value*(unit==='mm'?1000:unit==='cm'?100:1);
 return cadDrawingFormatNumber(scaled);
}
function angleFieldText(value:number){
 const degrees=value*180/Math.PI,magnitude=Math.abs(degrees);
 if(magnitude<360&&Number(magnitude.toFixed(4))===360)return String(Math.sign(degrees)*359.9999);
 return cadDrawingFormatNumber(degrees);
}
type NumericDraft={text:string;dirty:boolean;invalid:boolean};
export function CadDrawingLengthField({label,value,onCommit,disabled=false,unit='m',owner,inputRef}:{label:string;value:number;onCommit:(value:number)=>boolean|void;disabled?:boolean;unit?:'m'|'cm'|'mm';owner?:CadDrawingDocument;inputRef?:Ref<HTMLInputElement>}) {
 const fullText=String(value*(unit==='mm'?1000:unit==='cm'?100:1)),formatted=lengthFieldText(value,unit),initial={text:formatted,dirty:false,invalid:false};
 const composing=useRef(false),committedOwner=useRef(owner);
 const [draft,setDraft]=useState<NumericDraft>(initial),committedDraft=useRef<NumericDraft>(initial);
 const publish=(next:NumericDraft)=>{committedDraft.current=next;setDraft(next);};
 useLayoutEffect(()=>{committedOwner.current=owner;composing.current=false;const next={text:formatted,dirty:false,invalid:false};committedDraft.current=next;setDraft(next);},[value,unit,disabled,owner]);
 const commit=()=>{const current=committedDraft.current;if(disabled||composing.current||committedOwner.current!==owner||!current.dirty)return;
  const parsed=cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(current.text)?current.text:`${current.text} ${unit}`);
  if(parsed===null){publish({...current,invalid:true});return;}
  const accepted=parsed===value||onCommit(parsed)!==false;
  if(committedOwner.current!==owner||committedDraft.current!==current)return;
  if(!accepted){publish({...current,invalid:true});return;}
  publish({text:lengthFieldText(parsed,unit),dirty:false,invalid:false});
 };
 const focus=()=>{
  const current=committedDraft.current;
  if(!disabled&&committedOwner.current===owner&&!current.dirty)publish({...current,text:fullText});
 };
 const blur=()=>{
  commit();
  const current=committedDraft.current;
  if(committedOwner.current===owner&&!current.dirty&&current.text===fullText)publish({...current,text:formatted});
 };
 return <label className="cad-drawing-field"><span>{label}</span><InputGroup inputRef={inputRef} small aria-label={label} value={draft.text} disabled={disabled} intent={draft.invalid?'danger':'none'} rightElement={<span className="cad-drawing-unit">{unit}</span>} onChange={event=>{const previous=committedDraft.current,text=event.target.value;publish({text,dirty:previous.dirty||text!==previous.text,invalid:false});}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onFocus={focus} onBlur={blur} onKeyDown={event=>{if(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Enter'){event.preventDefault();commit();}if(event.key==='Escape'){event.preventDefault();publish({text:formatted,dirty:false,invalid:false});event.stopPropagation();}}}/></label>;
}

export function CadDrawingAngleField({label,value,onCommit,disabled=false,owner}:{label:string;value:number;onCommit:(radians:number)=>boolean|void;disabled?:boolean;owner?:CadDrawingDocument}){
 const fullText=String(value*180/Math.PI),formatted=angleFieldText(value),initial={text:formatted,dirty:false,invalid:false};
 const composing=useRef(false),committedOwner=useRef(owner);
 const [draft,setDraft]=useState<NumericDraft>(initial),committedDraft=useRef<NumericDraft>(initial);
 const publish=(next:NumericDraft)=>{committedDraft.current=next;setDraft(next);};
 useLayoutEffect(()=>{committedOwner.current=owner;composing.current=false;const next={text:formatted,dirty:false,invalid:false};committedDraft.current=next;setDraft(next);},[value,disabled,owner]);
 const commit=()=>{const current=committedDraft.current;if(disabled||composing.current||committedOwner.current!==owner||!current.dirty)return;
  const input=current.text.trim();if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(input)){publish({...current,invalid:true});return;}
  const radians=Number(input)*Math.PI/180;if(!Number.isFinite(radians)){publish({...current,invalid:true});return;}
  const accepted=radians===value||onCommit(radians)!==false;
  if(committedOwner.current!==owner||committedDraft.current!==current)return;
  if(!accepted){publish({...current,invalid:true});return;}
  publish({text:angleFieldText(radians),dirty:false,invalid:false});
 };
 const focus=()=>{
  const current=committedDraft.current;
  if(!disabled&&committedOwner.current===owner&&!current.dirty)publish({...current,text:fullText});
 };
 const blur=()=>{
  commit();
  const current=committedDraft.current;
  if(committedOwner.current===owner&&!current.dirty&&current.text===fullText)publish({...current,text:formatted});
 };
 return <label className="cad-drawing-field"><span>{label}</span><InputGroup small aria-label={label} value={draft.text} disabled={disabled} intent={draft.invalid?'danger':'none'} rightElement={<span className="cad-drawing-unit">°</span>} onChange={event=>{const previous=committedDraft.current,text=event.target.value;publish({text,dirty:previous.dirty||text!==previous.text,invalid:false});}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onFocus={focus} onBlur={blur} onKeyDown={event=>{if(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Enter'){event.preventDefault();commit();}if(event.key==='Escape'){event.preventDefault();publish({text:formatted,dirty:false,invalid:false});event.stopPropagation();}}}/></label>;
}

function CadDrawingPlainTextField({value,label,disabled,onCommit,owner}:{value:string;label:string;disabled:boolean;onCommit:(text:string)=>boolean;owner:CadDrawingDocument}){
 const [text,setText]=useState(value),[invalid,setInvalid]=useState(false),composing=useRef(false),committedOwner=useRef(owner),currentText=useRef(value);
 useLayoutEffect(()=>{committedOwner.current=owner;composing.current=false;currentText.current=value;setText(value);setInvalid(false);},[value,disabled,owner]);
 const commit=()=>{if(disabled||composing.current||committedOwner.current!==owner||currentText.current===value)return;const candidate=currentText.current,accepted=onCommit(candidate);if(committedOwner.current!==owner||currentText.current!==candidate)return;setInvalid(!accepted);};
 return <label className="cad-drawing-field"><span>{label}</span><TextArea aria-label={label} fill rows={4} value={text} disabled={disabled} intent={invalid?'danger':'none'} onChange={event=>{currentText.current=event.target.value;setText(event.target.value);setInvalid(false);}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={commit} onKeyDown={event=>{event.stopPropagation();if(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();commit();}if(event.key==='Escape'){event.preventDefault();currentText.current=value;setText(value);setInvalid(false);}}} onKeyUp={event=>event.stopPropagation()}/></label>;
}

function CadDrawingNameField({value,label,disabled,onCommit,owner}:{value?:string;label:string;disabled:boolean;onCommit:(name:string|undefined)=>boolean;owner?:CadDrawingDocument}){
 const [text,setText]=useState(value??''),[invalid,setInvalid]=useState(false);
 const composing=useRef(false),committedOwner=useRef(owner);
 useLayoutEffect(()=>{committedOwner.current=owner;composing.current=false;setText(value??'');setInvalid(false);},[value,disabled,owner]);
 const commit=()=>{if(disabled||composing.current||committedOwner.current!==owner)return;if(/[\u0000-\u001f\u007f]/u.test(text)){setInvalid(true);return;}const name=text.trim()||undefined;if(name===value){setText(name??'');setInvalid(false);return;}setInvalid(!onCommit(name));};
 return <label className="cad-drawing-field"><span>{label}</span><InputGroup small aria-label={label} value={text} disabled={disabled} intent={invalid?'danger':'none'} onChange={event=>{setText(event.target.value);setInvalid(false);}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={commit} onKeyDown={event=>{if(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Enter'){event.preventDefault();commit();}if(event.key==='Escape'){setText(value??'');setInvalid(false);event.stopPropagation();}}}/></label>;
}



function CadDrawingDimensionEditor({document,entity,editable,locale,onChange,onError,onAddDimension,vertexSelection,onEdgeInspection,edgeSelection}:{document:CadDrawingDocument;entity:Extract<CadDrawingEntity,{kind:'line'|'polyline'|'path'}>;editable:boolean;locale:string;onChange:(doc:CadDrawingDocument,label:string,options?:{annotationOnly?:boolean})=>boolean|void;onError?:(message:string)=>void;onAddDimension?:(edgeIndex:number,kind?:'aligned'|'radius'|'diameter'|'arc-length'|'arc-sweep',axis?:'x'|'y',edgeCount?:number)=>void;vertexSelection?:{entityId:string;indices:readonly number[]};onEdgeInspection?:(selection:{entityId:string;edgeIndex:number}|null)=>void;edgeSelection?:{entityId:string;edgeIndex:number;revision:number}}){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const [anchor,setAnchor]=useState<'start'|'end'|'center'>('start');
 const points=entity.kind==='line'?[entity.start,entity.end]:entity.points,edgeCount=entity.kind==='line'?1:points.length-(entity.closed?0:1);
 const handles=vertexSelection?.entityId===entity.id?vertexSelection.indices:undefined,resolved=cadDrawingResolveSelectedEdge(entity,handles??[]);
 const explicitEdge=edgeSelection?.entityId===entity.id&&Number.isInteger(edgeSelection.edgeIndex)&&edgeSelection.edgeIndex>=0&&edgeSelection.edgeIndex<edgeCount&&Number.isSafeInteger(edgeSelection.revision)&&edgeSelection.revision>=0?edgeSelection:undefined;
 const ownerKey=JSON.stringify([entity.id,entity.kind,edgeCount,handles??null,explicitEdge?[explicitEdge.edgeIndex,explicitEdge.revision]:null,document.sourceCopy?.source.projectId,document.sourceCopy?.source.fileId,document.sourceCopy?.source.sourceSha256,document.originMetres]);
 const initialText=explicitEdge?String(explicitEdge.edgeIndex+1):resolved.kind==='edge'?String(resolved.edgeIndex+1):resolved.kind==='none'?'1':'';
 const [edgeDraft,setEdgeDraft]=useState(()=>({ownerKey,text:initialText}));
 // Derive new owners synchronously. A suspended render never publishes or
 // overwrites the committed owner's explicit draft.
 const edgeText=edgeDraft.ownerKey===ownerKey?edgeDraft.text:initialText;
 useLayoutEffect(()=>{setEdgeDraft(current=>current.ownerKey===ownerKey?current:{ownerKey,text:initialText});},[ownerKey,initialText]);
 const requested=/^\d+$/u.test(edgeText.trim())?Number(edgeText)-1:NaN,validIndex=Number.isInteger(requested)&&requested>=0&&requested<edgeCount,index=validIndex?requested:0;
 useLayoutEffect(()=>{onEdgeInspection?.(validIndex?{entityId:entity.id,edgeIndex:requested}:null);return()=>onEdgeInspection?.(null);},[onEdgeInspection,ownerKey,entity.id,validIndex,requested]);
 const a=points[index]!,b=points[(index+1)%points.length]!,arc=validIndex&&entity.kind==='path'?cadDrawingPathEdge(entity,index).arc:undefined,length=arc?arc.radius*Math.abs(arc.sweepAngle):Math.hypot(b[0]-a[0],b[1]-a[1]);
 const [arcCountDraft,setArcCountDraft]=useState(()=>({document,ownerKey,text:'1'}));
 const arcCountText=arcCountDraft.document===document&&arcCountDraft.ownerKey===ownerKey?arcCountDraft.text:'1';
 const arcCount=/^\d+$/u.test(arcCountText.trim())?Number(arcCountText):NaN;
 const arcRangeError=(kind:'arc-length'|'arc-sweep')=>{
  if(!arc||entity.kind!=='path')return '';
  try{
   if(!Number.isSafeInteger(arcCount)||arcCount<1)throw Error(t('请输入有效的圆弧边数。','Enter a valid arc edge count.'));
   const dimension={id:'arc-range-preview',entityId:entity.id,kind,edgeIndex:index,...(arcCount>1?{edgeCount:arcCount}:{}),offset:cadDrawingDefaultDimensionOffset(entity,kind,index,arcCount)};
   if(kind==='arc-length')cadDrawingArcLengthDimensionGeometry(entity,dimension);else cadDrawingArcSweepDimensionGeometry(entity,dimension);
   return '';
  }catch(error){return error instanceof Error?error.message:String(error);}
 };
 const lengthRangeError=arcRangeError('arc-length'),sweepRangeError=arcRangeError('arc-sweep');
 const commit=(operation:()=>CadDrawingDocument,label:string)=>{if(!editable||!validIndex)return false;try{return onChange(operation(),label)!==false;}catch(error){onError?.(error instanceof Error?error.message:String(error));return false;}};
 const sweep=(value:number)=>{if(entity.kind!=='path')return false;if(!Number.isFinite(value)||Math.abs(value)>=2*Math.PI||value===0&&entity.bulges[index]!==0){onError?.(t('曲边扫角须非零且绝对值小于360°；当前不支持隐式拉直曲边。','A curved edge sweep must be nonzero and strictly within 360°. Implicit straightening is not supported.'));return false;}return commit(()=>cadValidateDrawingDocument({...document,entities:document.entities.map(e=>e.id===entity.id?{...entity,bulges:entity.bulges.map((bulge,i)=>i===index?Math.tan(value/4):bulge)}:e)}),t('修改边扫角','Set edge sweep'));};
 return <div className="cad-drawing-dimension-editor">
  {(isEditablePath(entity)||!!handles?.length)&&<label className="cad-drawing-field"><span>{t('所选边','Selected edge')}</span><InputGroup small aria-label={t('长度编辑边','Length edit edge')} inputMode="numeric" value={edgeText} disabled={!editable} intent={validIndex?'none':'danger'} onChange={event=>setEdgeDraft({ownerKey,text:event.target.value})}/></label>}
  {isEditablePath(entity)&&<p>{t('边编号从1开始','Edge numbers start at 1')}: 1–{edgeCount}</p>}
  {resolved.kind==='ambiguous'&&!validIndex&&<p role="status">{t('\u8bf7\u660e\u786e\u8f93\u5165\u8fb9\u7f16\u53f7\uff1b\u5f53\u524d\u9876\u70b9\u9009\u62e9\u65e0\u6cd5\u552f\u4e00\u786e\u5b9a\u4e00\u6761\u8fb9\u3002','Choose an edge number explicitly; the selected vertices do not identify one unique edge.')}</p>}
  {!validIndex&&<p role="alert">{t('请输入有效的边编号。','Enter a valid edge number.')}</p>}
  {!arc&&<label className="cad-drawing-field"><span>{t('固定锚点','Fixed anchor')}</span><HTMLSelect aria-label={t('尺寸编辑锚点','Dimension edit anchor')} value={anchor} disabled={!editable||!validIndex} onChange={event=>setAnchor(event.target.value as typeof anchor)} options={[{value:'start',label:t('起点','Start')},{value:'end',label:t('终点','End')},{value:'center',label:t('中点','Center')}]}/></label>}
  {validIndex&&!arc&&<CadDrawingLengthField owner={document} key={`${ownerKey}-${index}`} label={entity.kind==='line'?t('直线长度','Line length'):t('边长度','Edge length')} value={length} unit={document.displayUnit??'m'} disabled={!editable} onCommit={value=>commit(()=>entity.kind==='line'?cadDrawingSetLineLength(document,entity.id,value,{anchor}):cadDrawingSetEdgeLength(document,entity.id,index,value,{anchor}),t('修改长度','Set length'))}/>}
  {arc&&entity.kind==='path'&&<><p><span>{t('解析弧长','Analytic arc length')}: </span><output aria-label={t('弧长','Arc length')}>{lengthFieldText(length,document.displayUnit??'m')} {document.displayUnit??'m'}</output></p><CadDrawingLengthField owner={document} key={`radius-${ownerKey}-${index}`} label={t('边半径','Edge radius')} value={arc.radius} unit={document.displayUnit??'m'} disabled={!editable} onCommit={radius=>commit(()=>cadDrawingSetPathEdgeRadius(document,entity.id,index,radius),t('修改边半径','Set edge radius'))}/></>}
  {validIndex&&entity.kind==='path'&&<CadDrawingAngleField owner={document} key={`sweep-${ownerKey}-${index}`} label={t('边扫角','Edge sweep')} value={arc?.sweepAngle??0} disabled={!editable} onCommit={sweep}/>}
  {entity.kind==='line'&&<CadDrawingAngleField owner={document} label={t('方向角','Direction angle')} value={Math.atan2(b[1]-a[1],b[0]-a[0])} disabled={!editable} onCommit={angle=>commit(()=>cadDrawingSetLineAngle(document,entity.id,angle,{anchor}),t('修改方向角','Set direction angle'))}/>}
  {onAddDimension&&<Button small text={arc?t('半径标注','Radius dimension'):t('对齐标注','Aligned dimension')} disabled={!editable||!validIndex} onClick={()=>{if(editable&&validIndex)onAddDimension(index,arc?'radius':'aligned');}}/>}
  {!arc&&onAddDimension&&<div className="cad-drawing-dimension-actions">{(['x','y'] as const).map(axis=><Button key={axis} small icon={axis==='x'?'arrows-horizontal':'arrows-vertical'} text={axis==='x'?t('水平标注','Horizontal dimension'):t('垂直标注','Vertical dimension')} disabled={!editable||!validIndex} onClick={()=>{if(editable&&validIndex)onAddDimension(index,'aligned',axis);}}/>)}</div>}
  {arc&&onAddDimension&&<Button small text={t('直径标注','Diameter dimension')} disabled={!editable||!validIndex} onClick={()=>{if(editable&&validIndex)onAddDimension(index,'diameter');}}/>}
  {arc&&onAddDimension&&<>
   <label className="cad-drawing-field"><span>{t('标注圆弧边数','Arc edge count')}</span><InputGroup small aria-label={t('新标注圆弧边数','New annotation arc edge count')} inputMode="numeric" value={arcCountText} disabled={!editable} intent={lengthRangeError?'danger':'none'} onChange={event=>setArcCountDraft({document,ownerKey,text:event.target.value})}/></label>
   <div className="cad-drawing-dimension-actions"><Button small text={t('弧长标注','Arc length dimension')} disabled={!editable||!validIndex||!!lengthRangeError} onClick={()=>{if(editable&&validIndex&&!lengthRangeError)onAddDimension(index,'arc-length',undefined,arcCount);}}/><Button small text={t('扫角标注','Arc sweep dimension')} disabled={!editable||!validIndex||!!sweepRangeError} onClick={()=>{if(editable&&validIndex&&!sweepRangeError)onAddDimension(index,'arc-sweep',undefined,arcCount);}}/></div>
   {entity.kind==='path'&&entity.closed&&!lengthRangeError&&index+arcCount>edgeCount&&<p role="status">{t('标注范围跨过闭合边。','The annotation range wraps around the closed path.')}</p>}
   {(lengthRangeError||sweepRangeError)&&<p role="status">{lengthRangeError||sweepRangeError}</p>}
  </>}
  {arc&&<p>{t('圆弧的直径指其所在圆的直径，不代表已识别为闭合孔或围合面积。','An arc diameter measures its supporting circle; it does not establish a closed hole or enclosed area.')}</p>}
  <p>{arc?t('半径和扫角编辑保持两端点不变；曲边始终是解析圆弧，关联尺寸随实际曲线更新。','Radius and sweep edits keep both endpoints fixed. Curved edges remain analytic arcs and linked dimensions follow the actual curve.'):entity.kind==='line'?t('方向角从 +X 轴逆时针计量；修改时保留所选锚点。','Direction is measured counterclockwise from +X; the selected anchor remains fixed.'):t('沿所选直边原方向调整端点；其余顶点保持不变，相邻边可能随之改变。','Endpoints move along the selected straight edge direction; other vertices remain unchanged and adjacent edges may change.')}</p>
 </div>;
}

function angularDegreesText(value:number,locale:string){
 if(!Number.isFinite(value)||value<=0||value>=360)throw Error('Invalid angular dimension value');
 return (Number(value.toFixed(4))===360?'359.9999':cadDrawingFormatNumber(value,locale))+'°';
}

function CadDrawingAngularEditor({document,entity,editable,locale,onChange,onError,vertexSelection}:{document:CadDrawingDocument;entity:Extract<CadDrawingEntity,{kind:'polyline'|'path'}>;editable:boolean;locale:string;onChange:(doc:CadDrawingDocument,label:string,options?:{annotationOnly?:boolean})=>boolean|void;onError?:(message:string)=>void;vertexSelection?:{entityId:string;indices:readonly number[]}}){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const handles=vertexSelection?.entityId===entity.id?vertexSelection.indices:undefined,selectionKey=JSON.stringify(handles??null);
 const radiusAt=(index:number)=>{const point=entity.points[index],before=entity.points[(index-1+entity.points.length)%entity.points.length],after=entity.points[(index+1)%entity.points.length];return point&&before&&after?Math.min(Math.hypot(before[0]-point[0],before[1]-point[1]),Math.hypot(after[0]-point[0],after[1]-point[1]))/3:NaN;};
 const [vertexText,setVertexText]=useState(()=>handles?.length===1?String(handles[0]!+1):handles&&handles.length>1?'':entity.closed?'1':'2'),[reflex,setReflex]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{if(handles&&handles.length>1){setVertexText('');setNotice('');return;}if(handles?.length===1)try{cadDrawingAngularDimensionGeometry(document,{id:'angular-selection',entityId:entity.id,kind:'angle',vertexIndex:handles[0]!,offset:radiusAt(handles[0]!)});setVertexText(String(handles[0]!+1));setNotice('');}catch{/* An invalid viewport corner must not silently replace the explicit input. */}},[entity.id,selectionKey]);
 const vertexIndex=/^\d+$/u.test(vertexText.trim())?Number(vertexText)-1:NaN,radius=radiusAt(vertexIndex);
 let value:string|undefined,error:string|undefined;
 try{
  if(!Number.isInteger(vertexIndex)||vertexIndex<0||vertexIndex>=entity.points.length||!entity.closed&&(vertexIndex===0||vertexIndex===entity.points.length-1))throw Error(t('请选择有效角点：开放路径只允许内点，闭合路径允许任意顶点。','Choose a valid corner: open paths allow interior vertices only; closed paths allow any vertex.'));
  value=angularDegreesText(cadDrawingAngularDimensionGeometry(document,{id:'angular-preview',entityId:entity.id,kind:'angle',vertexIndex,reflex,offset:radius}).valueDegrees,locale);
 }catch(reason){error=reason instanceof Error?reason.message:String(reason);}
 const add=()=>{if(!editable||error||value===undefined)return;try{
  const dimension:CadDrawingDimension={id:`dimension-${globalThis.crypto?.randomUUID?.()??Date.now().toString(36)}`,entityId:entity.id,kind:'angle',vertexIndex,reflex,offset:radius};
  const next=cadValidateDrawingDocument({...document,dimensions:[...document.dimensions,dimension]});
  if(onChange(next,t('添加角度标注','Add angular dimension'),{annotationOnly:true})===false){setNotice(t('角度标注未被接受；输入已保留。','The angular dimension was not accepted; your input is retained.'));return;}
  setNotice('');
 }catch(reason){const message=reason instanceof Error?reason.message:String(reason);setNotice(message);onError?.(message);}};
 return <div className="cad-drawing-angular-editor" style={{display:'grid',gap:6,color:'#344251'}}>
  <label className="cad-drawing-field"><span style={{color:'#344251'}}>{t('角点编号','Corner vertex')}</span><InputGroup small aria-label={t('角点编号','Angular vertex')} inputMode="numeric" value={vertexText} disabled={!editable} intent={error?'danger':'none'} onChange={event=>{setVertexText(event.target.value);setNotice('');}}/></label>
  <label className="cad-drawing-field"><span style={{color:'#344251'}}>{t('角度范围','Angular sweep')}</span><HTMLSelect aria-label={t('角度范围','Angular sweep')} value={reflex?'reflex':'minor'} disabled={!editable} options={[{value:'minor',label:t('小角（不超过180°）','Minor angle (up to 180°)')},{value:'reflex',label:t('反角（360°减小角）','Reflex angle (360° minus minor)')}]} onChange={event=>{setReflex(event.target.value==='reflex');setNotice('');}}/></label>
  <p style={{margin:0,color:'#526171'}}>{t('顶点编号从1开始；角度读取真实几何，不随长度显示单位换算。','Vertex numbers start at 1; angles follow the actual geometry and do not scale with length display units.')}</p>
  {handles&&handles.length>1&&<p style={{margin:0,color:'#526171'}}>{t('已选择多个顶点；请明确输入一个角点编号。','Multiple vertices are selected; explicitly enter one corner number.')}</p>}
  {value!==undefined&&<output aria-label={t('待添加角度','Angular preview value')} style={{color:'#344251'}}>{value}</output>}
  {error&&<p role="alert" style={{margin:0,color:'#a6212a'}}>{error}</p>}
  <Button small text={t('添加角度标注','Add angular dimension')} disabled={!editable||!!error||value===undefined} onClick={add}/>
  {notice&&<p role="status" style={{margin:0,color:'#a6212a'}}>{notice}</p>}
 </div>;
}

function CadDrawingAngularDimensionRow({document,dimension,editable,locale,onChange,onError}:{document:CadDrawingDocument;dimension:CadDrawingDimension;editable:boolean;locale:string;onChange:(doc:CadDrawingDocument,label:string,options?:{annotationOnly?:boolean})=>boolean|void;onError?:(message:string)=>void}){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 let value:string|undefined,error:string|undefined;
 try{value=angularDegreesText(cadDrawingAngularDimensionGeometry(document,dimension).valueDegrees,locale);}catch(reason){error=reason instanceof Error?reason.message:String(reason);}
 const change=(patch:{offset?:number;reflex?:boolean},label:string)=>{if(!editable)return false;try{
  const replacement={...dimension,...patch};cadDrawingAngularDimensionGeometry(document,replacement);
  return onChange(cadValidateDrawingDocument({...document,dimensions:document.dimensions.map(d=>d.id===dimension.id?replacement:d)}),label,{annotationOnly:true})!==false;
 }catch(reason){onError?.(reason instanceof Error?reason.message:String(reason));return false;}};
 return <div data-dimension-id={dimension.id} className="cad-drawing-dimension is-angular" style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:6,color:'#344251'}}>
  <span style={{gridColumn:'1 / -1',color:'#344251'}}>{t('角度','Angle')} · {t('顶点','Vertex')} {dimension.vertexIndex===undefined?'—':dimension.vertexIndex+1} · <output aria-label={t('角度值','Angular value')}>{value??t('无效角度','Invalid angle')}</output></span>
  <CadDrawingLengthField owner={document} label={t('标注半径','Radius')} value={dimension.offset} unit={document.displayUnit??'m'} disabled={!editable} onCommit={offset=>change({offset},t('调整角标注半径','Set angular dimension radius'))}/>
  <Button small minimal icon="cross" aria-label={t('删除尺寸','Delete dimension')} disabled={!editable} onClick={()=>{if(editable)onChange({...document,dimensions:document.dimensions.filter(d=>d.id!==dimension.id)},t('删除尺寸','Delete dimension'),{annotationOnly:true});}}/>
  <label className="cad-drawing-field" style={{gridColumn:'1 / -1'}}><span style={{color:'#344251'}}>{t('类型','Sweep')}</span><HTMLSelect aria-label={t('角度范围','Angular sweep')} value={dimension.reflex?'reflex':'minor'} disabled={!editable} options={[{value:'minor',label:t('小角','Minor angle')},{value:'reflex',label:t('反角','Reflex angle')}]} onChange={event=>change({reflex:event.target.value==='reflex'},t('切换角标注范围','Change angular sweep'))}/></label>
  {error&&<p role="alert" style={{gridColumn:'1 / -1',margin:0,color:'#a6212a'}}>{error}</p>}
 </div>;
}

function CadDrawingLinearDimensionRow({document,dimension,editable,locale,onChange,onError}:{document:CadDrawingDocument;dimension:CadDrawingDimension;editable:boolean;locale:string;onChange:(doc:CadDrawingDocument,label:string,options?:{annotationOnly?:boolean})=>boolean|void;onError?:(message:string)=>void}){
 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en,[notice,setNotice]=useState('');
 const [editingTolerance,setEditingTolerance]=useState(false);
 useEffect(()=>setNotice(''),[dimension]);
 const radial=dimension.kind==='radius'||dimension.kind==='diameter';
 const unit=document.displayUnit??'m',entity=document.entities.find(entity=>entity.id===dimension.entityId);
 const title=dimension.kind==='aligned'?(dimension.axis==='x'?t('\u6c34\u5e73','Horizontal'):dimension.axis==='y'?t('\u5782\u76f4','Vertical'):t('\u5bf9\u9f50','Aligned')):dimension.kind==='arc-sweep'?t('\u6709\u5411\u626b\u89d2','Arc sweep'):dimension.kind==='arc-length'?t('\u5f27\u957f','Arc length'):dimension.kind==='radius'?t('\u534a\u5f84','Radius'):t('\u76f4\u5f84','Diameter');
 let textGap=dimension.offset;try{if(radial){const geometry=cadDrawingDimensionGeometry(document,dimension);textGap=cadDrawingRadialDimensionLayout(geometry.start,geometry.end,dimension.offset,dimension.textOffset).normalGap;}}catch{/* Invalid external data remains unavailable. */}
 let value:string;try{value=dimension.kind==='arc-sweep'?cadDrawingArcSweepDimensionText(cadDrawingArcSweepDimensionGeometry(entity!,dimension),locale):lengthFieldText(cadDrawingDimensionGeometry(document,dimension).value,unit)+cadDrawingToleranceSuffix(dimension.tolerance,metres=>lengthFieldText(metres,unit))+' '+unit;}catch{value=t('\u4e0d\u53ef\u7528','Unavailable');}
 const pathArc=entity?.kind==='path'&&(dimension.kind==='arc-length'||dimension.kind==='arc-sweep');
 const count=dimension.edgeCount??1,startEdge=dimension.edgeIndex??0;
 const wraps=pathArc&&entity.closed&&startEdge+count>entity.points.length;
 const prefix=pathArc&&count>1?`${t('起始边','Starting edge')} ${startEdge+1} · ${count} ${t('条边','edges')}${wraps?` (${t('跨闭合边','wraps')})`:''} · `:(dimension.kind==='radius'||dimension.kind==='diameter'||pathArc)&&entity?.kind==='path'?`${t('边','Edge')} ${startEdge+1} \u00b7 `:'';
 const [rangeDraft,setRangeDraft]=useState(()=>({document,dimension,start:String(startEdge+1),count:String(count)}));
 const rangeOwner=useRef({document,dimension,editable});
 useLayoutEffect(()=>{rangeOwner.current={document,dimension,editable};return()=>{rangeOwner.current={document,dimension,editable:false};};});
 const currentRange=rangeDraft.document===document&&rangeDraft.dimension===dimension?rangeDraft:{document,dimension,start:String(startEdge+1),count:String(count)};
 const requestedStart=/^\d+$/u.test(currentRange.start.trim())?Number(currentRange.start)-1:NaN;
 const requestedCount=/^\d+$/u.test(currentRange.count.trim())?Number(currentRange.count):NaN;
 const rangeCandidate={...dimension,edgeIndex:requestedStart};
 delete rangeCandidate.edgeCount;
 if(requestedCount!==1)rangeCandidate.edgeCount=requestedCount;
 let rangeError='';
 if(pathArc)try{
  if(!Number.isSafeInteger(requestedStart)||!Number.isSafeInteger(requestedCount)||requestedCount<1)throw Error(t('请输入有效的起始边和圆弧边数。','Enter a valid starting edge and arc edge count.'));
  if(dimension.kind==='arc-length')cadDrawingArcLengthDimensionGeometry(entity,rangeCandidate);else cadDrawingArcSweepDimensionGeometry(entity,rangeCandidate);
 }catch(error){rangeError=error instanceof Error?error.message:String(error);}
 const rangeChanged=requestedStart!==startEdge||requestedCount!==count;
 const applyRange=()=>{
  const owner=rangeOwner.current;
  if(!editable||!pathArc||rangeError||!rangeChanged||owner.document!==document||owner.dimension!==dimension||!owner.editable)return;
  try{
   const next=cadValidateDrawingDocument({...document,dimensions:document.dimensions.map(item=>item.id===dimension.id?rangeCandidate:item)});
   if(onChange(next,t('修改圆弧标注范围','Set arc annotation range'),{annotationOnly:true})===false){setNotice(t('修改未被接受','The change was not accepted.'));return;}
   setNotice('');
  }catch(error){const message=error instanceof Error?error.message:String(error);setNotice(message);onError?.(message);}
 };

 const update=(next:CadDrawingDimension,label=t('\u5207\u6362\u6807\u6ce8\u65b9\u5411','Change dimension direction'))=>{
  if(!editable)return false;
  try{
   const candidate=cadValidateDrawingDocument({...document,dimensions:document.dimensions.map(d=>d.id===dimension.id?next:d)});
   if(onChange(candidate,label,{annotationOnly:true})===false){setNotice(t('\u4fee\u6539\u672a\u88ab\u63a5\u53d7','The change was not accepted.'));return false;}
   setNotice('');
   return true;
  }catch(error){const message=error instanceof Error?error.message:String(error);setNotice(message);onError?.(message);return false;}
 };
 const setTolerance=(side:'plus'|'minus',signedValue:number)=>{
  const magnitude=side==='plus'?signedValue:-signedValue;
  if(magnitude<0){
   setNotice(t('\u4e0a\u504f\u5dee\u53ef\u4e3a\u6b63\u503c\u6216\u96f6\uff0c\u4e0b\u504f\u5dee\u53ef\u4e3a\u8d1f\u503c\u6216\u96f6\u3002','Enter a positive or zero upper deviation and a negative or zero lower deviation.'));
   return false;
  }
  const tolerance={plus:0,minus:0,...dimension.tolerance,[side]:magnitude};
  return update({...dimension,tolerance},t('\u8bbe\u7f6e\u5c3a\u5bf8\u516c\u5dee','Set dimension tolerance'));
 };
 const setTextOffset=(textOffset:number)=>{if(!editable)return false;try{const geometry=cadDrawingDimensionGeometry(document,dimension),old=cadDrawingRadialDimensionLayout(geometry.start,geometry.end,dimension.offset,dimension.textOffset),next=cadDrawingRadialDimensionLayout(geometry.start,geometry.end,dimension.offset,textOffset);if(textOffset!==old.normalGap&&old.textPoint[0]===next.textPoint[0]&&old.textPoint[1]===next.textPoint[1])throw Error('Radial text offset change cannot be represented at this precision');const candidate=cadValidateDrawingDocument({...document,dimensions:document.dimensions.map(d=>d.id===dimension.id?{...d,textOffset}:d)});return onChange(candidate,t('\u8bbe\u7f6e\u6587\u5b57\u504f\u79fb','Set text offset'),{annotationOnly:true})!==false;}catch(error){const message=error instanceof Error?error.message:String(error);setNotice(message);onError?.(message);return false;}};
 return <div data-dimension-id={dimension.id} data-dimension-axis={dimension.axis} className="cad-drawing-dimension is-linear" style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:6,padding:'6px 0',borderTop:'1px solid #d7dde2',color:'#344251'}}>
  <strong style={{minWidth:0,fontSize:12,fontWeight:500,overflowWrap:'anywhere',fontVariantNumeric:'tabular-nums'}}>{prefix}{title}: {value}</strong>
  <Button small minimal icon="cross" aria-label={t('\u5220\u9664\u5c3a\u5bf8','Delete dimension')} disabled={!editable} onClick={()=>onChange({...document,dimensions:document.dimensions.filter(d=>d.id!==dimension.id)},t('\u5220\u9664\u5c3a\u5bf8','Delete dimension'),{annotationOnly:true})}/>
  {pathArc&&<div className="cad-drawing-arc-range" style={{gridColumn:'1 / -1',display:'grid',gap:6}}>
   <label className="cad-drawing-field"><span>{t('起始边','Starting edge')}</span><InputGroup small aria-label={t('标注起始边','Annotation starting edge')} inputMode="numeric" value={currentRange.start} disabled={!editable} intent={rangeError?'danger':'none'} onChange={event=>setRangeDraft({...currentRange,start:event.target.value})}/></label>
   <label className="cad-drawing-field"><span>{t('圆弧边数','Arc edge count')}</span><InputGroup small aria-label={t('标注圆弧边数','Annotation arc edge count')} inputMode="numeric" value={currentRange.count} disabled={!editable} intent={rangeError?'danger':'none'} onChange={event=>setRangeDraft({...currentRange,count:event.target.value})}/></label>
   <Button small text={t('应用范围','Apply range')} disabled={!editable||!!rangeError||!rangeChanged} onClick={applyRange}/>
   {rangeError&&<p role="status" style={{margin:0}}>{rangeError}</p>}
  </div>}
  {dimension.kind==='aligned'&&<label className="cad-drawing-field" style={{gridColumn:'1 / -1',gridTemplateColumns:'70px minmax(0,1fr)',margin:0}}><span>{t('\u6807\u6ce8\u65b9\u5411','Direction')}</span><HTMLSelect aria-label={t('\u6807\u6ce8\u65b9\u5411','Dimension direction')} value={dimension.axis??'aligned'} disabled={!editable} options={[{value:'aligned',label:t('\u6cbf\u8fb9','Along edge')},{value:'x',label:t('\u6c34\u5e73','Horizontal')},{value:'y',label:t('\u5782\u76f4','Vertical')}]} onChange={event=>{const base={...dimension};delete base.axis;update(event.target.value==='aligned'?base:{...base,axis:event.target.value as 'x'|'y'});}}/></label>}
  <div title={radial?t('\u6587\u5b57\u951a\u70b9\u6cbf\u57fa\u7ebf\u6cd5\u5411\u7684\u5e26\u7b26\u53f7\u504f\u79fb\uff1b\u5141\u8bb80\u548c\u8d1f\u503c\u3002','Signed normal offset of the text anchor; zero and negative values are allowed.'):undefined} style={{gridColumn:'1 / -1'}}><CadDrawingLengthField owner={document} label={radial?t('\u6587\u5b57\u504f\u79fb','Text offset'):t('\u504f\u79fb','Offset')} value={radial?textGap:dimension.offset} unit={unit} disabled={!editable} onCommit={offset=>radial?setTextOffset(offset):onChange({...document,dimensions:document.dimensions.map(d=>d.id===dimension.id?{...d,offset}:d)},t('\u79fb\u52a8\u5c3a\u5bf8','Move dimension'),{annotationOnly:true})}/></div>
  {cadDrawingSupportsTolerance(dimension.kind)&&(editable||dimension.tolerance)&&<div style={{gridColumn:'1 / -1'}}>
   <Button small minimal icon={editingTolerance?'chevron-down':'chevron-right'} aria-expanded={editingTolerance} text={t('\u5c3a\u5bf8\u516c\u5dee','Dimension tolerance')} onClick={()=>setEditingTolerance(open=>!open)}/>
   {editingTolerance&&<>
    <CadDrawingLengthField owner={document} label={t('\u4e0a\u504f\u5dee','Upper deviation')} value={dimension.tolerance?.plus??0} unit={unit} disabled={!editable} onCommit={value=>setTolerance('plus',value)}/>
    <CadDrawingLengthField owner={document} label={t('\u4e0b\u504f\u5dee','Lower deviation')} value={-(dimension.tolerance?.minus??0)||0} unit={unit} disabled={!editable} onCommit={value=>setTolerance('minus',value)}/>
   </>}
  </div>}
  {notice&&<p role="status" style={{gridColumn:'1 / -1',margin:0,overflowWrap:'anywhere'}}>{notice}</p>}
 </div>;
}

export function CadDrawingProperties({hideHeading=false,bezierHandles=false,onBezierControlSelect,onBezierViewChange,editContextKey,document,selectedIds,onChange,canEdit,locale='zh-CN',onError,vertexSelection,onEdgeInspection,edgeSelection}:{hideHeading?:boolean;bezierHandles?:boolean;onBezierControlSelect?:(entityId:string,index:number)=>boolean;onBezierViewChange?:(nodes:boolean)=>void;editContextKey?:string;document:CadDrawingDocument;selectedIds:readonly string[];onChange:(document:CadDrawingDocument,label:string,options?:{annotationOnly?:boolean})=>boolean|void;canEdit:boolean;locale?:string;onError?:(message:string)=>void;vertexSelection?:{entityId:string;indices:readonly number[]};onEdgeInspection?:(selection:{entityId:string;edgeIndex:number}|null)=>void;edgeSelection?:{entityId:string;edgeIndex:number;revision:number}}) {
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const selectedSet=new Set(selectedIds),entityById=new Map(document.entities.map(entity=>[entity.id,entity])),layerById=new Map(document.layers.map(layer=>[layer.id,layer]));
 const entities=document.entities.filter(e=>selectedSet.has(e.id)),entity=entities.length===1?entities[0]:undefined;
 useLayoutEffect(()=>{if(!entity||entity.kind!=='line'&&!isEditablePath(entity))onEdgeInspection?.(null);},[onEdgeInspection,entity?.id,entity?.kind]);
 const [dimensionPage,setDimensionPage]=useState(0),[vertexPage,setVertexPage]=useState(0),[vertexJump,setVertexJump]=useState('1'),selectionKey=JSON.stringify(selectedIds);
 useEffect(()=>{setDimensionPage(0);},[selectionKey]);
 const vertexContext=JSON.stringify([selectionKey,entity?.id,isEditablePath(entity)?entity.points.length:0,document.sourceCopy?.source.fileId,document.sourceCopy?.source.sourceSha256,document.originMetres]);
 const vertexPageCount=isEditablePath(entity)?Math.max(1,Math.ceil(entity.points.length/25)):1,currentVertexPage=Math.min(vertexPage,vertexPageCount-1),validVertexJump=/^\d+$/u.test(vertexJump.trim())&&Number(vertexJump)>=1&&Number(vertexJump)<=vertexPageCount;
 useLayoutEffect(()=>{setVertexPage(0);setVertexJump('1');},[vertexContext]);
 useEffect(()=>{setVertexJump(String(currentVertexPage+1));},[currentVertexPage]);
 const unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
 const number=(n:number)=>cadDrawingFormatNumber(n,locale);
 const editable=canEdit&&!!entity&&!!document.layers.find(layer=>layer.id===entity.layerId&&layer.visible&&!layer.locked);
 const update=(replacement:CadDrawingEntity)=>{if(!editable)return false;try{return onChange(cadValidateDrawingDocument({...document,entities:document.entities.map(e=>e.id===replacement.id?replacement:e)}),t('编辑图元','Edit entity'))!==false;}catch(error){onError?.(error instanceof Error?error.message:String(error));return false;}};
 const setEllipseAxis=(ellipse:Extract<CadDrawingEntity,{kind:'ellipse'}>,axis:'xAxis'|'yAxis',length:number)=>{
  const vector=ellipse.frame[axis],beforeLength=Math.hypot(ellipse.radius*vector[0],ellipse.radius*vector[1]);
  if(!Number.isFinite(length)||length<=0||!Number.isFinite(beforeLength)||beforeLength<=0)return false;
  const ratio=length/beforeLength,next={...ellipse,frame:{...ellipse.frame,[axis]:[vector[0]*ratio,vector[1]*ratio] as CadDrawingPoint}};
  const before=cadDrawingEllipseCenter(ellipse),after=cadDrawingEllipseCenter(next);
  next.frame.anchor=[next.frame.anchor[0]+(before[0]-after[0]),next.frame.anchor[1]+(before[1]-after[1])];
  return update(next);
 };
 const pointFields=(name:string,point:CadDrawingPoint,change:(point:CadDrawingPoint)=>boolean|void)=><div className="cad-drawing-point" key={name}><strong>{name}</strong>{(['X','Y'] as const).map((axis,index)=><CadDrawingLengthField owner={document} key={axis} label={`${name} ${axis}`} value={point[index]!} unit={unit} disabled={!editable} onCommit={value=>{const next:CadDrawingPoint=[...point];next[index]=value;return change(next);}}/>)}</div>;
 const quantities=entities.filter(entity=>entity.kind!=='spline'&&entity.kind!=='text'&&entity.kind!=='region'&&entity.kind!=='ellipse').map(cadDrawingQuantity),length=quantities.reduce((sum,q)=>sum+q.length,0),perimeter=quantities.reduce((sum,q)=>sum+q.perimeter,0),area=quantities.reduce((sum,q)=>sum+(q.area??0),0);
 const splineEntities=useMemo(()=>document.entities.filter((entity):entity is Extract<CadDrawingEntity,{kind:'spline'}>=>selectedSet.has(entity.id)&&entity.kind==='spline'),[document,selectionKey]);
 const ellipseEntities=entities.filter((value):value is Extract<CadDrawingEntity,{kind:'ellipse'}>=>value.kind==='ellipse');
 const [ellipseMeasurements,setEllipseMeasurements]=useState<{owner:CadDrawingDocument;selection:string;values:{value:number|null;method:string;reason?:string;closed:boolean;area:number|null;areaMethod:string;areaReason?:string}[]}>();
 useEffect(()=>{
  let current=true;
  const values=document.entities.filter(value=>selectedSet.has(value.id)&&value.kind==='ellipse').map(value=>{
   const ellipse=value as Extract<CadDrawingEntity,{kind:'ellipse'}>;
   let length:{value:number|null;method:string;reason?:string},area:{value:number|null;method:string;reason?:string};
   try{length=cadDrawingEllipseWorldLength(ellipse);}catch(error){length={value:null,method:'unavailable',reason:error instanceof Error?error.message:String(error)};}
   try{area=cadDrawingEllipseWorldArea(ellipse);}catch(error){area={value:null,method:'unavailable',reason:error instanceof Error?error.message:String(error)};}
   return{...length,closed:cadDrawingEllipseClosed(ellipse),area:area.value,areaMethod:area.method,...(area.reason?{areaReason:area.reason}:{})};
  });
  if(current)setEllipseMeasurements({owner:document,selection:selectionKey,values});
  return()=>{current=false;};
 },[document,selectionKey]);
 const ellipseMeasured=ellipseMeasurements?.owner===document&&ellipseMeasurements.selection===selectionKey?ellipseMeasurements.values:undefined;
 const ellipseLength=ellipseMeasured&&ellipseMeasured.every(value=>value.value!==null)?ellipseMeasured.reduce((sum,value)=>sum+value.value!,0):null;
 const closedEllipseMeasures=ellipseMeasured?.filter(value=>value.closed);
 const ellipseArea=closedEllipseMeasures&&closedEllipseMeasures.every(value=>value.area!==null)?closedEllipseMeasures.reduce((sum,value)=>sum+value.area!,0):null;
 const linked=document.dimensions.filter(d=>selectedSet.has(d.entityId));
 const page=Math.min(dimensionPage,Math.max(0,Math.ceil(linked.length/50)-1)),shownDimensions=linked.slice(page*50,(page+1)*50);
 const dimensionEditable=(entityId:string)=>{const target=entityById.get(entityId),layer=target?layerById.get(target.layerId):undefined;return canEdit&&!!layer?.visible&&!layer.locked;};
 const addDimension=(kind:'aligned'|'radius'|'diameter'|'arc-length'|'arc-sweep',edgeIndex=0,axis?:'x'|'y',edgeCount=1)=>{
  if(!entity||!editable)return;
  try{
   const id=`dimension-${globalThis.crypto?.randomUUID?.()??Date.now().toString(36)}`;
   const offset=cadDrawingDefaultDimensionOffset(entity,kind,entity.kind==='ellipse'||entity.kind==='spline'?undefined:edgeIndex,edgeCount>1?edgeCount:undefined);
   onChange({...document,dimensions:[...document.dimensions,{id,entityId:entity.id,kind,offset,...(edgeCount>1?{edgeCount}:{}),...(axis?{axis}:{}),...(kind==='aligned'||entity.kind==='path'&&(kind==='radius'||kind==='diameter'||kind==='arc-length'||kind==='arc-sweep')?{edgeIndex}:{})}]},t('添加关联尺寸','Add linked dimension'),{annotationOnly:true});
  }catch(error){onError?.(error instanceof Error?error.message:String(error));}
 };

 return <section className="cad-drawing-properties" aria-label={t('图元属性','Entity properties')}>
  {!hideHeading&&<h3>{t('图元属性','Entity properties')} <span>{entities.length}</span></h3>}
  {!entities.length?<p>{t('选择图元以查看坐标、几何量与关联尺寸。','Select an entity to inspect geometry and linked dimensions.')}</p>:<>
   {quantities.length>0&&<dl className="cad-drawing-measurements"><div><dt>{t('长度','Length')}</dt><dd>{number(length*factor)} {unit}</dd></div><div><dt>{t('周长','Perimeter')}</dt><dd>{number(perimeter*factor)} {unit}</dd></div>{quantities.some(q=>q.area!==null)&&<div><dt>{t('代数面积','Algebraic area')}</dt><dd>{number(area*factor*factor)} {unit}²</dd></div>}</dl>}
   {ellipseEntities.length>0&&<dl className="cad-drawing-measurements" data-ellipse-measurements>
    <div><dt>{t('椭圆曲线长度','Ellipse curve length')}</dt><dd>{ellipseLength===null?t('未能量测','Unavailable'):number(ellipseLength*factor)+' '+unit}</dd></div>
    <div><dt>{t('量测方法','Measurement method')}</dt><dd title={ellipseMeasured&&[...new Set(ellipseMeasured.map(value=>value.method))].join(', ')} style={{overflowWrap:'anywhere'}}>{ellipseMeasured?[...new Set(ellipseMeasured.map(value=>value.method==='adaptive-simpson-affine-ellipse-v1'?t('自适应数值积分','Adaptive numerical integration'):value.method==='analytic-similarity-circle-v1'?t('解析圆弧长度','Analytic circular arc length'):value.method))].join(', '):t('正在量测','Measuring')}</dd></div>
    {ellipseEntities.some(cadDrawingEllipseClosed)&&<div><dt>{t('椭圆封闭面积','Ellipse enclosed area')}</dt><dd>{ellipseArea===null?t('未能量测','Unavailable'):number(ellipseArea*factor*factor)+' '+unit+'²'}</dd></div>}
    {ellipseMeasured?.some(value=>value.reason)&&<div><dt>{t('量测说明','Measurement note')}</dt><dd>{ellipseMeasured.map(value=>value.reason).filter(Boolean).join(' ')}</dd></div>}
   </dl>}
   {entities.length!==1&&entities.some(entity=>entity.kind==='spline')&&<CadDrawingSplineMeasurements entities={splineEntities} locale={locale} unit={unit}/>}
   {entities.length!==1&&entities.some(entity=>entity.kind==='region')&&<CadDrawingRegionProperties document={document} entities={entities.filter((entity):entity is Extract<CadDrawingEntity,{kind:'region'}>=>entity.kind==='region')} editable={editable} locale={locale} onUpdate={update}/>}
   {entities.some(e=>(e.kind==='polyline'||e.kind==='path')&&e.closed)&&<p>{t('自交轮廓的面积按绕向计算。','Self-intersecting contours use algebraic winding area.')}</p>}
   {entity&&<Fragment key={entity.id}>
    <CadDrawingNameField owner={document} key={entity.id} label={t('对象名称','Object name')} value={entity.name} disabled={!editable} onCommit={name=>{const replacement={...entity};if(name===undefined)delete replacement.name;else replacement.name=name;return update(replacement);}}/>
    {(entity.kind==='line'||isEditablePath(entity))&&<CadDrawingDimensionEditor key={`dimensions-${entity.id}`} document={document} entity={entity} editable={editable} locale={locale} onChange={onChange} onError={onError} vertexSelection={vertexSelection} onEdgeInspection={onEdgeInspection} edgeSelection={edgeSelection} onAddDimension={(edgeIndex,kind='aligned',axis,edgeCount)=>addDimension(kind,edgeIndex,axis,edgeCount)}/>}
    {entity.sourceRef&&!entity.sourceRefs&&<div className="cad-drawing-source-reference" aria-label={t('原图图元','Original drawing entity')}><dl className="cad-drawing-measurements"><div><dt>{t('原图图元标识','Source handle')}</dt><dd>{entity.sourceRef.handle}</dd></div><div><dt>{t('原图类型','Source entity type')}</dt><dd>{entity.sourceRef.entityType}</dd></div></dl></div>}
    {entity.sourceRefs&&<details className="cad-drawing-source-reference" aria-label={t('来源图元','Source entities')}><summary>{t('来源图元','Source entities')}: {entity.sourceRefs.length+(entity.sourceRef?1:0)}</summary><p style={{overflowWrap:'anywhere'}}>{[...(entity.sourceRef?[entity.sourceRef]:[]),...entity.sourceRefs].slice(0,20).map(ref=>`${ref.handle} (${ref.entityType})`).join(', ')}{entity.sourceRefs.length+(entity.sourceRef?1:0)>20?` · ${t('其余来源保留在场景文件中','Additional sources are retained in the scene file')}`:''}</p></details>}
    {(document.originMetres||document.sourceCopy)&&<p>{t('当前坐标为相对副本原点的局部坐标；原点世界坐标','Coordinates are local to the copy origin; its world coordinates are')} ({(document.originMetres??[0,0,0]).map(value=>cadDrawingFormatNumber(value,locale)).join(', ')}) m{document.sourceCopy?`${zh?'。':'. '}${t('编辑副本不会修改源文件。','Editing the copy does not change the source file.')}`:'.'}</p>}
    <label className="cad-drawing-field"><span>{t('图层','Layer')}</span><HTMLSelect aria-label={t('图元图层','Entity layer')} value={entity.layerId} disabled={!editable} onChange={e=>update({...entity,layerId:e.target.value})} options={document.layers.map(layer=>({value:layer.id,label:layer.name,disabled:layer.locked&&layer.id!==entity.layerId}))}/></label>
    {entity.kind==='region'&&<CadDrawingRegionProperties document={document} entities={[entity]} editable={editable} locale={locale} onUpdate={update} activeVertexIndex={vertexSelection?.entityId===entity.id?vertexSelection.indices.at(-1):undefined}/>}
    {entity.kind==='path'&&<><CadDrawingLengthField owner={document} label={t('\u56fa\u5b9a\u5bbd\u5ea6','Constant width')} value={entity.constantWidth??0} unit={unit} disabled={!editable} onCommit={constantWidth=>update({...entity,constantWidth})}/>{(entity.constantWidth??0)>0&&<p>{t('\u957f\u5ea6\u548c\u9762\u79ef\u6309\u4e2d\u5fc3\u7ebf\u8ba1\u91cf\u3002','Length and area are measured along the centreline.')}</p>}</>}
    {entity.kind==='spline'&&<CadDrawingSplineProperties bezierHandles={bezierHandles} onBezierControlSelect={onBezierControlSelect} onBezierViewChange={onBezierViewChange} editContextKey={editContextKey} key={entity.id} document={document} entity={entity} editable={editable} locale={locale} onUpdate={update} onError={onError}/>}
    {entity.kind==='text'&&<><CadDrawingPlainTextField owner={document} label={t('\u5185\u5bb9','Content')} value={entity.text} disabled={!editable} onCommit={content=>update({...entity,text:content})}/><CadDrawingLengthField owner={document} label={t('\u5b57\u9ad8','Text height')} value={cadDrawingTextWorldHeight(entity)} unit={unit} disabled={!editable} onCommit={height=>{try{return update({...entity,height:cadDrawingTextLocalHeight(entity,height)});}catch(error){onError?.(error instanceof Error?error.message:String(error));return false;}}}/>{pointFields(t('\u63d2\u5165\u70b9','Anchor'),entity.anchor,anchor=>update({...entity,anchor}))}</>}
    {entity.kind==='ellipse'&&<>
     {pointFields(t('椭圆中心','Ellipse center'),cadDrawingEllipseCenter(entity),center=>{
      const before=cadDrawingEllipseCenter(entity);
      return update({...entity,frame:{...entity.frame,anchor:[entity.frame.anchor[0]+(center[0]-before[0]),entity.frame.anchor[1]+(center[1]-before[1])]}});
     })}
     <CadDrawingLengthField owner={document} label={t('参数 X 轴长度','Parameter X axis length')} value={Math.hypot(entity.radius*entity.frame.xAxis[0],entity.radius*entity.frame.xAxis[1])} unit={unit} disabled={!editable} onCommit={length=>setEllipseAxis(entity,'xAxis',length)}/>
     <CadDrawingLengthField owner={document} label={t('参数 Y 轴长度','Parameter Y axis length')} value={Math.hypot(entity.radius*entity.frame.yAxis[0],entity.radius*entity.frame.yAxis[1])} unit={unit} disabled={!editable} onCommit={length=>setEllipseAxis(entity,'yAxis',length)}/>
     <CadDrawingAngleField owner={document} label={t('起始参数角','Start parameter angle')} value={entity.startAngle} disabled={!editable} onCommit={startAngle=>update({...entity,startAngle})}/>
     <CadDrawingAngleField owner={document} label={t('有向参数扫角','Signed parameter sweep')} value={entity.sweepAngle} disabled={!editable} onCommit={sweepAngle=>update({...entity,sweepAngle})}/>
     <p>{t('长度使用图纸单位，参数轴保留仿射剪切。满周形成闭合椭圆，其他扫角形成开放椭圆弧。','Lengths use drawing units and parameter axes retain affine shear. A full turn is a closed ellipse; other sweeps form open elliptic arcs.')}</p>
    </>}
    {entity.kind==='point'&&pointFields(t('位置','Position'),entity.position,position=>update({...entity,position}))}
    {entity.kind==='line'&&<>{pointFields(t('起点','Start'),entity.start,start=>update({...entity,start}))}{pointFields(t('终点','End'),entity.end,end=>update({...entity,end}))}</>}
    {entity.kind==='circle'&&<>{pointFields(t('圆心','Center'),entity.center,center=>update({...entity,center}))}<CadDrawingLengthField owner={document} label={t('半径','Radius')} value={entity.radius} unit={unit} disabled={!editable} onCommit={radius=>update({...entity,radius})}/><CadDrawingLengthField owner={document} label={t('直径','Diameter')} value={entity.radius*2} unit={unit} disabled={!editable} onCommit={diameter=>update({...entity,radius:diameter/2})}/></>}
    {entity.kind==='arc'&&<>{pointFields(t('圆心','Center'),entity.center,center=>update({...entity,center}))}<CadDrawingLengthField owner={document} label={t('半径','Radius')} value={entity.radius} unit={unit} disabled={!editable} onCommit={radius=>update({...entity,radius})}/><CadDrawingAngleField owner={document} label={t('起始角','Start angle')} value={entity.startAngle} disabled={!editable} onCommit={startAngle=>update({...entity,startAngle})}/><CadDrawingAngleField owner={document} label={t('有向扫角','Signed sweep')} value={entity.sweepAngle} disabled={!editable} onCommit={sweepAngle=>update({...entity,sweepAngle})}/><p>{t('角度单位为度；起角范围 [0, 360)，扫角非零且绝对值小于 360。正扫角逆时针，负扫角顺时针。圆弧是开放路径，没有封闭面积。','Angles are in degrees: start is [0, 360), sweep is nonzero and strictly within ±360. Positive sweep is counterclockwise, negative is clockwise. An arc is an open path with no enclosed area.')}</p></>}

    {entity.kind==='arc'&&<p>{t('直径是该圆弧所在圆的直径，开放圆弧没有围合面积。','Diameter refers to the circle supporting this arc. An open arc has no enclosed area.')}</p>}
    {isEditablePath(entity)&&<><p>{entity.kind==='path'?t('混合路径','Mixed path'):entity.closed?t('闭合轮廓','Closed contour'):t('连续线','Polyline')} · {entity.points.length} {t('顶点','vertices')}</p>
     {entity.points.length>25&&<nav aria-label={t('顶点分页','Vertex pages')} style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}><Button small minimal icon="chevron-left" aria-label={t('上一页顶点','Previous vertices')} disabled={currentVertexPage===0} onClick={()=>setVertexPage(currentVertexPage-1)}/><span>{currentVertexPage*25+1}–{Math.min((currentVertexPage+1)*25,entity.points.length)} / {entity.points.length}</span><Button small minimal icon="chevron-right" aria-label={t('下一页顶点','Next vertices')} disabled={currentVertexPage+1>=vertexPageCount} onClick={()=>setVertexPage(currentVertexPage+1)}/><label className="cad-drawing-field"><span>{t('页码','Page')}</span><InputGroup small aria-label={t('顶点页码','Vertex page')} inputMode="numeric" value={vertexJump} intent={validVertexJump?'none':'danger'} onChange={event=>{const text=event.target.value;setVertexJump(text);const page=/^\d+$/u.test(text.trim())?Number(text)-1:NaN;if(Number.isInteger(page)&&page>=0&&page<vertexPageCount)setVertexPage(page);}}/></label></nav>}
     <div className="cad-drawing-vertices">{entity.points.slice(currentVertexPage*25,(currentVertexPage+1)*25).map((point,offset)=>{const index=currentVertexPage*25+offset;return pointFields(`${t('顶点','Vertex')} ${index+1}`,point,next=>update({...entity,points:entity.points.map((p,i)=>i===index?next:p)}));})}</div></>}
    {isEditablePath(entity)&&<CadDrawingAngularEditor key={`angular-${entity.id}`} vertexSelection={vertexSelection} document={document} entity={entity} editable={editable} locale={locale} onChange={onChange} onError={onError}/>}
    {entity.kind!=='region'&&<h4>{t('关联尺寸','Linked dimensions')}</h4>}
    <div className="cad-drawing-dimension-actions">{entity.kind==='arc'&&<Button small disabled={!editable} onClick={()=>addDimension('arc-sweep')} text={t('\u626b\u89d2\u6807\u6ce8','Arc sweep dimension')}/>} {(entity.kind==='arc'||entity.kind==='ellipse'||entity.kind==='spline')&&<Button small disabled={!editable||entity.kind==='ellipse'&&ellipseLength===null} onClick={()=>addDimension('arc-length')} text={t('\u5f27\u957f\u6807\u6ce8','Arc length dimension')}/>} {entity.kind==='circle'||entity.kind==='arc'?<><Button small disabled={!editable} onClick={()=>addDimension('radius')} text={t('半径标注','Radius dimension')}/>{<Button small disabled={!editable} onClick={()=>addDimension('diameter')} text={t('直径标注','Diameter dimension')}/>}</>:null}</div>
   </Fragment>}
   {linked.length>50&&<nav aria-label={t('关联尺寸分页','Linked dimension pages')} style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}><Button small minimal icon="chevron-left" aria-label={t('上一页尺寸','Previous dimensions')} disabled={page===0} onClick={()=>setDimensionPage(page-1)}/><span>{page*50+1}–{Math.min((page+1)*50,linked.length)} / {linked.length}</span><Button small minimal icon="chevron-right" aria-label={t('下一页尺寸','Next dimensions')} disabled={(page+1)*50>=linked.length} onClick={()=>setDimensionPage(page+1)}/></nav>}
   {entity?.kind==='arc'&&shownDimensions.some(d=>d.kind==='arc-sweep')&&<p role="note">{t('\u4fdd\u5b58\u56fe\u7eb8\u4fdd\u7559\u626b\u89d2\u5173\u8054\uff1b'+'DXF '+'\u5bfc\u51fa\u4e3a\u6587\u5b57\u548c\u5f15\u7ebf\u3002','Saving the drawing preserves the arc sweep link; DXF exports text and a leader.')}</p>}
   {entity?.kind==='arc'&&shownDimensions.some(d=>d.kind==='arc-length')&&<p role="note">{t('\u4fdd\u5b58\u56fe\u7eb8\u4fdd\u7559\u5f27\u957f\u5173\u8054\uff1bDXF \u5bfc\u51fa\u4e3a\u6587\u5b57\u548c\u5f15\u7ebf\u3002','Saving the drawing preserves the arc length link; DXF exports text and a leader.')}</p>}
   {shownDimensions.map(dimension=>dimension.kind==='angle'?<CadDrawingAngularDimensionRow key={dimension.id} document={document} dimension={dimension} editable={dimensionEditable(dimension.entityId)} locale={locale} onChange={onChange} onError={onError}/>:<CadDrawingLinearDimensionRow key={dimension.id} document={document} dimension={dimension} editable={dimensionEditable(dimension.entityId)} locale={locale} onChange={onChange} onError={onError}/>)}
   {linked.length>0&&<p>{t('尺寸随关联图元更新。','Dimensions follow their linked geometry.')}</p>}
  </>}
 </section>;
}
