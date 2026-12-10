import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,FormGroup,HTMLSelect,Tag} from '@blueprintjs/core';
import {useId,useLayoutEffect,useRef,useState} from 'react';
import {cadDisplayText} from '../../../shared/cad-preview/CadTextPresentation';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {createCadMcpPipelineSourceReview} from '../native/cadMcpPipelineSourceReview';
import type {CadQuantitySourceMetadata} from '../native/cadMcpQuantities';
import type {BuildingPage} from '../workflow/domain/buildingQuantities';
import {buildingSpecificationKindLabel} from '../workflow/i18n/buildingQuantities';
import {cadQuantityFailureText} from './cadQuantityFailureText';
import {cadQuantityNumberDisplay} from './cadQuantityNumberDisplay';
import {cadSourceFocusHandle} from './cadSourceFocus';

type Reader=ReturnType<typeof createCadMcpPipelineSourceReview>;
type Length=Awaited<ReturnType<Reader['length']>>;
type Mode='annotations'|'length';
const numberText=(value:string|number)=>cadQuantityNumberDisplay('normalizedValue',String(value));

export function CadPipelineSourceReview({projectId,file,directory,signal,onLocateText}:{
  projectId:string;file:CadProjectDrawing;directory:CadQuantitySourceMetadata;signal:AbortSignal;onLocateText?:(handle:string)=>void;
}){
  const id=useId();
  const owner=useRef<{reader:Reader;signal:AbortSignal;pending:boolean}>();
  const [layout,setLayout]=useState(''),[annotationLayer,setAnnotationLayer]=useState(''),[lengthLayer,setLengthLayer]=useState('');
  const [annotations,setAnnotations]=useState<BuildingPage>(),[length,setLength]=useState<Length>(),[busy,setBusy]=useState<Mode>(),[failure,setFailure]=useState('');
  useLayoutEffect(()=>{
    const controller=new AbortController(),currentSignal=AbortSignal.any([signal,controller.signal]);
    const reader=createCadMcpPipelineSourceReview(projectId,file,directory,currentSignal);
    const current={reader,signal:currentSignal,pending:false};owner.current=current;
    const clear=()=>{setAnnotations(undefined);setLength(undefined);setFailure('');setBusy(undefined);};
    clear();setAnnotationLayer('');setLengthLayer('');
    setLayout(directory.layouts.find(name=>name.toLowerCase()==='model')??(directory.layouts.length===1?directory.layouts[0]! : ''));
    currentSignal.addEventListener('abort',clear,{once:true});
    return()=>{owner.current=undefined;currentSignal.removeEventListener('abort',clear);controller.abort();void reader.dispose();};
  },[projectId,file.fileId,file.resourceId,file.sha256,directory,signal]);

  async function load(mode:Mode,offset=0){
    const current=owner.current,layer=mode==='annotations'?annotationLayer:lengthLayer;
    if(!current||current.pending||current.signal.aborted||!layout||!layer)return;
    const isCurrent=()=>owner.current===current&&!current.signal.aborted;
    current.pending=true;setBusy(mode);setFailure('');
    try{
      if(mode==='annotations'){
        const previous=annotations;setAnnotations(undefined);
        const result=await current.reader.annotations({layout,layer},offset,offset>0?previous?.snapshot:undefined);
        if(offset>0&&result.total!==previous?.total)throw Error('规格标注的来源记录已变化，请从首页重新读取。');
        if(isCurrent())setAnnotations(result);
      }else{
        setLength(undefined);
        const result=await current.reader.length({layout,layer});
        if(isCurrent())setLength(result);
      }
    }catch(cause){if(isCurrent())setFailure(cadQuantityFailureText(cause));}
    finally{if(isCurrent()){current.pending=false;setBusy(undefined);}}
  }

  const disabled=!!busy||signal.aborted;
  const scopeOptions=(placeholder:string,choices:string[])=>[{value:'',label:placeholder},...choices];
  return <details data-cad-pipeline-source-review>
    <summary>原图规格与图层长度</summary>
    <FormGroup label="管线复核布局" labelFor={`${id}-layout`}>
      <HTMLSelect fill id={`${id}-layout`} options={scopeOptions('选择布局',directory.layouts)} value={layout} disabled={disabled}
        onChange={event=>{setLayout(event.currentTarget.value);setAnnotations(undefined);setLength(undefined);setFailure('');}}/>
    </FormGroup>
    {failure?<p role="alert">{failure}</p>:null}
    <FormGroup label="规格标注图层" labelFor={`${id}-annotation-layer`}>
      <HTMLSelect fill id={`${id}-annotation-layer`} options={scopeOptions('选择标注图层',directory.layers)} value={annotationLayer} disabled={disabled}
        onChange={event=>{setAnnotationLayer(event.currentTarget.value);setAnnotations(undefined);setFailure('');}}/>
    </FormGroup>
    <Button small text="读取原图规格" disabled={disabled||!layout||!annotationLayer} loading={busy==='annotations'} onClick={()=>void load('annotations')}/>
    {annotations?<section aria-label="原图规格记录">
      <p role="status">{annotations.total?`读取 ${annotations.offset+1}–${annotations.offset+annotations.items.length} / ${annotations.total} 条原图规格。关联管段待复核。`:'此布局与图层没有可读取的规格记录。'}</p>
      {annotations.items.length?<ul>{annotations.items.map(item=>{
        const spec=item.specification,handle=item.handles[0];
        return <li key={item.viewKey}>
          <strong title={item.label}>{cadDisplayText(item.label)}</strong>{' '}{spec?<Tag minimal>{buildingSpecificationKindLabel(spec.kind,'zh-CN')}</Tag>:null}
          {handle?<code> {handle}</code>:null}
          {onLocateText&&layout.toLowerCase()==='model'&&handle&&cadSourceFocusHandle.test(handle)?<Button small minimal icon="locate" aria-label={`定位原图标注 ${handle}`} disabled={disabled}
            onClick={()=>{if(owner.current&&!owner.current.signal.aborted)onLocateText(handle);}}/>:null}
        </li>;
      })}</ul>:null}
      {annotations.offset>0?<Button small text="返回规格首页" disabled={disabled} onClick={()=>void load('annotations')}/>:null}
      {annotations.next!==null?<Button small text="下一页规格" disabled={disabled} onClick={()=>void load('annotations',annotations.next!)}/>:null}
    </section>:null}
    <FormGroup label="长度量测图层" labelFor={`${id}-length-layer`}>
      <HTMLSelect fill id={`${id}-length-layer`} options={scopeOptions('选择线条图层',directory.layers)} value={lengthLayer} disabled={disabled}
        onChange={event=>{setLengthLayer(event.currentTarget.value);setLength(undefined);setFailure('');}}/>
    </FormGroup>
    <Button small text="读取图层长度" disabled={disabled||!layout||!lengthLayer} loading={busy==='length'} onClick={()=>void load('length')}/>
    {length?<div role="status" data-cad-pipeline-layer-length>
      {length.status==='measured'?<>
        <p><strong>{numberText(length.value)} {length.unit==='m'?'m':'原图坐标单位'}</strong> · {length.visibleRows} 条直放可见量测</p>
        <p>这是所选布局和图层的图面长度。按楼层与规格计量仍需复核。</p>
      </>:<p>{length.status==='empty'?'此范围没有可读取的直放可见长度记录。':length.status==='too_many_groups'?'此范围的分组过多，请缩小图层或布局后读取。':'此范围的原生可见性依据不完整，暂不汇总长度。'}</p>}
    </div>:null}
  </details>;
}
