import {cadSourceReview,cadSourceReviewCopy} from './cadSourceReview';
import type {CadSourceInspection} from './CadSourceLinePreview';
import {CadSourceScaleCalibrationPanel} from './CadSourceScaleCalibrationPanel';
import {cadSourceCalibrateScale,type CadSourceScaleCalibration,type CadSourceCalibrationReference} from './cadSourceScaleCalibration';
import {cadProjectDrawingIdentity} from "./cadProjectDrawingIdentity";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import "./CadSourceModelDialog.css";
import { Button, Checkbox, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, InputGroup, Spinner } from "@blueprintjs/core";
import { useEffect, useId, useRef, useState } from "react";
import { loadCadSourceLines } from "./cadModelingApi";
import type { CadProjectDrawing, CadSourceLine } from "./cadModelingContracts";
import type { CadModelingController } from "./useCadModeling";
import type { CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";
import { CadNumberField } from "./CadModelInspector";
import {CadSourceLinePreview} from './CadSourceLinePreview';
import {cadSourceEntityRestriction} from './cadSourceEntityRestriction';

const MAX_SELECTION=100;
const standardScales=[{value:.001,label:'1 = 1 mm'},{value:.01,label:'1 = 1 cm'},{value:1,label:'1 = 1 m'},{value:.0254,label:'1 = 1 in'}];
const sha=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
export function CadSourceModelDialog({ isOpen, projectId, files, preferredFileKey, model, copy, onClose, onCreated,locale='en-US' }: {
  isOpen: boolean; projectId: string; files: CadProjectDrawing[]; preferredFileKey?: string; model: CadModelingController;
  copy: CadWorkspaceCopy; onClose: () => void; onCreated: () => void;locale?:string;
}) {
  const candidates=files.filter(file=>/\.(?:dwg|dxf)$/iu.test(file.name));
  const [fileId,setFileId]=useState(""),[lines,setLines]=useState<CadSourceLine[]>([]),[selected,setSelected]=useState<string[]>([]);
  const [kind,setKind]=useState<'wall'|'profile_extrusion'|'circle_extrusion'>('wall');
  const zh=locale.startsWith('zh'),profile=kind==='profile_extrusion',circle=kind==='circle_extrusion';
  const profileAvailable=model.capabilities?.ready===true&&model.capabilities.sourceKinds?.includes('profile_extrusion')===true;
  const circleAvailable=model.capabilities?.ready===true&&model.capabilities.sourceKinds?.includes('circle_extrusion')===true;
  const kindAvailable=kind==='wall'||(profile?profileAvailable:circleAvailable);
  const kindLabel=zh?'源图建模类型':'Source modeling kind';
  const readLabel=circle?(zh?'读取圆形':'Read circles'):profile?(zh?'读取多段线':'Read polylines'):copy.readLines;
  const [query,setQuery]=useState(""),[layer,setLayer]=useState("");
  const [reviewOnly,setReviewOnly]=useState(false),[inspection,setInspection]=useState<{scope:string;request:CadSourceInspection}>(),inspectionSequence=useRef(0),reviewCopy=cadSourceReviewCopy(locale);
  const [readLayer,setReadLayer]=useState(''),[readHandle,setReadHandle]=useState('');
  const readScopeId=useId();
  const readScopeAvailable=model.capabilities?.sourceReadScopes?.includes('layer')===true&&model.capabilities.sourceReadScopes.includes('handle');
  const [nextOffset,setNextOffset]=useState<number|null>(null),[snapshot,setSnapshot]=useState<string>();
  const [scale,setScale]=useState(.001),[confirmed,setConfirmed]=useState(false);
  const [calibration,setCalibration]=useState<CadSourceScaleCalibration>();
  const [calibrationReference,setCalibrationReference]=useState<CadSourceCalibrationReference>();
  const [height,setHeight]=useState(3),[thickness,setThickness]=useState(.2),[base,setBase]=useState(0);
  const [loading,setLoading]=useState(false),[submitting,setSubmitting]=useState(false),[error,setError]=useState("");
  const request=useRef<AbortController|null>(null),flight=useRef(false),loadedScope=useRef("");
  const file=candidates.find(item=>cadProjectDrawingIdentity(item)===fileId);
  const scope=JSON.stringify([isOpen,projectId,fileId,file?.sha256,kind,profileAvailable,circleAvailable,readScopeAvailable,readLayer,readHandle]),currentScope=useRef(scope);currentScope.current=scope;
  const locked=model.busy||submitting;
  const selectedSet=new Set(selected),search=query.trim().toLocaleLowerCase();
  const reviews=new Map(lines.map(item=>[item.entityId,cadSourceReview(item,locale)]));
  const reviewCount=lines.filter(item=>reviews.get(item.entityId)?.needsReview).length;
  const filtered=lines.filter(item=>(!reviewOnly||reviews.get(item.entityId)?.needsReview)&&(!layer||JSON.stringify(item.layer)===layer)&&(search.length===0||item.handle.toLocaleLowerCase().includes(search)||item.layer.toLocaleLowerCase().includes(search)));
  const hiddenSelected=selected.filter(id=>!filtered.some(item=>item.entityId===id)).length;
  const layers=[...new Set(lines.map(item=>item.layer))].sort((a,b)=>a.localeCompare(b));
  const loadedHere=loadedScope.current===scope;

  useEffect(()=>{
    if(isOpen)setKind('wall');
    if(isOpen)setFileId(candidates.some(item=>cadProjectDrawingIdentity(item)===preferredFileKey)?preferredFileKey!:candidates[0]?cadProjectDrawingIdentity(candidates[0]):"");
  },[isOpen,projectId]);
  useEffect(()=>{
    setReadLayer('');setReadHandle('');
  },[isOpen,projectId,fileId,kind,readScopeAvailable]);
  useEffect(()=>{
    currentScope.current=scope;request.current?.abort();loadedScope.current="";setLines([]);setSelected([]);setReviewOnly(false);setInspection(undefined);setQuery("");setLayer("");setSnapshot(undefined);setNextOffset(null);setConfirmed(false);setLoading(false);setError("");setCalibration(undefined);setScale(previous=>standardScales.some(item=>item.value===previous)?previous:.001);
    return ()=>{request.current?.abort();currentScope.current="";};
  },[scope]);
  useEffect(()=>{
    if(!calibration)return;
    const reference=lines.find(line=>line.entityId===calibration.entityId&&line.fingerprint===calibration.fingerprint),checked=reference?cadSourceCalibrateScale(reference,calibration.measure.key,String(calibration.referenceM)):null;
    if(!selected.includes(calibration.entityId)||!checked||checked.scale!==calibration.scale){setCalibration(undefined);setConfirmed(false);setScale(previous=>standardScales.some(item=>item.value===previous)?previous:.001);}
  },[selected,lines,calibration]);
  function applyCalibration(value:CadSourceScaleCalibration){
    if(locked||loading||!loadedHere||currentScope.current!==scope||!selected.includes(value.entityId))return;
    const line=lines.find(item=>item.entityId===value.entityId&&item.fingerprint===value.fingerprint);
    const checked=line?cadSourceCalibrateScale(line,value.measure.key,String(value.referenceM)):null;
    if(!checked||checked.scale!==value.scale)return;
    setScale(checked.scale);setCalibration(checked);setConfirmed(false);
  }
  function close(){setInspection(undefined);request.current?.abort();loadedScope.current="";setLines([]);setSelected([]);setSnapshot(undefined);setNextOffset(null);setConfirmed(false);setLoading(false);onClose();}
  function inspect(line:CadSourceLine){
    if(locked||loading||!loadedHere||currentScope.current!==scope||!reviews.get(line.entityId)?.previewAvailable)return;
    const current=lines.find(item=>item.entityId===line.entityId&&item.handle===line.handle&&item.fingerprint===line.fingerprint);if(!current||!filtered.includes(current))return;
    setInspection({scope,request:{sequence:++inspectionSequence.current,entityId:current.entityId,fingerprint:current.fingerprint}});
  }
  function clearFilters(){setQuery('');setLayer('');setReviewOnly(false);setInspection(undefined);}
  function chooseFile(value:string){request.current?.abort();setFileId(value);}
  async function load(offset=0){
    if(!isOpen||!file||locked||!kindAvailable||offset>0&&!sha(snapshot))return;
    request.current?.abort();const controller=new AbortController(),startedScope=scope;request.current=controller;
    setLoading(true);setError("");
    if(!offset){setInspection(undefined);loadedScope.current="";setLines([]);setSelected([]);setSnapshot(undefined);setNextOffset(null);}
    try{
      const readScope=readLayer||readHandle?{...(readLayer?{layer:readLayer}:{}),...(readHandle?{handle:readHandle}:{})}:undefined;
      const result=await loadCadSourceLines(projectId,file,offset,offset?snapshot:undefined,controller.signal,kind,readScope);
      if(controller.signal.aborted||currentScope.current!==startedScope)return;
      if(!sha(result.page.snapshotId)||offset>0&&result.page.snapshotId!==snapshot||result.source.fileId!==file.fileId||result.source.sourceSha256!==file.sha256){loadedScope.current="";throw Error(copy.sourceChanged);}
      const previous=offset?lines:[],byId=new Map(previous.map(item=>[item.entityId,item]));
      for(const item of result.entities){const old=byId.get(item.entityId);if(old&&(old.handle!==item.handle||old.fingerprint!==item.fingerprint)){loadedScope.current="";throw Error(copy.sourceChanged);}byId.set(item.entityId,item);}
      loadedScope.current=startedScope;setLines([...byId.values()]);setNextOffset(result.page.nextOffset??null);setSnapshot(result.page.snapshotId);
      if(!offset&&!result.entities.length)setError(zh?'当前读取范围中没有找到符合类型的原图对象。':'No matching original source entities were found in this read scope.');
    }catch(cause){if(!controller.signal.aborted&&currentScope.current===startedScope)setError(cause instanceof Error?cause.message:String(cause));}
    finally{if(!controller.signal.aborted&&currentScope.current===startedScope)setLoading(false);}
  }
  function toggle(id:string,checked:boolean){
    if(locked||!loadedHere)return;
    if(checked&&lines.some(line=>line.entityId===id&&cadSourceEntityRestriction(line,locale)))return;
    setSelected(previous=>{
      if(!checked)return previous.filter(value=>value!==id);
      if(previous.includes(id))return previous;
      if(previous.length>=MAX_SELECTION){setError(copy.sourceLimit);return previous;}
      return [...previous,id];
    });
  }
  function selectFiltered(){
    if(locked||!loadedHere)return;
    const next=[...new Set([...selected,...filtered.filter(item=>!cadSourceEntityRestriction(item,locale)).map(item=>item.entityId)])];
    if(next.length>MAX_SELECTION){setError(copy.sourceLimit);return;}
    setSelected(next);setError("");
  }
  function selectBox(ids:readonly string[],mode:'replace'|'add'|'subtract'){
    if(locked||!loadedHere)return;
    const allowed=new Set(lines.filter(line=>!cadSourceEntityRestriction(line,locale)).map(line=>line.entityId)),valid=[...new Set(ids)].filter(id=>allowed.has(id));
    setSelected(previous=>{const next=mode==='subtract'?previous.filter(id=>!valid.includes(id)):mode==='add'?[...new Set([...previous,...valid])]:valid;if(next.length>MAX_SELECTION){setError(copy.sourceLimit);return previous;}setError('');return next;});
  }
  const dimensionsValid=kindAvailable&&[scale,height,base,...(kind==='wall'?[thickness]:[])].every(Number.isFinite)&&scale>=1e-9&&scale<=1000&&height>=.001&&height<=100000&&(kind!=='wall'||thickness>=.001&&thickness<=100000)&&Math.abs(base)<=100000;
  const selectionSupported=selected.every(id=>lines.some(line=>line.entityId===id&&!cadSourceEntityRestriction(line,locale)));
  async function create(){
    if(flight.current||locked||loading||!isOpen||!file||!confirmed||!loadedHere||!sha(snapshot)||!dimensionsValid||!selectionSupported||!selected.length||selected.length>MAX_SELECTION)return;
    const chosen=selected.map(id=>lines.find(item=>item.entityId===id));if(chosen.some(item=>!item))return;
    const startedScope=scope;flight.current=true;setSubmitting(true);setError("");
    try{
      const selections=chosen.map(item=>({entityId:item!.entityId,handle:item!.handle,fingerprint:item!.fingerprint}));
      const success=await model.generate({file,selections,confirmedScaleToMeters:scale,kind,base,height,...(kind==='wall'?{thickness}:{})});
      if(success&&currentScope.current===startedScope){onCreated();close();}
    }catch(cause){if(currentScope.current===startedScope)setError(cause instanceof Error?cause.message:String(cause));}
    finally{flight.current=false;setSubmitting(false);}
  }
  return <Dialog isOpen={isOpen} title={copy.fromSource} onClose={locked?undefined:close} className="cad-native-dialog cad-source-model-dialog" canEscapeKeyClose={!locked} canOutsideClickClose={false}>
    <DialogBody>
      <p className="cad-native-dialog-intro">{circle?(zh?'将原图水平圆形按指定高度拉伸，保留精确圆心和半径。须确认原图单位；图中圆形不自动归类为工程柱。':'Extrude original horizontal circles to the specified height, preserving exact centers and radii. Confirm source units. A source circle is not automatically classified as a structural column.'):profile?(zh?'将原图水平、闭合、无圆弧和线宽的多段线生成为拉伸轮廓。须确认原图单位；不支持的轮廓会禁用并显示原因。':'Build extruded profiles from original horizontal closed straight-edged zero-width polylines. Confirm source units; unsupported boundaries are disabled with a reason.'):copy.scaleHint}</p>
      <FormGroup label={kindLabel} helperText={profileAvailable?undefined:(zh?"当前建模服务暂不支持从闭合轮廓建模。":"The current modeling service does not support closed source outlines.")}><HTMLSelect aria-label={kindLabel} value={kind} disabled={locked} onChange={event=>{const next=event.currentTarget.value as typeof kind;setKind(next);setHeight(next==='wall'?3:.2);}} options={[{value:'wall',label:zh?'直线墙轴线':'LINE wall axes'},{value:'profile_extrusion',disabled:!profileAvailable,label:zh?'闭合轮廓拉伸':'Closed outline extrusion'},{value:'circle_extrusion',disabled:!circleAvailable,label:zh?'圆形拉伸':'Circle extrusion'}]}/></FormGroup>
      <FormGroup label={copy.chooseSource}><HTMLSelect aria-label={copy.chooseSource} value={fileId} fill disabled={locked} onChange={event=>chooseFile(event.currentTarget.value)} options={[{value:"",label:copy.chooseSource},...candidates.map(item=>({value:cadProjectDrawingIdentity(item),label:item.name}))]}/></FormGroup>
      {readScopeAvailable?<FormGroup label={zh?'原图读取范围':'Source read scope'} helperText={zh?'直接在原图模型空间中定位图层或句柄，留空读取全部。下方筛选仅作用于已读记录。':"Locate an exact layer or handle in the original drawing's model space; leave blank to read all. The filters below apply only to loaded records."}>
        <div className="cad-source-read-scope" onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();void load();}}}>
          <FormGroup label={zh?'图层':'Layer'} labelFor={`${readScopeId}-layer`} disabled={locked}><InputGroup id={`${readScopeId}-layer`} aria-label={zh?'原图图层（精确匹配）':'Source layer (exact match)'} placeholder={zh?'图层名称（可选）':'Layer name (optional)'} value={readLayer} disabled={locked} onValueChange={setReadLayer}/></FormGroup>
          <FormGroup label={zh?'句柄':'Handle'} labelFor={`${readScopeId}-handle`} disabled={locked}><InputGroup id={`${readScopeId}-handle`} aria-label={zh?'原图句柄（精确匹配）':'Source handle (exact match)'} placeholder={zh?'句柄，例如 A1（可选）':'Handle, e.g. A1 (optional)'} value={readHandle} disabled={locked} onValueChange={setReadHandle}/></FormGroup>
        </div>
      </FormGroup>:null}
      <div className="cad-source-line-controls"><Button icon="search" text={readLabel} disabled={!file||loading||locked} onClick={()=>void load()}/>{loading?<Spinner size={16}/>:null}<span aria-live="polite">{copy.count}: {lines.length} / {copy.selectedLines}: {selected.length} / {MAX_SELECTION}</span></div>
      <div className="cad-source-line-filters">
        <InputGroup leftIcon="search" aria-label={copy.filterSourceLines} placeholder={copy.filterSourceLines} value={query} onValueChange={value=>{setQuery(value);setInspection(undefined);}} disabled={!lines.length||locked}/>
        <HTMLSelect aria-label={copy.sourceLayer} value={layer} onChange={event=>{setLayer(event.currentTarget.value);setInspection(undefined);}} disabled={!lines.length||locked} options={[{value:"",label:copy.allSourceLayers},...layers.map(value=>({value:JSON.stringify(value),label:value||"0"}))]}/>
      </div>
      <div className="cad-source-selection-actions"><Checkbox inline checked={reviewOnly} label={`${reviewCopy.only} (${reviewCount})`} disabled={!lines.length||locked} onChange={event=>{setReviewOnly(event.currentTarget.checked);setInspection(undefined);}}/>{query||layer||reviewOnly?<Button small minimal text={reviewCopy.all} onClick={clearFilters} disabled={locked}/>:null}{hiddenSelected?<span role="status">{reviewCopy.hidden}: {hiddenSelected}</span>:null}<Button small minimal text={copy.selectLoadedLines} disabled={!filtered.length||locked} onClick={selectFiltered}/><Button small minimal text={copy.clearSourceSelection} disabled={!selected.length||locked} onClick={()=>setSelected([])}/><span>{kind==='wall'?copy.sourceLimit:zh?'最多选择 100 个对象':'Select up to 100 objects'}</span></div>
      <CadSourceLinePreview key={JSON.stringify([scope,query,layer,reviewOnly,lines.length])} lines={filtered} selected={selectedSet} disabled={locked||loading||!loadedHere} onToggle={toggle} onBoxSelect={selectBox} locale={locale} calibrationReference={calibrationReference} inspection={inspection?.scope===scope?inspection.request:undefined} onClearInspection={()=>setInspection(undefined)}/>
      <div className="cad-source-line-list" role="group" aria-label={copy.sourceLine} aria-busy={loading}>
        {filtered.map(item=>{const review=reviews.get(item.entityId)!,restriction=review.restriction;return <div key={item.entityId} className="cad-source-line-option"><Checkbox checked={selectedSet.has(item.entityId)} title={restriction} disabled={locked||!loadedHere||!selectedSet.has(item.entityId)&&(selected.length>=MAX_SELECTION||Boolean(restriction))} onChange={event=>toggle(item.entityId,event.currentTarget.checked)} label={`${item.handle} / ${item.layer||"0"}`}/>{review.reason?<span className="cad-source-line-restriction">{review.reason}</span>:null}<Button small minimal icon="locate" data-source-inspect={item.handle} aria-label={`${reviewCopy.inspect} ${item.handle}`} text={reviewCopy.inspect} title={!review.previewAvailable?reviewCopy.missing:reviewCopy.notSelection} disabled={locked||loading||!loadedHere||!review.previewAvailable} onClick={()=>inspect(item)}/></div>;})}
        {!filtered.length?<p className="cad-source-lines-empty">{lines.length?copy.noMatchingSourceLines:kind==='wall'?copy.sourceLinesHint:zh?'读取原图对象后，在列表或预览中选择。':'Read original source entities, then select them in the list or preview.'}</p>:null}
      </div>
      {nextOffset!==null?<Button minimal small text={copy.loadMore} disabled={loading||locked} onClick={()=>void load(nextOffset)}/>:null}
      <FormGroup label={copy.scale} helperText={zh?'仅用于本次源图建模；原图算量单位请在“量测与算量”中另行确认。':"Applies to this source modeling batch. Confirm the drawing's measurement units separately in Measurements and quantities."}><HTMLSelect aria-label={copy.scale} value={String(scale)} fill disabled={locked} onChange={event=>{setScale(Number(event.currentTarget.value));setCalibration(undefined);setConfirmed(false);}} options={[...standardScales.map(option=>({...option,value:String(option.value)})),...(!standardScales.some(item=>item.value===scale)?[{value:String(scale),label:`${zh?'已校准':'Calibrated'} · 1 = ${scale.toPrecision(10)} m`}]:[])]}/></FormGroup>
      <CadSourceScaleCalibrationPanel key={scope} lines={lines} selected={selected} disabled={locked||loading||!loadedHere} locale={locale} onApply={applyCalibration} onDraftChange={()=>setConfirmed(false)} onReferenceChange={setCalibrationReference}/>
      {calibration?<p className="cad-source-calibration-basis">{zh?'已应用校准参照':'Applied calibration reference'}: {calibration.handle} · {calibration.measure.rawLength.toPrecision(10)} {zh?'原图单位':'source units'} = {calibration.referenceM.toPrecision(10)} m</p>:null}
      <Checkbox label={copy.confirmScale} checked={confirmed} disabled={locked} onChange={event=>setConfirmed(event.currentTarget.checked)}/>
      <div className="cad-native-dialog-dimensions"><CadNumberField label={`${copy.height} (m)`} value={height} positive disabled={locked} onChange={setHeight}/>{kind==='wall'?<CadNumberField label={`${copy.thickness} (m)`} value={thickness} positive disabled={locked} onChange={setThickness}/>:null}<CadNumberField label={`${copy.baseOffset} (m)`} value={base} disabled={locked} onChange={setBase}/></div>
      {error||model.error?<p className="cad-native-error" role="alert">{error||model.error}</p>:null}
    </DialogBody>
    <DialogFooter actions={<><Button text={copy.cancel} disabled={locked} onClick={close}/><Button intent="primary" icon="cube-add" text={copy.create} loading={locked} disabled={!file||!selected.length||!selectionSupported||!loadedHere||!confirmed||loading||!dimensionsValid||locked} onClick={()=>void create()}/></>}/>
  </Dialog>;
}
